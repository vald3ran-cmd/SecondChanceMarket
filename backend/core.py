"""Shared setup: configuration, database, FastAPI app and router, email, push, auth helpers."""
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import HTMLResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Dict
import uuid
import secrets
from datetime import datetime, timezone, timedelta
from jose import jwt, JWTError
from passlib.context import CryptContext
import math
import re
import html
import time
import json
import asyncio
from collections import defaultdict, deque
import resend
from pymongo.errors import DuplicateKeyError

import media
import push

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger("server")

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url, serverSelectionTimeoutMS=10000)


class _Database:
    """Lets every module use `db` while tests can swap the database with set_db()."""
    def __init__(self, target):
        object.__setattr__(self, "_target", target)

    def __getattr__(self, name):
        return getattr(object.__getattribute__(self, "_target"), name)


db = _Database(client[os.environ.get('DB_NAME', 'second_chance_market')])


def set_db(database):
    object.__setattr__(db, "_target", database)

JWT_SECRET = os.environ.get('JWT_SECRET')
if not JWT_SECRET:
    # Never fall back to a secret written in the code: anyone could forge tokens.
    # A random secret keeps the API safe, but logs users out on every restart.
    JWT_SECRET = secrets.token_urlsafe(48)
    logger.error("JWT_SECRET non impostato: uso un segreto casuale. Impostalo nelle variabili d'ambiente.")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 72

STRIPE_API_KEY = os.environ.get('STRIPE_API_KEY')
STRIPE_WEBHOOK_SECRET = os.environ.get('STRIPE_WEBHOOK_SECRET', '')
# Events of connected accounts (account.updated) come from a separate "Connect" endpoint
# in the Stripe dashboard, which has its own signing secret.
STRIPE_CONNECT_WEBHOOK_SECRET = os.environ.get('STRIPE_CONNECT_WEBHOOK_SECRET', '')
RESEND_API_KEY = os.environ.get('RESEND_API_KEY')

# Public URL of this API, used for Stripe return pages (never taken from the client).
# Render sets RENDER_EXTERNAL_URL to the address of the running service.
PUBLIC_BASE_URL = (os.environ.get('PUBLIC_BASE_URL') or os.environ.get('RENDER_EXTERNAL_URL')
                   or 'https://secondchancemarket-api.onrender.com').rstrip('/')

# How long a listing stays reserved for a buyer during checkout.
# Stripe requires a Checkout Session to last at least 30 minutes.
CHECKOUT_RESERVATION_MINUTES = 31

# Setup Resend
resend.api_key = RESEND_API_KEY
SUPPORT_EMAIL = os.environ.get('SUPPORT_EMAIL', 'support@secondchancemarket.store')

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

app = FastAPI()
api_router = APIRouter(prefix="/api")


EMAIL_RE = re.compile(r"^[^@\s<>\"']+@[^@\s<>\"']+\.[^@\s<>\"']+$")


def esc(value) -> str:
    """Escape user-provided text before putting it in HTML (emails, pages)."""
    return html.escape(str(value or ""), quote=True)


# --- Simple in-memory rate limiter (single Render instance) ---
_rate_buckets: Dict[str, deque] = defaultdict(deque)


def rate_limit(name: str, max_calls: int, per_seconds: int):
    async def _limit(request: Request):
        # Render sits behind Cloudflare: prefer the headers it sets, then the first X-Forwarded-For entry.
        forwarded = request.headers.get("x-forwarded-for", "")
        ip = (request.headers.get("cf-connecting-ip")
              or request.headers.get("true-client-ip")
              or (forwarded.split(",")[0].strip() if forwarded else "")
              or (request.client.host if request.client else "unknown"))
        key = f"{name}:{ip}"
        now = time.monotonic()
        bucket = _rate_buckets[key]
        while bucket and now - bucket[0] > per_seconds:
            bucket.popleft()
        if len(bucket) >= max_calls:
            raise HTTPException(status_code=429, detail="Troppi tentativi. Riprova tra qualche minuto.")
        bucket.append(now)
    return _limit

# --- Stripe Setup ---
import stripe

# --- Constants ---
CATEGORIES = ["Elettronica", "Abbigliamento", "Casa & Arredamento", "Sport & Tempo Libero", "Libri & Media", "Altro"]
CONDITIONS = ["Nuovo", "Come nuovo", "Buono", "Discreto", "Da riparare"]

# Buyer protection: the buyer pays price + fee, the seller receives the whole price.
# The app shows the same amount before paying (src/fees.ts): keep the two in step.
BUYER_FEE_FIXED_CENTS = 70
BUYER_FEE_PERCENT = 5


