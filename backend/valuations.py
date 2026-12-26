"""Paid valuation service (1 €) with chat with an operator."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403


# --- Valuation Service Routes ---
VALUATION_PRICE = 100  # 1.00 EUR in cents

@api_router.post("/valuations/create-checkout")
async def create_valuation_checkout(data: ValuationRequest, user=Depends(get_current_user)):
    """Create a Stripe checkout session for valuation service"""
    import stripe
    stripe.api_key = STRIPE_API_KEY
    
    if not data.images or len(data.images) == 0:
        raise HTTPException(status_code=400, detail="Almeno una foto è richiesta")
    
    # Create valuation request first (pending payment)
    valuation_id = str(uuid.uuid4())
    valuation = {
        "id": valuation_id,
        "user_id": user["id"],
        "user_name": user["name"],
        "user_email": user["email"],
        "images": data.images[:5],  # Max 5 images
        "category": data.category,
        "dating": data.dating,
        "condition": data.condition,
        "description": data.description,
        "brand": data.brand,
        "status": "pending_payment",  # pending_payment, paid, in_progress, completed
        "estimated_value": None,
        "operator_notes": "",
        "messages": [],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.valuations.insert_one(valuation)
    
    # Create Stripe checkout session
    try:
        session = stripe.checkout.Session.create(
            payment_method_types=['card'],
            line_items=[{
                'price_data': {
                    'currency': 'eur',
                    'product_data': {
                        'name': 'Servizio Valutazione Oggetto',
                        'description': f'Valutazione professionale per: {data.category}',
                    },
                    'unit_amount': VALUATION_PRICE,
                },
                'quantity': 1,
            }],
            mode='payment',
            customer_email=user["email"],
            success_url=f"{PUBLIC_BASE_URL}/valuation-success?session_id={{CHECKOUT_SESSION_ID}}&valuation_id={valuation_id}",
            cancel_url=f"{PUBLIC_BASE_URL}/valuation-cancel?valuation_id={valuation_id}",
            metadata={
                'valuation_id': valuation_id,
                'user_id': user["id"],
            }
        )
        return {"checkout_url": session.url, "session_id": session.id, "valuation_id": valuation_id}
    except Exception as e:
        logger.error(f"Stripe valuation checkout failed: {e}")
        await db.valuations.delete_one({"id": valuation_id})
        raise HTTPException(status_code=500, detail="Errore nella creazione del pagamento")

async def _activate_valuation(valuation_id: str, session_id: str) -> bool:
    """Mark a valuation as paid once and notify the operators."""
    result = await db.valuations.update_one(
        {"id": valuation_id, "status": "pending_payment"},
        {"$set": {
            "status": "paid",
            "stripe_session_id": session_id,
            "paid_at": datetime.now(timezone.utc).isoformat(),
        }}
    )
    if result.modified_count != 1:
        return False
    valuation = await db.valuations.find_one({"id": valuation_id})
    if valuation:
        core.send_email(
            "support@secondchancemarket.store",
            "Nuova Richiesta di Valutazione",
            f"<p>Nuova valutazione pagata da <b>{esc(valuation['user_name'])}</b></p>"
            f"<p>Categoria: {esc(valuation['category'])}</p>"
            f"<p>Datazione: {esc(valuation['dating'])}</p>"
            f"<p>Condizioni: {esc(valuation['condition'])}</p>"
            f"<p>Descrizione: {esc(valuation['description'])}</p>"
        )
    return True


@api_router.get("/valuations/status/{session_id}")
async def check_valuation_payment(session_id: str, valuation_id: str, user=Depends(get_current_user)):
    """Check valuation payment status and activate if paid"""
    valuation = await db.valuations.find_one({"id": valuation_id}, {"_id": 0, "images": 0})
    if not valuation or valuation["user_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Valutazione non trovata")
    if valuation["status"] != "pending_payment":
        return {"status": "paid", "message": "Pagamento confermato! Un operatore ti contatterà presto."}

    stripe.api_key = STRIPE_API_KEY
    try:
        session = stripe.checkout.Session.retrieve(session_id)
    except Exception as e:
        logger.error(f"Stripe valuation status failed: {e}")
        raise HTTPException(status_code=502, detail="Impossibile verificare il pagamento, riprova")

    # The Stripe session must belong to this valuation, otherwise one payment could unlock many.
    metadata = session.metadata or {}
    if metadata.get("valuation_id") != valuation_id:
        raise HTTPException(status_code=400, detail="Pagamento non valido per questa valutazione")

    if session.payment_status == 'paid':
        await _activate_valuation(valuation_id, session_id)
        return {"status": "paid", "message": "Pagamento confermato! Un operatore ti contatterà presto."}
    return {"status": "pending", "message": "Pagamento in attesa"}

@api_router.get("/valuations")
async def get_user_valuations(user=Depends(get_current_user)):
    """Get user's valuation requests"""
    valuations = await db.valuations.find(
        {"user_id": user["id"]},
        {"_id": 0}
    ).sort("created_at", -1).to_list(50)
    return valuations

@api_router.get("/valuations/{valuation_id}")
async def get_valuation(valuation_id: str, user=Depends(get_current_user)):
    """Get a specific valuation"""
    valuation = await db.valuations.find_one({"id": valuation_id}, {"_id": 0})
    if not valuation:
        raise HTTPException(status_code=404, detail="Valutazione non trovata")
    
    # Check access
    if valuation["user_id"] != user["id"] and user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    
    return valuation

@api_router.post("/valuations/{valuation_id}/messages")
async def send_valuation_message(valuation_id: str, data: ValuationMessage, user=Depends(get_current_user)):
    """Send a message in valuation chat"""
    valuation = await db.valuations.find_one({"id": valuation_id})
    if not valuation:
        raise HTTPException(status_code=404, detail="Valutazione non trovata")
    
    # Check access
    if valuation["user_id"] != user["id"] and user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    
    message = {
        "id": str(uuid.uuid4()),
        "sender_id": user["id"],
        "sender_name": user["name"],
        "is_operator": user.get("role") == "admin",
        "text": data.text,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    
    await db.valuations.update_one(
        {"id": valuation_id},
        {"$push": {"messages": message}}
    )
    
    return {"message": "Messaggio inviato", "data": message}

@api_router.put("/valuations/{valuation_id}/complete")
async def complete_valuation(valuation_id: str, estimated_value: float, operator_notes: str = "", user=Depends(get_current_user)):
    """Complete a valuation (admin only)"""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Solo operatori possono completare valutazioni")
    
    valuation = await db.valuations.find_one({"id": valuation_id})
    if not valuation:
        raise HTTPException(status_code=404, detail="Valutazione non trovata")
    
    await db.valuations.update_one(
        {"id": valuation_id},
        {"$set": {
            "status": "completed",
            "estimated_value": estimated_value,
            "operator_notes": operator_notes,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }}
    )
    
    # Notify user
    core.send_email(
        valuation["user_email"],
        "La tua Valutazione è Pronta!",
        f"<p>Ciao {esc(valuation['user_name'])},</p>"
        f"<p>La valutazione del tuo oggetto è stata completata.</p>"
        f"<p><b>Valore stimato: €{estimated_value:.2f}</b></p>"
        f"<p>Note: {esc(operator_notes)}</p>"
        f"<p>Apri l'app per vedere i dettagli completi.</p>"
    )
    
    return {"message": "Valutazione completata"}

@api_router.get("/admin/valuations")
async def get_admin_valuations(user=Depends(get_current_user)):
    """Get all valuations (admin only)"""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    
    valuations = await db.valuations.find(
        {"status": {"$ne": "pending_payment"}},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return valuations
