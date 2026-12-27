"""Chat before buying, price offers, push tokens and photo processing."""
import asyncio
import base64
import io
from datetime import datetime, timedelta, timezone

from PIL import Image

import media
from test_security_payments import env, register, make_listing, checkout, server, tiny_png  # noqa: F401


def run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def setup_pair(c, price=50):
    seller, seller_id = register(c, "Seller", "seller@example.com")
    buyer, buyer_id = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller, price=price)
    return seller, seller_id, buyer, buyer_id, lid


def test_buyer_writes_before_buying_and_chat_is_reused_after_purchase(env):
    c, fake = env
    seller, seller_id, buyer, _, lid = setup_pair(c)
    assert c.post(f"/api/listings/{lid}/chat", headers=seller).status_code == 400
    chat_id = c.post(f"/api/listings/{lid}/chat", headers=buyer).json()["chat_id"]
    assert c.post(f"/api/listings/{lid}/chat", headers=buyer).json()["chat_id"] == chat_id
    c.post(f"/api/chats/{chat_id}/messages", headers=buyer, json={"text": "Ancora disponibile?"})
    assert fake.pushes[-1][0] == seller_id and fake.pushes[-1][3]["chat_id"] == chat_id
    chats = c.get("/api/chats", headers=seller).json()
    assert len(chats) == 1 and chats[0]["unread"] is True
    c.get(f"/api/chats/{chat_id}", headers=seller)
    assert c.get("/api/chats", headers=seller).json()[0]["unread"] is False
    # Empty or huge messages refused
    assert c.post(f"/api/chats/{chat_id}/messages", headers=buyer, json={"text": "  "}).status_code == 400
    assert c.post(f"/api/chats/{chat_id}/messages", headers=buyer, json={"text": "x" * 2001}).status_code == 400
    # Purchase links the same chat to the sale
    sid = checkout(c, buyer, lid).json()["session_id"]
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    chats = c.get("/api/chats", headers=buyer).json()
    assert len(chats) == 1 and chats[0]["id"] == chat_id and chats[0]["transaction_id"]
    full = c.get(f"/api/chats/{chat_id}", headers=buyer).json()
    assert full["transaction"]["can_confirm"] is True and full["listing_status"] == "sold"
    assert any(p[1] == "Hai venduto!" for p in fake.pushes)


def test_offer_accepted_and_paid_at_offer_price(env):
    c, fake = env
    seller, seller_id, buyer, buyer_id, lid = setup_pair(c, price=50)
    assert c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 50}).status_code == 400
    assert c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 0.5}).status_code == 400
    assert c.post(f"/api/listings/{lid}/offers", headers=seller, json={"amount": 30}).status_code == 400
    offer = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 40}).json()
    assert offer["status"] == "pending" and offer["can_withdraw"]
    assert c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 35}).status_code == 400
    # Paying with a pending offer is refused
    r = c.post("/api/checkout/create", headers=buyer, json={"listing_id": lid, "offer_id": offer["id"]})
    assert r.status_code == 400
    assert c.post(f"/api/offers/{offer['id']}/accept", headers=buyer).status_code == 403
    acc = c.post(f"/api/offers/{offer['id']}/accept", headers=seller).json()
    assert acc["status"] == "accepted" and fake.pushes[-1][0] == buyer_id
    chat = c.get(f"/api/chats/{offer['chat_id']}", headers=buyer).json()
    assert chat["offers"][0]["can_pay"] is True
    assert [m.get("type") for m in chat["messages"]] == ["offer", "offer_update"]
    r = c.post("/api/checkout/create", headers=buyer, json={"listing_id": lid, "offer_id": offer["id"], "buyer_fee_shown": True})
    sid = r.json()["session_id"]
    assert fake.sessions[sid].kwargs["line_items"][0]["price_data"]["unit_amount"] == 4000
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    tx = c.get("/api/transactions", headers=seller).json()[0]
    assert tx["price"] == 40 and tx["commission"] == 1.7 and tx["total"] == 41.7 and tx["seller_net"] == 40 and tx["list_price"] == 50
    assert c.get(f"/api/chats/{offer['chat_id']}", headers=buyer).json()["offers"][0]["status"] == "used"


def test_switching_from_full_price_to_offer_closes_old_checkout(env):
    c, fake = env
    seller, _, buyer, _, lid = setup_pair(c, price=50)
    full_sid = checkout(c, buyer, lid).json()["session_id"]
    offer = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 45})
    # Listing reserved by the open checkout: no offers meanwhile
    assert offer.status_code == 400
    fake.sessions[full_sid].status = "expired"
    c.get(f"/api/checkout/status/{full_sid}", headers=buyer)
    offer = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 45}).json()
    c.post(f"/api/offers/{offer['id']}/accept", headers=seller)
    sid1 = checkout(c, buyer, lid).json()["session_id"]  # full price again
    r = c.post("/api/checkout/create", headers=buyer, json={"listing_id": lid, "offer_id": offer["id"]})
    assert r.status_code == 200 and r.json()["session_id"] != sid1 and sid1 in fake.expired