def buyer_fee_cents(price_cents: int) -> int:
    return BUYER_FEE_FIXED_CENTS + (price_cents * BUYER_FEE_PERCENT + 50) // 100


# Escrow: the buyer's money stays on the SCM Stripe account until the item is handed over.
# After the seller marks the item as handed over, the buyer has this many days to confirm
# or open a dispute; then the money is released to the seller automatically.
AUTO_RELEASE_DAYS = int(os.environ.get('AUTO_RELEASE_DAYS', '3'))
# Payout states of a sale (transactions.payout_status)
# Shipped parcels: counted from the day the seller ships, since the arrival is not known.
SHIPPING_RELEASE_DAYS = int(os.environ.get('SHIPPING_RELEASE_DAYS', '14'))
PAYOUT_HELD = "held"                # paid, waiting for the handover
PAYOUT_HANDED_OVER = "handed_over"  # seller says handed over, auto-release scheduled
PAYOUT_RELEASING = "releasing"      # transfer to the seller in progress
PAYOUT_RELEASED = "released"        # money transferred to the seller's Stripe account
PAYOUT_DISPUTED = "disputed"        # buyer opened a dispute: frozen until an admin decides
PAYOUT_REFUNDED = "refunded"        # money returned to the buyer
# Older sales (before escrow): "transferred" (destination charge), "to_pay", "paid_manually"
PAYOUT_OPEN_STATES = [PAYOUT_HELD, PAYOUT_HANDED_OVER, PAYOUT_RELEASING, PAYOUT_DISPUTED]

