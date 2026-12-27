"""Money in custody until the handover: release to the seller, disputes, Stripe Connect onboarding, earnings."""
import balance
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403


# --- Escrow: handover, release to the seller, disputes ---
async def _payment_intent_for(tx: dict) -> str:
    """PaymentIntent id of a sale, from the stored value or from its Checkout Session."""
    if tx.get("payment_intent_id"):
        return tx["payment_intent_id"]
    session_id = tx.get("session_id")
    if not session_id and tx.get("payment_tx_id"):
        ptx = await db.payment_transactions.find_one({"id": tx["payment_tx_id"]}, {"_id": 0, "session_id": 1})
        session_id = ptx and ptx.get("session_id")
    if not session_id:
        raise RuntimeError("Sessione di pagamento non trovata")
    stripe.api_key = STRIPE_API_KEY
    session = stripe.checkout.Session.retrieve(session_id)
    pi = session.payment_intent if isinstance(session.payment_intent, str) else session.payment_intent.id
    for coll in (db.transactions, db.payment_transactions):
        await coll.update_one({"id": tx["id"]}, {"$set": {"payment_intent_id": pi}})
    return pi


async def _charge_for(tx: dict) -> str:
    stripe.api_key = STRIPE_API_KEY
    pi = stripe.PaymentIntent.retrieve(await _payment_intent_for(tx))
    charge = pi.latest_charge if isinstance(pi.latest_charge, str) else pi.latest_charge.id
    if not charge:
        raise RuntimeError("Addebito non trovato")
    return charge


async def _release_payout(tx: dict, allowed=(PAYOUT_HANDED_OVER,), by: str = "auto") -> dict:
    """Transfer seller_net to the seller's Stripe account. Safe to call twice: the state is
    claimed atomically and Stripe gets an idempotency key."""
    claimed = await db.transactions.find_one_and_update(
        {"id": tx["id"], "payout_status": {"$in": list(allowed)}},
        {"$set": {"payout_status": PAYOUT_RELEASING, "payout_previous_status": tx.get("payout_status")}},
        projection={"_id": 0},
    )
    if not claimed:
        return await db.transactions.find_one({"id": tx["id"]}, {"_id": 0})
    # find_one_and_update returns the document as it was before: claimed["payout_status"] is the
    # state we took it from, and where it goes back if the transfer fails.
    previous = claimed.get("payout_status") or PAYOUT_HELD
    stripe.api_key = STRIPE_API_KEY
    try:
        destination = claimed.get("seller_stripe_account")
        if not destination:
            seller = await db.users.find_one({"id": claimed["seller_id"]}, {"_id": 0, "stripe_account_id": 1})
            destination = seller and seller.get("stripe_account_id")
        if not destination:
            raise RuntimeError("Il venditore non ha un account Stripe")
        transfer = stripe.Transfer.create(
            amount=int(round(claimed["seller_net"] * 100)),
            currency="eur",
            destination=destination,
            source_transaction=await _charge_for(claimed),
            transfer_group=claimed["payment_tx_id"],
            metadata={"transaction_id": claimed["id"], "listing_id": claimed["listing_id"]},
            idempotency_key=f"release-{claimed['id']}",
        )
    except Exception as e:
        logger.error(f"Trasferimento al venditore fallito per {claimed['id']}: {e}")
        await db.transactions.update_one(
            {"id": claimed["id"], "payout_status": PAYOUT_RELEASING},
            {"$set": {"payout_status": previous, "payout_error": str(e)[:300],
                      "payout_error_at": datetime.now(timezone.utc).isoformat()}},
        )
        return await db.transactions.find_one({"id": claimed["id"]}, {"_id": 0})
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.transactions.update_one(
        {"id": claimed["id"]},
        {"$set": {"payout_status": PAYOUT_RELEASED, "transfer_id": transfer.id, "released_at": now_iso,
                  "released_by": by},
         "$unset": {"payout_error": "", "payout_error_at": "", "auto_release_at": ""}},
    )
    await balance.mark_credit(claimed["seller_id"])
    seller = await db.users.find_one({"id": claimed["seller_id"]}, {"_id": 0, "email": 1, "name": 1})
    if seller:
        core.send_email(seller["email"], f"Pagamento sbloccato: {claimed['listing_title']}",
                   f"<p>Ciao {esc(seller.get('name'))},</p><p>{claimed['seller_net']:.2f} € per "
                   f"\"{esc(claimed['listing_title'])}\" sono nel tuo saldo. Puoi trasferirli in banca "
                   f"dall'app, in Profilo, Incassi e pagamenti.</p>")
    await _post_system_message(claimed["id"], "Pagamento sbloccato: il venditore ha ricevuto il denaro. Grazie!")
    core.notify(claimed["seller_id"], "Pagamento sbloccato",
           f"{claimed['seller_net']:.2f} € per \"{claimed['listing_title']}\" sono nel tuo saldo.",
           {"type": "earnings"})
    return await db.transactions.find_one({"id": claimed["id"]}, {"_id": 0})