def test_offer_reject_withdraw_and_expiry(env):
    c, fake = env
    seller, _, buyer, _, lid = setup_pair(c)
    o1 = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 20}).json()
    assert c.post(f"/api/offers/{o1['id']}/reject", headers=seller).json()["status"] == "rejected"
    o2 = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 25}).json()
    assert c.post(f"/api/offers/{o2['id']}/withdraw", headers=buyer).json()["status"] == "withdrawn"
    o3 = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 30}).json()
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    run(server.db.offers.update_one({"id": o3["id"]}, {"$set": {"expires_at": past}}))
    assert c.post(f"/api/offers/{o3['id']}/accept", headers=seller).status_code == 400
    chat = c.get(f"/api/chats/{o3['chat_id']}", headers=seller).json()
    assert chat["offers"][-1]["status"] == "expired"
    # An expired offer does not block a new one
    assert c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 31}).status_code == 200


def test_push_token_registration(env):
    c, _ = env
    a, a_id = register(c, "A", "a@example.com")
    b, b_id = register(c, "B", "bb@example.com")
    assert c.post("/api/users/push-token", headers=a, json={"token": "non-valido"}).status_code == 400
    tok = "ExponentPushToken[abc123]"
    c.post("/api/users/push-token", headers=a, json={"token": tok})
    c.post("/api/users/push-token", headers=a, json={"token": tok})
    assert run(server.db.users.find_one({"id": a_id}))["push_tokens"] == [tok]
    # Same phone, other account: moves to the new account
    c.post("/api/users/push-token", headers=b, json={"token": tok})
    assert run(server.db.users.find_one({"id": a_id}))["push_tokens"] == []
    c.request("DELETE", "/api/users/push-token", headers=b, json={"token": tok})
    assert run(server.db.users.find_one({"id": b_id}))["push_tokens"] == []


def _big_photo():
    buf = io.BytesIO()
    Image.new("RGB", (3000, 2000), (10, 120, 60)).save(buf, format="JPEG", quality=95)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def _size(data_uri):
    return Image.open(io.BytesIO(base64.b64decode(data_uri.split(",", 1)[1]))).size


def test_photos_resized_with_thumbnails_without_r2(env):
    c, _ = env
    seller, _, _, _, _ = setup_pair(c)
    r = c.post("/api/listings", headers=seller, json={
        "title": "Divano", "description": "x", "price": 80, "category": "Altro", "condition": "Buono",
        "images": [_big_photo(), tiny_png()]})
    listing = r.json()
    assert max(_size(listing["images"][0])) == 1600 and max(_size(listing["thumbnails"][0])) == 480
    feed = c.get("/api/listings").json()
    item = [l for l in feed if l["id"] == listing["id"]][0]
    assert item["images"] == [listing["thumbnails"][0]]
    # Edit: keep first photo as is, drop the second
    r = c.put(f"/api/listings/{listing['id']}", headers=seller, json={"images": [listing["images"][0]]})
    assert r.json()["images"] == [listing["images"][0]] and r.json()["thumbnails"] == [listing["thumbnails"][0]]
    bad = c.post("/api/listings", headers=seller, json={
        "title": "X", "description": "x", "price": 5, "category": "Altro", "condition": "Buono",
        "images": ["data:image/png;base64,QUJD"]})
    assert bad.status_code == 400
    ext = c.post("/api/listings", headers=seller, json={
        "title": "X", "description": "x", "price": 5, "category": "Altro", "condition": "Buono",
        "images": ["https://evil.example/x.jpg"]})
    assert ext.status_code == 400


def test_photos_go_to_r2_when_configured(env, monkeypatch):
    c, _ = env
    seller, _, _, _, _ = setup_pair(c)
    uploaded, deleted = {}, []

    class FakeS3:
        def put_object(self, Bucket, Key, Body, **k):
            uploaded[Key] = Body

        def delete_objects(self, Bucket, Delete):
            deleted.extend(o["Key"] for o in Delete["Objects"])

    for name, value in [("R2_ACCOUNT_ID", "acc"), ("R2_ACCESS_KEY_ID", "k"), ("R2_SECRET_ACCESS_KEY", "s"),
                        ("R2_BUCKET", "scm"), ("R2_PUBLIC_URL", "https://img.scm.test")]:
        monkeypatch.setattr(media, name, value)
    monkeypatch.setattr(media, "_s3", lambda: FakeS3())
    r = c.post("/api/listings", headers=seller, json={
        "title": "Bici", "description": "x", "price": 80, "category": "Altro", "condition": "Buono",
        "images": [_big_photo()]})
    listing = r.json()
    assert listing["images"][0].startswith("https://img.scm.test/listings/" + listing["id"] + "/")
    assert listing["thumbnails"][0].endswith("_thumb.jpg") and len(uploaded) == 2
    assert c.delete(f"/api/listings/{listing['id']}", headers=seller).status_code == 200
    assert sorted(deleted) == sorted(uploaded)