# --- Italian Macro Areas ---
MACRO_AREAS: List[Dict] = [
    {"regione": "Lombardia", "province": [
        {"nome": "Milano", "lat": 45.4642, "lng": 9.1900},
        {"nome": "Brescia", "lat": 45.5416, "lng": 10.2118},
        {"nome": "Bergamo", "lat": 45.6983, "lng": 9.6773},
        {"nome": "Monza e Brianza", "lat": 45.5845, "lng": 9.2744},
        {"nome": "Como", "lat": 45.8080, "lng": 9.0852},
        {"nome": "Varese", "lat": 45.8206, "lng": 8.8257},
        {"nome": "Pavia", "lat": 45.1847, "lng": 9.1582},
        {"nome": "Cremona", "lat": 45.1333, "lng": 10.0167},
        {"nome": "Mantova", "lat": 45.1564, "lng": 10.7914},
        {"nome": "Lecco", "lat": 45.8566, "lng": 9.3976},
        {"nome": "Lodi", "lat": 45.3138, "lng": 9.5035},
        {"nome": "Sondrio", "lat": 46.1699, "lng": 9.8788},
    ]},
    {"regione": "Lazio", "province": [
        {"nome": "Roma", "lat": 41.9028, "lng": 12.4964},
        {"nome": "Latina", "lat": 41.4676, "lng": 12.9037},
        {"nome": "Frosinone", "lat": 41.6400, "lng": 13.3500},
        {"nome": "Viterbo", "lat": 42.4201, "lng": 12.1085},
        {"nome": "Rieti", "lat": 42.4039, "lng": 12.8567},
    ]},
    {"regione": "Campania", "province": [
        {"nome": "Napoli", "lat": 40.8518, "lng": 14.2681},
        {"nome": "Salerno", "lat": 40.6824, "lng": 14.7681},
        {"nome": "Caserta", "lat": 41.0742, "lng": 14.3322},
        {"nome": "Avellino", "lat": 40.9146, "lng": 14.7906},
        {"nome": "Benevento", "lat": 41.1297, "lng": 14.7819},
    ]},
    {"regione": "Piemonte", "province": [
        {"nome": "Torino", "lat": 45.0703, "lng": 7.6869},
        {"nome": "Novara", "lat": 45.4493, "lng": 8.6218},
        {"nome": "Alessandria", "lat": 44.9123, "lng": 8.6151},
        {"nome": "Cuneo", "lat": 44.3842, "lng": 7.5426},
        {"nome": "Asti", "lat": 44.9004, "lng": 8.2069},
        {"nome": "Biella", "lat": 45.5629, "lng": 8.0583},
        {"nome": "Verbano-Cusio-Ossola", "lat": 46.1428, "lng": 8.2728},
        {"nome": "Vercelli", "lat": 45.3220, "lng": 8.4186},
    ]},
    {"regione": "Veneto", "province": [
        {"nome": "Venezia", "lat": 45.4408, "lng": 12.3155},
        {"nome": "Verona", "lat": 45.4384, "lng": 10.9916},
        {"nome": "Padova", "lat": 45.4064, "lng": 11.8768},
        {"nome": "Treviso", "lat": 45.6669, "lng": 12.2430},
        {"nome": "Vicenza", "lat": 45.5455, "lng": 11.5354},
        {"nome": "Belluno", "lat": 46.1403, "lng": 12.2168},
        {"nome": "Rovigo", "lat": 45.0700, "lng": 11.7900},
    ]},
    {"regione": "Emilia-Romagna", "province": [
        {"nome": "Bologna", "lat": 44.4949, "lng": 11.3426},
        {"nome": "Modena", "lat": 44.6471, "lng": 10.9252},
        {"nome": "Parma", "lat": 44.8015, "lng": 10.3279},
        {"nome": "Reggio Emilia", "lat": 44.6989, "lng": 10.6310},
        {"nome": "Ravenna", "lat": 44.4184, "lng": 12.2035},
        {"nome": "Rimini", "lat": 44.0594, "lng": 12.5683},
        {"nome": "Forlì-Cesena", "lat": 44.2227, "lng": 12.0408},
        {"nome": "Ferrara", "lat": 44.8381, "lng": 11.6198},
        {"nome": "Piacenza", "lat": 45.0526, "lng": 9.6930},
    ]},
    {"regione": "Toscana", "province": [
        {"nome": "Firenze", "lat": 43.7696, "lng": 11.2558},
        {"nome": "Pisa", "lat": 43.7228, "lng": 10.4017},
        {"nome": "Livorno", "lat": 43.5485, "lng": 10.3106},
        {"nome": "Siena", "lat": 43.3188, "lng": 11.3308},
        {"nome": "Arezzo", "lat": 43.4633, "lng": 11.8798},
        {"nome": "Lucca", "lat": 43.8429, "lng": 10.5027},
        {"nome": "Prato", "lat": 43.8777, "lng": 11.1026},
        {"nome": "Grosseto", "lat": 42.7602, "lng": 11.1135},
        {"nome": "Pistoia", "lat": 43.9335, "lng": 10.9179},
        {"nome": "Massa-Carrara", "lat": 44.0354, "lng": 10.1395},
    ]},
    {"regione": "Sicilia", "province": [
        {"nome": "Palermo", "lat": 38.1157, "lng": 13.3615},
        {"nome": "Catania", "lat": 37.5079, "lng": 15.0830},
        {"nome": "Messina", "lat": 38.1937, "lng": 15.5542},
        {"nome": "Siracusa", "lat": 37.0755, "lng": 15.2866},
        {"nome": "Trapani", "lat": 38.0174, "lng": 12.5140},
        {"nome": "Agrigento", "lat": 37.3111, "lng": 13.5766},
        {"nome": "Ragusa", "lat": 36.9282, "lng": 14.7322},
        {"nome": "Caltanissetta", "lat": 37.4879, "lng": 14.0604},
        {"nome": "Enna", "lat": 37.5675, "lng": 14.2794},
    ]},
    {"regione": "Puglia", "province": [
        {"nome": "Bari", "lat": 41.1171, "lng": 16.8719},
        {"nome": "Lecce", "lat": 40.3516, "lng": 18.1750},
        {"nome": "Taranto", "lat": 40.4644, "lng": 17.2470},
        {"nome": "Foggia", "lat": 41.4622, "lng": 15.5447},
        {"nome": "Brindisi", "lat": 40.6328, "lng": 17.9418},
        {"nome": "Barletta-Andria-Trani", "lat": 41.3215, "lng": 16.2697},
    ]},
    {"regione": "Sardegna", "province": [
        {"nome": "Cagliari", "lat": 39.2238, "lng": 9.1217},
        {"nome": "Sassari", "lat": 40.7259, "lng": 8.5568},
        {"nome": "Nuoro", "lat": 40.3211, "lng": 9.3300},
        {"nome": "Oristano", "lat": 39.9062, "lng": 8.5885},
        {"nome": "Sud Sardegna", "lat": 39.5088, "lng": 8.8963},
    ]},
    {"regione": "Calabria", "province": [
        {"nome": "Cosenza", "lat": 39.3088, "lng": 16.2503},
        {"nome": "Catanzaro", "lat": 38.9108, "lng": 16.5872},
        {"nome": "Reggio Calabria", "lat": 38.1111, "lng": 15.6472},
        {"nome": "Crotone", "lat": 39.0841, "lng": 17.1228},
        {"nome": "Vibo Valentia", "lat": 38.6730, "lng": 16.1006},
    ]},
    {"regione": "Liguria", "province": [
        {"nome": "Genova", "lat": 44.4056, "lng": 8.9463},
        {"nome": "Savona", "lat": 44.3092, "lng": 8.4772},
        {"nome": "La Spezia", "lat": 44.1025, "lng": 9.8240},
        {"nome": "Imperia", "lat": 43.8896, "lng": 8.0399},
    ]},
    {"regione": "Marche", "province": [
        {"nome": "Ancona", "lat": 43.6158, "lng": 13.5189},
        {"nome": "Pesaro e Urbino", "lat": 43.9098, "lng": 12.9131},
        {"nome": "Macerata", "lat": 43.2991, "lng": 13.4534},
        {"nome": "Ascoli Piceno", "lat": 42.8534, "lng": 13.5749},
        {"nome": "Fermo", "lat": 43.1601, "lng": 13.7154},
    ]},
    {"regione": "Abruzzo", "province": [
        {"nome": "L'Aquila", "lat": 42.3498, "lng": 13.3995},
        {"nome": "Pescara", "lat": 42.4618, "lng": 14.2146},
        {"nome": "Chieti", "lat": 42.3510, "lng": 14.1677},
        {"nome": "Teramo", "lat": 42.6589, "lng": 13.7042},
    ]},
    {"regione": "Friuli Venezia Giulia", "province": [
        {"nome": "Trieste", "lat": 45.6495, "lng": 13.7768},
        {"nome": "Udine", "lat": 46.0711, "lng": 13.2346},
        {"nome": "Pordenone", "lat": 45.9564, "lng": 12.6615},
        {"nome": "Gorizia", "lat": 45.9412, "lng": 13.6218},
    ]},
    {"regione": "Umbria", "province": [
        {"nome": "Perugia", "lat": 43.1107, "lng": 12.3908},
        {"nome": "Terni", "lat": 42.5636, "lng": 12.6427},
    ]},
    {"regione": "Basilicata", "province": [
        {"nome": "Potenza", "lat": 40.6404, "lng": 15.8056},
        {"nome": "Matera", "lat": 40.6664, "lng": 16.6044},
    ]},
    {"regione": "Trentino-Alto Adige", "province": [
        {"nome": "Trento", "lat": 46.0748, "lng": 11.1217},
        {"nome": "Bolzano", "lat": 46.4983, "lng": 11.3548},
    ]},
    {"regione": "Molise", "province": [
        {"nome": "Campobasso", "lat": 41.5608, "lng": 14.6685},
        {"nome": "Isernia", "lat": 41.5961, "lng": 14.2325},
    ]},
    {"regione": "Valle d'Aosta", "province": [
        {"nome": "Aosta", "lat": 45.7370, "lng": 7.3151},
    ]},
]


