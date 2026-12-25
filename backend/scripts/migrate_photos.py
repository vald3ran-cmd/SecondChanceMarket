"""Move photos of existing listings (base64 inside MongoDB) to R2, with thumbnails.

Run once, after setting the R2_* variables, from the backend folder:
    python scripts/migrate_photos.py            # shows what it would do
    python scripts/migrate_photos.py --apply    # does it

Without R2 configured it still makes thumbnails (as small base64), so the feed gets lighter.
Safe to run again: listings that already have thumbnails are skipped.
"""
import asyncio
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(ROOT / ".env")

import media  # noqa: E402  (reads R2_* after load_dotenv)
from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402


async def main(apply: bool):
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ.get("DB_NAME", "second_chance_market")]
    print("R2 attivo" if media.r2_enabled() else "R2 NON configurato: creo solo le miniature in base64")
    done = skipped = failed = 0
    async for listing in db.listings.find({"thumbnails": {"$exists": False}}, {"_id": 0, "id": 1, "title": 1, "images": 1}):
        photos = [p for p in listing.get("images", []) if isinstance(p, str) and p]
        if not photos:
            skipped += 1
            continue
        if not apply:
            print(f"- {listing['title']}: {len(photos)} foto da convertire")
            done += 1
            continue
        try:
            images, thumbs = await asyncio.to_thread(media.process_photos, photos, f"listings/{listing['id']}")
        except Exception as e:
            print(f"! {listing['title']}: {e}")
            failed += 1
            continue
        await db.listings.update_one({"id": listing["id"]}, {"$set": {"images": images, "thumbnails": thumbs}})
        await db.chats.update_many({"listing_id": listing["id"]}, {"$set": {"listing_image": thumbs[0] if thumbs else ""}})
        await db.transactions.update_many({"listing_id": listing["id"]}, {"$set": {"listing_image": thumbs[0] if thumbs else ""}})
        print(f"✓ {listing['title']}")
        done += 1
    async for user in db.users.find({"avatar": {"$regex": "^data:image/"}}, {"_id": 0, "id": 1, "avatar": 1}):
        if len(user["avatar"]) < 120_000 and not media.r2_enabled():
            continue  # already small
        if apply:
            try:
                avatar = await asyncio.to_thread(media.process_avatar, user["avatar"], f"avatars/{user['id']}")
                await db.users.update_one({"id": user["id"]}, {"$set": {"avatar": avatar}})
            except Exception as e:
                print(f"! avatar {user['id']}: {e}")
    print(f"\n{'Convertiti' if apply else 'Da convertire'}: {done} · senza foto: {skipped} · errori: {failed}")
    if not apply:
        print("Nessuna modifica fatta. Rilancia con --apply per convertire.")


if __name__ == "__main__":
    asyncio.run(main("--apply" in sys.argv))
