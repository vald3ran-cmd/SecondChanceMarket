"""Offline tests for security and payment fixes.

They run without MongoDB or Stripe: the database is mongomock and Stripe calls are faked.
Run from backend/:  python -m pytest tests_unit -q
"""
import os
import sys
import types
from datetime import datetime, timedelta, timezone

import pytest

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ["JWT_SECRET"] = "test-secret-for-unit-tests"
os.environ["STRIPE_API_KEY"] = "sk_test_fake"
os.environ.pop("STRIPE_WEBHOOK_SECRET", None)
os.environ["DISABLE_BACKGROUND_JOBS"] = "1"

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from mongomock_motor import AsyncMongoMockClient  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from jose import jwt  # noqa: E402

import server  # noqa: E402


def tiny_png(color=(200, 30, 30), size=(40, 30)):
    import base64, io
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


class FakeSession(types.SimpleNamespace):
    pass


class FakeStripe:
    def __init__(self):
        self.sessions = {}
        self.counter = 0

    def create(self, **kwargs):
        self.counter += 1
        sid = f"cs_test_{self.counter}"
        s = FakeSession(id=sid, url=f"https://checkout.stripe.test/{sid}", status="open",
                        payment_status="unpaid", metadata=kwargs.get("metadata", {}), kwargs=kwargs,
                        payment_intent=f"pi_test_{self.counter}")
        self.sessions[sid] = s
        return s

    def retrieve(self, sid):
        return self.sessions[sid]


@pytest.fixture()
def env(monkeypatch):
    server.core.set_db(AsyncMongoMockClient()["scm_test"])
    server.core._rate_buckets.clear()
    fake = FakeStripe()
    monkeypatch.setattr(server.stripe.checkout.Session, "create", staticmethod(fake.create))
    monkeypatch.setattr(server.stripe.checkout.Session, "retrieve", staticmethod(fake.retrieve))
    monkeypatch.setattr(server.core, "send_email", lambda *a, **k: None)
    monkeypatch.setattr(server.core, "STRIPE_WEBHOOK_SECRET", "")
    fake.transfers, fake.refunds, fake.reversals, fake.pushes, fake.expired = [], [], [], [], []
    monkeypatch.setattr(server.core, "notify", lambda uid, title, body, data=None: fake.pushes.append((uid, title, body, data)))

    def expire(sid):
        fake.sessions[sid].status = "expired"
        fake.expired.append(sid)
    monkeypatch.setattr(server.stripe.checkout.Session, "expire", staticmethod(expire))
    fake.fail_transfer = False
    fake.reversal_args, fake.payouts, fake.schedules = [], [], []
    fake.balance = {"available": 0, "pending": 0}
    fake.payout_status, fake.fail_payout, fake.fail_schedule = "pending", False, None

    def payout_create(**k):
        if fake.fail_payout:
            raise RuntimeError("no external account")
        fake.payouts.append(k)
        fake.balance["available"] -= k["amount"]
        return {"id": f"po_{len(fake.payouts)}", "status": "pending", "arrival_date": 1800000000}

    def account_modify(account, **k):
        if fake.fail_schedule:
            raise fake.fail_schedule
        fake.schedules.append((account, k["settings"]["payouts"]["schedule"]["interval"]))

    monkeypatch.setattr(server.stripe.Balance, "retrieve", staticmethod(lambda stripe_account: {
        k: [{"amount": v, "currency": "eur"}] for k, v in fake.balance.items()}))
    monkeypatch.setattr(server.stripe.Payout, "create", staticmethod(payout_create))
    monkeypatch.setattr(server.stripe.Payout, "retrieve",
                        staticmethod(lambda pid, stripe_account: {"id": pid, "status": fake.payout_status}))
    monkeypatch.setattr(server.stripe.Account, "modify", staticmethod(account_modify))

    def transfer_create(**k):
        if fake.fail_transfer:
            raise RuntimeError("Stripe non disponibile")
        fake.transfers.append(k)
        return types.SimpleNamespace(id=f"tr_{len(fake.transfers)}")

    def refund_create(**k):
        fake.refunds.append(k)
        return types.SimpleNamespace(id=f"re_{len(fake.refunds)}")

    monkeypatch.setattr(server.stripe.Transfer, "create", staticmethod(transfer_create))
    monkeypatch.setattr(server.stripe.Transfer, "create_reversal",
                        staticmethod(lambda tid, **k: fake.reversals.append(tid) or fake.reversal_args.append(k)
                                     or types.SimpleNamespace(id="trr_1")))
    monkeypatch.setattr(server.stripe.Refund, "create", staticmethod(refund_create))
    monkeypatch.setattr(server.stripe.PaymentIntent, "retrieve",
                        staticmethod(lambda pi: types.SimpleNamespace(id=pi, latest_charge=f"ch_{pi}")))
    with TestClient(server.app) as c:
        yield c, fake