# --- Email Service ---
def send_email(to: str, subject: str, html: str):
    """Send email using Resend"""
    try:
        params = {
            "from": "Second Chance Market <noreply@secondchancemarket.store>",
            "to": [to],
            "subject": subject,
            "html": html,
        }
        response = resend.Emails.send(params)
        logger.info(f"Email sent to {to}: {response}")
        return response
    except Exception as e:
        logger.error(f"Failed to send email to {to}: {e}")
        return None

def send_verification_email(to: str, name: str, token: str):
    """Send email verification link"""
    # Served by this API (secondchancemarket.store has no verification page).
    verification_url = f"{PUBLIC_BASE_URL}/verify-email?token={token}"
    html = f"""
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2D5A3D;">Benvenuto su Second Chance Market!</h2>
        <p>Ciao <strong>{esc(name)}</strong>,</p>
        <p>Grazie per esserti registrato! Per completare la registrazione, conferma il tuo indirizzo email cliccando il pulsante qui sotto:</p>
        <div style="text-align: center; margin: 30px 0;">
            <a href="{verification_url}" style="background-color: #2D5A3D; color: white; padding: 12px 30px; text-decoration: none; border-radius: 25px; font-weight: bold;">
                Verifica Email
            </a>
        </div>
        <p style="color: #666; font-size: 14px;">Se il pulsante non funziona, copia e incolla questo link nel browser:</p>
        <p style="color: #666; font-size: 12px; word-break: break-all;">{verification_url}</p>
        <p style="color: #666; font-size: 14px;">Il link scade tra 24 ore.</p>
        <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
        <p style="color: #999; font-size: 12px;">Se non hai creato un account su Second Chance Market, ignora questa email.</p>
    </div>
    """
    return send_email(to, "Verifica il tuo indirizzo email - Second Chance Market", html)