async def release_due_payouts():
    """Release every sale whose buyer did not confirm nor dispute within AUTO_RELEASE_DAYS."""
    now_iso = datetime.now(timezone.utc).isoformat()
    due = await db.transactions.find(
        {"payout_status": PAYOUT_HANDED_OVER, "auto_release_at": {"$lte": now_iso}}, {"_id": 0}
    ).to_list(200)
    for tx in due:
        await _release_payout(tx, by="auto")
    return len(due)


async def _payout_loop():
    while True:
        try:
            await remind_parcels_due()
            await release_due_payouts()
        except Exception as e:
            logger.error(f"Rilascio automatico pagamenti fallito: {e}")
        try:
            await balance.run_balance_jobs()
        except Exception as e:
            logger.error(f"Bonifici automatici falliti: {e}")
        await asyncio.sleep(600)


async def _post_system_message(transaction_id: str, text: str):
    await db.chats.update_one({"transaction_id": transaction_id}, {"$push": {"messages": {
        "id": str(uuid.uuid4()), "sender_id": "system", "sender_name": "Second Chance Market",
        "text": text, "created_at": datetime.now(timezone.utc).isoformat()}}})


async def _chat_id(transaction_id: str) -> Optional[str]:
    chat = await db.chats.find_one({"transaction_id": transaction_id}, {"_id": 0, "id": 1})
    return chat["id"] if chat else None


async def _get_party_transaction(transaction_id: str, user: dict) -> dict:
    tx = await db.transactions.find_one({"id": transaction_id}, {"_id": 0})
    if not tx or user["id"] not in (tx["buyer_id"], tx["seller_id"]):
        raise HTTPException(status_code=404, detail="Vendita non trovata")
    return tx


def _ships(tx: dict) -> bool:
    return tx.get("delivery") == "shipping"


def _public_transaction(tx: dict, user: dict) -> dict:
    role = "buyer" if user["id"] == tx["buyer_id"] else "seller"
    status = tx.get("payout_status")
    return {
        **{k: v for k, v in tx.items() if k not in ("payment_intent_id", "seller_stripe_account", "transfer_id",
                                                     "payout_error", "payout_previous_status", "session_id")},
        "role": role,
        "delivery": tx.get("delivery", "pickup"),
        # The address is only for sending the parcel: the seller stops seeing it once the sale is over.
        "shipping_address": tx.get("shipping_address") if role == "buyer" or status in PAYOUT_OPEN_STATES else None,
        "can_hand_over": role == "seller" and status == PAYOUT_HELD and not _ships(tx),
        "can_ship": role == "seller" and status == PAYOUT_HELD and _ships(tx),
        "can_confirm": role == "buyer" and status in (PAYOUT_HELD, PAYOUT_HANDED_OVER),
        "can_dispute": role == "buyer" and status in (PAYOUT_HELD, PAYOUT_HANDED_OVER),
        "auto_release_days": SHIPPING_RELEASE_DAYS if _ships(tx) else AUTO_RELEASE_DAYS,
    }


class DisputeCreate(BaseModel):
    reason: str
    description: str = ""


@api_router.get("/transactions/{transaction_id}")
async def get_transaction(transaction_id: str, user=Depends(get_current_user)):
    return _public_transaction(await _get_party_transaction(transaction_id, user), user)


