"""Escrow: the money stays with SCM until the handover, then goes to the seller."""
import asyncio
from datetime import datetime, timedelta, timezone

from test_security_payments import env, register, make_listing, make_ready, checkout, server  # noqa: F401


def buy(c, fake, buyer, lid):
    sid = checkout(c, buyer, lid).json()["session_id"]
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    return c.get("/api/transactions", headers=buyer).json()[0]["id"], sid


def run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def test_seller_needs_stripe_to_list_and_to_be_bought(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    r = c.post("/api/listings", headers=seller, json={
        "title": "Lampada", "description": "x", "price": 10, "category": "Altro", "condition": "Buono"})
    assert r.status_code == 403 and "Stripe" in r.json()["detail"]
    lid = make_listing(c, seller)
    # Seller loses Stripe after listing: nobody can buy
    run(server.db.users.update_many({"stripe_account_id": "acct_seller"}, {"$set": {"stripe_charges_enabled": False}}))
    assert checkout(c, buyer, lid).status_code == 409


def test_checkout_keeps_money_on_platform(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller, price=19.99)
    sid = checkout(c, buyer, lid).json()["session_id"]
    kw = fake.sessions[sid].kwargs
    assert kw["line_items"][0]["price_data"]["unit_amount"] == 1999
    pid = kw["payment_intent_data"]
    assert "transfer_data" not in pid and "application_fee_amount" not in pid and pid["transfer_group"]
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    tx = c.get("/api/transactions", headers=seller).json()[0]
    assert tx["payout_status"] == "held" and tx["seller_net"] == 19.99 and tx["total"] == 21.69 and fake.transfers == []
    e = c.get("/api/users/me/earnings", headers=seller).json()
    assert e["pending"] == 19.99 and e["to_pay"] == 0


def test_buyer_confirms_and_seller_is_paid_once(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller, price=100)
    tx_id, sid = buy(c, fake, buyer, lid)
    # Only the buyer confirms; the seller cannot
    assert c.post(f"/api/transactions/{tx_id}/confirm", headers=seller).status_code == 403
    r = c.post(f"/api/transactions/{tx_id}/confirm", headers=buyer)
    assert r.status_code == 200 and r.json()["payout_status"] == "released"
    assert len(fake.transfers) == 1
    t = fake.transfers[0]
    assert t["amount"] == 10000 and t["destination"] == "acct_seller"
    assert t["source_transaction"] == f"ch_pi_test_1" and t["idempotency_key"] == f"release-{tx_id}"
    assert c.post(f"/api/transactions/{tx_id}/confirm", headers=buyer).status_code == 400
    assert len(fake.transfers) == 1


def test_handover_then_auto_release_after_days(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    tx_id, _ = buy(c, fake, buyer, lid)
    assert c.post(f"/api/transactions/{tx_id}/handover", headers=buyer).status_code == 403
    r = c.post(f"/api/transactions/{tx_id}/handover", headers=seller)
    assert r.json()["payout_status"] == "handed_over" and r.json()["auto_release_at"]
    assert run(server.release_due_payouts()) == 0 and fake.transfers == []
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    run(server.db.transactions.update_one({"id": tx_id}, {"$set": {"auto_release_at": past}}))
    assert run(server.release_due_payouts()) == 1
    assert c.get(f"/api/transactions/{tx_id}", headers=seller).json()["payout_status"] == "released"
    assert len(fake.transfers) == 1


def test_dispute_freezes_and_admin_refunds(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    admin, admin_id = register(c, "Admin", "admin@example.com")
    run(server.db.users.update_one({"id": admin_id}, {"$set": {"role": "admin"}}))
    lid = make_listing(c, seller)
    tx_id, _ = buy(c, fake, buyer, lid)
    c.post(f"/api/transactions/{tx_id}/handover", headers=seller)
    assert c.post(f"/api/transactions/{tx_id}/dispute", headers=seller, json={"reason": "x"}).status_code == 403
    r = c.post(f"/api/transactions/{tx_id}/dispute", headers=buyer, json={"reason": "Rotto", "description": "Non si accende"})
    assert r.json()["payout_status"] == "disputed"
    past = (datetime.now(timezone.utc) - timedelta(days=10)).isoformat()
    run(server.db.transactions.update_one({"id": tx_id}, {"$set": {"auto_release_at": past}}))
    assert run(server.release_due_payouts()) == 0  # frozen
    assert c.post(f"/api/transactions/{tx_id}/confirm", headers=buyer).status_code == 400
    # Non-admin cannot refund
    assert c.post(f"/api/admin/transactions/{tx_id}/refund", headers=buyer, json={}).status_code == 403
    assert len(c.get("/api/admin/transactions?payout_status=disputed", headers=admin).json()) == 1
    r = c.post(f"/api/admin/transactions/{tx_id}/refund", headers=admin, json={"relist": True, "note": "Verificato"})
    assert r.status_code == 200 and r.json()["payout_status"] == "refunded"
    assert r.json()["dispute"]["outcome"] == "refunded"
    assert fake.refunds[0]["payment_intent"] == "pi_test_1" and fake.transfers == []
    assert c.get(f"/api/listings/{lid}").json()["status"] == "active"
    assert c.post(f"/api/admin/transactions/{tx_id}/refund", headers=admin, json={}).status_code == 400
    stats = c.get("/api/admin/stats", headers=admin).json()
    assert stats["refunded"] == 1 and stats["sales"] == 0


def test_admin_refund_after_release_reverses_transfer(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    admin, admin_id = register(c, "Admin", "admin@example.com")
    run(server.db.users.update_one({"id": admin_id}, {"$set": {"role": "admin"}}))
    lid = make_listing(c, seller)
    tx_id, _ = buy(c, fake, buyer, lid)
    c.post(f"/api/transactions/{tx_id}/confirm", headers=buyer)
    r = c.post(f"/api/admin/transactions/{tx_id}/refund", headers=admin, json={})
    assert r.json()["payout_status"] == "refunded" and fake.reversals == ["tr_1"]
    assert c.get(f"/api/listings/{lid}").json()["status"] == "sold"


def test_admin_release_closes_dispute(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    admin, admin_id = register(c, "Admin", "admin@example.com")
    run(server.db.users.update_one({"id": admin_id}, {"$set": {"role": "admin"}}))
    lid = make_listing(c, seller)
    tx_id, _ = buy(c, fake, buyer, lid)
    c.post(f"/api/transactions/{tx_id}/dispute", headers=buyer, json={"reason": "Ritardo"})
    r = c.post(f"/api/admin/transactions/{tx_id}/release", headers=admin, json={"note": "Consegnato, verificato"})
    assert r.json()["payout_status"] == "released" and r.json()["dispute"]["outcome"] == "released"


def test_failed_transfer_is_retried_later(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    tx_id, _ = buy(c, fake, buyer, lid)
    fake.fail_transfer = True
    r = c.post(f"/api/transactions/{tx_id}/confirm", headers=buyer)
    assert r.json()["payout_status"] == "handed_over"
    fake.fail_transfer = False
    assert run(server.release_due_payouts()) == 1
    assert c.get(f"/api/transactions/{tx_id}", headers=buyer).json()["payout_status"] == "released"


def test_late_payment_on_listing_sold_to_other_is_refunded(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer1, _ = register(c, "Buyer1", "b1@example.com")
    buyer2, _ = register(c, "Buyer2", "b2@example.com")
    lid = make_listing(c, seller)
    sid1 = checkout(c, buyer1, lid).json()["session_id"]
    # Reservation expires, buyer2 buys, then buyer1's payment arrives late
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    run(server.db.listings.update_one({"id": lid}, {"$set": {"reserved_until": past}}))
    buy(c, fake, buyer2, lid)
    fake.sessions[sid1].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid1}", headers=buyer1)
    assert c.get("/api/transactions", headers=buyer1).json() == []
    assert fake.refunds and fake.refunds[0]["payment_intent"] == "pi_test_1"
    assert len(c.get("/api/transactions", headers=seller).json()) == 1


def test_cannot_delete_listing_being_sold(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    checkout(c, buyer, lid)
    assert c.delete(f"/api/listings/{lid}", headers=seller).status_code == 400


def test_verify_email_page(env):
    c, _ = env
    r = c.get("/verify-email?token=sbagliato")
    assert r.status_code == 200 and "non riuscita" in r.text
    _, uid = register(c, "U", "u@example.com")
    tok = run(server.db.users.find_one({"id": uid}))["email_verification_token"]
    assert "Email verificata" in c.get(f"/verify-email?token={tok}").text


def test_unconfirmed_email_can_browse_but_not_publish_write_or_buy(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    lid = make_listing(c, seller)
    new, uid = register(c, "Nuovo", "nuovo@example.com", confirm=False)
    assert c.get("/api/auth/me", headers=new).json()["needs_email_confirmation"] is True
    assert c.get(f"/api/listings/{lid}", headers=new).status_code == 200
    listing = {"title": "X", "description": "Y", "price": 5, "category": "Altro", "condition": "Buono"}
    calls = [("/api/listings", listing), (f"/api/listings/{lid}/chat", None),
             (f"/api/listings/{lid}/offers", {"amount": 20}), ("/api/chats/x/messages", {"text": "Ciao"}),
             ("/api/checkout/create", {"listing_id": lid})]
    for path, body in calls:
        r = c.post(path, headers=new, json=body)
        assert r.status_code == 403 and "conferma la tua email" in r.json()["detail"], path
    tok = run(server.db.users.find_one({"id": uid}))["email_verification_token"]
    c.get(f"/verify-email?token={tok}")
    assert c.get("/api/auth/me", headers=new).json()["needs_email_confirmation"] is False
    assert c.post(f"/api/listings/{lid}/chat", headers=new).status_code == 200


def test_accounts_created_before_the_rule_are_not_blocked(env):
    c, _ = env
    seller, _ = register(c, "Seller", "seller@example.com")
    lid = make_listing(c, seller)
    old, uid = register(c, "Vecchio", "vecchio@example.com", confirm=False)
    run(server.db.users.update_one({"id": uid}, {"$unset": {"email_confirmation_required": ""}}))
    assert c.post(f"/api/listings/{lid}/chat", headers=old).status_code == 200


def test_failed_auto_release_stays_handed_over_and_retries(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller)
    tx_id, _ = buy(c, fake, buyer, lid)
    c.post(f"/api/transactions/{tx_id}/handover", headers=seller)
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    run(server.db.transactions.update_one({"id": tx_id}, {"$set": {"auto_release_at": past}}))
    fake.fail_transfer = True
    run(server.release_due_payouts())
    tx = c.get(f"/api/transactions/{tx_id}", headers=seller).json()
    assert tx["payout_status"] == "handed_over"  # not back to "held": the next run retries
    fake.fail_transfer = False
    assert run(server.release_due_payouts()) == 1
    assert c.get(f"/api/transactions/{tx_id}", headers=seller).json()["payout_status"] == "released"


def test_payment_page_has_buyer_email_filled_in(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    lid = make_listing(c, seller)
    buyer, _ = register(c, "Buyer", "buyer@example.com")
    sid = c.post("/api/checkout/create", headers=buyer, json={"listing_id": lid}).json()["session_id"]
    assert fake.sessions[sid].kwargs["customer_email"] == "buyer@example.com"


def test_live_key_sets_aside_test_seller_accounts(env, monkeypatch):
    import escrow
    c, fake = env
    register(c, "Test", "t@example.com")
    register(c, "Live", "l@example.com")
    users = server.db.users
    run(users.update_one({"email": "t@example.com"}, {"$set": {
        "stripe_account_id": "acct_test", "stripe_charges_enabled": True}}))
    run(users.update_one({"email": "l@example.com"}, {"$set": {
        "stripe_account_id": "acct_live", "stripe_account_live": True, "stripe_charges_enabled": True}}))
    monkeypatch.setattr(escrow, "STRIPE_API_KEY", "sk_test_x")
    assert run(escrow.archive_test_connect_accounts()) == 0
    monkeypatch.setattr(escrow, "STRIPE_API_KEY", "sk_live_x")
    assert run(escrow.archive_test_connect_accounts()) == 1
    assert run(escrow.archive_test_connect_accounts()) == 0
    t = run(users.find_one({"email": "t@example.com"}))
    assert "stripe_account_id" not in t and t["stripe_test_account_id"] == "acct_test"
    assert t["stripe_charges_enabled"] is False
    assert run(users.find_one({"email": "l@example.com"}))["stripe_account_id"] == "acct_live"


def test_buyer_fee_is_a_separate_line_and_the_seller_loses_nothing(env):
    c, fake = env
    assert [server.core.buyer_fee_cents(p) for p in (100, 1000, 1999, 2000, 5000)] == [75, 120, 170, 170, 320]
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller, price=20)
    sid = checkout(c, buyer, lid).json()["session_id"]
    assert [i["price_data"]["unit_amount"] for i in fake.sessions[sid].kwargs["line_items"]] == [2000, 170]
    fake.sessions[sid].payment_status = "paid"
    c.get(f"/api/checkout/status/{sid}", headers=buyer)
    e = c.get("/api/users/me/earnings", headers=seller).json()
    assert (e["total_sales"], e["total_commission"], e["total_net"], e["commission_rate"]) == (20, 0, 20, 0)


def test_older_sales_keep_their_terms(env):
    import asyncio
    c, _ = env
    seller, sid = register(c, "Seller", "seller@example.com")
    asyncio.get_event_loop().run_until_complete(server.db.transactions.insert_one(
        {"id": "old", "seller_id": sid, "buyer_id": "x", "price": 40, "commission": 2, "seller_net": 38,
         "payout_status": "released", "created_at": "2026-12-26"}))
    e = c.get("/api/users/me/earnings", headers=seller).json()
    assert (e["total_commission"], e["total_net"]) == (2, 38)


def test_older_apps_never_charge_a_fee_they_did_not_show(env):
    c, fake = env
    seller, _ = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    lid = make_listing(c, seller, price=20)
    sid = c.post("/api/checkout/create", headers=buyer, json={"listing_id": lid}).json()["session_id"]
    assert [i["price_data"]["unit_amount"] for i in fake.sessions[sid].kwargs["line_items"]] == [2000]