def register(c, name, email, confirm=True):
    r = c.post("/api/auth/register", json={
        "name": name, "email": email, "password": "password1",
        "accepted_privacy": True, "accepted_rules": True,
    })
    assert r.status_code == 200, r.text
    uid = r.json()["user"]["id"]
    if confirm:
        import asyncio
        asyncio.get_event_loop().run_until_complete(
            server.db.users.update_one({"id": uid}, {"$set": {"email_verified": True}}))
    return {"Authorization": f"Bearer {r.json()['token']}"}, uid


def make_ready(headers, account="acct_seller"):
    """Give the user an active Stripe Connect account (needed to sell)."""
    import asyncio
    me = jwt.decode(headers["Authorization"].split()[1], os.environ["JWT_SECRET"], algorithms=["HS256"])
    asyncio.get_event_loop().run_until_complete(server.db.users.update_one(
        {"id": me["sub"]}, {"$set": {"stripe_account_id": account, "stripe_charges_enabled": True}}))


def make_listing(c, headers, price=50, ready=True):
    if ready:
        make_ready(headers)
    r = c.post("/api/listings", headers=headers, json={
        "title": "Lampada", "description": "Funziona", "price": price,
        "category": "Altro", "condition": "Buono",
    })
    assert r.status_code == 200, r.text
    return r.json()["id"]


def checkout(c, headers, listing_id):
    return c.post("/api/checkout/create", headers=headers,
                  json={"listing_id": listing_id, "origin_url": "https://evil.example", "buyer_fee_shown": True})


def test_seed_endpoints_removed(env):
    c, _ = env
    assert c.post("/api/admin/seed").status_code in (404, 405)
    assert c.post("/api/seed").status_code in (404, 405)


