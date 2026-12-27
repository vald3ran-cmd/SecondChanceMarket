"""Sign-up, login, password reset, profile, location, avatar, push tokens, account deletion."""
import balance
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403
from moderation import check_text
from listings import payouts_ready


# --- Macro Areas Route ---
@api_router.get("/macro-areas")
async def get_macro_areas():
    return MACRO_AREAS

# --- Auth Routes ---
@api_router.post("/auth/register", dependencies=[Depends(rate_limit("register", 10, 3600))])
async def register(data: UserRegister):
    if not data.accepted_privacy or not data.accepted_rules:
        raise HTTPException(status_code=400, detail="Devi accettare Privacy Policy e Regole per registrarti")
    data.name = data.name.strip()
    data.email = data.email.strip()
    if not data.name or len(data.name) > 80:
        raise HTTPException(status_code=400, detail="Nome non valido")
    check_text(data.name)
    if not EMAIL_RE.match(data.email) or len(data.email) > 254:
        raise HTTPException(status_code=400, detail="Email non valida")
    if len(data.password) < 6:
        raise HTTPException(status_code=400, detail="La password deve avere almeno 6 caratteri")
    existing = await db.users.find_one({"email": data.email.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Email già registrata")
    
    # Support both international (paese/citta) and Italian (regione/provincia) location
    if data.latitude and data.longitude:
        # User provided GPS coordinates
        lat, lng = data.latitude, data.longitude
    elif data.regione and data.provincia:
        # Fallback to Italian province coordinates
        lat, lng = find_province_coords(data.regione, data.provincia)
    else:
        # Unknown: 0,0 keeps this person's listings out of "nearest" instead of placing them in Rome
        lat, lng = 0, 0
    
    # Build neighborhood string
    if data.citta and data.paese:
        neighborhood = f"{data.citta}, {data.paese}"
    elif data.provincia and data.regione:
        neighborhood = f"{data.provincia}, {data.regione}"
    else:
        neighborhood = "Roma, Italia"
    
    # Generate email verification token
    verification_token = secrets.token_urlsafe(32)
    
    user_id = str(uuid.uuid4())
    user = {
        "id": user_id,
        "name": data.name,
        "email": data.email.lower(),
        "password_hash": pwd_context.hash(data.password),
        "latitude": lat,
        "longitude": lng,
        "neighborhood": neighborhood,
        "paese": data.paese or data.regione or "Italia",
        "citta": data.citta or data.provincia or "Roma",
        "regione": data.regione or "",  # Keep for backwards compatibility
        "provincia": data.provincia or "",  # Keep for backwards compatibility
        "location_updated_at": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "avatar": None,
        "role": "user",
        "accepted_privacy_at": datetime.now(timezone.utc).isoformat(),
        "accepted_rules_at": datetime.now(timezone.utc).isoformat(),
        "email_verified": False,
        "email_confirmation_required": True,
        "email_verification_token": verification_token,
        "email_verification_expires": (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat(),
        "rating_avg": 0,
        "rating_count": 0,
    }
    await db.users.insert_one(user)
    
    # Send verification email
    send_verification_email(data.email.lower(), data.name, verification_token)
    
    token = create_token(user_id, data.email.lower())
    return {
        "token": token,
        "user": {
            "id": user_id,
            "name": data.name,
            "email": data.email.lower(),
            "latitude": lat,
            "longitude": lng,
            "neighborhood": neighborhood,
            "paese": user["paese"],
            "citta": user["citta"],
            "regione": user["regione"],
            "provincia": user["provincia"],
            "email_verified": False,
            "needs_email_confirmation": True,
        }
    }

@api_router.post("/auth/verify-email")
async def verify_email(token: str):
    """Verify user email with token"""
    user = await db.users.find_one({"email_verification_token": token})
    if not user:
        raise HTTPException(status_code=400, detail="Token non valido o scaduto")
    
    # Check expiry
    expires = datetime.fromisoformat(user.get("email_verification_expires", ""))
    if datetime.now(timezone.utc) > expires.replace(tzinfo=timezone.utc):
        raise HTTPException(status_code=400, detail="Token scaduto. Richiedi un nuovo link di verifica.")
    
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {
            "email_verified": True,
            "email_verification_token": None,
            "email_verification_expires": None,
        }}
    )
    return {"message": "Email verificata con successo!"}

@api_router.post("/auth/resend-verification", dependencies=[Depends(rate_limit("resend", 5, 3600))])
async def resend_verification(user=Depends(get_current_user)):
    """Resend verification email"""
    if user.get("email_verified"):
        raise HTTPException(status_code=400, detail="Email già verificata")
    
    new_token = secrets.token_urlsafe(32)
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {
            "email_verification_token": new_token,
            "email_verification_expires": (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat(),
        }}
    )
    send_verification_email(user["email"], user["name"], new_token)
    return {"message": "Email di verifica inviata"}