@api_router.post("/transactions/{transaction_id}/handover")
async def hand_over(transaction_id: str, user=Depends(get_current_user)):
    """Seller: the item has been handed over. The buyer then has AUTO_RELEASE_DAYS to confirm or dispute."""
    tx = await _get_party_transaction(transaction_id, user)
    if user["id"] != tx["seller_id"]:
        raise HTTPException(status_code=403, detail="Solo il venditore può segnare la consegna")
    if _ships(tx):
        raise HTTPException(status_code=400, detail="Questo articolo va spedito: indica corriere e codice di tracciamento")
    release_at = datetime.now(timezone.utc) + timedelta(days=AUTO_RELEASE_DAYS)
    result = await db.transactions.update_one(
        {"id": transaction_id, "payout_status": PAYOUT_HELD},
        {"$set": {"payout_status": PAYOUT_HANDED_OVER, "handed_over_at": datetime.now(timezone.utc).isoformat(),
                  "auto_release_at": release_at.isoformat()}},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="Questa vendita non è in attesa di consegna")
    await _post_system_message(transaction_id,
        f"Il venditore ha segnato l'oggetto come consegnato. Acquirente: conferma il ritiro, oppure apri una "
        f"contestazione se c'è un problema. Senza risposta il pagamento si sblocca da solo tra {AUTO_RELEASE_DAYS} giorni.")
    core.notify(tx["buyer_id"], "Hai ritirato l'oggetto?",
           f"Conferma il ritiro di \"{tx['listing_title']}\" o segnala un problema entro {AUTO_RELEASE_DAYS} giorni.",
           {"type": "transaction", "transaction_id": transaction_id, "chat_id": await _chat_id(transaction_id)})
    buyer = await db.users.find_one({"id": tx["buyer_id"]}, {"_id": 0, "email": 1, "name": 1})
    if buyer:
        core.send_email(buyer["email"], f"Hai ritirato \"{tx['listing_title']}\"?",
                   f"<p>Ciao {esc(buyer.get('name'))},</p><p>Il venditore dice di averti consegnato "
                   f"\"{esc(tx['listing_title'])}\". Apri la chat nell'app per confermare il ritiro o segnalare un "
                   f"problema. Senza risposta il pagamento al venditore si sblocca tra {AUTO_RELEASE_DAYS} giorni.</p>")
    return _public_transaction(await db.transactions.find_one({"id": transaction_id}, {"_id": 0}), user)


class ShipmentCreate(BaseModel):
    carrier: str
    tracking_code: str


@api_router.post("/transactions/{transaction_id}/ship")
async def ship(transaction_id: str, data: ShipmentCreate, user=Depends(get_current_user)):
    """Seller: the parcel is on its way. The buyer then has SHIPPING_RELEASE_DAYS to confirm or dispute."""
    tx = await _get_party_transaction(transaction_id, user)
    if user["id"] != tx["seller_id"]:
        raise HTTPException(status_code=403, detail="Solo il venditore può segnare la spedizione")
    if not _ships(tx):
        raise HTTPException(status_code=400, detail="Questa vendita prevede il ritiro di persona")
    carrier, code = data.carrier.strip()[:40], re.sub(r"\s+", "", data.tracking_code)[:60]
    if not carrier or not re.fullmatch(r"[A-Za-z0-9\-/]{5,60}", code):
        raise HTTPException(status_code=400, detail="Indica il corriere e un codice di tracciamento valido")
    now = datetime.now(timezone.utc)
    release_at = now + timedelta(days=SHIPPING_RELEASE_DAYS)
    result = await db.transactions.update_one(
        {"id": transaction_id, "payout_status": PAYOUT_HELD},
        {"$set": {"payout_status": PAYOUT_HANDED_OVER, "handed_over_at": now.isoformat(),
                  "carrier": carrier, "tracking_code": code, "auto_release_at": release_at.isoformat()}},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="Questa vendita non è in attesa di spedizione")
    await _post_system_message(transaction_id,
        f"Pacco spedito con {carrier}, codice {code}. Acquirente: quando arriva controllalo e conferma, oppure segnala "
        f"un problema. Senza risposta il pagamento si sblocca da solo tra {SHIPPING_RELEASE_DAYS} giorni.")
    core.notify(tx["buyer_id"], "Il tuo pacco è partito",
           f"\"{tx['listing_title']}\" viaggia con {carrier}. Quando arriva, conferma nella chat.",
           {"type": "transaction", "transaction_id": transaction_id, "chat_id": await _chat_id(transaction_id)})
    buyer = await db.users.find_one({"id": tx["buyer_id"]}, {"_id": 0, "email": 1, "name": 1})
    if buyer:
        core.send_email(buyer["email"], f"Spedito: {tx['listing_title']}",
                   f"<p>Ciao {esc(buyer.get('name'))},</p><p>\"{esc(tx['listing_title'])}\" è partito con {esc(carrier)}, "
                   f"codice di tracciamento {esc(code)}.</p><p>Quando arriva, controllalo e conferma nella chat dell'app, "
                   f"oppure segnala un problema. Senza risposta il pagamento al venditore si sblocca tra "
                   f"{SHIPPING_RELEASE_DAYS} giorni.</p>")
    return _public_transaction(await db.transactions.find_one({"id": transaction_id}, {"_id": 0}), user)


