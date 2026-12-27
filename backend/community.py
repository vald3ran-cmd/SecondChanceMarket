"""Reports and ratings."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403
from moderation import check_text


# --- Reports Routes ---
@api_router.post("/reports")
async def create_report(data: ReportCreate, user=Depends(get_current_user)):
    """Create a report for a user or listing"""
    if data.reported_type not in ["user", "listing"]:
        raise HTTPException(status_code=400, detail="Tipo di segnalazione non valido")
    
    # Verify the reported item exists
    if data.reported_type == "user":
        reported = await db.users.find_one({"id": data.reported_id})
    else:
        reported = await db.listings.find_one({"id": data.reported_id})
    
    if not reported:
        raise HTTPException(status_code=404, detail="Elemento non trovato")
    
    report = {
        "id": str(uuid.uuid4()),
        "reporter_id": user["id"],
        "reporter_name": user["name"],
        "reported_type": data.reported_type,
        "reported_id": data.reported_id,
        "reason": data.reason,
        "description": data.description,
        "status": "pending",  # pending, reviewed, resolved
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.reports.insert_one(report)
    
    # Send notification email to admin
    core.send_email(
        "support@secondchancemarket.store",
        f"Nuova Segnalazione: {data.reason}",
        f"<p>Nuova segnalazione da <b>{esc(user['name'])}</b> ({esc(user['email'])})</p>"
        f"<p>Tipo: {esc(data.reported_type)}</p>"
        f"<p>Motivo: {esc(data.reason)}</p>"
        f"<p>Descrizione: {esc(data.description)}</p>"
    )
    
    return {"message": "Segnalazione inviata. Grazie per aiutarci a mantenere la community sicura."}

@api_router.get("/admin/reports")
async def get_reports(user=Depends(get_current_user)):
    """Get all reports (admin only)"""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    
    reports = await db.reports.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return reports

@api_router.put("/admin/reports/{report_id}")
async def update_report(report_id: str, status: str, user=Depends(get_current_user)):
    """Update report status (admin only)"""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    
    if status not in ["pending", "reviewed", "resolved"]:
        raise HTTPException(status_code=400, detail="Stato non valido")
    
    result = await db.reports.update_one(
        {"id": report_id},
        {"$set": {"status": status}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Segnalazione non trovata")
    
    return {"message": "Stato aggiornato"}

# --- Ratings Routes ---
@api_router.post("/ratings")
async def create_rating(data: RatingCreate, user=Depends(get_current_user)):
    """Create a rating for a completed transaction"""
    if not 1 <= data.rating <= 5:
        raise HTTPException(status_code=400, detail="La valutazione deve essere tra 1 e 5")
    check_text(data.comment)
    
    # Find the transaction
    transaction = await db.transactions.find_one({"id": data.transaction_id, "status": "completed"})
    if not transaction:
        raise HTTPException(status_code=404, detail="Transazione non trovata o non completata")
    
    # Determine who is being rated
    if user["id"] == transaction["buyer_id"]:
        rated_id = transaction["seller_id"]
    elif user["id"] == transaction["seller_id"]:
        rated_id = transaction["buyer_id"]
    else:
        raise HTTPException(status_code=403, detail="Non puoi valutare questa transazione")
    
    # Check if already rated
    existing = await db.ratings.find_one({
        "transaction_id": data.transaction_id,
        "rater_id": user["id"]
    })
    if existing:
        raise HTTPException(status_code=400, detail="Hai già valutato questa transazione")
    
    rating = {
        "id": str(uuid.uuid4()),
        "transaction_id": data.transaction_id,
        "rater_id": user["id"],
        "rater_name": user["name"],
        "rated_id": rated_id,
        "rating": data.rating,
        "comment": data.comment,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.ratings.insert_one(rating)
    
    # Update rated user's average rating
    all_ratings = await db.ratings.find({"rated_id": rated_id}).to_list(1000)
    avg = sum(r["rating"] for r in all_ratings) / len(all_ratings)
    await db.users.update_one(
        {"id": rated_id},
        {"$set": {
            "rating_avg": round(avg, 1),
            "rating_count": len(all_ratings)
        }}
    )
    
    return {"message": "Valutazione inviata"}

@api_router.get("/users/{user_id}/ratings")
async def get_user_ratings(user_id: str):
    """Get ratings for a user"""
    ratings = await db.ratings.find({"rated_id": user_id}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return ratings

@api_router.get("/transactions/{transaction_id}/can-rate")
async def can_rate_transaction(transaction_id: str, user=Depends(get_current_user)):
    """Check if user can rate this transaction"""
    transaction = await db.transactions.find_one({"id": transaction_id, "status": "completed"})
    if not transaction:
        return {"can_rate": False, "reason": "Transazione non trovata o non completata"}
    
    if user["id"] not in [transaction["buyer_id"], transaction["seller_id"]]:
        return {"can_rate": False, "reason": "Non sei parte di questa transazione"}
    
    existing = await db.ratings.find_one({
        "transaction_id": transaction_id,
        "rater_id": user["id"]
    })
    if existing:
        return {"can_rate": False, "reason": "Hai già valutato questa transazione"}
    
    return {"can_rate": True}