@api_router.post("/auth/forgot-password", dependencies=[Depends(rate_limit("forgot", 5, 3600))])
async def forgot_password(data: PasswordResetRequest):
    """Request password reset"""
    user = await db.users.find_one({"email": data.email.lower()})
    if not user:
        # Don't reveal if email exists
        return {"message": "Se l'email esiste, riceverai un link per reimpostare la password"}
    
    reset_token = secrets.token_urlsafe(32)
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {
            "password_reset_token": reset_token,
            "password_reset_expires": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
        }}
    )
    send_password_reset_email(user["email"], user["name"], reset_token)
    return {"message": "Se l'email esiste, riceverai un link per reimpostare la password"}

@api_router.post("/auth/reset-password", dependencies=[Depends(rate_limit("reset", 10, 3600))])
async def reset_password(data: PasswordResetConfirm):
    """Reset password with token"""
    user = await db.users.find_one({"password_reset_token": data.token})
    if not user:
        raise HTTPException(status_code=400, detail="Token non valido o scaduto")
    
    expires = datetime.fromisoformat(user.get("password_reset_expires", ""))
    if datetime.now(timezone.utc) > expires.replace(tzinfo=timezone.utc):
        raise HTTPException(status_code=400, detail="Token scaduto. Richiedi un nuovo link.")
    
    if len(data.new_password) < 6:
        raise HTTPException(status_code=400, detail="La password deve avere almeno 6 caratteri")
    
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {
            "password_hash": pwd_context.hash(data.new_password),
            "password_reset_token": None,
            "password_reset_expires": None,
        }}
    )
    return {"message": "Password reimpostata con successo!"}

@api_router.post("/auth/login", dependencies=[Depends(rate_limit("login", 10, 300))])
async def login(data: UserLogin):
    user = await db.users.find_one({"email": data.email.lower()}, {"_id": 0})
    if not user or not pwd_context.verify(data.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Credenziali non valide")
    token = create_token(user["id"], user["email"])
    return {
        "token": token,
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
            "latitude": user.get("latitude", 0),
            "longitude": user.get("longitude", 0),
            "neighborhood": user.get("neighborhood", ""),
            "regione": user.get("regione", ""),
            "provincia": user.get("provincia", ""),
            "role": user.get("role", "user"),
        }
    }

@api_router.get("/auth/me")
async def get_me(user=Depends(get_current_user)):
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "latitude": user.get("latitude", 0),
        "longitude": user.get("longitude", 0),
        "neighborhood": user.get("neighborhood", ""),
        "paese": user.get("paese", ""),
        "citta": user.get("citta", ""),
        "regione": user.get("regione", ""),
        "provincia": user.get("provincia", ""),
        "role": user.get("role", "user"),
        "avatar": user.get("avatar"),
        "email_verified": user.get("email_verified", False),
        "needs_email_confirmation": needs_email_confirmation(user),
        "rating_avg": user.get("rating_avg", 0),
        "rating_count": user.get("rating_count", 0),
        "created_at": user.get("created_at", ""),
        "payouts_ready": payouts_ready(user),
    }