async def remind_parcels_due():
    """Three days before the automatic release, ask the buyer whether the parcel has arrived."""
    now = datetime.now(timezone.utc)
    due = await db.transactions.find(
        {"payout_status": PAYOUT_HANDED_OVER, "delivery": "shipping", "release_reminder_at": {"$exists": False},
         "confirmed_at": {"$exists": False},
         "auto_release_at": {"$lte": (now + timedelta(days=3)).isoformat()}}, {"_id": 0}).to_list(200)
    for tx in due:
        claimed = await db.transactions.update_one(
            {"id": tx["id"], "release_reminder_at": {"$exists": False}},
            {"$set": {"release_reminder_at": now.isoformat()}})
        if claimed.modified_count != 1:
            continue
        core.notify(tx["buyer_id"], "È arrivato il pacco?",
               f"Conferma \"{tx['listing_title']}\" o segnala un problema: tra 3 giorni il pagamento va al venditore.",
               {"type": "transaction", "transaction_id": tx["id"], "chat_id": await _chat_id(tx["id"])})
        buyer = await db.users.find_one({"id": tx["buyer_id"]}, {"_id": 0, "email": 1, "name": 1})
        if buyer:
            core.send_email(buyer["email"], f"È arrivato \"{tx['listing_title']}\"?",
                       f"<p>Ciao {esc(buyer.get('name'))},</p><p>Se il pacco non è arrivato o c'è un problema, segnalalo "
                       f"nella chat dell'app: tra 3 giorni il pagamento passa al venditore in automatico.</p>")
    return len(due)


@api_router.post("/transactions/{transaction_id}/confirm")
async def confirm_pickup(transaction_id: str, user=Depends(get_current_user)):
    """Buyer: item received and as described. The money goes to the seller now."""
    tx = await _get_party_transaction(transaction_id, user)
    if user["id"] != tx["buyer_id"]:
        raise HTTPException(status_code=403, detail="Solo l'acquirente può confermare il ritiro")
    if tx.get("payout_status") not in (PAYOUT_HELD, PAYOUT_HANDED_OVER):
        raise HTTPException(status_code=400, detail="Questa vendita non è in attesa di conferma")
    await db.transactions.update_one({"id": transaction_id}, {"$set": {"confirmed_at": datetime.now(timezone.utc).isoformat()}})
    updated = await _release_payout(tx, allowed=(PAYOUT_HELD, PAYOUT_HANDED_OVER), by="buyer")
    if updated.get("payout_status") != PAYOUT_RELEASED:
        # Transfer failed (Stripe down, seller account restricted): retried by the automatic release.
        await db.transactions.update_one(
            {"id": transaction_id, "payout_status": {"$in": [PAYOUT_HELD, PAYOUT_HANDED_OVER]}},
            {"$set": {"payout_status": PAYOUT_HANDED_OVER, "auto_release_at": datetime.now(timezone.utc).isoformat()}},
        )
        updated = await db.transactions.find_one({"id": transaction_id}, {"_id": 0})
    return _public_transaction(updated, user)


