"""Listings: create, search (with distance), edit, delete; categories."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers
from models import *  # noqa: F401,F403
from moderation import check_text, get_optional_user


# --- Listing Routes ---
MAX_PRICE = 100000


def validate_listing_fields(title: Optional[str], description: Optional[str], price: Optional[float]):
    if title is not None and not (1 <= len(title.strip()) <= 120):
        raise HTTPException(status_code=400, detail="Il titolo deve avere tra 1 e 120 caratteri")
    if description is not None and len(description) > 5000:
        raise HTTPException(status_code=400, detail="Descrizione troppo lunga")
    if price is not None and (not math.isfinite(price) or price < 1 or price > MAX_PRICE):
        raise HTTPException(status_code=400, detail="Il prezzo deve essere tra 1 e 100.000 €")


MAX_SHIPPING_PRICE = 200


def delivery_options(listing: dict) -> dict:
    """How an item can be received. Listings created before shipping existed are pickup only."""
    shipping = bool(listing.get("shipping", False))
    return {"pickup": bool(listing.get("pickup", True)), "shipping": shipping,
            "shipping_price": round(float(listing.get("shipping_price") or 0), 2) if shipping else 0}


def validate_delivery(options: dict):
    if not options["pickup"] and not options["shipping"]:
        raise HTTPException(status_code=400, detail="Scegli almeno un modo di consegna: ritiro di persona o spedizione")
    price = options["shipping_price"]
    if not math.isfinite(price) or price < 0 or price > MAX_SHIPPING_PRICE:
        raise HTTPException(status_code=400, detail="Il costo di spedizione deve essere tra 0 e 200 €")


async def release_expired_reservations():
    """Put back on sale listings whose checkout reservation has expired."""
    now = datetime.now(timezone.utc).isoformat()
    await db.listings.update_many(
        {"status": "reserved", "reserved_until": {"$lt": now}},
        {"$set": {"status": "active"}, "$unset": {"reserved_by": "", "reserved_until": "", "reserved_session_id": ""}},
    )

async def _store_photos(photos: List[str], listing_id: str, existing: Optional[dict] = None):
    pairs = None
    if existing:
        imgs, thumbs = existing.get("images", []), existing.get("thumbnails", [])
        pairs = [(img, thumbs[i] if i < len(thumbs) else None) for i, img in enumerate(imgs)]
    try:
        return await asyncio.to_thread(media.process_photos, photos or [], f"listings/{listing_id}", pairs)
    except media.ImageError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Salvataggio foto fallito: {e}")
        raise HTTPException(status_code=502, detail="Caricamento foto non riuscito, riprova")


def _cover(listing: dict) -> str:
    """Small photo for lists and chats: the thumbnail when there is one."""
    thumbs = listing.get("thumbnails") or []
    images = listing.get("images") or []
    return (thumbs[0] if thumbs else None) or (images[0] if images else "")


def _public(listing: dict) -> dict:
    """The seller's coordinates can be their home: other people only get a rounded distance."""
    listing.pop("latitude", None)
    listing.pop("longitude", None)
    return listing


def payouts_ready(user: Optional[dict]) -> bool:
    """A seller can be paid only with a Stripe account that can receive transfers."""
    return bool(user and user.get("stripe_account_id") and user.get("stripe_charges_enabled"))


SELLER_NOT_READY = ("Per vendere devi prima attivare gli incassi con Stripe: "
                    "vai su Profilo > Incassi e pagamenti.")


