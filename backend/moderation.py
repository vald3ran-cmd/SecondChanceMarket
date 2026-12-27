"""Community safety: block users and refuse offensive text."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers

# Only words that are offensive in any context: "troia", "negro" or "finocchio" also have harmless uses
# in listings (films, Spanish colours, vegetables) and are left to user reports.
OFFENSIVE_WORDS = [
    "vaffanculo", "stronzo", "stronza", "stronzi", "stronze", "cazzo", "cazzi", "coglione", "coglioni",
    "puttana", "puttane", "frocio", "froci", "ricchione", "ricchioni", "bastardo", "bastardi", "merda", "pedofilo",
    "fuck", "fucking", "fucker", "motherfucker", "cunt", "nigger", "niggers", "faggot", "faggots", "bitch", "whore",
    "puta", "putas", "maricon", "maricón", "gilipollas", "hijoputa",
]
_OFFENSIVE_RE = re.compile(r"(?<!\w)(" + "|".join(OFFENSIVE_WORDS) + r")(?!\w)", re.IGNORECASE)


def check_text(*texts: Optional[str]):
    """Raise when a text that others will read contains offensive words."""
    if any(t and _OFFENSIVE_RE.search(t) for t in texts):
        raise HTTPException(status_code=400, detail="Il testo contiene parole offensive: modificalo e riprova.")


def has_blocked(user: Optional[dict], other_id: str) -> bool:
    return bool(user) and other_id in (user.get("blocked_ids") or [])


async def ensure_not_blocked(user: dict, other_id: str):
    """Neither side of a block can write to, make offers to or buy from the other."""
    if has_blocked(user, other_id):
        raise HTTPException(status_code=403, detail="Hai bloccato questa persona. Sbloccala da Profilo > Utenti bloccati.")
    other = await db.users.find_one({"id": other_id}, {"_id": 0, "blocked_ids": 1})
    if has_blocked(other, user["id"]):
        raise HTTPException(status_code=403, detail="Non puoi contattare questa persona.")


_optional_security = HTTPBearer(auto_error=False)


async def get_optional_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(_optional_security)):
    """The logged-in user, or None: for pages that guests can open too."""
    if not credentials:
        return None
    try:
        return await get_current_user(credentials)
    except HTTPException:
        return None


@api_router.post("/users/{user_id}/block")
async def block_user(user_id: str, user=Depends(get_current_user)):
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="Non puoi bloccare te stesso")
    other = await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1, "name": 1})
    if not other:
        raise HTTPException(status_code=404, detail="Utente non trovato")
    already = has_blocked(user, user_id)
    await db.users.update_one({"id": user["id"]}, {"$addToSet": {"blocked_ids": user_id}})
    await db.offers.update_many(
        {"$or": [{"buyer_id": user["id"], "seller_id": user_id}, {"buyer_id": user_id, "seller_id": user["id"]}],
         "status": {"$in": ["pending", "accepted"]}}, {"$set": {"status": "closed"}})
    if not already:
        core.send_email(SUPPORT_EMAIL, "Utente bloccato da un altro utente",
                        f"<p><b>{esc(user['name'])}</b> ({esc(user['id'])}) ha bloccato "
                        f"<b>{esc(other['name'])}</b> ({esc(other['id'])}). Controlla se serve un intervento.</p>")
    return {"blocked": True}


@api_router.delete("/users/{user_id}/block")
async def unblock_user(user_id: str, user=Depends(get_current_user)):
    await db.users.update_one({"id": user["id"]}, {"$pull": {"blocked_ids": user_id}})
    return {"blocked": False}


@api_router.get("/users/me/blocked")
async def blocked_users(user=Depends(get_current_user)):
    ids = user.get("blocked_ids") or []
    return await db.users.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "name": 1}).to_list(500)