@api_router.post("/transactions/{transaction_id}/dispute")
async def open_dispute(transaction_id: str, data: DisputeCreate, user=Depends(get_current_user)):
    """Buyer: something is wrong. The payment is frozen until an admin decides."""
    tx = await _get_party_transaction(transaction_id, user)
    if user["id"] != tx["buyer_id"]:
        raise HTTPException(status_code=403, detail="Solo l'acquirente può aprire una contestazione")
    reason = data.reason.strip()[:200]
    if not reason:
        raise HTTPException(status_code=400, detail="Indica il motivo della contestazione")
    result = await db.transactions.update_one(
        {"id": transaction_id, "payout_status": {"$in": [PAYOUT_HELD, PAYOUT_HANDED_OVER]}},
        {"$set": {"payout_status": PAYOUT_DISPUTED, "dispute": {
            "reason": reason, "description": data.description.strip()[:2000], "opened_by": user["id"],
            "opened_at": datetime.now(timezone.utc).isoformat(), "status": "open"}},
         "$unset": {"auto_release_at": ""}},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="Non puoi più contestare questa vendita: il pagamento è già stato sbloccato")
    await _post_system_message(transaction_id,
        "L'acquirente ha aperto una contestazione. Il pagamento resta bloccato: lo staff di Second Chance Market "
        "vi contatterà per risolvere.")
    core.send_email(SUPPORT_EMAIL, f"Contestazione aperta: {tx['listing_title']}",
               f"<p>Vendita {esc(transaction_id)} — {esc(tx['listing_title'])} ({tx['price']:.2f} €)</p>"
               f"<p>Acquirente: {esc(tx['buyer_name'])} — Venditore: {esc(tx['seller_name'])}</p>"
               f"<p>Motivo: {esc(reason)}</p><p>{esc(data.description)}</p>")
    core.notify(tx["seller_id"], "Contestazione aperta",
           f"L'acquirente ha segnalato un problema con \"{tx['listing_title']}\". Il pagamento è sospeso.",
           {"type": "transaction", "transaction_id": transaction_id, "chat_id": await _chat_id(transaction_id)})
    seller = await db.users.find_one({"id": tx["seller_id"]}, {"_id": 0, "email": 1, "name": 1})
    if seller:
        core.send_email(seller["email"], f"Contestazione su \"{tx['listing_title']}\"",
                   f"<p>Ciao {esc(seller.get('name'))},</p><p>L'acquirente ha segnalato un problema con "
                   f"\"{esc(tx['listing_title'])}\". Il pagamento resta in sospeso finché lo staff non verifica: "
                   f"ti contatteremo a breve.</p>")
    return _public_transaction(await db.transactions.find_one({"id": transaction_id}, {"_id": 0}), user)


# --- Stripe Connect (seller payouts) ---
def stripe_is_live() -> bool:
    return (STRIPE_API_KEY or "").startswith(("sk_live_", "rk_live_"))


async def archive_test_connect_accounts() -> int:
    """Test-mode seller accounts do not exist in live mode: once the live key is in use, set them
    aside so those sellers are asked to configure payments again. No-op with a test key."""
    if not stripe_is_live():
        return 0
    result = await db.users.update_many(
        {"stripe_account_id": {"$exists": True}, "stripe_account_live": {"$ne": True}},
        {"$rename": {"stripe_account_id": "stripe_test_account_id"},
         "$set": {"stripe_charges_enabled": False, "stripe_payouts_enabled": False,
                  "stripe_details_submitted": False}})
    return result.modified_count


async def _refresh_connect_status(user_id: str, account_id: str) -> dict:
    stripe.api_key = STRIPE_API_KEY
    account = stripe.Account.retrieve(account_id)
    status = {
        "stripe_charges_enabled": bool(account.charges_enabled),
        "stripe_payouts_enabled": bool(account.payouts_enabled),
        "stripe_details_submitted": bool(account.details_submitted),
    }
    await db.users.update_one({"id": user_id}, {"$set": status})
    return status


def _connect_status_response(user: dict, status: Optional[dict] = None) -> dict:
    status = status or {}
    has_account = bool(user.get("stripe_account_id"))
    charges = status.get("stripe_charges_enabled", user.get("stripe_charges_enabled", False))
    return {
        "has_account": has_account,
        "charges_enabled": charges,
        "payouts_enabled": status.get("stripe_payouts_enabled", user.get("stripe_payouts_enabled", False)),
        "details_submitted": status.get("stripe_details_submitted", user.get("stripe_details_submitted", False)),
        "ready": has_account and charges,
        "commission_rate": 0,  # nothing is kept from the seller (read by older app versions)
    }


@api_router.post("/stripe/connect/onboard")
async def stripe_connect_onboard(user=Depends(get_current_user)):
    """Create (once) the seller's Stripe Express account and return the onboarding link."""
    stripe.api_key = STRIPE_API_KEY
    account_id = user.get("stripe_account_id")
    try:
        if not account_id:
            account = stripe.Account.create(
                type="express",
                country="IT",
                email=user["email"],
                capabilities={"card_payments": {"requested": True}, "transfers": {"requested": True}},
                business_type="individual",
                business_profile={"product_description": "Vendita di oggetti usati su Second Chance Market"},
                settings={"payouts": {"schedule": {"interval": "manual"}}},  # see balance.py
                metadata={"user_id": user["id"]},
            )
            account_id = account.id
            await db.users.update_one({"id": user["id"]}, {"$set": {
                "stripe_account_id": account_id, "stripe_account_live": stripe_is_live(),
                "payout_schedule_account": account_id}})
        link = stripe.AccountLink.create(
            account=account_id,
            refresh_url=f"{PUBLIC_BASE_URL}/connect-refresh",
            return_url=f"{PUBLIC_BASE_URL}/connect-return",
            type="account_onboarding",
        )
    except Exception as e:
        logger.error(f"Stripe Connect onboarding failed: {e}")
        raise HTTPException(status_code=502, detail="Impossibile avviare la configurazione dei pagamenti, riprova")
    return {"url": link.url, "account_id": account_id}


