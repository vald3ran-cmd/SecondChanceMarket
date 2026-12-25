"""Push notifications through the Expo push service (free, no account needed).

The app registers its Expo push token with POST /api/users/push-token.
Sending never blocks or breaks a request: it runs in the background and errors are logged.
"""
import asyncio
import logging
from typing import Dict, List, Optional

import httpx

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
_background: set = set()


def valid_token(token: str) -> bool:
    return isinstance(token, str) and token.startswith(("ExponentPushToken[", "ExpoPushToken[")) and len(token) < 200


async def _send(tokens: List[str], title: str, body: str, data: Optional[Dict]) -> List[str]:
    """Send to Expo; return the tokens Expo says are no longer valid."""
    messages = [{"to": t, "title": title[:100], "body": body[:240], "data": data or {}, "sound": "default"}
                for t in tokens]
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.post(EXPO_PUSH_URL, json=messages,
                              headers={"Accept": "application/json", "Content-Type": "application/json"})
    r.raise_for_status()
    dead = []
    for token, ticket in zip(tokens, (r.json() or {}).get("data", [])):
        if ticket.get("status") == "error" and (ticket.get("details") or {}).get("error") == "DeviceNotRegistered":
            dead.append(token)
    return dead


def send_push(db, user_id: str, title: str, body: str, data: Optional[Dict] = None):
    """Fire and forget: notify every device of a user."""
    async def run():
        try:
            user = await db.users.find_one({"id": user_id}, {"_id": 0, "push_tokens": 1})
            tokens = [t for t in (user or {}).get("push_tokens", []) if valid_token(t)]
            if not tokens:
                return
            dead = await _send(tokens, title, body, data)
            if dead:
                await db.users.update_one({"id": user_id}, {"$pull": {"push_tokens": {"$in": dead}}})
        except Exception as e:
            logger.warning(f"Push non inviata a {user_id}: {e}")

    try:
        task = asyncio.get_running_loop().create_task(run())
    except RuntimeError:
        return
    _background.add(task)
    task.add_done_callback(_background.discard)