@api_router.post("/listings")
async def create_listing(data: ListingCreate, user=Depends(get_confirmed_user)):
    # SCM never keeps money for sellers by hand: selling requires Stripe Connect.
    if not payouts_ready(user):
        raise HTTPException(status_code=403, detail=SELLER_NOT_READY)
    if data.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail="Categoria non valida")
    if data.condition not in CONDITIONS:
        raise HTTPException(status_code=400, detail="Condizione non valida")
    validate_listing_fields(data.title, data.description, data.price)
    check_text(data.title, data.description)
    delivery = delivery_options(data.dict())
    validate_delivery(delivery)
    listing_id = str(uuid.uuid4())
    images, thumbnails = await _store_photos(data.images, listing_id)
    listing = {
        "id": listing_id,
        "title": data.title,
        "description": data.description,
        "price": data.price,
        "category": data.category,
        "condition": data.condition,
        **delivery,
        "images": images,
        "thumbnails": thumbnails,
        "seller_id": user["id"],
        "seller_name": user["name"],
        "seller_neighborhood": user.get("neighborhood", ""),
        "latitude": data.latitude or user.get("latitude", 0),
        "longitude": data.longitude or user.get("longitude", 0),
        "status": "active",
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.listings.insert_one(listing)
    listing.pop("_id", None)
    return listing

@api_router.get("/listings")
async def get_listings(
    category: Optional[str] = None,
    search: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    condition: Optional[str] = None,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    radius_km: float = 10,
    sort: str = "newest",
    skip: int = 0,
    limit: int = 20,
    seller_id: Optional[str] = None,
    shipping: Optional[bool] = None,
    user=Depends(get_optional_user),
):
    await release_expired_reservations()
    query: dict = {"status": "active"}
    limit = max(1, min(limit, 100))
    skip = max(0, skip)
    if category:
        query["category"] = category
    if search:
        pattern = re.escape(search.strip()[:100])
        query["$or"] = [
            {"title": {"$regex": pattern, "$options": "i"}},
            {"description": {"$regex": pattern, "$options": "i"}}
        ]
    if min_price is not None:
        query.setdefault("price", {})
        query["price"]["$gte"] = min_price
    if max_price is not None:
        query.setdefault("price", {})
        query["price"]["$lte"] = max_price
    if condition:
        query["condition"] = condition
    if shipping:
        query["shipping"] = True
    if seller_id:
        query["seller_id"] = seller_id
        # A seller's page also shows what is reserved or already sold
        query["status"] = {"$in": ["active", "reserved", "sold"]}
    elif user and user.get("blocked_ids"):
        query["seller_id"] = {"$nin": user["blocked_ids"]}

    sort_field = [("created_at", -1)]
    if sort == "price_asc":
        sort_field = [("price", 1)]
    elif sort == "price_desc":
        sort_field = [("price", -1)]

    # Lists only need the cover photo, as a thumbnail: "images" keeps one item for older app versions.
    projection = {"_id": 0, "images": {"$slice": 1}, "thumbnails": {"$slice": 1}}

    def light(items):
        for l in items:
            l["images"] = [_cover(l)] if _cover(l) else []
            _public(l)
        return items

    if latitude is None or longitude is None:
        return light(await db.listings.find(query, projection).sort(sort_field).skip(skip).limit(limit).to_list(limit))

    # Distance search: filter by radius BEFORE paginating, otherwise pages come out empty
    # and nearby listings can be skipped. A bounding box narrows the query, haversine is exact.
    radius_km = max(0.5, min(radius_km, 500))
    dlat = radius_km / 111.0
    dlng = radius_km / max(1e-6, 111.0 * math.cos(math.radians(latitude)))
    query["latitude"] = {"$gte": latitude - dlat, "$lte": latitude + dlat}
    query["longitude"] = {"$gte": longitude - dlng, "$lte": longitude + dlng}
    candidates = await db.listings.find(query, projection).sort(sort_field).limit(2000).to_list(2000)
    nearby = []
    for l in candidates:
        d = haversine_distance(latitude, longitude, l.get("latitude", 0), l.get("longitude", 0))
        if d <= radius_km:
            l["distance_km"] = max(1, round(d))
            nearby.append((d, l))
    if sort == "nearest":
        nearby.sort(key=lambda pair: pair[0])
    nearby = [l for _, l in nearby]
    return light(nearby[skip:skip + limit])

@api_router.get("/listings/{listing_id}")
async def get_listing(listing_id: str):
    await release_expired_reservations()
    listing = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    if not listing:
        raise HTTPException(status_code=404, detail="Annuncio non trovato")
    seller = await db.users.find_one({"id": listing["seller_id"]}, {"_id": 0, "rating_avg": 1, "rating_count": 1}) or {}
    listing["seller_rating_avg"] = seller.get("rating_avg", 0)
    listing["seller_rating_count"] = seller.get("rating_count", 0)
    return _public(listing)

@api_router.put("/listings/{listing_id}")
async def update_listing(listing_id: str, data: ListingUpdate, user=Depends(get_current_user)):
    listing = await db.listings.find_one({"id": listing_id})
    if not listing:
        raise HTTPException(status_code=404, detail="Annuncio non trovato")
    if listing["seller_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    if listing.get("status") != "active":
        raise HTTPException(status_code=400, detail="Puoi modificare solo annunci attivi")
    if data.category is not None and data.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail="Categoria non valida")
    if data.condition is not None and data.condition not in CONDITIONS:
        raise HTTPException(status_code=400, detail="Condizione non valida")
    validate_listing_fields(data.title, data.description, data.price)
    check_text(data.title, data.description)
    update_data = {k: v for k, v in data.dict().items() if v is not None}
    if {"pickup", "shipping", "shipping_price"} & update_data.keys():
        delivery = delivery_options({**listing, **update_data})
        validate_delivery(delivery)
        update_data.update(delivery)
    removed_photos = []
    if "images" in update_data:
        images, thumbnails = await _store_photos(update_data["images"], listing_id, listing)
        removed_photos = [u for u in listing.get("images", []) + listing.get("thumbnails", [])
                          if u not in images and u not in thumbnails]
        update_data["images"], update_data["thumbnails"] = images, thumbnails
    if update_data:
        await db.listings.update_one({"id": listing_id}, {"$set": update_data})
    if removed_photos:
        await asyncio.to_thread(media.delete_photos, removed_photos)
    updated = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    return updated

async def close_offers(listing: dict):
    """The listing is gone: close its open offers and tell who made them."""
    open_offers = {"listing_id": listing["id"], "status": {"$in": ["pending", "accepted"]}}
    buyers = await db.offers.distinct("buyer_id", open_offers)
    await db.offers.update_many(open_offers, {"$set": {"status": "closed"}})
    for buyer_id in buyers:
        core.notify(buyer_id, "Annuncio non più disponibile",
                    f"\"{listing['title']}\" è stato tolto dalla vendita: la tua offerta è chiusa.", {"type": "offer"})


@api_router.delete("/listings/{listing_id}")
async def delete_listing(listing_id: str, user=Depends(get_current_user)):
    listing = await db.listings.find_one({"id": listing_id})
    if not listing:
        raise HTTPException(status_code=404, detail="Annuncio non trovato")
    if listing["seller_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    # A listing being paid for or already sold is part of a sale: it must stay.
    result = await db.listings.delete_one({"id": listing_id, "status": {"$in": ["active", "removed"]}})
    if result.deleted_count == 0:
        raise HTTPException(status_code=400, detail="Non puoi eliminare un annuncio in acquisto o già venduto")
    await close_offers(listing)
    await asyncio.to_thread(media.delete_photos, listing.get("images", []) + listing.get("thumbnails", []))
    return {"message": "Annuncio eliminato"}


# --- Categories ---
@api_router.get("/categories")
async def get_categories():
    result = []
    for cat in CATEGORIES:
        count = await db.listings.count_documents({"category": cat, "status": "active"})
        result.append({"name": cat, "count": count})
    return result

# --- Seed Data ---
# The public /seed endpoint was removed: it created demo accounts with weak passwords.