def test_token_signed_with_old_default_secret_is_rejected(env):
    c, _ = env
    _, uid = register(c, "Mario", "mario@example.com")
    forged = jwt.encode({"sub": uid, "email": "mario@example.com",
                         "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                        "scm-secret-key-2024-very-secure", algorithm="HS256")
    assert c.get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401


def test_second_buyer_cannot_pay_reserved_listing(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer1, _ = register(c, "Buyer1", "b1@example.com")
    buyer2, _ = register(c, "Buyer2", "b2@example.com")
    lid = make_listing(c, seller)

    r1 = checkout(c, buyer1, lid)
    assert r1.status_code == 200
    # Return URL comes from the server, never from the client
    sess = fake.sessions[r1.json()["session_id"]]
    assert sess.kwargs["success_url"].startswith(server.PUBLIC_BASE_URL)
    assert "evil.example" not in sess.kwargs["success_url"]

    r2 = checkout(c, buyer2, lid)
    assert r2.status_code == 409

    # Reserved listing is hidden from the feed
    assert all(item["id"] != lid for item in c.get("/api/listings").json())


def test_same_buyer_gets_same_open_checkout(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    r1 = checkout(c, buyer, lid)
    r2 = checkout(c, buyer, lid)
    assert r2.status_code == 200
    assert r2.json()["session_id"] == r1.json()["session_id"]


def test_cancelled_checkout_can_be_retried(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    r1 = checkout(c, buyer, lid)
    fake.sessions[r1.json()["session_id"]].status = "expired"
    r2 = checkout(c, buyer, lid)
    assert r2.status_code == 200
    assert r2.json()["session_id"] != r1.json()["session_id"]


def test_expired_reservation_is_released(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer1, _ = register(c, "Buyer1", "b1@example.com")
    buyer2, _ = register(c, "Buyer2", "b2@example.com")
    lid = make_listing(c, seller)
    assert checkout(c, buyer1, lid).status_code == 200

    import asyncio
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    asyncio.get_event_loop().run_until_complete(
        server.db.listings.update_one({"id": lid}, {"$set": {"reserved_until": past}}))
    assert checkout(c, buyer2, lid).status_code == 200


def test_payment_completes_once_and_marks_sold(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    sid = checkout(c, buyer, lid).json()["session_id"]
    fake.sessions[sid].payment_status = "paid"
    fake.sessions[sid].status = "complete"

    for _ in range(3):
        r = c.get(f"/api/checkout/status/{sid}", headers=buyer)
        assert r.json()["payment_status"] == "paid"

    assert c.get(f"/api/listings/{lid}").json()["status"] == "sold"
    assert len(c.get("/api/transactions", headers=buyer).json()) == 1
    assert len(c.get("/api/chats", headers=seller).json()) == 1


def test_checkout_status_hidden_from_other_users(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    other, _ = register(c, "Other", "o@example.com")
    lid = make_listing(c, seller)
    sid = checkout(c, buyer, lid).json()["session_id"]
    assert c.get(f"/api/checkout/status/{sid}", headers=other).status_code == 404


def test_webhook_refused_without_secret(env):
    c, _ = env
    r = c.post("/api/webhook/stripe", json={"type": "checkout.session.completed",
                                             "data": {"object": {"id": "cs_x", "payment_status": "paid"}}})
    assert r.status_code == 503


def test_webhook_refuses_bad_signature(env, monkeypatch):
    c, _ = env
    monkeypatch.setattr(server.core, "STRIPE_WEBHOOK_SECRET", "whsec_test")
    r = c.post("/api/webhook/stripe", content=b"{}", headers={"Stripe-Signature": "t=1,v1=bad"})
    assert r.status_code == 400


def test_webhook_with_valid_signature_completes_purchase(env, monkeypatch):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    sid = checkout(c, buyer, lid).json()["session_id"]
    monkeypatch.setattr(server.core, "STRIPE_WEBHOOK_SECRET", "whsec_test")
    event = {"type": "checkout.session.completed",
             "data": {"object": {"id": sid, "payment_status": "paid", "metadata": {}}}}
    monkeypatch.setattr(server.stripe.Webhook, "construct_event", staticmethod(lambda b, s, k: event))
    assert c.post("/api/webhook/stripe", content=b"{}", headers={"Stripe-Signature": "ok"}).status_code == 200
    assert c.post("/api/webhook/stripe", content=b"{}", headers={"Stripe-Signature": "ok"}).status_code == 200
    assert c.get(f"/api/listings/{lid}").json()["status"] == "sold"
    assert len(c.get("/api/transactions", headers=seller).json()) == 1


def test_valuation_cannot_be_unlocked_with_other_session(env):
    c, fake = env
    user, _ = register(c, "User", "u@example.com")
    other, _ = register(c, "Other", "o@example.com")
    body = {"images": [tiny_png()], "category": "Altro", "dating": "2010",
            "condition": "buone", "description": "x", "origin_url": "https://evil.example"}
    v1 = c.post("/api/valuations/create-checkout", headers=user, json=body).json()
    v2 = c.post("/api/valuations/create-checkout", headers=user, json=body).json()
    paid_sid = f"cs_test_{fake.counter - 1}"  # session of v1
    fake.sessions[paid_sid].payment_status = "paid"

    # Session paid for v1 cannot unlock v2
    r = c.get(f"/api/valuations/status/{paid_sid}?valuation_id={v2['valuation_id']}", headers=user)
    assert r.status_code == 400
    # Another user cannot use it
    r = c.get(f"/api/valuations/status/{paid_sid}?valuation_id={v1['valuation_id']}", headers=other)
    assert r.status_code == 404
    # The owner can
    r = c.get(f"/api/valuations/status/{paid_sid}?valuation_id={v1['valuation_id']}", headers=user)
    assert r.json()["status"] == "paid"
    # Not authenticated -> refused
    assert c.get(f"/api/valuations/status/{paid_sid}?valuation_id={v1['valuation_id']}").status_code in (401, 403)


def test_search_is_literal_not_regex(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    make_listing(c, seller)
    r = c.get("/api/listings", params={"search": "(a+)+$"})
    assert r.status_code == 200 and r.json() == []
    assert len(c.get("/api/listings", params={"search": "lamp"}).json()) == 1


def test_listing_validation(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    make_ready(seller)
    r = c.post("/api/listings", headers=seller, json={
        "title": "X", "description": "", "price": -5, "category": "Altro", "condition": "Buono"})
    assert r.status_code == 400
    lid = make_listing(c, seller)
    assert c.put(f"/api/listings/{lid}", headers=seller, json={"category": "Inventata"}).status_code == 400


def test_register_validation(env):
    c, _ = env
    r = c.post("/api/auth/register", json={"name": "A", "email": "nonvalida", "password": "password1",
                                           "accepted_privacy": True, "accepted_rules": True})
    assert r.status_code == 400
    r = c.post("/api/auth/register", json={"name": "A", "email": "a@example.com", "password": "123",
                                           "accepted_privacy": True, "accepted_rules": True})
    assert r.status_code == 400


def test_login_rate_limited(env):
    c, _ = env
    codes = [c.post("/api/auth/login", json={"email": "x@example.com", "password": "bad"}).status_code
             for _ in range(11)]
    assert codes[:10] == [401] * 10
    assert codes[10] == 429


def test_return_pages_exist(env):
    c, _ = env
    for path in ("/payment-success", "/payment-cancel", "/valuation-success", "/valuation-cancel"):
        r = c.get(path)
        assert r.status_code == 200 and "Torna all" in r.text


def test_admin_panel_escapes_user_text():
    src = open(os.path.join(os.path.dirname(server.__file__), "admin_panel.html")).read()
    assert "esc(u.name" in src and "localStorage.setItem" not in src


def _listing_at(c, headers, lat, lng, title="Lampada"):
    make_ready(headers)
    r = c.post("/api/listings", headers=headers, json={
        "title": title, "description": "x", "price": 10, "category": "Altro", "condition": "Buono",
        "images": [tiny_png(), tiny_png((0, 0, 200))],
        "latitude": lat, "longitude": lng})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def test_distance_filter_before_pagination(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    # 5 far listings (Milano) created last, so they come first by date; 1 near listing (Roma)
    _listing_at(c, seller, 41.90, 12.49, "Vicino")
    for i in range(5):
        _listing_at(c, seller, 45.46, 9.19, f"Lontano {i}")
    r = c.get("/api/listings", params={"latitude": 41.9, "longitude": 12.5, "radius_km": 10, "limit": 2})
    data = r.json()
    assert [l["title"] for l in data] == ["Vicino"]
    assert "distance_km" in data[0]


def test_list_returns_only_cover_photo(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    lid = _listing_at(c, seller, 41.9, 12.5)
    assert len(c.get("/api/listings").json()[0]["images"]) == 1
    assert len(c.get(f"/api/listings/{lid}").json()["images"]) == 2


def test_my_listings_include_sold(env):
    c, fake = env
    seller, sid_user = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    sid = checkout(c, buyer, lid).json()["session_id"]
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    mine = c.get("/api/listings", params={"seller_id": sid_user}).json()
    assert [l["status"] for l in mine] == ["sold"]
    assert c.get("/api/listings").json() == []


def test_delete_account_anonymises_and_keeps_other_party_chat(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    sid = checkout(c, buyer, lid).json()["session_id"]
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    chat_id = c.get("/api/chats", headers=seller).json()[0]["id"]
    c.post(f"/api/chats/{chat_id}/messages", headers=buyer, json={"text": "Il mio numero e' 333"})

    # Money still in custody: the account cannot be deleted yet
    assert c.delete("/api/users/me", headers=buyer).status_code == 400
    tx_id = c.get("/api/transactions", headers=buyer).json()[0]["id"]
    assert c.post(f"/api/transactions/{tx_id}/confirm", headers=buyer).json()["payout_status"] == "released"

    assert c.delete("/api/users/me", headers=buyer).status_code == 200
    chats = c.get("/api/chats", headers=seller).json()
    assert len(chats) == 1 and chats[0]["buyer_name"] == "Utente eliminato"
    full = c.get(f"/api/chats/{chat_id}", headers=seller).json()
    assert all("333" not in m["text"] for m in full["messages"])
    assert c.get("/api/transactions", headers=seller).json()[0]["buyer_name"] == "Utente eliminato"
    assert c.get("/api/auth/me", headers=buyer).status_code == 401