@api_router.get("/stripe/connect/status")
async def stripe_connect_status(user=Depends(get_current_user)):
    if not user.get("stripe_account_id"):
        return _connect_status_response(user)
    try:
        status = await _refresh_connect_status(user["id"], user["stripe_account_id"])
    except Exception as e:
        logger.error(f"Stripe Connect status failed: {e}")
        status = None
    return _connect_status_response(user, status)


@api_router.post("/stripe/connect/dashboard")
async def stripe_connect_dashboard(user=Depends(get_current_user)):
    """One-time link to the seller's Stripe Express dashboard (payouts, IBAN)."""
    if not user.get("stripe_account_id"):
        raise HTTPException(status_code=400, detail="Configura prima i pagamenti")
    stripe.api_key = STRIPE_API_KEY
    try:
        link = stripe.Account.create_login_link(user["stripe_account_id"])
    except Exception as e:
        logger.error(f"Stripe login link failed: {e}")
        raise HTTPException(status_code=502, detail="Impossibile aprire la dashboard pagamenti")
    return {"url": link.url}


@api_router.get("/users/me/earnings")
async def my_earnings(user=Depends(get_current_user)):
    """What the seller earned: price, amount kept from the seller and net amount for each sale."""
    sales = await db.transactions.find({"seller_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    items = []
    for t in sales:
        gross = t.get("price", 0) + t.get("shipping_price", 0)
        net = t.get("seller_net", round(gross - t.get("commission", 0), 2))
        commission = round(gross - net, 2)  # kept from the seller: only on older sales
        items.append({
            "transaction_id": t["id"], "listing_title": t.get("listing_title", ""),
            "price": t.get("price", 0), "shipping_price": t.get("shipping_price", 0), "commission": commission, "seller_net": net,
            "payout_mode": t.get("payout_mode", "manual"), "payout_status": t.get("payout_status", "to_pay"),
            "auto_release_at": t.get("auto_release_at"),
            "created_at": t.get("created_at", ""),
        })
    counted = [i for i in items if i["payout_status"] != PAYOUT_REFUNDED]
    return {
        "commission_rate": 0,  # nothing is kept from the seller (read by older app versions)
        "auto_release_days": AUTO_RELEASE_DAYS,
        "total_sales": round(sum(i["price"] for i in counted), 2),
        "total_commission": round(sum(i["commission"] for i in counted), 2),
        "total_net": round(sum(i["seller_net"] for i in counted), 2),
        "pending": round(sum(i["seller_net"] for i in items if i["payout_status"] in PAYOUT_OPEN_STATES), 2),
        "to_pay": round(sum(i["seller_net"] for i in items if i["payout_status"] == "to_pay"), 2),
        "sales": items,
    }


@api_router.get("/admin/payouts")
async def admin_payouts(user=Depends(get_current_user)):
    """Sales paid before the seller set up Stripe: SCM must pay these sellers by hand."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    return await db.transactions.find({"payout_status": "to_pay"}, {"_id": 0}).sort("created_at", 1).to_list(500)


@api_router.put("/admin/payouts/{transaction_id}/paid")
async def admin_mark_payout_paid(transaction_id: str, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    result = await db.transactions.update_one(
        {"id": transaction_id, "payout_status": "to_pay"},
        {"$set": {"payout_status": "paid_manually", "payout_paid_at": datetime.now(timezone.utc).isoformat(),
                  "payout_paid_by": user["id"]}},
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Pagamento non trovato o già segnato")
    return {"message": "Pagamento al venditore segnato come eseguito"}


# --- Transaction Routes ---
@api_router.get("/transactions")
async def get_transactions(user=Depends(get_current_user)):
    txs = await db.transactions.find(
        {"$or": [{"buyer_id": user["id"]}, {"seller_id": user["id"]}]},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return [_public_transaction(t, user) for t in txs]
