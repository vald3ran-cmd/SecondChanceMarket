"""Seller balance: sales add up on the seller's own Stripe account and reach the bank with one payout.

Stripe charges the platform about 2 € per seller for every month with at least one payout, so the
payout schedule is manual: the seller asks for the money, or it leaves by itself after BALANCE_HOLD_DAYS.
Stripe allows at most 90 days. The amounts always come from Stripe, never from our own records.
A payout asked for below FREE_PAYOUT_CENTS costs the seller PAYOUT_FEE_CENTS; the automatic one is free.
"""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers

FREE_PAYOUT_CENTS = 3500        # from this balance up the payout is free (also written in the app rules)
PAYOUT_FEE_CENTS = 200          # below it, taken from the balance
MIN_PAYOUT_CENTS = PAYOUT_FEE_CENTS + 100    # something must be left after the fee
BALANCE_HOLD_DAYS = int(os.environ.get("BALANCE_HOLD_DAYS", "60"))   # then the payout is automatic
RETRY_DAYS = 7                  # between automatic attempts that Stripe refuses
PAYOUT_WATCH_DAYS = 8           # the bank can still send a payout back a few days later
LOCK_SECONDS = 120


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(days: float = 0) -> str:
    return (_now() + timedelta(days=days)).isoformat()


async def _stripe(call, *args, **kwargs):
    stripe.api_key = STRIPE_API_KEY
    return await asyncio.to_thread(call, *args, **kwargs)


def _eur(entries) -> int:
    return sum(e["amount"] for e in (entries or []) if e["currency"] == "eur")


async def _read_balance(account_id: str) -> tuple:
    """(available, pending) in cents."""
    b = await _stripe(stripe.Balance.retrieve, stripe_account=account_id)
    return _eur(b["available"]), _eur(b["pending"])


async def set_payout_schedule(account_id: str, interval: str):
    await _stripe(stripe.Account.modify, account_id, settings={"payouts": {"schedule": {"interval": interval}}})


async def hold_payouts(user_id: str, account_id: str):
    """Keep the seller's money on the balance until a payout is asked for or due."""
    await set_payout_schedule(account_id, "manual")
    await db.users.update_one({"id": user_id, "stripe_account_id": account_id},
                              {"$set": {"payout_schedule_account": account_id}})
    await mark_credit(user_id)


async def mark_credit(user_id: str):
    """Remember since when money has been waiting (the oldest credit counts)."""
    await db.users.update_one({"id": user_id, "balance_since": {"$exists": False}},
                              {"$set": {"balance_since": _iso()}})


def payout_fee(user: dict, available: int) -> int:
    """Fee in cents for a payout the seller asks for now. Not due again after one the bank sent back."""
    return 0 if available >= FREE_PAYOUT_CENTS or user.get("payout_fee_paid") else PAYOUT_FEE_CENTS


async def _collect_fee(user_id: str, account_id: str, payout_id: str, fee: int) -> int:
    """Take the fee, left on the seller's balance, by reversing part of past transfers. Returns the cents taken."""
    taken = 0
    async for t in db.transactions.find({"seller_id": user_id, "payout_status": PAYOUT_RELEASED,
                                         "transfer_id": {"$exists": True}}, {"_id": 0}).sort("released_at", -1):
        if t.get("seller_stripe_account", account_id) != account_id:
            continue
        left = int(round(t["seller_net"] * 100)) - t.get("payout_fee_cents", 0)
        part = min(left, fee - taken)
        if part <= 0:
            continue
        await _stripe(stripe.Transfer.create_reversal, t["transfer_id"], amount=part,
                      metadata={"reason": "payout_fee", "payout": payout_id},
                      idempotency_key=f"fee-{payout_id}-{t['id']}")
        await db.transactions.update_one({"id": t["id"]}, {"$inc": {"payout_fee_cents": part}})
        taken += part
        if taken >= fee:
            break
    return taken