# --- User Routes ---
@api_router.put("/users/location")
async def update_location(data: LocationUpdate, user=Depends(get_current_user)):
    last_update = user.get("location_updated_at")
    if last_update:
        last_dt = datetime.fromisoformat(last_update) if isinstance(last_update, str) else last_update
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
        diff = datetime.now(timezone.utc) - last_dt
        if diff < timedelta(hours=24):
            remaining = timedelta(hours=24) - diff
            hours = int(remaining.total_seconds() // 3600)
            mins = int((remaining.total_seconds() % 3600) // 60)
            raise HTTPException(status_code=429, detail=f"Puoi cambiare posizione tra {hours}h {mins}m")
    
    lat = data.latitude
    lng = data.longitude
    
    # Support both international and Italian location
    if data.regione and data.provincia and not (data.paese and data.citta):
        lat, lng = find_province_coords(data.regione, data.provincia)
    
    # Build neighborhood string
    if data.citta and data.paese:
        neighborhood = f"{data.citta}, {data.paese}"
    elif data.neighborhood:
        neighborhood = data.neighborhood
    elif data.provincia and data.regione:
        neighborhood = f"{data.provincia}, {data.regione}"
    else:
        neighborhood = user.get("neighborhood", "")
    
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {
            "latitude": lat,
            "longitude": lng,
            "neighborhood": neighborhood,
            "paese": data.paese or user.get("paese", ""),
            "citta": data.citta or user.get("citta", ""),
            "regione": data.regione or user.get("regione", ""),
            "provincia": data.provincia or user.get("provincia", ""),
            "location_updated_at": datetime.now(timezone.utc).isoformat()
        }}
    )
    return {"message": "Posizione aggiornata", "neighborhood": neighborhood}

@api_router.delete("/users/me")
async def delete_account(user=Depends(get_current_user)):
    """Delete user account and personal data (GDPR).

    Personal data is deleted; records the other party or accounting still needs
    (sales, payments, chats about a sale) are kept but anonymised.
    """
    user_id = user["id"]
    gone = "Utente eliminato"

    open_sale = await db.listings.find_one({"seller_id": user_id, "status": "reserved"})
    if open_sale:
        raise HTTPException(status_code=400, detail="Hai un pagamento in corso su un tuo annuncio. Riprova tra 30 minuti.")
    open_payout = await db.transactions.find_one({
        "$or": [{"buyer_id": user_id}, {"seller_id": user_id}],
        "payout_status": {"$in": PAYOUT_OPEN_STATES}})
    if open_payout:
        raise HTTPException(status_code=400, detail="Hai una vendita o un acquisto non ancora concluso "
                                                    "(pagamento in custodia). Concludilo prima di eliminare l'account.")

    if user.get("stripe_account_id"):
        # From now on Stripe sends whatever is on the balance to the bank by itself.
        try:
            await balance.set_payout_schedule(user["stripe_account_id"], "daily")
        except (stripe.InvalidRequestError, stripe.PermissionError) as e:
            logger.error(f"Account Stripe di {user_id} non raggiungibile, eliminazione proseguita: {e}")
        except Exception as e:
            logger.error(f"Saldo di {user_id} non sbloccato: {e}")
            raise HTTPException(status_code=503, detail="Non riusciamo a contattare Stripe per trasferire il tuo "
                                                        "saldo. Riprova tra poco.")

    photos = []
    async for l in db.listings.find({"seller_id": user_id, "status": {"$in": ["active", "removed"]}},
                                    {"_id": 0, "images": 1, "thumbnails": 1}):
        photos += l.get("images", []) + l.get("thumbnails", [])
    await db.listings.delete_many({"seller_id": user_id, "status": {"$in": ["active", "removed"]}})
    await asyncio.to_thread(media.delete_photos, photos + ([user["avatar"]] if user.get("avatar") else []))
    await db.offers.update_many({"$or": [{"buyer_id": user_id}, {"seller_id": user_id}],
                                 "status": {"$in": ["pending", "accepted"]}}, {"$set": {"status": "closed"}})
    await db.listings.update_many({"seller_id": user_id}, {"$set": {"seller_name": gone, "seller_neighborhood": ""}})

    for role in ("buyer", "seller"):
        await db.transactions.update_many({f"{role}_id": user_id}, {"$set": {f"{role}_name": gone}})
        await db.payment_transactions.update_many({f"{role}_id": user_id}, {"$set": {f"{role}_name": gone}})

    for coll in (db.transactions, db.payment_transactions):
        await coll.update_many({"buyer_id": user_id}, {"$unset": {"shipping_address": ""}})

    # Chats stay for the other party, with this user's name and messages removed
    async for chat in db.chats.find({"$or": [{"buyer_id": user_id}, {"seller_id": user_id}]}):
        messages = chat.get("messages", [])
        for m in messages:
            if m.get("sender_id") == user_id:
                m["sender_name"] = gone
                m["text"] = "Messaggio eliminato"
        update = {"messages": messages}
        if chat.get("buyer_id") == user_id:
            update["buyer_name"] = gone
        if chat.get("seller_id") == user_id:
            update["seller_name"] = gone
        await db.chats.update_one({"id": chat["id"]}, {"$set": update})

    await db.reports.delete_many({"reporter_id": user_id})
    await db.ratings.update_many({"rater_id": user_id}, {"$set": {"rater_name": gone, "comment": ""}})
    await db.valuations.delete_many({"user_id": user_id})

    await db.users.delete_one({"id": user_id})
    await db.users.update_many({"blocked_ids": user_id}, {"$pull": {"blocked_ids": user_id}})

    logger.info(f"Account deleted: {user_id}")
    return {"message": "Account eliminato con successo"}