def send_password_reset_email(to: str, name: str, token: str):
    """Send password reset link"""
    # Deep link per aprire direttamente l'app mobile
    reset_url = f"secondchancemarket://reset-password?token={token}"
    # Fallback web URL per chi non ha l'app installata
    web_url = f"https://secondchancemarket.store/reset-password?token={token}"
    html = f"""
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2D5A3D;">Recupero Password</h2>
        <p>Ciao <strong>{esc(name)}</strong>,</p>
        <p>Hai richiesto di reimpostare la tua password. Clicca il pulsante qui sotto per crearne una nuova:</p>
        <div style="text-align: center; margin: 30px 0;">
            <a href="{reset_url}" style="background-color: #2D5A3D; color: white; padding: 12px 30px; text-decoration: none; border-radius: 25px; font-weight: bold;">
                Apri App e Reimposta Password
            </a>
        </div>
        <p style="color: #666; font-size: 14px;">Se hai l'app installata, il link sopra la aprirà direttamente.</p>
        <p style="color: #666; font-size: 14px;">Altrimenti, usa questo link web:</p>
        <p style="color: #666; font-size: 12px; word-break: break-all;"><a href="{web_url}">{web_url}</a></p>
        <p style="color: #666; font-size: 14px;">Il link scade tra 1 ora.</p>
        <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
        <p style="color: #999; font-size: 12px;">Se non hai richiesto il recupero password, ignora questa email. La tua password rimarrà invariata.</p>
    </div>
    """
    return send_email(to, "Recupero Password - Second Chance Market", html)

def send_transaction_complete_email(to: str, buyer_name: str, seller_name: str, listing_title: str, is_buyer: bool):
    """Send transaction complete notification"""
    role = "acquistato" if is_buyer else "venduto"
    other_party = seller_name if is_buyer else buyer_name
    html = f"""
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2D5A3D;">Transazione Completata!</h2>
        <p>Ciao,</p>
        <p>La transazione per <strong>"{esc(listing_title)}"</strong> è stata completata con successo!</p>
        <p>Hai {role} questo articolo {"da" if is_buyer else "a"} <strong>{esc(other_party)}</strong>.</p>
        <p>Ora puoi comunicare con {"il venditore" if is_buyer else "l'acquirente"} tramite la chat nell'app per organizzare la consegna.</p>
        <div style="background-color: #f5f5f5; padding: 15px; border-radius: 10px; margin: 20px 0;">
            <p style="margin: 0; color: #666;">Non dimenticare di lasciare una valutazione dopo aver completato lo scambio!</p>
        </div>
        <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
        <p style="color: #999; font-size: 12px;">Grazie per usare Second Chance Market!</p>
    </div>
    """
    return send_email(to, f"Transazione Completata: {listing_title}", html)

def notify(user_id: str, title: str, body: str, data: Optional[dict] = None):
    """Push notification to every device of the user (background, never raises)."""
    push.send_push(db, user_id, title, body, data)


# --- Auth Helpers ---
def create_token(user_id: str, email: str) -> str:
    payload = {
        "sub": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRE_HOURS)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Token non valido")
        user = await db.users.find_one({"id": user_id}, {"_id": 0})
        if not user:
            raise HTTPException(status_code=401, detail="Utente non trovato")
        return user
    except JWTError:
        raise HTTPException(status_code=401, detail="Token scaduto o non valido")

def needs_email_confirmation(user: dict) -> bool:
    """Only accounts created since this rule exists carry the flag: older ones keep working."""
    return bool(user.get("email_confirmation_required")) and not user.get("email_verified")

async def get_confirmed_user(user=Depends(get_current_user)):
    """Logged-in user who may publish, write and buy."""
    if needs_email_confirmation(user):
        raise HTTPException(status_code=403, detail="Prima conferma la tua email: apri il link che ti abbiamo inviato "
                                                    "(controlla anche lo spam).")
    return user

def haversine_distance(lat1, lon1, lat2, lon2):
    R = 6371
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat/2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon/2)**2
    c = 2 * math.asin(math.sqrt(a))
    return R * c

def find_province_coords(regione: str, provincia: str):
    for area in MACRO_AREAS:
        if area["regione"] == regione:
            for prov in area["province"]:
                if prov["nome"] == provincia:
                    return prov["lat"], prov["lng"]
    return 41.9028, 12.4964  # Default Roma