async def _pay_out(user: dict, expected_fee: Optional[int] = None) -> dict:
    """Send the whole available balance to the bank. Raises HTTPException with a message for the seller.
    expected_fee: the fee in cents the seller has seen and accepted; None for the automatic, free payout."""
    account_id = user["stripe_account_id"]
    locked = await db.users.find_one_and_update(
        {"id": user["id"], "$or": [{"payout_lock": {"$exists": False}}, {"payout_lock": {"$lt": _iso()}}]},
        {"$set": {"payout_lock": (_now() + timedelta(seconds=LOCK_SECONDS)).isoformat()}})
    if not locked:
        raise HTTPException(status_code=409, detail="C'è già un bonifico in preparazione. Riprova tra due minuti.")
    try:
        available, pending = await _read_balance(account_id)
        if available <= 0:
            raise HTTPException(status_code=400, detail="Non c'è ancora denaro da trasferire.")
        fee = 0
        if expected_fee is not None:
            fee = payout_fee(locked, available)
            if fee and available < MIN_PAYOUT_CENTS:
                raise HTTPException(status_code=400, detail=f"Puoi trasferire il saldo da {MIN_PAYOUT_CENTS // 100} € in su.")
            if fee != expected_fee:
                raise HTTPException(status_code=409, detail="Il saldo è cambiato. Riapri la pagina e controlla l'importo.")
        payout = await _stripe(
            stripe.Payout.create, amount=available - fee, currency="eur", metadata={"user_id": user["id"]},
            stripe_account=account_id, idempotency_key=f"payout-{uuid.uuid4()}")
        last = {"id": payout["id"], "account": account_id, "amount": (available - fee) / 100, "fee": fee / 100, "status": payout["status"],
                "created_at": _iso(), "check_at": _iso(1),
                "arrival_date": datetime.fromtimestamp(payout["arrival_date"], timezone.utc).isoformat()}
        change = {"$set": {"last_payout": last}, "$unset": {"payout_retry_at": "", "payout_fee_paid": ""}}
        if pending > 0:
            change["$set"]["balance_since"] = _iso()
        else:
            change["$unset"]["balance_since"] = ""
        await db.users.update_one({"id": user["id"]}, change)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Bonifico al venditore {user['id']} fallito: {e}")
        raise HTTPException(status_code=502, detail="Stripe non ha accettato il bonifico. Controlla l'IBAN nel tuo "
                                                    "conto Stripe e riprova.")
    finally:
        await db.users.update_one({"id": user["id"]}, {"$unset": {"payout_lock": ""}})
    if fee:
        # The payout has left: a fee we cannot collect stays with the seller, and is only logged.
        try:
            taken = await _collect_fee(user["id"], account_id, last["id"], fee)
        except Exception as e:
            taken = 0
            logger.error(f"Commissione bonifico {last['id']} non riscossa: {e}")
        if taken < fee:
            logger.error(f"Commissione bonifico {last['id']}: riscossi {taken} centesimi su {fee}")
    return last


async def _check_payout(user: dict) -> dict:
    """Follow the last payout: when the bank refuses it the money is back on the balance."""
    last = user["last_payout"]
    payout = await _stripe(stripe.Payout.retrieve, last["id"], stripe_account=last["account"])
    status = payout["status"]
    update = {"last_payout.status": status, "last_payout.check_at": _iso(1)}
    done = status in ("failed", "canceled") or (status == "paid" and last["created_at"] < _iso(-PAYOUT_WATCH_DAYS))
    change = {"$set": update}
    if done:
        del update["last_payout.check_at"]
        change["$unset"] = {"last_payout.check_at": ""}
    changed = await db.users.update_one({"id": user["id"], "last_payout.id": last["id"],
                                         "last_payout.status": last["status"]}, change)
    if changed.modified_count and status in ("failed", "canceled") and last["status"] != status:
        await mark_credit(user["id"])
        if last.get("fee"):
            await db.users.update_one({"id": user["id"]}, {"$set": {"payout_fee_paid": True}})
        text = (f"Il bonifico di {last['amount']:.2f} € non è arrivato in banca e il denaro è tornato nel tuo saldo. "
                "Controlla l'IBAN nel tuo conto Stripe, poi trasferiscilo di nuovo.")
        core.notify(user["id"], "Bonifico non riuscito", text, {"type": "earnings"})
        core.send_email(user["email"], "Bonifico non riuscito", f"<p>Ciao {esc(user.get('name'))},</p><p>{text}</p>")
    return {**last, "status": status}


