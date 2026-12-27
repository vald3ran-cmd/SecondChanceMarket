"""Blocking people, refusing offensive text."""
from test_security_payments import env, register, make_listing, checkout, server  # noqa: F401


def test_block_stops_contact_both_ways_and_can_be_undone(env):
    c, _ = env
    seller, seller_id = register(c, "Seller", "seller@example.com")
    buyer, buyer_id = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller, price=50)
    chat_id = c.post(f"/api/listings/{lid}/chat", headers=buyer).json()["chat_id"]
    c.post(f"/api/chats/{chat_id}/messages", headers=buyer, json={"text": "Ciao"})
    offer = c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 40}).json()

    assert c.post(f"/api/users/{buyer_id}/block", headers=buyer).status_code == 400
    assert c.post(f"/api/users/{seller_id}/block", headers=buyer).json() == {"blocked": True}
    assert c.get("/api/users/me/blocked", headers=buyer).json() == [{"id": seller_id, "name": "Seller"}]
    for who in (buyer, seller):
        assert c.post(f"/api/chats/{chat_id}/messages", headers=who, json={"text": "Ciao"}).status_code == 403
    assert c.post(f"/api/offers/{offer['id']}/accept", headers=seller).status_code == 400
    assert c.post(f"/api/listings/{lid}/offers", headers=buyer, json={"amount": 41}).status_code == 403
    assert c.post(f"/api/listings/{lid}/chat", headers=buyer).status_code == 403
    assert checkout(c, buyer, lid).status_code == 403
    # Listings and chats of the blocked person are hidden only from who blocked
    assert c.get("/api/listings", headers=buyer).json() == [] and c.get("/api/chats", headers=buyer).json() == []
    assert len(c.get("/api/listings").json()) == 1 and len(c.get("/api/chats", headers=seller).json()) == 1
    assert c.get(f"/api/chats/{chat_id}", headers=buyer).json()["blocked_by_me"] is True
    assert c.get(f"/api/chats/{chat_id}", headers=seller).json()["blocked_by_me"] is False

    assert c.delete(f"/api/users/{seller_id}/block", headers=buyer).json() == {"blocked": False}
    assert len(c.get("/api/listings", headers=buyer).json()) == 1
    assert c.post(f"/api/chats/{chat_id}/messages", headers=buyer, json={"text": "Ciao"}).status_code == 200


def test_block_does_not_hide_an_open_sale(env):
    c, fake = env
    seller, seller_id = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller, price=50)
    sid = checkout(c, buyer, lid).json()["session_id"]
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    c.post(f"/api/users/{seller_id}/block", headers=buyer)
    chats = c.get("/api/chats", headers=buyer).json()
    assert len(chats) == 1
    tx = c.get(f"/api/chats/{chats[0]['id']}", headers=buyer).json()["transaction"]
    assert tx["can_confirm"] and tx["can_dispute"]


def test_offensive_text_refused_without_false_positives(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    assert c.put(f"/api/listings/{lid}", headers=seller, json={"title": "Lampada di MERDA"}).status_code == 400
    for ok in ("Dvd Il cavallo di Troia", "Camiseta negro", "Cesto per finocchio", "Libro Merdaniya"):
        assert c.put(f"/api/listings/{lid}", headers=seller, json={"title": ok}).status_code == 200, ok
    chat_id = c.post(f"/api/listings/{lid}/chat", headers=buyer).json()["chat_id"]
    assert c.post(f"/api/chats/{chat_id}/messages", headers=buyer, json={"text": "sei uno stronzo!"}).status_code == 400
