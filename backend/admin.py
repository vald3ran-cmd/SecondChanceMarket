"""Admin API: users, listings, sales and disputes, refunds, statistics."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403
from escrow import _release_payout, _payment_intent_for, _post_system_message, _chat_id
from listings import close_offers


# --- Admin Routes ---

async def get_admin_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    user = await get_current_user(credentials)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso riservato agli amministratori")
    return user

@api_router.get("/admin/users")
async def admin_get_users(user=Depends(get_admin_user)):
    users = await db.users.find(
        {},
        {"_id": 0, "password_hash": 0, "email_verification_token": 0, "password_reset_token": 0,
         "avatar": 0, "push_tokens": 0}
    ).sort("created_at", -1).to_list(500)
    for u in users:
        u["listings_count"] = await db.listings.count_documents({"seller_id": u["id"]})
        u["purchases_count"] = await db.transactions.count_documents({"buyer_id": u["id"]})
    return users

@api_router.delete("/admin/users/{user_id}")
async def admin_delete_user(user_id: str, user=Depends(get_admin_user)):
    target = await db.users.find_one({"id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Utente non trovato")
    if target.get("role") == "admin":
        raise HTTPException(status_code=400, detail="Non puoi eliminare un admin")
    if await db.transactions.find_one({"$or": [{"buyer_id": user_id}, {"seller_id": user_id}],
                                       "payout_status": {"$in": PAYOUT_OPEN_STATES}}):
        raise HTTPException(status_code=400, detail="L'utente ha vendite con pagamento in custodia: "
                                                    "sbloccale o rimborsale prima di eliminarlo")
    
    await db.users.delete_one({"id": user_id})
    await db.listings.update_many({"seller_id": user_id}, {"$set": {"status": "removed"}})
    
    return {"message": f"Utente {target['name']} eliminato e annunci rimossi"}

@api_router.get("/admin/listings")
async def admin_get_listings(user=Depends(get_admin_user)):
    """Get all listings for admin moderation"""
    listings = await db.listings.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    # Add seller info to each listing
    for listing in listings:
        seller = await db.users.find_one({"id": listing.get("seller_id")}, {"_id": 0, "name": 1, "email": 1})
        listing["seller_name"] = seller.get("name", "Sconosciuto") if seller else "Sconosciuto"
        listing["seller_email"] = seller.get("email", "") if seller else ""
    return listings

@api_router.delete("/admin/listings/{listing_id}")
async def admin_delete_listing(listing_id: str, user=Depends(get_admin_user)):
    """Delete any listing (admin only)"""
    listing = await db.listings.find_one({"id": listing_id})
    if not listing:
        raise HTTPException(status_code=404, detail="Annuncio non trovato")
    if listing.get("status") in ("reserved", "sold"):
        raise HTTPException(status_code=400, detail="Annuncio in acquisto o venduto: non si può eliminare")
    await db.listings.delete_one({"id": listing_id})
    await close_offers(listing)
    await asyncio.to_thread(media.delete_photos, listing.get("images", []) + listing.get("thumbnails", []))
    logger.info(f"Admin deleted listing: {listing_id} - {listing.get('title')}")
    return {"message": f"Annuncio '{listing.get('title')}' eliminato"}

class AdminRefund(BaseModel):
    relist: bool = False   # put the listing back on sale (the seller still has the item)
    note: str = ""


class AdminNote(BaseModel):
    note: str = ""


@api_router.get("/admin/transactions")
async def admin_transactions(payout_status: Optional[str] = None, user=Depends(get_admin_user)):
    """Sales for the admin panel; filter by payout state (e.g. disputed)."""
    query = {"payout_status": payout_status} if payout_status else {}
    return await db.transactions.find(query, {"_id": 0}).sort("created_at", -1).to_list(500)


@api_router.get("/admin/stats")
async def admin_stats(user=Depends(get_admin_user)):
    txs = await db.transactions.find({}, {"_id": 0, "price": 1, "commission": 1, "seller_net": 1,
                                          "payout_status": 1, "created_at": 1}).to_list(100000)
    valid = [t for t in txs if t.get("payout_status") != PAYOUT_REFUNDED]
    since = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    return {
        "users": await db.users.count_documents({}),
        "active_listings": await db.listings.count_documents({"status": "active"}),
        "sales": len(valid),
        "sales_30d": len([t for t in valid if t.get("created_at", "") >= since]),
        "gmv": round(sum(t.get("price", 0) for t in valid), 2),
        "commission": round(sum(t.get("commission", 0) for t in valid), 2),
        "held": round(sum(t.get("seller_net", 0) for t in txs if t.get("payout_status") in PAYOUT_OPEN_STATES), 2),
        "disputes_open": len([t for t in txs if t.get("payout_status") == PAYOUT_DISPUTED]),
        "refunded": len([t for t in txs if t.get("payout_status") == PAYOUT_REFUNDED]),
        "reports_pending": await db.reports.count_documents({"status": "pending"}),
        "valuations_open": await db.valuations.count_documents({"status": "paid"}),
        "payout_errors": await db.transactions.count_documents({"payout_error": {"$exists": True}}),
    }


@api_router.post("/admin/transactions/{transaction_id}/release")
async def admin_release(transaction_id: str, data: AdminNote, user=Depends(get_admin_user)):
    """Admin: pay the seller now (also to close a dispute in the seller's favour)."""
    tx = await db.transactions.find_one({"id": transaction_id}, {"_id": 0})
    if not tx:
        raise HTTPException(status_code=404, detail="Vendita non trovata")
    if tx.get("payout_status") not in (PAYOUT_HELD, PAYOUT_HANDED_OVER, PAYOUT_DISPUTED):
        raise HTTPException(status_code=400, detail="Questa vendita non ha un pagamento in custodia")
    updated = await _release_payout(tx, allowed=(PAYOUT_HELD, PAYOUT_HANDED_OVER, PAYOUT_DISPUTED), by=user["id"])
    if updated.get("payout_status") != PAYOUT_RELEASED:
        raise HTTPException(status_code=502, detail=f"Trasferimento non riuscito: {updated.get('payout_error', 'errore Stripe')}")
    if tx.get("dispute"):
        await db.transactions.update_one({"id": transaction_id}, {"$set": {
            "dispute.status": "closed", "dispute.outcome": "released", "dispute.note": data.note[:1000],
            "dispute.closed_at": datetime.now(timezone.utc).isoformat()}})
    return await db.transactions.find_one({"id": transaction_id}, {"_id": 0})


@api_router.post("/admin/transactions/{transaction_id}/refund")
async def admin_refund(transaction_id: str, data: AdminRefund, user=Depends(get_admin_user)):
    """Admin: give the buyer all the money back. If it was already released, the transfer
    to the seller is reversed first (possible only if their Stripe balance covers it)."""
    tx = await db.transactions.find_one({"id": transaction_id}, {"_id": 0})
    if not tx:
        raise HTTPException(status_code=404, detail="Vendita non trovata")
    allowed = [PAYOUT_HELD, PAYOUT_HANDED_OVER, PAYOUT_DISPUTED, PAYOUT_RELEASED]
    claimed = await db.transactions.find_one_and_update(
        {"id": transaction_id, "payout_status": {"$in": allowed}},
        {"$set": {"payout_status": "refunding", "payout_previous_status": tx.get("payout_status")}},
        projection={"_id": 0},
    )
    if not claimed:
        raise HTTPException(status_code=400, detail="Questa vendita non si può rimborsare da qui "
                                                    f"(stato: {tx.get('payout_status')})")
    stripe.api_key = STRIPE_API_KEY
    try:
        if tx.get("payout_status") == PAYOUT_RELEASED and tx.get("transfer_id"):
            # Part of the transfer may already be back with us as the fee of a small payout (balance.py).
            amount = int(round(tx["seller_net"] * 100)) - claimed.get("payout_fee_cents", 0)
            stripe.Transfer.create_reversal(tx["transfer_id"], amount=amount,
                                            idempotency_key=f"reverse-{transaction_id}-{amount}")
        refund = stripe.Refund.create(payment_intent=await _payment_intent_for(tx),
                                      metadata={"transaction_id": transaction_id},
                                      idempotency_key=f"refund-{transaction_id}")
    except Exception as e:
        logger.error(f"Rimborso fallito per {transaction_id}: {e}")
        await db.transactions.update_one({"id": transaction_id, "payout_status": "refunding"},
                                         {"$set": {"payout_status": tx.get("payout_status")}})
        raise HTTPException(status_code=502, detail=f"Rimborso non riuscito: {str(e)[:200]}")
    now_iso = datetime.now(timezone.utc).isoformat()
    update = {"payout_status": PAYOUT_REFUNDED, "refund_id": refund.id, "refunded_at": now_iso,
              "refunded_by": user["id"]}
    if tx.get("dispute"):
        update.update({"dispute.status": "closed", "dispute.outcome": "refunded",
                       "dispute.note": data.note[:1000], "dispute.closed_at": now_iso})
    await db.transactions.update_one({"id": transaction_id}, {"$set": update, "$unset": {"auto_release_at": ""}})
    if data.relist:
        await db.listings.update_one({"id": tx["listing_id"], "status": "sold"},
                                     {"$set": {"status": "active"}, "$unset": {"sold_at": "", "sold_to": ""}})
    await _post_system_message(transaction_id, "Lo staff ha rimborsato l'acquirente: la vendita è annullata.")
    chat_id = await _chat_id(transaction_id)
    for uid in (tx["buyer_id"], tx["seller_id"]):
        core.notify(uid, "Vendita annullata", f"\"{tx['listing_title']}\": l'acquirente è stato rimborsato.",
               {"type": "transaction", "transaction_id": transaction_id, "chat_id": chat_id})
        u = await db.users.find_one({"id": uid}, {"_id": 0, "email": 1, "name": 1})
        if u:
            core.send_email(u["email"], f"Vendita annullata: {tx['listing_title']}",
                       f"<p>Ciao {esc(u.get('name'))},</p><p>La vendita di \"{esc(tx['listing_title'])}\" è stata "
                       f"annullata dallo staff e l'acquirente è stato rimborsato ({tx['total']:.2f} €).</p>"
                       + (f"<p>Nota dello staff: {esc(data.note)}</p>" if data.note else ""))
    return await db.transactions.find_one({"id": transaction_id}, {"_id": 0})


# /admin/seed was removed: it was public and created an admin with a fixed password.
# To make someone admin, set role "admin" on their user directly in MongoDB.