class PushTokenBody(BaseModel):
    token: str


@api_router.post("/users/push-token")
async def register_push_token(data: PushTokenBody, user=Depends(get_current_user)):
    if not push.valid_token(data.token):
        raise HTTPException(status_code=400, detail="Token notifiche non valido")
    # The same phone may have been used by another account: it now belongs to this one.
    await db.users.update_many({"push_tokens": data.token, "id": {"$ne": user["id"]}},
                               {"$pull": {"push_tokens": data.token}})
    tokens = [t for t in user.get("push_tokens", []) if t != data.token][-4:] + [data.token]
    await db.users.update_one({"id": user["id"]}, {"$set": {"push_tokens": tokens}})
    return {"message": "Notifiche attive"}


@api_router.delete("/users/push-token")
async def remove_push_token(data: PushTokenBody, user=Depends(get_current_user)):
    """Called at logout: this phone stops receiving this account's notifications."""
    await db.users.update_one({"id": user["id"]}, {"$pull": {"push_tokens": data.token}})
    return {"message": "Notifiche disattivate"}


@api_router.put("/users/avatar")
async def update_avatar(data: AvatarUpdate, user=Depends(get_current_user)):
    """Update user avatar"""
    if not data.avatar:
        raise HTTPException(status_code=400, detail="Avatar richiesto")
    
    # Validate base64 image (basic check)
    if not data.avatar.startswith('data:image/'):
        raise HTTPException(status_code=400, detail="Formato immagine non valido")
    
    # Avatars are shown small: store a 480 px thumbnail, never the full photo.
    try:
        avatar = await asyncio.to_thread(media.process_avatar, data.avatar, f"avatars/{user['id']}")
    except media.ImageError as e:
        raise HTTPException(status_code=400, detail=str(e))
    old = user.get("avatar")
    await db.users.update_one({"id": user["id"]}, {"$set": {"avatar": avatar}})
    if old and old != avatar:
        await asyncio.to_thread(media.delete_photos, [old])
    return {"message": "Avatar aggiornato", "avatar": avatar}

@api_router.get("/users/{user_id}")
async def get_user_profile(user_id: str):
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Utente non trovato")
    listings_count = await db.listings.count_documents({"seller_id": user_id, "status": "active"})
    sales_count = await db.transactions.count_documents({"seller_id": user_id, "status": "completed"})
    return {
        "id": user["id"],
        "name": user["name"],
        "neighborhood": user.get("neighborhood", ""),
        "regione": user.get("regione", ""),
        "provincia": user.get("provincia", ""),
        "created_at": user.get("created_at", ""),
        "avatar": user.get("avatar"),
        "rating_avg": user.get("rating_avg", 0),
        "rating_count": user.get("rating_count", 0),
        "listings_count": listings_count,
        "sales_count": sales_count
    }