async def run_balance_jobs() -> int:
    """Periodic: hold new accounts, follow recent payouts, pay out balances waiting for too long."""
    async for u in db.users.find({"stripe_account_id": {"$exists": True}, "stripe_details_submitted": True,
                                  "$expr": {"$ne": [{"$ifNull": ["$payout_schedule_account", ""]}, "$stripe_account_id"]}},
                                 {"_id": 0, "id": 1, "stripe_account_id": 1}).limit(50):
        try:
            await hold_payouts(u["id"], u["stripe_account_id"])
        except Exception as e:
            logger.error(f"Calendario bonifici non impostato per {u['id']}: {e}")

    async for u in db.users.find({"last_payout.check_at": {"$lte": _iso()}}, {"_id": 0}).limit(50):
        try:
            await _check_payout(u)
        except Exception as e:
            logger.error(f"Controllo bonifico fallito per {u['id']}: {e}")

    paid = 0
    async for u in db.users.find({"stripe_account_id": {"$exists": True},
                                  "balance_since": {"$lte": _iso(-BALANCE_HOLD_DAYS)},
                                  "$or": [{"payout_retry_at": {"$exists": False}},
                                          {"payout_retry_at": {"$lte": _iso()}}]}, {"_id": 0}).limit(50):
        try:
            available, pending = await _read_balance(u["stripe_account_id"])
            if available <= 0 and pending <= 0:
                await db.users.update_one({"id": u["id"], "balance_since": u["balance_since"]},
                                          {"$unset": {"balance_since": "", "payout_retry_at": ""}})
                continue
            if available < 100:  # cents still to clear, or less than a bank transfer is worth
                await db.users.update_one({"id": u["id"]}, {"$set": {"payout_retry_at": _iso(RETRY_DAYS)}})
                continue
            last = await _pay_out(u)
        except Exception as e:
            logger.error(f"Bonifico automatico non riuscito per {u['id']}: {getattr(e, 'detail', e)}")
            await db.users.update_one({"id": u["id"]}, {"$set": {"payout_retry_at": _iso(RETRY_DAYS)}})
            if getattr(e, "status_code", None) == 502:
                core.notify(u["id"], "Controlla il tuo IBAN", "Non siamo riusciti a trasferire il tuo saldo in banca. "
                            "Apri Incassi e pagamenti e controlla l'IBAN su Stripe.", {"type": "earnings"})
            continue
        paid += 1
        core.notify(u["id"], "Bonifico in arrivo", f"Il tuo saldo di {last['amount']:.2f} € sta andando in banca.",
                    {"type": "earnings"})
    return paid


@api_router.get("/users/me/balance")
async def my_balance(user=Depends(get_current_user)):
    account_id = user.get("stripe_account_id")
    available = pending = 0
    last = user.get("last_payout")
    if account_id:
        try:
            available, pending = await _read_balance(account_id)
        except Exception as e:
            logger.error(f"Lettura saldo fallita per {user['id']}: {e}")
            raise HTTPException(status_code=502, detail="Saldo non disponibile, riprova tra poco")
        if last and last["status"] in ("pending", "in_transit"):
            try:
                last = await _check_payout(user)
            except Exception as e:
                logger.error(f"Controllo bonifico fallito per {user['id']}: {e}")
    since = user.get("balance_since")
    auto = None
    if since and available + pending > 0:
        auto = (datetime.fromisoformat(since) + timedelta(days=BALANCE_HOLD_DAYS)).isoformat()
    return {
        "available": available / 100, "pending": pending / 100,
        "fee": payout_fee(user, available) / 100, "can_withdraw": available >= (MIN_PAYOUT_CENTS if payout_fee(user, available) else 1),
        "free_from": FREE_PAYOUT_CENTS / 100, "small_payout_fee": PAYOUT_FEE_CENTS / 100, "min_payout": MIN_PAYOUT_CENTS / 100,
        "auto_payout_at": auto, "hold_days": BALANCE_HOLD_DAYS,
        "last_payout": {k: last.get(k) for k in ("amount", "fee", "status", "created_at", "arrival_date")} if last else None,
    }


class PayoutRequest(BaseModel):
    fee: float  # the fee shown to the seller before confirming


@api_router.post("/users/me/payout", dependencies=[Depends(rate_limit("payout", 10, 3600))])
async def withdraw_balance(data: PayoutRequest, user=Depends(get_current_user)):
    """Send the available balance to the seller's bank account."""
    if not user.get("stripe_account_id"):
        raise HTTPException(status_code=400, detail="Configura prima i pagamenti")
    last = await _pay_out(user, expected_fee=int(round(data.fee * 100)))
    return {"amount": last["amount"], "fee": last["fee"], "arrival_date": last["arrival_date"]}
