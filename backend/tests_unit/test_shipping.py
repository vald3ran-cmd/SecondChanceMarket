"""Shipping: options on the listing, cost and address at checkout, tracking, release."""
import asyncio
import types
from datetime import datetime, timedelta, timezone

from test_security_payments import env, register, make_listing, make_ready, server  # noqa: F401

ADDRESS = {"line1": "Via Roma 1", "line2": None, "postal_code": "60044", "city": "Fabriano", "state": "AN", "country": "IT"}


def run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def add(c, headers, **delivery):
    make_ready(headers)
    return c.post("/api/listings", headers=headers, json={
        "title": "Lampada", "description": "Ok", "price": 20, "category": "Altro", "condition": "Buono", **delivery})


def order(c, buyer, lid, delivery, **extra):
    return c.post("/api/checkout/create", headers=buyer,
                  json={"listing_id": lid, "delivery": delivery, "buyer_fee_shown": True, **extra})


def pair(c):
    return (*register(c, "Seller", "seller@example.com"), *register(c, "Buyer", "b@example.com"))


def buy_shipped(c, fake, seller, buyer):
    lid = add(c, seller, shipping=True, shipping_price=6.9).json()["id"]
    sid = order(c, buyer, lid, "shipping").json()["session_id"]
    s = fake.sessions[sid]
    s.payment_status = "paid"
    s.shipping_details = types.SimpleNamespace(name="Anna Bianchi", address=types.SimpleNamespace(**ADDRESS))
    s.customer_details = types.SimpleNamespace(phone="+39333")
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    return c.get("/api/transactions", headers=seller).json()[0], s


def test_listing_delivery_options(env):
    c, _ = env
    seller, _, buyer, _ = pair(c)
    old = make_listing(c, seller)
    assert c.get(f"/api/listings/{old}").json()["shipping"] is False
    assert add(c, seller, pickup=False).status_code == 400
    assert add(c, seller, shipping=True, shipping_price=-1).status_code == 400
    lid = add(c, seller, pickup=False, shipping=True, shipping_price=6.9).json()["id"]
    assert [l["id"] for l in c.get("/api/listings", params={"shipping": True}).json()] == [lid]
    assert c.put(f"/api/listings/{lid}", headers=seller, json={"shipping": False}).status_code == 400
    # The seller of an item that cannot be collected (or an older app) never opens a wrong checkout
    assert c.post("/api/checkout/create", headers=buyer, json={"listing_id": lid}).status_code == 400
    assert order(c, buyer, old, "shipping").status_code == 400
    assert order(c, buyer, old, "drone").status_code == 400


def test_shipped_sale_from_payment_to_release(env):
    c, fake = env
    seller, _, buyer, _ = pair(c)
    tx, s = buy_shipped(c, fake, seller, buyer)
    assert [i["price_data"]["unit_amount"] for i in s.kwargs["line_items"]] == [2000, 170, 690]
    assert s.kwargs["shipping_address_collection"] == {"allowed_countries": ["IT"]}
    assert (tx["total"], tx["seller_net"], tx["commission"]) == (28.6, 26.9, 1.7)
    assert tx["shipping_address"]["city"] == "Fabriano" and tx["shipping_address"]["phone"] == "+39333"
    assert tx["can_ship"] and not tx["can_hand_over"]
    url = f"/api/transactions/{tx['id']}"
    good = {"carrier": "Poste Italiane", "tracking_code": "1UW 123 456"}
    assert c.post(url + "/handover", headers=seller).status_code == 400
    assert c.post(url + "/ship", headers=buyer, json=good).status_code == 403
    assert c.post(url + "/ship", headers=seller, json={"carrier": "BRT", "tracking_code": "x"}).status_code == 400
    r = c.post(url + "/ship", headers=seller, json=good).json()
    assert r["tracking_code"] == "1UW123456" and r["payout_status"] == "handed_over"
    days = (datetime.fromisoformat(r["auto_release_at"]) - datetime.now(timezone.utc)).days
    assert days == 13
    assert c.post(url + "/ship", headers=seller, json=good).status_code == 400
    assert run(server.release_due_payouts()) == 0
    done = c.post(url + "/confirm", headers=buyer).json()
    assert done["payout_status"] == "released" and done["shipping_address"]
    assert fake.transfers[0]["amount"] == 2690
    assert c.get(url, headers=seller).json()["shipping_address"] is None
    e = c.get("/api/users/me/earnings", headers=seller).json()
    assert (e["total_commission"], e["total_net"]) == (0, 26.9)


def test_buyer_is_reminded_once_before_release(env):
    import escrow
    c, fake = env
    seller, _, buyer, buyer_id = pair(c)
    tx, _ = buy_shipped(c, fake, seller, buyer)
    c.post(f"/api/transactions/{tx['id']}/ship", headers=seller, json={"carrier": "BRT", "tracking_code": "ABC123"})
    assert run(escrow.remind_parcels_due()) == 0
    run(server.db.transactions.update_one({"id": tx["id"]}, {"$set": {
        "auto_release_at": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()}}))
    assert run(escrow.remind_parcels_due()) == 1 and run(escrow.remind_parcels_due()) == 0
    assert fake.pushes[-1][0] == buyer_id


def test_pickup_never_asks_for_an_address(env):
    c, fake = env
    seller, _, buyer, _ = pair(c)
    lid = add(c, seller, shipping=True, shipping_price=6.9).json()["id"]
    a = order(c, buyer, lid, "pickup").json()["session_id"]
    assert "shipping_address_collection" not in fake.sessions[a].kwargs
    assert len(fake.sessions[a].kwargs["line_items"]) == 2
    # Changing one's mind closes the first payment page
    b = order(c, buyer, lid, "shipping").json()["session_id"]
    assert a in fake.expired and b != a


def test_offers_carry_delivery_options_and_webhook_reads_dict(env):
    import checkout
    c, fake = env
    seller, _, buyer, _ = pair(c)
    lid = add(c, seller, shipping=True, shipping_price=5).json()["id"]
    c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 15})
    o = c.get("/api/offers", headers=buyer).json()[0]
    assert (o["pickup"], o["shipping"], o["shipping_price"]) == (True, True, 5)
    newer = {"collected_information": {"shipping_details": {"name": "Anna", "address": ADDRESS}},
             "customer_details": {"phone": "1"}}
    assert checkout._shipping_address(newer)["line1"] == "Via Roma 1"
    assert checkout._shipping_address({"customer_details": None}) is None