def test_avatar_is_shrunk(env):
    c, _ = env
    a, _ = register(c, "A", "a@example.com")
    r = c.put("/api/users/avatar", headers=a, json={"avatar": _big_photo()})
    assert max(_size(r.json()["avatar"])) == 480


def test_expo_push_removes_dead_tokens(monkeypatch):
    import push
    from mongomock_motor import AsyncMongoMockClient
    db = AsyncMongoMockClient()["push_test"]
    sent = []

    class Resp:
        def raise_for_status(self):
            pass

        def json(self):
            return {"data": [{"status": "ok"}, {"status": "error", "details": {"error": "DeviceNotRegistered"}}]}

    class Client:
        def __init__(self, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            pass

        async def post(self, url, json, headers):
            sent.extend(json)
            return Resp()

    monkeypatch.setattr(push.httpx, "AsyncClient", Client)

    async def scenario():
        await db.users.insert_one({"id": "u1", "push_tokens": ["ExponentPushToken[a]", "ExponentPushToken[b]"]})
        push.send_push(db, "u1", "Titolo", "Testo", {"type": "chat"})
        await asyncio.sleep(0.05)
        return await db.users.find_one({"id": "u1"})

    user = run(scenario())
    assert [m["to"] for m in sent] == ["ExponentPushToken[a]", "ExponentPushToken[b]"]
    assert user["push_tokens"] == ["ExponentPushToken[a]"]


def test_offers_list_for_both_sides(env):
    c, fake = env
    seller, seller_id, buyer, _, lid = setup_pair(c, price=50)
    offer = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 40}).json()
    assert fake.pushes[-1][3] == {"type": "offer", "chat_id": offer["chat_id"]}
    got = c.get("/api/offers", headers=seller).json()
    assert len(got) == 1 and got[0]["received"] and got[0]["can_answer"]
    assert got[0]["listing_title"] == "Lampada" and got[0]["other_name"] == "Buyer"
    c.post(f"/api/offers/{offer['id']}/accept", headers=seller)
    mine = c.get("/api/offers", headers=buyer).json()[0]
    assert not mine["received"] and mine["can_pay"] and mine["other_name"] == "Seller"
    stranger, _ = register(c, "Altro", "altro@example.com")
    assert c.get("/api/offers", headers=stranger).json() == []


def test_chat_list_without_offers(env):
    c, _ = env
    seller, _, buyer, _, lid = setup_pair(c, price=50)
    offer = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 40}).json()
    url = "/api/chats?without_offers=true"
    assert len(c.get("/api/chats", headers=seller).json()) == 1  # older apps
    assert c.get(url, headers=seller).json() == []
    c.post(f"/api/chats/{offer['chat_id']}/messages", headers=buyer, json={"text": "Dove si ritira?"})
    c.post(f"/api/offers/{offer['id']}/accept", headers=seller)
    chats = c.get(url, headers=seller).json()
    assert len(chats) == 1 and chats[0]["unread"] is True
    assert [m["text"] for m in chats[0]["messages"]] == ["Dove si ritira?"]


def test_deleting_a_listing_closes_its_offers(env):
    c, fake = env
    seller, _, buyer, buyer_id, lid = setup_pair(c, price=50)
    offer = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 40}).json()
    assert c.delete(f"/api/listings/{lid}", headers=buyer).status_code == 403
    assert c.delete(f"/api/listings/{lid}", headers=seller).status_code == 200
    assert fake.pushes[-1][:2] == (buyer_id, "Annuncio non più disponibile")
    assert c.get(f"/api/listings/{lid}").status_code == 404
    mine = c.get("/api/offers", headers=buyer).json()
    assert [(o["id"], o["status"], o["can_pay"]) for o in mine] == [(offer["id"], "closed", False)]
    assert c.get(f"/api/chats/{offer['chat_id']}", headers=seller).status_code == 200
    # In a purchase it cannot be deleted
    seller2, _ = register(c, "Seller2", "s2@example.com")
    lid = make_listing(c, seller2)
    checkout(c, buyer, lid)
    assert c.delete(f"/api/listings/{lid}", headers=seller2).status_code == 400
