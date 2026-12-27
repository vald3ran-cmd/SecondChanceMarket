"""Seller balance: payouts on request, fee on small ones, automatic payout, refused payouts."""
import asyncio
from datetime import datetime, timedelta, timezone

import stripe

from test_security_payments import env, register, make_listing, make_ready, server  # noqa: F401
from test_escrow import buy
import balance  # after test_security_payments, which sets the environment


def run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def user(uid):
    return run(server.db.users.find_one({"id": uid}))


def ago(days):
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def sold(c, fake, price):
    """A sale closed by the buyer: the money is on the seller's balance."""
    seller, sid = register(c, "Seller", "seller@example.com")
    buyer, _ = register(c, "Buyer", "b@example.com")
    tx, _ = buy(c, fake, buyer, make_listing(c, seller, price=price))
    c.post(f"/api/transactions/{tx}/handover", headers=seller)
    assert c.post(f"/api/transactions/{tx}/confirm", headers=buyer).status_code == 200
    fake.balance["available"] = price * 100
    return seller, sid, tx


def withdraw(c, h, fee):
    return c.post("/api/users/me/payout", headers=h, json={"fee": fee})


def test_payout_is_free_from_35_euros(env):
    c, fake = env
    seller, sid, _ = sold(c, fake, 35)
    b = c.get("/api/users/me/balance", headers=seller).json()
    assert (b["available"], b["fee"], b["can_withdraw"], b["free_from"], b["small_payout_fee"]) == (35, 0, True, 35, 2)
    assert b["auto_payout_at"] > datetime.now(timezone.utc).isoformat()
    r = withdraw(c, seller, 0)
    assert r.status_code == 200 and r.json()["amount"] == 35
    p = fake.payouts[0]
    assert p["amount"] == 3500 and p["stripe_account"] == "acct_seller" and p["idempotency_key"]
    assert fake.reversals == [] and "balance_since" not in user(sid) and "payout_lock" not in user(sid)
    assert withdraw(c, seller, 0).status_code == 400 and len(fake.payouts) == 1


def test_small_payout_costs_two_euros_only_if_accepted(env):
    c, fake = env
    seller, sid, tx = sold(c, fake, 34)
    assert c.get("/api/users/me/balance", headers=seller).json()["fee"] == 2
    assert withdraw(c, seller, 0).status_code == 409 and fake.payouts == []
    r = withdraw(c, seller, 2)
    assert r.json()["amount"] == 32 and r.json()["fee"] == 2
    assert fake.payouts[0]["amount"] == 3200
    assert fake.reversals == ["tr_1"] and fake.reversal_args[0]["amount"] == 200
    assert run(server.db.transactions.find_one({"id": tx}))["payout_fee_cents"] == 200


def test_too_little_for_the_fee(env):
    c, fake = env
    seller, _, _ = sold(c, fake, 2)
    assert c.get("/api/users/me/balance", headers=seller).json()["can_withdraw"] is False
    assert withdraw(c, seller, 2).status_code == 400 and fake.payouts == []


def test_automatic_payout_is_free_and_waits_for_the_deadline(env):
    c, fake = env
    seller, sid, _ = sold(c, fake, 10)
    assert run(balance.run_balance_jobs()) == 0 and fake.payouts == []
    run(server.db.users.update_one({"id": sid}, {"$set": {"balance_since": ago(61)}}))
    assert run(balance.run_balance_jobs()) == 1
    assert fake.payouts[0]["amount"] == 1000 and fake.reversals == []
    assert run(balance.run_balance_jobs()) == 0 and len(fake.payouts) == 1


def test_payout_sent_back_by_the_bank(env):
    c, fake = env
    seller, sid, _ = sold(c, fake, 20)
    assert withdraw(c, seller, 2).status_code == 200
    fake.payout_status, fake.balance["available"] = "failed", 1800
    b = c.get("/api/users/me/balance", headers=seller).json()
    assert b["last_payout"]["status"] == "failed" and b["available"] == 18
    assert "balance_since" in user(sid) and fake.pushes[-1][1] == "Bonifico non riuscito"
    pushes = len(fake.pushes)
    b = c.get("/api/users/me/balance", headers=seller).json()
    assert b["fee"] == 0 and len(fake.pushes) == pushes  # the fee was already paid, told once
    fake.payout_status = "paid"
    assert withdraw(c, seller, 0).json()["amount"] == 18 and len(fake.reversals) == 1


def test_refused_payout_frees_the_lock_and_automatic_one_retries_later(env):
    c, fake = env
    seller, sid, _ = sold(c, fake, 40)
    fake.fail_payout = True
    assert withdraw(c, seller, 0).status_code == 502 and "payout_lock" not in user(sid)
    run(server.db.users.update_one({"id": sid}, {"$set": {"balance_since": ago(61)}}))
    assert run(balance.run_balance_jobs()) == 0 and fake.pushes[-1][1] == "Controlla il tuo IBAN"
    fake.fail_payout = False
    assert run(balance.run_balance_jobs()) == 0  # not before the retry date
    run(server.db.users.update_one({"id": sid}, {"$set": {"payout_retry_at": ago(1)}}))
    assert run(balance.run_balance_jobs()) == 1


def test_two_payouts_at_once(env):
    c, fake = env
    seller, sid, _ = sold(c, fake, 40)
    soon = (datetime.now(timezone.utc) + timedelta(seconds=60)).isoformat()
    run(server.db.users.update_one({"id": sid}, {"$set": {"payout_lock": soon}}))
    assert withdraw(c, seller, 0).status_code == 409 and fake.payouts == []


def test_existing_accounts_are_moved_to_manual_payouts_once(env):
    c, fake = env
    seller, sid = register(c, "Seller", "seller@example.com")
    make_ready(seller)
    run(server.db.users.update_one({"id": sid}, {"$set": {"stripe_details_submitted": True}}))
    run(balance.run_balance_jobs())
    run(balance.run_balance_jobs())
    assert fake.schedules == [("acct_seller", "manual")]


def test_deleting_the_account_lets_the_balance_go_to_the_bank(env):
    c, fake = env
    seller, sid, _ = sold(c, fake, 10)
    fake.fail_schedule = RuntimeError("rete")
    assert c.delete("/api/users/me", headers=seller).status_code == 503 and user(sid)
    fake.fail_schedule = None
    assert c.delete("/api/users/me", headers=seller).status_code == 200
    assert fake.schedules == [("acct_seller", "daily")] and user(sid) is None


def test_deleting_works_when_the_stripe_account_is_gone(env):
    c, fake = env
    seller, sid = register(c, "Seller", "seller@example.com")
    make_ready(seller)
    fake.fail_schedule = stripe.PermissionError("no such account")
    assert c.delete("/api/users/me", headers=seller).status_code == 200


def test_balance_needs_an_account(env):
    c, _ = env
    h, _ = register(c, "Anna", "a@example.com")
    assert c.get("/api/users/me/balance", headers=h).json()["available"] == 0
    assert withdraw(c, h, 0).status_code == 400


def test_refund_after_a_small_payout_takes_back_only_what_is_left(env):
    c, fake = env
    seller, _, tx = sold(c, fake, 20)
    assert withdraw(c, seller, 2).status_code == 200
    admin, uid = register(c, "Staff", "staff@example.com")
    run(server.db.users.update_one({"id": uid}, {"$set": {"role": "admin"}}))
    r = c.post(f"/api/admin/transactions/{tx}/refund", headers=admin, json={"note": "x"})
    assert r.status_code == 200, r.text
    assert [a["amount"] for a in fake.reversal_args] == [200, 1800] and len(fake.refunds) == 1
