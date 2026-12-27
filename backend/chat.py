"""Chats between buyer and seller (also before buying) and price offers."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403
from moderation import check_text, ensure_not_blocked, has_blocked
from listings import _cover, delivery_options
from escrow import _public_transaction


# --- Chat Routes ---
MAX_MESSAGE_LEN = 2000


def _chat_message(sender_id: str, sender_name: str, text: str, **extra) -> dict:
    return {"id": str(uuid.uuid4()), "sender_id": sender_id, "sender_name": sender_name, "text": text,
            "created_at": datetime.now(timezone.utc).isoformat(), **extra}


async def _push_message(chat_id: str, message: dict):
    await db.chats.update_one({"id": chat_id}, {"$push": {"messages": message},
                                                "$set": {"last_message_at": message["created_at"]}})


def _unread(chat: dict, user_id: str) -> bool:
    last = (chat.get("messages") or [None])[-1]
    if not last or last.get("sender_id") == user_id:
        return False
    return last.get("created_at", "") > (chat.get("read_at") or {}).get(user_id, "")


async def _get_or_create_listing_chat(listing: dict, buyer: dict) -> dict:
    """One chat per listing and buyer, opened before (or without) buying."""
    chat = await db.chats.find_one({"listing_id": listing["id"], "buyer_id": buyer["id"]}, {"_id": 0})
    if chat:
        return chat
    now_iso = datetime.now(timezone.utc).isoformat()
    chat = {
        "id": str(uuid.uuid4()),
        "transaction_id": None,
        "listing_id": listing["id"],
        "listing_title": listing["title"],
        "listing_image": _cover(listing),
        "buyer_id": buyer["id"],
        "buyer_name": buyer["name"],
        "seller_id": listing["seller_id"],
        "seller_name": listing.get("seller_name", ""),
        "messages": [],
        "created_at": now_iso,
        "last_message_at": now_iso,
    }
    try:
        await db.chats.insert_one(chat)
    except DuplicateKeyError:
        pass  # opened at the same time by another request
    return await db.chats.find_one({"listing_id": listing["id"], "buyer_id": buyer["id"]}, {"_id": 0})


@api_router.post("/listings/{listing_id}/chat", dependencies=[Depends(rate_limit("open_chat", 60, 3600))])
async def open_listing_chat(listing_id: str, user=Depends(get_confirmed_user)):
    """Buyer: write to the seller before buying."""
    listing = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    if not listing:
        raise HTTPException(status_code=404, detail="Annuncio non trovato")
    if listing["seller_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="È un tuo annuncio")
    await ensure_not_blocked(user, listing["seller_id"])
    existing = await db.chats.find_one({"listing_id": listing_id, "buyer_id": user["id"]}, {"_id": 0, "id": 1})
    if not existing and listing.get("status") not in ("active", "reserved"):
        raise HTTPException(status_code=400, detail="Questo annuncio non è più disponibile")
    chat = await _get_or_create_listing_chat(listing, user)
    return {"chat_id": chat["id"]}


OFFER_MESSAGE_TYPES = ["offer", "offer_update"]


@api_router.get("/chats")
async def get_chats(without_offers: bool = False, user=Depends(get_current_user)):
    """without_offers: apps with the Offers page ask only for real conversations and sales.
    Older apps show offers inside the chat and keep getting everything."""
    query = {"$or": [{"buyer_id": user["id"]}, {"seller_id": user["id"]}]}
    if without_offers:
        query = {"$and": [query, {"$or": [
            {"transaction_id": {"$ne": None}},
            {"messages": {"$elemMatch": {"type": {"$nin": OFFER_MESSAGE_TYPES}}}},
        ]}]}
    chats = await db.chats.find(
        query, {"_id": 0, "messages": {"$slice": -20 if without_offers else -1}}
    ).sort([("last_message_at", -1), ("created_at", -1)]).to_list(200)
    # Conversations with blocked people disappear, except when there is a sale to finish or look up.
    chats = [c for c in chats if c.get("transaction_id")
             or not has_blocked(user, c["seller_id"] if c["buyer_id"] == user["id"] else c["buyer_id"])]
    for chat in chats:
        if without_offers:
            chat["messages"] = [m for m in chat["messages"] if m.get("type") not in OFFER_MESSAGE_TYPES][-1:]
        chat["unread"] = _unread(chat, user["id"])
        chat.pop("read_at", None)
    return chats


@api_router.get("/chats/{chat_id}")
async def get_chat(chat_id: str, user=Depends(get_current_user)):
    chat = await db.chats.find_one({"id": chat_id}, {"_id": 0})
    if not chat:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    if user["id"] not in [chat["buyer_id"], chat["seller_id"]]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.chats.update_one({"id": chat_id}, {"$set": {f"read_at.{user['id']}": datetime.now(timezone.utc).isoformat()}})
    chat.pop("read_at", None)
    if chat.get("transaction_id"):
        tx = await db.transactions.find_one({"id": chat["transaction_id"]}, {"_id": 0})
        chat["transaction"] = _public_transaction(tx, user) if tx else None
    listing = await db.listings.find_one({"id": chat["listing_id"]}, {"_id": 0, "status": 1, "price": 1})
    chat["listing_status"] = listing.get("status") if listing else "deleted"
    chat["listing_price"] = listing.get("price") if listing else None
    offers = await db.offers.find({"chat_id": chat_id}, {"_id": 0}).sort("created_at", 1).to_list(100)
    chat["offers"] = [_public_offer(o, user) for o in offers]
    chat["blocked_by_me"] = has_blocked(user, chat["seller_id"] if chat["buyer_id"] == user["id"] else chat["buyer_id"])
    return chat


@api_router.post("/chats/{chat_id}/messages", dependencies=[Depends(rate_limit("message", 120, 600))])
async def send_message(chat_id: str, data: MessageCreate, user=Depends(get_confirmed_user)):
    chat = await db.chats.find_one({"id": chat_id})
    if not chat:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    if user["id"] not in [chat["buyer_id"], chat["seller_id"]]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    text = (data.text or "").strip()
    if not text or len(text) > MAX_MESSAGE_LEN:
        raise HTTPException(status_code=400, detail=f"Il messaggio deve avere tra 1 e {MAX_MESSAGE_LEN} caratteri")
    check_text(text)
    other = chat["seller_id"] if user["id"] == chat["buyer_id"] else chat["buyer_id"]
    await ensure_not_blocked(user, other)
    message = _chat_message(user["id"], user["name"], text)
    await _push_message(chat_id, message)
    core.notify(other, user["name"], text[:140], {"type": "chat", "chat_id": chat_id})
    return message


# --- Offers (price proposals in a listing chat) ---
OFFER_ANSWER_HOURS = 48   # seller has this long to answer
OFFER_PAY_HOURS = 24      # buyer has this long to pay an accepted offer


class OfferCreate(BaseModel):
    amount: float


def _public_offer(offer: dict, user: dict) -> dict:
    status = offer["status"]
    now_iso = datetime.now(timezone.utc).isoformat()
    if status in ("pending", "accepted") and offer.get("expires_at", "") < now_iso:
        status = "expired"
    is_seller = user["id"] == offer["seller_id"]
    return {**offer, "status": status,
            "can_answer": is_seller and status == "pending",
            "can_withdraw": not is_seller and status == "pending",
            "can_pay": not is_seller and status == "accepted"}


@api_router.get("/offers")
async def my_offers(user=Depends(get_current_user)):
    """Offers received and made, newest first, with what the app needs to show them."""
    offers = await db.offers.find({"$or": [{"seller_id": user["id"]}, {"buyer_id": user["id"]}]},
                                  {"_id": 0}).sort("created_at", -1).to_list(200)
    chats = {c["id"]: c async for c in db.chats.find(
        {"id": {"$in": list({o["chat_id"] for o in offers})}},
        {"_id": 0, "id": 1, "listing_title": 1, "listing_image": 1, "buyer_name": 1, "seller_name": 1})}
    listings = {l["id"]: l async for l in db.listings.find(
        {"id": {"$in": list({o["listing_id"] for o in offers})}},
        {"_id": 0, "id": 1, "pickup": 1, "shipping": 1, "shipping_price": 1})}
    result = []
    for offer in offers:
        chat = chats.get(offer["chat_id"], {})
        received = offer["seller_id"] == user["id"]
        result.append({**_public_offer(offer, user), "received": received,
                       **delivery_options(listings.get(offer["listing_id"], {})),
                       "listing_title": chat.get("listing_title", ""), "listing_image": chat.get("listing_image"),
                       "other_name": chat.get("buyer_name" if received else "seller_name", "")})
    return result


async def _offer_for_party(offer_id: str, user: dict) -> dict:
    offer = await db.offers.find_one({"id": offer_id}, {"_id": 0})
    if not offer or user["id"] not in (offer["buyer_id"], offer["seller_id"]):
        raise HTTPException(status_code=404, detail="Offerta non trovata")
    return offer


def _euro(amount: float) -> str:
    return f"{amount:.2f} €".replace(".", ",")


@api_router.post("/listings/{listing_id}/offers", dependencies=[Depends(rate_limit("offer", 30, 3600))])
async def make_offer(listing_id: str, data: OfferCreate, user=Depends(get_confirmed_user)):
    listing = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    if not listing or listing.get("status") != "active":
        raise HTTPException(status_code=400, detail="Questo annuncio non è disponibile")
    if listing["seller_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="Non puoi fare offerte sul tuo annuncio")
    await ensure_not_blocked(user, listing["seller_id"])
    amount = round(float(data.amount), 2)
    if not math.isfinite(amount) or amount < 1:
        raise HTTPException(status_code=400, detail="L'offerta minima è 1 €")
    if amount >= listing["price"]:
        raise HTTPException(status_code=400, detail="L'offerta deve essere inferiore al prezzo: altrimenti acquista direttamente")
    now = datetime.now(timezone.utc)
    open_offer = await db.offers.find_one({"listing_id": listing_id, "buyer_id": user["id"],
                                           "status": {"$in": ["pending", "accepted"]},
                                           "expires_at": {"$gt": now.isoformat()}})
    if open_offer:
        raise HTTPException(status_code=400, detail="Hai già un'offerta aperta su questo annuncio")
    chat = await _get_or_create_listing_chat(listing, user)
    offer = {
        "id": str(uuid.uuid4()), "listing_id": listing_id, "chat_id": chat["id"],
        "buyer_id": user["id"], "seller_id": listing["seller_id"], "amount": amount,
        "listing_price": listing["price"], "status": "pending",
        "created_at": now.isoformat(), "expires_at": (now + timedelta(hours=OFFER_ANSWER_HOURS)).isoformat(),
    }
    await db.offers.insert_one(offer)
    offer.pop("_id", None)
    await _push_message(chat["id"], _chat_message(user["id"], user["name"],
                        f"Offerta: {_euro(amount)} (prezzo {_euro(listing['price'])})", type="offer", offer_id=offer["id"]))
    core.notify(listing["seller_id"], "Nuova offerta", f"{user['name']} offre {_euro(amount)} per \"{listing['title']}\"",
           {"type": "offer", "chat_id": chat["id"]})
    return _public_offer(offer, user)


async def _answer_offer(offer_id: str, user: dict, accept: bool):
    offer = await _offer_for_party(offer_id, user)
    if user["id"] != offer["seller_id"]:
        raise HTTPException(status_code=403, detail="Solo il venditore può rispondere")
    now = datetime.now(timezone.utc)
    if accept:
        listing = await db.listings.find_one({"id": offer["listing_id"]}, {"_id": 0, "status": 1})
        if not listing or listing.get("status") != "active":
            raise HTTPException(status_code=400, detail="L'annuncio non è più disponibile")
    update = ({"status": "accepted", "accepted_at": now.isoformat(),
               "expires_at": (now + timedelta(hours=OFFER_PAY_HOURS)).isoformat()} if accept
              else {"status": "rejected", "rejected_at": now.isoformat()})
    result = await db.offers.update_one(
        {"id": offer_id, "status": "pending", "expires_at": {"$gt": now.isoformat()}}, {"$set": update})
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="L'offerta non è più in attesa di risposta")
    updated = await db.offers.find_one({"id": offer_id}, {"_id": 0})
    text = (f"Offerta di {_euro(offer['amount'])} accettata: l'acquirente può pagarla entro {OFFER_PAY_HOURS} ore."
            if accept else f"Offerta di {_euro(offer['amount'])} rifiutata.")
    await _push_message(offer["chat_id"], _chat_message("system", "Second Chance Market", text,
                                                        type="offer_update", offer_id=offer_id))
    core.notify(offer["buyer_id"], "Offerta accettata" if accept else "Offerta rifiutata", text,
           {"type": "offer", "chat_id": offer["chat_id"]})
    return _public_offer(updated, user)


@api_router.post("/offers/{offer_id}/accept")
async def accept_offer(offer_id: str, user=Depends(get_current_user)):
    return await _answer_offer(offer_id, user, True)


@api_router.post("/offers/{offer_id}/reject")
async def reject_offer(offer_id: str, user=Depends(get_current_user)):
    return await _answer_offer(offer_id, user, False)


@api_router.post("/offers/{offer_id}/withdraw")
async def withdraw_offer(offer_id: str, user=Depends(get_current_user)):
    offer = await _offer_for_party(offer_id, user)
    if user["id"] != offer["buyer_id"]:
        raise HTTPException(status_code=403, detail="Solo chi ha fatto l'offerta può ritirarla")
    result = await db.offers.update_one({"id": offer_id, "status": "pending"}, {"$set": {"status": "withdrawn"}})
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="L'offerta non è più in attesa")
    updated = await db.offers.find_one({"id": offer_id}, {"_id": 0})
    await _push_message(offer["chat_id"], _chat_message("system", "Second Chance Market",
                        f"Offerta di {_euro(offer['amount'])} ritirata.", type="offer_update", offer_id=offer_id))
    return _public_offer(updated, user)
