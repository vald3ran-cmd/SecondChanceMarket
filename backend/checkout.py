"""Stripe Checkout for purchases, purchase completion and the Stripe webhook."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403
from moderation import ensure_not_blocked
from listings import _cover, delivery_options, payouts_ready, release_expired_reservations
from chat import _get_or_create_listing_chat, _chat_message, _push_message
from escrow import _payment_intent_for
from valuations import _activate_valuation


# --- Stripe Payment Routes ---
def _parse_dt(value: str) -> datetime:
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def _release_reservation(listing_id: str, session_id: str):
    await db.listings.update_one(
        {"id": listing_id, "status": "reserved", "reserved_session_id": session_id},
        {"$set": {"status": "active"}, "$unset": {"reserved_by": "", "reserved_until": "", "reserved_session_id": ""}},
    )


async def _expire_payment(payment_tx: dict):
    await db.payment_transactions.update_one(
        {"id": payment_tx["id"], "payment_status": {"$ne": "paid"}},
        {"$set": {"payment_status": "expired", "status": "expired"}},
    )
    await _release_reservation(payment_tx["listing_id"], payment_tx["session_id"])


@api_router.post("/checkout/create")
async def create_checkout(data: PurchaseRequest, request: Request, user=Depends(get_confirmed_user)):
    # origin_url from the client is ignored: return pages are served by this API.
    await release_expired_reservations()
    stripe.api_key = STRIPE_API_KEY
    now = datetime.now(timezone.utc)
    if data.delivery not in ("pickup", "shipping"):
        raise HTTPException(status_code=400, detail="Modo di consegna non valido")

    # The same buyer coming back to an open checkout gets the same Stripe page.
    existing = await db.payment_transactions.find_one({
        "listing_id": data.listing_id, "buyer_id": user["id"],
        "payment_status": {"$in": ["paid", "initiated"]}
    }, {"_id": 0})
    if existing and existing["payment_status"] == "paid":
        raise HTTPException(status_code=400, detail="Hai già acquistato questo articolo")
    if existing:
        try:
            old_session = stripe.checkout.Session.retrieve(existing["session_id"])
        except Exception as e:
            logger.error(f"Stripe retrieve failed: {e}")
            old_session = None
        if old_session is not None and old_session.payment_status == "paid":
            await _mark_paid_and_complete(existing, old_session)
            raise HTTPException(status_code=400, detail="Hai già acquistato questo articolo")
        same_terms = (existing.get("offer_id") == data.offer_id
                      and existing.get("delivery", "pickup") == data.delivery)
        if old_session is not None and old_session.status == "open" and old_session.url and same_terms:
            return {"checkout_url": old_session.url, "session_id": existing["session_id"], "tx_id": existing["id"]}
        if old_session is not None and old_session.status == "open" and not same_terms:
            # Buyer switches price (accepted offer) or delivery: close the old payment page first.
            try:
                stripe.checkout.Session.expire(existing["session_id"])
            except Exception as e:
                logger.error(f"Stripe expire failed: {e}")
                raise HTTPException(status_code=409, detail="Hai già un pagamento aperto per questo articolo: "
                                                            "riprova tra qualche minuto")
        if old_session is not None:
            await _expire_payment(existing)
        else:
            raise HTTPException(status_code=503, detail="Pagamento temporaneamente non disponibile, riprova")

    listing = await db.listings.find_one({"id": data.listing_id}, {"_id": 0})
    if listing and listing.get("status") == "reserved":
        raise HTTPException(status_code=409, detail="Qualcuno sta già acquistando questo articolo. Riprova tra poco.")
    if not listing or listing.get("status") != "active":
        raise HTTPException(status_code=404, detail="Annuncio non disponibile")
    if listing["seller_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="Non puoi acquistare il tuo annuncio")
    await ensure_not_blocked(user, listing["seller_id"])
    seller = await db.users.find_one({"id": listing["seller_id"]}, {"_id": 0, "stripe_account_id": 1,
                                                                     "stripe_charges_enabled": 1})
    if not payouts_ready(seller):
        raise HTTPException(status_code=409, detail="Il venditore non ha ancora attivato gli incassi: "
                                                    "non è possibile acquistare questo articolo per ora.")
    options = delivery_options(listing)
    if not options[data.delivery]:
        raise HTTPException(status_code=400, detail=(
            "Questo articolo si riceve solo con spedizione: aggiorna l'app per acquistarlo" if data.delivery == "pickup"
            else "Il venditore non spedisce questo articolo: puoi solo ritirarlo di persona"))
    price = listing["price"]
    if data.offer_id:
        offer = await db.offers.find_one({"id": data.offer_id, "listing_id": data.listing_id,
                                          "buyer_id": user["id"], "status": "accepted"}, {"_id": 0})
        if not offer or offer.get("expires_at", "") < now.isoformat():
            raise HTTPException(status_code=400, detail="L'offerta non è valida o è scaduta")
        price = offer["amount"]

    # Reserve the listing atomically: only one buyer at a time can pay for it.
    reserved_until = now + timedelta(minutes=CHECKOUT_RESERVATION_MINUTES)
    tx_id = str(uuid.uuid4())
    reserved = await db.listings.update_one(
        {"id": data.listing_id, "status": "active"},
        {"$set": {"status": "reserved", "reserved_by": user["id"],
                  "reserved_until": reserved_until.isoformat(), "reserved_session_id": f"pending:{tx_id}"}},
    )
    if reserved.modified_count != 1:
        raise HTTPException(status_code=409, detail="Qualcuno sta già acquistando questo articolo. Riprova tra poco.")

    # The buyer pays price + protection fee; the seller receives the whole price. SCM keeps the fee
    # and pays Stripe out of it. Sales store their own amounts, so older ones keep the old terms.
    price_cents = int(round(price * 100))
    # App versions that do not show the fee never charge it: nobody pays more than what they saw.
    fee_cents = buyer_fee_cents(price_cents) if data.buyer_fee_shown else 0
    ships = data.delivery == "shipping"
    shipping_cents = int(round(options["shipping_price"] * 100)) if ships else 0
    commission = fee_cents / 100
    total = (price_cents + shipping_cents + fee_cents) / 100
    seller_net = (price_cents + shipping_cents) / 100  # the seller pays the courier

    # Escrow (separate charges and transfers): the payment lands on the SCM account and is
    # transferred to the seller only after the handover (see _release_payout).
    connect_account = seller["stripe_account_id"]
    payment_intent_data = {"metadata": {"tx_id": tx_id, "listing_id": data.listing_id},
                           "transfer_group": tx_id}

    success_url = f"{PUBLIC_BASE_URL}/payment-success?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{PUBLIC_BASE_URL}/payment-cancel"

    metadata = {
        "tx_id": tx_id,
        "listing_id": data.listing_id,
        "buyer_id": user["id"],
        "seller_id": listing["seller_id"],
        "commission": str(commission),
        "payout_mode": "escrow",
    }

    try:
        session = stripe.checkout.Session.create(
            payment_method_types=['card'],
            line_items=[{
                'price_data': {
                    'currency': 'eur',
                    'product_data': {
                        'name': listing["title"],
                        'description': 'Acquisto su Second Chance Market',
                    },
                    'unit_amount': price_cents,  # Stripe uses cents
                },
                'quantity': 1,
            }] + ([{
                'price_data': {
                    'currency': 'eur',
                    'product_data': {
                        'name': 'Protezione acquisti',
                        'description': 'Pagamento custodito fino al ritiro e rimborso se qualcosa non va',
                    },
                    'unit_amount': fee_cents,
                },
                'quantity': 1,
            }] if fee_cents else []) + ([{
                'price_data': {
                    'currency': 'eur',
                    'product_data': {'name': 'Spedizione'},
                    'unit_amount': shipping_cents,
                },
                'quantity': 1,
            }] if shipping_cents else []),
            mode='payment',
            **({'shipping_address_collection': {'allowed_countries': ['IT']},
                'phone_number_collection': {'enabled': True}} if ships else {}),
            customer_email=user["email"],
            payment_intent_data=payment_intent_data,
            success_url=success_url,
            cancel_url=cancel_url,
            metadata=metadata,
            expires_at=int((now + timedelta(minutes=CHECKOUT_RESERVATION_MINUTES)).timestamp()),
        )
    except Exception as e:
        logger.error(f"Stripe checkout creation failed: {e}")
        await db.listings.update_one(
            {"id": data.listing_id, "status": "reserved", "reserved_session_id": f"pending:{tx_id}"},
            {"$set": {"status": "active"}, "$unset": {"reserved_by": "", "reserved_until": "", "reserved_session_id": ""}},
        )
        raise HTTPException(status_code=500, detail="Errore nella creazione del pagamento")

    await db.listings.update_one(
        {"id": data.listing_id, "reserved_session_id": f"pending:{tx_id}"},
        {"$set": {"reserved_session_id": session.id}},
    )

    payment_tx = {
        "id": tx_id,
        "session_id": session.id,
        "listing_id": data.listing_id,
        "listing_title": listing["title"],
        "listing_image": _cover(listing),
        "buyer_id": user["id"],
        "buyer_name": user["name"],
        "seller_id": listing["seller_id"],
        "seller_name": listing.get("seller_name", ""),
        "price": price,
        "list_price": listing["price"],
        "offer_id": data.offer_id,
        "commission": commission,
        "delivery": data.delivery,
        "shipping_price": shipping_cents / 100,
        "total": total,
        "seller_net": seller_net,
        "payout_mode": "escrow",
        "seller_stripe_account": connect_account,
        "currency": "eur",
        "payment_status": "initiated",
        "status": "pending",
        "created_at": now.isoformat()
    }
    await db.payment_transactions.insert_one(payment_tx)

    return {"checkout_url": session.url, "session_id": session.id, "tx_id": tx_id}


def _field(obj, name: str):
    """A field of a Stripe object, whether it behaves like a dict (webhooks) or like an object."""
    return obj.get(name) if hasattr(obj, "get") else getattr(obj, name, None)


def _shipping_address(session) -> Optional[dict]:
    """Address typed on the Stripe page. Newer API versions keep it in collected_information."""
    details = (_field(_field(session, "collected_information") or {}, "shipping_details")
               or _field(session, "shipping_details"))
    address = _field(details or {}, "address")
    if not address:
        return None
    customer = _field(session, "customer_details") or {}
    result = {"name": _field(details, "name") or _field(customer, "name") or "",
              "phone": _field(customer, "phone") or ""}
    for key in ("line1", "line2", "postal_code", "city", "state", "country"):
        result[key] = _field(address, key) or ""
    return result


def _address_for(payment_tx: dict, session) -> Optional[dict]:
    address = _shipping_address(session)
    if address is None:
        try:
            stripe.api_key = STRIPE_API_KEY
            address = _shipping_address(stripe.checkout.Session.retrieve(payment_tx["session_id"]))
        except Exception as e:
            logger.error(f"Lettura indirizzo fallita per {payment_tx['id']}: {e}")
    if address is None:
        logger.error(f"Indirizzo di spedizione mancante per il pagamento {payment_tx['id']}")
    return address


async def _mark_paid_and_complete(payment_tx: dict, session):
    """Mark a payment as paid exactly once, then complete the purchase."""
    payment_intent_id = _field(session, "payment_intent")
    update = {"payment_status": "paid", "status": "completed", "paid_at": datetime.now(timezone.utc).isoformat()}
    if isinstance(payment_intent_id, str) and payment_intent_id:
        update["payment_intent_id"] = payment_intent_id
    if payment_tx.get("delivery") == "shipping":
        update["shipping_address"] = _address_for(payment_tx, session)
    result = await db.payment_transactions.update_one(
        {"id": payment_tx["id"], "payment_status": {"$ne": "paid"}},
        {"$set": update}
    )
    if result.modified_count == 1:
        payment_tx = {**payment_tx, **update}
        await _complete_purchase(payment_tx)


@api_router.get("/checkout/status/{session_id}")
async def check_payment_status(session_id: str, request: Request, user=Depends(get_current_user)):
    payment_tx = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
    if not payment_tx or user["id"] not in (payment_tx["buyer_id"], payment_tx["seller_id"]):
        raise HTTPException(status_code=404, detail="Transazione non trovata")

    if payment_tx["payment_status"] == "paid":
        return {"status": "complete", "payment_status": "paid", "tx_id": payment_tx["id"]}

    stripe.api_key = STRIPE_API_KEY

    try:
        checkout_session = stripe.checkout.Session.retrieve(session_id)
    except Exception as e:
        logger.error(f"Stripe status check failed: {e}")
        return {"status": payment_tx.get("status", "pending"), "payment_status": payment_tx["payment_status"], "tx_id": payment_tx["id"]}

    if checkout_session.payment_status == "paid":
        await _mark_paid_and_complete(payment_tx, checkout_session)
        return {"status": "complete", "payment_status": "paid", "tx_id": payment_tx["id"]}

    if checkout_session.status == "expired":
        await _expire_payment(payment_tx)
        return {"status": "expired", "payment_status": "expired", "tx_id": payment_tx["id"]}

    return {"status": "pending", "payment_status": checkout_session.payment_status, "tx_id": payment_tx["id"]}

def _initial_payout_status(payout_mode: str) -> str:
    if payout_mode == "escrow":
        return PAYOUT_HELD
    if payout_mode == "stripe_connect":  # checkouts opened before escrow: already sent to the seller
        return "transferred"
    return "to_pay"


async def _refund_late_payment(payment_tx: dict):
    """The listing was sold to someone else while this payment was still open: give the money back."""
    stripe.api_key = STRIPE_API_KEY
    status = "refund_failed"
    try:
        pi = payment_tx.get("payment_intent_id") or await _payment_intent_for(payment_tx)
        stripe.Refund.create(payment_intent=pi, metadata={"tx_id": payment_tx["id"], "reason": "listing_already_sold"},
                             idempotency_key=f"late-refund-{payment_tx['id']}")
        status = "refunded"
    except Exception as e:
        logger.error(f"Rimborso automatico fallito per {payment_tx['id']}: {e}")
    await db.payment_transactions.update_one(
        {"id": payment_tx["id"]},
        {"$set": {"status": "conflict", "refund_status": status, "conflict_at": datetime.now(timezone.utc).isoformat()}},
    )
    buyer = await db.users.find_one({"id": payment_tx["buyer_id"]}, {"_id": 0, "email": 1, "name": 1})
    if buyer:
        core.send_email(buyer["email"], "Acquisto non completato: rimborso in corso",
                   f"<p>Ciao {esc(buyer.get('name'))},</p><p>\"{esc(payment_tx['listing_title'])}\" è stato venduto "
                   f"a un altro utente mentre completavi il pagamento. Ti rimborsiamo l'intero importo sulla carta "
                   f"usata: di solito arriva in 5-10 giorni lavorativi.</p>")
    if status == "refund_failed":
        core.send_email(SUPPORT_EMAIL, "Rimborso automatico fallito",
                   f"<p>Pagamento {esc(payment_tx['id'])} per \"{esc(payment_tx['listing_title'])}\" da rimborsare "
                   f"a mano: l'annuncio era già venduto.</p>")


async def _complete_purchase(payment_tx: dict):
    """Complete the purchase after successful payment: mark listing as sold, create transaction, create chat."""
    existing_tx = await db.transactions.find_one({"payment_tx_id": payment_tx["id"]})
    if existing_tx:
        return

    # Mark sold only if the listing is still reserved for this payment, or back on sale after the
    # reservation expired. If someone else reserved or bought it meanwhile, refund this payment.
    now_iso = datetime.now(timezone.utc).isoformat()
    sold = await db.listings.update_one(
        {"id": payment_tx["listing_id"], "$or": [
            {"status": "reserved", "reserved_session_id": payment_tx["session_id"]},
            {"status": "active"},
        ]},
        {"$set": {"status": "sold", "sold_at": now_iso, "sold_to": payment_tx["buyer_id"]},
         "$unset": {"reserved_by": "", "reserved_until": "", "reserved_session_id": ""}},
    )
    if sold.modified_count != 1:
        listing = await db.listings.find_one({"id": payment_tx["listing_id"]}, {"_id": 0, "sold_to": 1})
        if not (listing and listing.get("sold_to") == payment_tx["buyer_id"]):
            await _refund_late_payment(payment_tx)
            return

    payout_mode = payment_tx.get("payout_mode", "manual")
    tx_id = str(uuid.uuid4())
    transaction = {
        "id": tx_id,
        "payment_tx_id": payment_tx["id"],
        "session_id": payment_tx["session_id"],
        "payment_intent_id": payment_tx.get("payment_intent_id"),
        "listing_id": payment_tx["listing_id"],
        "listing_title": payment_tx["listing_title"],
        "listing_image": payment_tx.get("listing_image", ""),
        "buyer_id": payment_tx["buyer_id"],
        "buyer_name": payment_tx["buyer_name"],
        "seller_id": payment_tx["seller_id"],
        "seller_name": payment_tx.get("seller_name", ""),
        "seller_stripe_account": payment_tx.get("seller_stripe_account"),
        "price": payment_tx["price"],
        "list_price": payment_tx.get("list_price", payment_tx["price"]),
        "offer_id": payment_tx.get("offer_id"),
        "commission": payment_tx["commission"],
        "delivery": payment_tx.get("delivery", "pickup"),
        "shipping_price": payment_tx.get("shipping_price", 0),
        "shipping_address": payment_tx.get("shipping_address"),
        "total": payment_tx["total"],
        "seller_net": payment_tx.get("seller_net", round(payment_tx["price"] - payment_tx["commission"], 2)),
        "payout_mode": payout_mode,
        "payout_status": _initial_payout_status(payout_mode),
        "status": "completed",
        "created_at": now_iso
    }
    try:
        await db.transactions.insert_one(transaction)
    except DuplicateKeyError:
        return  # Another request completed this purchase at the same time

    if payment_tx.get("offer_id"):
        await db.offers.update_one({"id": payment_tx["offer_id"]}, {"$set": {"status": "used"}})
    # Other buyers' open offers on this listing are closed: it's sold.
    await db.offers.update_many({"listing_id": payment_tx["listing_id"], "status": {"$in": ["pending", "accepted"]}},
                                {"$set": {"status": "closed"}})

    ships = payment_tx.get("delivery") == "shipping"
    system_text = (f"Acquisto completato! Il venditore spedisce \"{payment_tx['listing_title']}\" all'indirizzo indicato "
                   f"nel pagamento. Il denaro resta custodito da Second Chance Market finché il pacco non arriva." if ships else
                   f"Acquisto completato! Organizzatevi per il ritiro di \"{payment_tx['listing_title']}\". "
                   f"Il pagamento resta custodito da Second Chance Market: il venditore lo riceve dopo la consegna.")
    chat = await _attach_sale_chat(payment_tx, tx_id, system_text)
    core.notify(payment_tx["seller_id"], "Hai venduto!",
           f"\"{payment_tx['listing_title']}\" è stato pagato. " + ("Trovi l'indirizzo per la spedizione in chat." if ships else "Organizza la consegna in chat."),
           {"type": "chat", "chat_id": chat["id"]})


async def _attach_sale_chat(payment_tx: dict, tx_id: str, system_text: str):
    """Reuse the chat the buyer opened before buying, or open one, and link it to the sale."""
    listing = {"id": payment_tx["listing_id"], "title": payment_tx["listing_title"],
               "images": [payment_tx.get("listing_image", "")], "seller_id": payment_tx["seller_id"],
               "seller_name": payment_tx.get("seller_name", "")}
    buyer = {"id": payment_tx["buyer_id"], "name": payment_tx["buyer_name"]}
    chat = await _get_or_create_listing_chat(listing, buyer)
    await db.chats.update_one({"id": chat["id"]}, {"$set": {"transaction_id": tx_id}})
    await _push_message(chat["id"], _chat_message("system", "Second Chance Market", system_text))
    return chat


@api_router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    body = await request.body()
    signature = request.headers.get("Stripe-Signature", "")

    if not core.STRIPE_WEBHOOK_SECRET:
        # Without the secret anyone could fake a "paid" event: refuse everything.
        # Purchases are still confirmed by the app through /checkout/status.
        logger.error("Webhook Stripe rifiutato: core.STRIPE_WEBHOOK_SECRET non impostato")
        raise HTTPException(status_code=503, detail="Webhook non configurato")

    event = None
    for secret in (core.STRIPE_WEBHOOK_SECRET, core.STRIPE_CONNECT_WEBHOOK_SECRET):
        if not secret:
            continue
        try:
            event = stripe.Webhook.construct_event(body, signature, secret)
            break
        except Exception as e:
            last_error = e
    if event is None:
        logger.warning(f"Webhook Stripe con firma non valida: {last_error}")
        raise HTTPException(status_code=400, detail="Firma non valida")

    event_type = event["type"]
    session = event["data"]["object"]
    if event_type == "account.updated":
        acct = session
        await db.users.update_one({"stripe_account_id": acct["id"]}, {"$set": {
            "stripe_charges_enabled": bool(acct.get("charges_enabled")),
            "stripe_payouts_enabled": bool(acct.get("payouts_enabled")),
            "stripe_details_submitted": bool(acct.get("details_submitted")),
        }})
        return {"status": "ok"}
    if event_type == "charge.dispute.created":
        # Card chargeback: freeze the payout and tell the staff (Stripe debits SCM, not the seller).
        dispute = session
        pi = dispute.get("payment_intent")
        tx = await db.transactions.find_one({"payment_intent_id": pi}, {"_id": 0}) if pi else None
        if tx:
            await db.transactions.update_one(
                {"id": tx["id"], "payout_status": {"$in": [PAYOUT_HELD, PAYOUT_HANDED_OVER]}},
                {"$set": {"payout_status": PAYOUT_DISPUTED, "dispute": {
                    "reason": "Contestazione bancaria (chargeback)", "description": dispute.get("reason", ""),
                    "opened_by": "card_issuer", "opened_at": datetime.now(timezone.utc).isoformat(),
                    "status": "open", "stripe_dispute_id": dispute.get("id")}},
                 "$unset": {"auto_release_at": ""}},
            )
        core.send_email(SUPPORT_EMAIL, "Chargeback ricevuto su Stripe",
                   f"<p>Dispute {esc(dispute.get('id'))} — importo {(dispute.get('amount') or 0) / 100:.2f} € — "
                   f"vendita {esc(tx['id'] if tx else 'non trovata')}. Rispondi dalla dashboard Stripe.</p>")
        return {"status": "ok"}
    if event_type not in ("checkout.session.completed", "checkout.session.async_payment_succeeded",
                          "checkout.session.expired"):
        return {"status": "ignored"}

    session_id = session["id"]
    metadata = session.get("metadata") or {}

    # Listing purchase
    payment_tx = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
    if payment_tx:
        if event_type == "checkout.session.expired":
            await _expire_payment(payment_tx)
        elif session.get("payment_status") == "paid":
            await _mark_paid_and_complete(payment_tx, session)
        return {"status": "ok"}

    # Valuation service
    valuation_id = metadata.get("valuation_id")
    if valuation_id and event_type != "checkout.session.expired" and session.get("payment_status") == "paid":
        await _activate_valuation(valuation_id, session_id)
    return {"status": "ok"}
