"""Listing photos: resize, make thumbnails and store them on Cloudflare R2.

The app keeps sending photos as base64 data URIs. Here each new photo is
re-encoded as JPEG (max 1600 px) plus a thumbnail (max 480 px), then:
- with R2 configured: uploaded to the bucket, and only the public URLs go in MongoDB;
- without R2 (local development): kept as small base64 data URIs, as before.
Photos that are already URLs of our bucket (editing a listing) are kept as they are.
"""
import base64
import binascii
import io
import logging
import os
import uuid
from typing import List, Optional, Tuple

from PIL import Image, ImageOps, UnidentifiedImageError

logger = logging.getLogger(__name__)

R2_ACCOUNT_ID = os.environ.get("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.environ.get("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.environ.get("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET = os.environ.get("R2_BUCKET", "")
R2_PUBLIC_URL = os.environ.get("R2_PUBLIC_URL", "").rstrip("/")  # e.g. https://pub-xxxx.r2.dev or https://img.example.com

MAX_PHOTOS = 5
MAX_INPUT_BYTES = 10 * 1024 * 1024
FULL_SIZE = 1600
THUMB_SIZE = 480

_client = None


class ImageError(ValueError):
    pass


def r2_enabled() -> bool:
    return all([R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL])


def _s3():
    global _client
    if _client is None:
        import boto3
        _client = boto3.client(
            "s3",
            endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
            aws_access_key_id=R2_ACCESS_KEY_ID,
            aws_secret_access_key=R2_SECRET_ACCESS_KEY,
            region_name="auto",
        )
    return _client


def _decode(data_uri: str) -> bytes:
    if not data_uri.startswith("data:image/") or ";base64," not in data_uri:
        raise ImageError("Formato immagine non valido")
    payload = data_uri.split(";base64,", 1)[1]
    if len(payload) > MAX_INPUT_BYTES * 4 // 3 + 4:
        raise ImageError("Foto troppo grande (massimo 10 MB)")
    try:
        return base64.b64decode(payload, validate=False)
    except (binascii.Error, ValueError):
        raise ImageError("Immagine danneggiata")


def _jpeg(img: Image.Image, max_side: int, quality: int) -> bytes:
    copy = img.copy()
    copy.thumbnail((max_side, max_side), Image.LANCZOS)
    out = io.BytesIO()
    copy.save(out, format="JPEG", quality=quality, optimize=True, progressive=True)
    return out.getvalue()


def _open(raw: bytes) -> Image.Image:
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise ImageError("Immagine non leggibile")
    img = ImageOps.exif_transpose(img)  # photos from phones are often rotated via EXIF
    if img.mode not in ("RGB", "L"):
        background = Image.new("RGB", img.size, (255, 255, 255))
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGBA")
            background.paste(img, mask=img.split()[-1])
            img = background
        else:
            img = img.convert("RGB")
    return img


def _data_uri(jpeg: bytes) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()


def _upload(key: str, body: bytes) -> str:
    _s3().put_object(Bucket=R2_BUCKET, Key=key, Body=body, ContentType="image/jpeg",
                     CacheControl="public, max-age=31536000, immutable")
    return f"{R2_PUBLIC_URL}/{key}"


def is_ours(url: str) -> bool:
    return bool(R2_PUBLIC_URL) and isinstance(url, str) and url.startswith(R2_PUBLIC_URL + "/")


def process_photos(photos: List[str], prefix: str,
                   existing: Optional[List[Tuple[str, str]]] = None) -> Tuple[List[str], List[str]]:
    """Return (images, thumbnails) for up to MAX_PHOTOS photos.

    `existing` pairs (image, thumbnail) of the listing being edited: photos the app sends
    back unchanged keep their stored thumbnail.
    Blocking (Pillow, network): call through asyncio.to_thread.
    """
    known = {img: thumb for img, thumb in (existing or [])}
    images, thumbs = [], []
    for photo in photos[:MAX_PHOTOS]:
        if not isinstance(photo, str) or not photo:
            continue
        if known.get(photo):  # unchanged photo with its thumbnail already made
            images.append(photo)
            thumbs.append(known[photo])
            continue
        if photo.startswith("http"):
            if not is_ours(photo):
                raise ImageError("Le foto devono essere caricate dall'app")
            images.append(photo)
            thumbs.append(photo)
            continue
        img = _open(_decode(photo))
        full, small = _jpeg(img, FULL_SIZE, 82), _jpeg(img, THUMB_SIZE, 72)
        if r2_enabled():
            name = uuid.uuid4().hex
            images.append(_upload(f"{prefix}/{name}.jpg", full))
            thumbs.append(_upload(f"{prefix}/{name}_thumb.jpg", small))
        else:
            images.append(_data_uri(full))
            thumbs.append(_data_uri(small))
    return images, thumbs


def process_avatar(photo: str, prefix: str) -> str:
    """One small square-ish picture (max 480 px). Blocking: call through asyncio.to_thread."""
    small = _jpeg(_open(_decode(photo)), THUMB_SIZE, 75)
    if r2_enabled():
        return _upload(f"{prefix}/{uuid.uuid4().hex}.jpg", small)
    return _data_uri(small)


def delete_photos(urls: List[str]):
    """Best effort: remove photos of a deleted listing from the bucket."""
    if not r2_enabled():
        return
    keys = [{"Key": u[len(R2_PUBLIC_URL) + 1:]} for u in urls if is_ours(u)]
    if not keys:
        return
    try:
        _s3().delete_objects(Bucket=R2_BUCKET, Delete={"Objects": keys, "Quiet": True})
    except Exception as e:  # a leftover file costs fractions of a cent: never block the user
        logger.error(f"Eliminazione foto da R2 fallita: {e}")
