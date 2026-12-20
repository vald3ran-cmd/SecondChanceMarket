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
logger = logging.getLogger(__name__)

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url, serverSelectionTimeoutMS=10000)
db = client[os.environ.get('DB_NAME', 'second_chance_market')]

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
PUBLIC_BASE_URL = os.environ.get(
    'PUBLIC_BASE_URL', 'https://secondchancemarket-api-6o7y.onrender.com'
).rstrip('/')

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
COMMISSION_RATE = 0.05

# Escrow: the buyer's money stays on the SCM Stripe account until the item is handed over.
# After the seller marks the item as handed over, the buyer has this many days to confirm
# or open a dispute; then the money is released to the seller automatically.
AUTO_RELEASE_DAYS = int(os.environ.get('AUTO_RELEASE_DAYS', '3'))
# Payout states of a sale (transactions.payout_status)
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

# --- Models ---
class UserRegister(BaseModel):
    name: str
    email: str
    password: str
    paese: str = ""  # Country (international)
    citta: str = ""  # City (international)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    regione: str = ""  # Kept for backwards compatibility (Italy)
    provincia: str = ""  # Kept for backwards compatibility (Italy)
    accepted_privacy: bool = False
    accepted_rules: bool = False

class UserLogin(BaseModel):
    email: str
    password: str

class LocationUpdate(BaseModel):
    latitude: float
    longitude: float
    neighborhood: str = ""
    paese: str = ""  # Country (international)
    citta: str = ""  # City (international)
    regione: str = ""  # Kept for backwards compatibility
    provincia: str = ""  # Kept for backwards compatibility

class ListingCreate(BaseModel):
    title: str
    description: str
    price: float
    category: str
    condition: str
    images: List[str] = []
    latitude: Optional[float] = None
    longitude: Optional[float] = None

class ListingUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    price: Optional[float] = None
    category: Optional[str] = None
    condition: Optional[str] = None
    images: Optional[List[str]] = None

class MessageCreate(BaseModel):
    text: str

class PurchaseRequest(BaseModel):
    listing_id: str
    origin_url: str = ""  # ignored: kept for older app versions
    offer_id: Optional[str] = None  # pay the price of an accepted offer

class PasswordResetRequest(BaseModel):
    email: str

class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str

class ReportCreate(BaseModel):
    reported_type: str  # "user" or "listing"
    reported_id: str
    reason: str
    description: str = ""

class RatingCreate(BaseModel):
    transaction_id: str
    rating: int  # 1-5
    comment: str = ""

class AvatarUpdate(BaseModel):
    avatar: str  # Base64 encoded image

class ValuationRequest(BaseModel):
    images: List[str]  # Base64 encoded images
    category: str
    dating: str  # es: "anni 60", "2010", "sconosciuto"
    condition: str  # es: "nuovo", "buone condizioni", "da restaurare"
    description: str
    brand: str = ""
    origin_url: str  # Per redirect dopo pagamento Stripe

class ValuationMessage(BaseModel):
    text: str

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
        # Default coordinates (Rome)
        lat, lng = 41.9028, 12.4964
    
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
        "listings_count": listings_count,
        "sales_count": sales_count
    }

# --- Listing Routes ---
MAX_PRICE = 100000


def validate_listing_fields(title: Optional[str], description: Optional[str], price: Optional[float]):
    if title is not None and not (1 <= len(title.strip()) <= 120):
        raise HTTPException(status_code=400, detail="Il titolo deve avere tra 1 e 120 caratteri")
    if description is not None and len(description) > 5000:
        raise HTTPException(status_code=400, detail="Descrizione troppo lunga")
    if price is not None and (not math.isfinite(price) or price < 1 or price > MAX_PRICE):
        raise HTTPException(status_code=400, detail="Il prezzo deve essere tra 1 e 100.000 €")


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


def payouts_ready(user: Optional[dict]) -> bool:
    """A seller can be paid only with a Stripe account that can receive transfers."""
    return bool(user and user.get("stripe_account_id") and user.get("stripe_charges_enabled"))


SELLER_NOT_READY = ("Per vendere devi prima attivare gli incassi con Stripe: "
                    "vai su Profilo > Incassi e pagamenti.")


@api_router.post("/listings")
async def create_listing(data: ListingCreate, user=Depends(get_current_user)):
    # SCM never keeps money for sellers by hand: selling requires Stripe Connect.
    if not payouts_ready(user):
        raise HTTPException(status_code=403, detail=SELLER_NOT_READY)
    if data.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail="Categoria non valida")
    if data.condition not in CONDITIONS:
        raise HTTPException(status_code=400, detail="Condizione non valida")
    validate_listing_fields(data.title, data.description, data.price)
    listing_id = str(uuid.uuid4())
    images, thumbnails = await _store_photos(data.images, listing_id)
    listing = {
        "id": listing_id,
        "title": data.title,
        "description": data.description,
        "price": data.price,
        "category": data.category,
        "condition": data.condition,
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
    if seller_id:
        query["seller_id"] = seller_id
        # A seller's page also shows what is reserved or already sold
        query["status"] = {"$in": ["active", "reserved", "sold"]}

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
            l["distance_km"] = round(d, 1)
            nearby.append(l)
    return light(nearby[skip:skip + limit])

@api_router.get("/listings/{listing_id}")
async def get_listing(listing_id: str):
    await release_expired_reservations()
    listing = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    if not listing:
        raise HTTPException(status_code=404, detail="Annuncio non trovato")
    return listing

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
    update_data = {k: v for k, v in data.dict().items() if v is not None}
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
    await asyncio.to_thread(media.delete_photos, listing.get("images", []) + listing.get("thumbnails", []))
    return {"message": "Annuncio eliminato"}

# --- Stripe Payment Routes ---
def _parse_dt(value: str) -> datetime:
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def _release_reservation(listing_id: str, session_id: str):
    await db.listings.update_one(
        {"id": listing_id, "status": "reserved", "reserved_session_id": session_id},
        {"$set": {"status": "active"}, "$unset": {"reserved_by": "", "reserved_until": "", "reserved_session_id": ""}},
    )


async def _expire_payment(payment_tx: dict):
    await db.payment_transactions.update_one(
        {"id": payment_tx["id"], "payment_status": {"$ne": "paid"}},
        {"$set": {"payment_status": "expired", "status": "expired"}},
    )
    await _release_reservation(payment_tx["listing_id"], payment_tx["session_id"])


@api_router.post("/checkout/create")
async def create_checkout(data: PurchaseRequest, request: Request, user=Depends(get_current_user)):
    # origin_url from the client is ignored: return pages are served by this API.
    await release_expired_reservations()
    stripe.api_key = STRIPE_API_KEY
    now = datetime.now(timezone.utc)

    # The same buyer coming back to an open checkout gets the same Stripe page.
    existing = await db.payment_transactions.find_one({
        "listing_id": data.listing_id, "buyer_id": user["id"],
        "payment_status": {"$in": ["paid", "initiated"]}
    }, {"_id": 0})
    if existing and existing["payment_status"] == "paid":
        raise HTTPException(status_code=400, detail="Hai già acquistato questo articolo")
    if existing:
        try:
            old_session = stripe.checkout.Session.retrieve(existing["session_id"])
        except Exception as e:
            logger.error(f"Stripe retrieve failed: {e}")
            old_session = None
        if old_session is not None and old_session.payment_status == "paid":
            await _mark_paid_and_complete(existing, getattr(old_session, "payment_intent", None))
            raise HTTPException(status_code=400, detail="Hai già acquistato questo articolo")
        same_offer = existing.get("offer_id") == data.offer_id
        if old_session is not None and old_session.status == "open" and old_session.url and same_offer:
            return {"checkout_url": old_session.url, "session_id": existing["session_id"], "tx_id": existing["id"]}
        if old_session is not None and old_session.status == "open" and not same_offer:
            # Buyer switches between full price and an accepted offer: close the old payment page first.
            try:
                stripe.checkout.Session.expire(existing["session_id"])
            except Exception as e:
                logger.error(f"Stripe expire failed: {e}")
                raise HTTPException(status_code=409, detail="Hai già un pagamento aperto per questo articolo: "
                                                            "riprova tra qualche minuto")
        if old_session is not None:
            await _expire_payment(existing)
        else:
            raise HTTPException(status_code=503, detail="Pagamento temporaneamente non disponibile, riprova")

    listing = await db.listings.find_one({"id": data.listing_id}, {"_id": 0})
    if listing and listing.get("status") == "reserved":
        raise HTTPException(status_code=409, detail="Qualcuno sta già acquistando questo articolo. Riprova tra poco.")
    if not listing or listing.get("status") != "active":
        raise HTTPException(status_code=404, detail="Annuncio non disponibile")
    if listing["seller_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="Non puoi acquistare il tuo annuncio")
    seller = await db.users.find_one({"id": listing["seller_id"]}, {"_id": 0, "stripe_account_id": 1,
                                                                     "stripe_charges_enabled": 1})
    if not payouts_ready(seller):
        raise HTTPException(status_code=409, detail="Il venditore non ha ancora attivato gli incassi: "
                                                    "non è possibile acquistare questo articolo per ora.")
    price = listing["price"]
    if data.offer_id:
        offer = await db.offers.find_one({"id": data.offer_id, "listing_id": data.listing_id,
                                          "buyer_id": user["id"], "status": "accepted"}, {"_id": 0})
        if not offer or offer.get("expires_at", "") < now.isoformat():
            raise HTTPException(status_code=400, detail="L'offerta non è valida o è scaduta")
        price = offer["amount"]

    # Reserve the listing atomically: only one buyer at a time can pay for it.
    reserved_until = now + timedelta(minutes=CHECKOUT_RESERVATION_MINUTES)
    tx_id = str(uuid.uuid4())
    reserved = await db.listings.update_one(
        {"id": data.listing_id, "status": "active"},
        {"$set": {"status": "reserved", "reserved_by": user["id"],
                  "reserved_until": reserved_until.isoformat(), "reserved_session_id": f"pending:{tx_id}"}},
    )
    if reserved.modified_count != 1:
        raise HTTPException(status_code=409, detail="Qualcuno sta già acquistando questo articolo. Riprova tra poco.")

    # Commission model: the buyer pays only the price; SCM keeps COMMISSION_RATE
    # from the seller's amount, Stripe fees included (paid by SCM out of the commission).
    price_cents = int(round(price * 100))
    fee_cents = int(round(price_cents * COMMISSION_RATE))
    commission = fee_cents / 100
    total = price_cents / 100
    seller_net = (price_cents - fee_cents) / 100

    # Escrow (separate charges and transfers): the payment lands on the SCM account and is
    # transferred to the seller only after the handover (see _release_payout).
    connect_account = seller["stripe_account_id"]
    payment_intent_data = {"metadata": {"tx_id": tx_id, "listing_id": data.listing_id},
                           "transfer_group": tx_id}

    success_url = f"{PUBLIC_BASE_URL}/payment-success?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{PUBLIC_BASE_URL}/payment-cancel"

    metadata = {
        "tx_id": tx_id,
        "listing_id": data.listing_id,
        "buyer_id": user["id"],
        "seller_id": listing["seller_id"],
        "commission": str(commission),
        "payout_mode": "escrow",
    }

    try:
        session = stripe.checkout.Session.create(
            payment_method_types=['card'],
            line_items=[{
                'price_data': {
                    'currency': 'eur',
                    'product_data': {
                        'name': listing["title"],
                        'description': 'Acquisto su Second Chance Market',
                    },
                    'unit_amount': price_cents,  # Stripe uses cents
                },
                'quantity': 1,
            }],
            mode='payment',
            payment_intent_data=payment_intent_data,
            success_url=success_url,
            cancel_url=cancel_url,
            metadata=metadata,
            expires_at=int((now + timedelta(minutes=CHECKOUT_RESERVATION_MINUTES)).timestamp()),
        )
    except Exception as e:
        logger.error(f"Stripe checkout creation failed: {e}")
        await db.listings.update_one(
            {"id": data.listing_id, "status": "reserved", "reserved_session_id": f"pending:{tx_id}"},
            {"$set": {"status": "active"}, "$unset": {"reserved_by": "", "reserved_until": "", "reserved_session_id": ""}},
        )
        raise HTTPException(status_code=500, detail="Errore nella creazione del pagamento")

    await db.listings.update_one(
        {"id": data.listing_id, "reserved_session_id": f"pending:{tx_id}"},
        {"$set": {"reserved_session_id": session.id}},
    )

    payment_tx = {
        "id": tx_id,
        "session_id": session.id,
        "listing_id": data.listing_id,
        "listing_title": listing["title"],
        "listing_image": _cover(listing),
        "buyer_id": user["id"],
        "buyer_name": user["name"],
        "seller_id": listing["seller_id"],
        "seller_name": listing.get("seller_name", ""),
        "price": price,
        "list_price": listing["price"],
        "offer_id": data.offer_id,
        "commission": commission,
        "total": total,
        "seller_net": seller_net,
        "payout_mode": "escrow",
        "seller_stripe_account": connect_account,
        "currency": "eur",
        "payment_status": "initiated",
        "status": "pending",
        "created_at": now.isoformat()
    }
    await db.payment_transactions.insert_one(payment_tx)

    return {"checkout_url": session.url, "session_id": session.id, "tx_id": tx_id}


async def _mark_paid_and_complete(payment_tx: dict, payment_intent_id: Optional[str] = None):
    """Mark a payment as paid exactly once, then complete the purchase."""
    update = {"payment_status": "paid", "status": "completed", "paid_at": datetime.now(timezone.utc).isoformat()}
    if isinstance(payment_intent_id, str) and payment_intent_id:
        update["payment_intent_id"] = payment_intent_id
    result = await db.payment_transactions.update_one(
        {"id": payment_tx["id"], "payment_status": {"$ne": "paid"}},
        {"$set": update}
    )
    if result.modified_count == 1:
        payment_tx = {**payment_tx, **update}
        await _complete_purchase(payment_tx)


@api_router.get("/checkout/status/{session_id}")
async def check_payment_status(session_id: str, request: Request, user=Depends(get_current_user)):
    payment_tx = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
    if not payment_tx or user["id"] not in (payment_tx["buyer_id"], payment_tx["seller_id"]):
        raise HTTPException(status_code=404, detail="Transazione non trovata")

    if payment_tx["payment_status"] == "paid":
        return {"status": "complete", "payment_status": "paid", "tx_id": payment_tx["id"]}

    stripe.api_key = STRIPE_API_KEY

    try:
        checkout_session = stripe.checkout.Session.retrieve(session_id)
    except Exception as e:
        logger.error(f"Stripe status check failed: {e}")
        return {"status": payment_tx.get("status", "pending"), "payment_status": payment_tx["payment_status"], "tx_id": payment_tx["id"]}

    if checkout_session.payment_status == "paid":
        await _mark_paid_and_complete(payment_tx, getattr(checkout_session, "payment_intent", None))
        return {"status": "complete", "payment_status": "paid", "tx_id": payment_tx["id"]}

    if checkout_session.status == "expired":
        await _expire_payment(payment_tx)
        return {"status": "expired", "payment_status": "expired", "tx_id": payment_tx["id"]}

    return {"status": "pending", "payment_status": checkout_session.payment_status, "tx_id": payment_tx["id"]}

def _initial_payout_status(payout_mode: str) -> str:
    if payout_mode == "escrow":
        return PAYOUT_HELD
    if payout_mode == "stripe_connect":  # checkouts opened before escrow: already sent to the seller
        return "transferred"
    return "to_pay"


async def _refund_late_payment(payment_tx: dict):
    """The listing was sold to someone else while this payment was still open: give the money back."""
    stripe.api_key = STRIPE_API_KEY
    status = "refund_failed"
    try:
        pi = payment_tx.get("payment_intent_id") or await _payment_intent_for(payment_tx)
        stripe.Refund.create(payment_intent=pi, metadata={"tx_id": payment_tx["id"], "reason": "listing_already_sold"},
                             idempotency_key=f"late-refund-{payment_tx['id']}")
        status = "refunded"
    except Exception as e:
        logger.error(f"Rimborso automatico fallito per {payment_tx['id']}: {e}")
    await db.payment_transactions.update_one(
        {"id": payment_tx["id"]},
        {"$set": {"status": "conflict", "refund_status": status, "conflict_at": datetime.now(timezone.utc).isoformat()}},
    )
    buyer = await db.users.find_one({"id": payment_tx["buyer_id"]}, {"_id": 0, "email": 1, "name": 1})
    if buyer:
        send_email(buyer["email"], "Acquisto non completato: rimborso in corso",
                   f"<p>Ciao {esc(buyer.get('name'))},</p><p>\"{esc(payment_tx['listing_title'])}\" è stato venduto "
                   f"a un altro utente mentre completavi il pagamento. Ti rimborsiamo l'intero importo sulla carta "
                   f"usata: di solito arriva in 5-10 giorni lavorativi.</p>")
    if status == "refund_failed":
        send_email(SUPPORT_EMAIL, "Rimborso automatico fallito",
                   f"<p>Pagamento {esc(payment_tx['id'])} per \"{esc(payment_tx['listing_title'])}\" da rimborsare "
                   f"a mano: l'annuncio era già venduto.</p>")


async def _complete_purchase(payment_tx: dict):
    """Complete the purchase after successful payment: mark listing as sold, create transaction, create chat."""
    existing_tx = await db.transactions.find_one({"payment_tx_id": payment_tx["id"]})
    if existing_tx:
        return

    # Mark sold only if the listing is still reserved for this payment, or back on sale after the
    # reservation expired. If someone else reserved or bought it meanwhile, refund this payment.
    now_iso = datetime.now(timezone.utc).isoformat()
    sold = await db.listings.update_one(
        {"id": payment_tx["listing_id"], "$or": [
            {"status": "reserved", "reserved_session_id": payment_tx["session_id"]},
            {"status": "active"},
        ]},
        {"$set": {"status": "sold", "sold_at": now_iso, "sold_to": payment_tx["buyer_id"]},
         "$unset": {"reserved_by": "", "reserved_until": "", "reserved_session_id": ""}},
    )
    if sold.modified_count != 1:
        listing = await db.listings.find_one({"id": payment_tx["listing_id"]}, {"_id": 0, "sold_to": 1})
        if not (listing and listing.get("sold_to") == payment_tx["buyer_id"]):
            await _refund_late_payment(payment_tx)
            return

    payout_mode = payment_tx.get("payout_mode", "manual")
    tx_id = str(uuid.uuid4())
    transaction = {
        "id": tx_id,
        "payment_tx_id": payment_tx["id"],
        "session_id": payment_tx["session_id"],
        "payment_intent_id": payment_tx.get("payment_intent_id"),
        "listing_id": payment_tx["listing_id"],
        "listing_title": payment_tx["listing_title"],
        "listing_image": payment_tx.get("listing_image", ""),
        "buyer_id": payment_tx["buyer_id"],
        "buyer_name": payment_tx["buyer_name"],
        "seller_id": payment_tx["seller_id"],
        "seller_name": payment_tx.get("seller_name", ""),
        "seller_stripe_account": payment_tx.get("seller_stripe_account"),
        "price": payment_tx["price"],
        "list_price": payment_tx.get("list_price", payment_tx["price"]),
        "offer_id": payment_tx.get("offer_id"),
        "commission": payment_tx["commission"],
        "total": payment_tx["total"],
        "seller_net": payment_tx.get("seller_net", round(payment_tx["price"] - payment_tx["commission"], 2)),
        "payout_mode": payout_mode,
        "payout_status": _initial_payout_status(payout_mode),
        "status": "completed",
        "created_at": now_iso
    }
    try:
        await db.transactions.insert_one(transaction)
    except DuplicateKeyError:
        return  # Another request completed this purchase at the same time

    if payment_tx.get("offer_id"):
        await db.offers.update_one({"id": payment_tx["offer_id"]}, {"$set": {"status": "used"}})
    # Other buyers' open offers on this listing are closed: it's sold.
    await db.offers.update_many({"listing_id": payment_tx["listing_id"], "status": {"$in": ["pending", "accepted"]}},
                                {"$set": {"status": "closed"}})

    system_text = (f"Acquisto completato! Organizzatevi per il ritiro di \"{payment_tx['listing_title']}\". "
                   f"Il pagamento resta custodito da Second Chance Market: il venditore lo riceve dopo la consegna.")
    chat = await _attach_sale_chat(payment_tx, tx_id, system_text)
    notify(payment_tx["seller_id"], "Hai venduto!",
           f"\"{payment_tx['listing_title']}\" è stato pagato. Organizza la consegna in chat.",
           {"type": "chat", "chat_id": chat["id"]})


async def _attach_sale_chat(payment_tx: dict, tx_id: str, system_text: str):
    """Reuse the chat the buyer opened before buying, or open one, and link it to the sale."""
    listing = {"id": payment_tx["listing_id"], "title": payment_tx["listing_title"],
               "images": [payment_tx.get("listing_image", "")], "seller_id": payment_tx["seller_id"],
               "seller_name": payment_tx.get("seller_name", "")}
    buyer = {"id": payment_tx["buyer_id"], "name": payment_tx["buyer_name"]}
    chat = await _get_or_create_listing_chat(listing, buyer)
    await db.chats.update_one({"id": chat["id"]}, {"$set": {"transaction_id": tx_id}})
    await _push_message(chat["id"], _chat_message("system", "Second Chance Market", system_text))
    return chat


@api_router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    body = await request.body()
    signature = request.headers.get("Stripe-Signature", "")

    if not STRIPE_WEBHOOK_SECRET:
        # Without the secret anyone could fake a "paid" event: refuse everything.
        # Purchases are still confirmed by the app through /checkout/status.
        logger.error("Webhook Stripe rifiutato: STRIPE_WEBHOOK_SECRET non impostato")
        raise HTTPException(status_code=503, detail="Webhook non configurato")

    event = None
    for secret in (STRIPE_WEBHOOK_SECRET, STRIPE_CONNECT_WEBHOOK_SECRET):
        if not secret:
            continue
        try:
            event = stripe.Webhook.construct_event(body, signature, secret)
            break
        except Exception as e:
            last_error = e
    if event is None:
        logger.warning(f"Webhook Stripe con firma non valida: {last_error}")
        raise HTTPException(status_code=400, detail="Firma non valida")

    event_type = event["type"]
    session = event["data"]["object"]
    if event_type == "account.updated":
        acct = session
        await db.users.update_one({"stripe_account_id": acct["id"]}, {"$set": {
            "stripe_charges_enabled": bool(acct.get("charges_enabled")),
            "stripe_payouts_enabled": bool(acct.get("payouts_enabled")),
            "stripe_details_submitted": bool(acct.get("details_submitted")),
        }})
        return {"status": "ok"}
    if event_type == "charge.dispute.created":
        # Card chargeback: freeze the payout and tell the staff (Stripe debits SCM, not the seller).
        dispute = session
        pi = dispute.get("payment_intent")
        tx = await db.transactions.find_one({"payment_intent_id": pi}, {"_id": 0}) if pi else None
        if tx:
            await db.transactions.update_one(
                {"id": tx["id"], "payout_status": {"$in": [PAYOUT_HELD, PAYOUT_HANDED_OVER]}},
                {"$set": {"payout_status": PAYOUT_DISPUTED, "dispute": {
                    "reason": "Contestazione bancaria (chargeback)", "description": dispute.get("reason", ""),
                    "opened_by": "card_issuer", "opened_at": datetime.now(timezone.utc).isoformat(),
                    "status": "open", "stripe_dispute_id": dispute.get("id")}},
                 "$unset": {"auto_release_at": ""}},
            )
        send_email(SUPPORT_EMAIL, "Chargeback ricevuto su Stripe",
                   f"<p>Dispute {esc(dispute.get('id'))} — importo {(dispute.get('amount') or 0) / 100:.2f} € — "
                   f"vendita {esc(tx['id'] if tx else 'non trovata')}. Rispondi dalla dashboard Stripe.</p>")
        return {"status": "ok"}
    if event_type not in ("checkout.session.completed", "checkout.session.async_payment_succeeded",
                          "checkout.session.expired"):
        return {"status": "ignored"}

    session_id = session["id"]
    metadata = session.get("metadata") or {}

    # Listing purchase
    payment_tx = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
    if payment_tx:
        if event_type == "checkout.session.expired":
            await _expire_payment(payment_tx)
        elif session.get("payment_status") == "paid":
            await _mark_paid_and_complete(payment_tx, session.get("payment_intent"))
        return {"status": "ok"}

    # Valuation service
    valuation_id = metadata.get("valuation_id")
    if valuation_id and event_type != "checkout.session.expired" and session.get("payment_status") == "paid":
        await _activate_valuation(valuation_id, session_id)
    return {"status": "ok"}

# --- Escrow: handover, release to the seller, disputes ---
async def _payment_intent_for(tx: dict) -> str:
    """PaymentIntent id of a sale, from the stored value or from its Checkout Session."""
    if tx.get("payment_intent_id"):
        return tx["payment_intent_id"]
    session_id = tx.get("session_id")
    if not session_id and tx.get("payment_tx_id"):
        ptx = await db.payment_transactions.find_one({"id": tx["payment_tx_id"]}, {"_id": 0, "session_id": 1})
        session_id = ptx and ptx.get("session_id")
    if not session_id:
        raise RuntimeError("Sessione di pagamento non trovata")
    stripe.api_key = STRIPE_API_KEY
    session = stripe.checkout.Session.retrieve(session_id)
    pi = session.payment_intent if isinstance(session.payment_intent, str) else session.payment_intent.id
    for coll in (db.transactions, db.payment_transactions):
        await coll.update_one({"id": tx["id"]}, {"$set": {"payment_intent_id": pi}})
    return pi


async def _charge_for(tx: dict) -> str:
    stripe.api_key = STRIPE_API_KEY
    pi = stripe.PaymentIntent.retrieve(await _payment_intent_for(tx))
    charge = pi.latest_charge if isinstance(pi.latest_charge, str) else pi.latest_charge.id
    if not charge:
        raise RuntimeError("Addebito non trovato")
    return charge


async def _release_payout(tx: dict, allowed=(PAYOUT_HANDED_OVER,), by: str = "auto") -> dict:
    """Transfer seller_net to the seller's Stripe account. Safe to call twice: the state is
    claimed atomically and Stripe gets an idempotency key."""
    claimed = await db.transactions.find_one_and_update(
        {"id": tx["id"], "payout_status": {"$in": list(allowed)}},
        {"$set": {"payout_status": PAYOUT_RELEASING, "payout_previous_status": tx.get("payout_status")}},
        projection={"_id": 0},
    )
    if not claimed:
        return await db.transactions.find_one({"id": tx["id"]}, {"_id": 0})
    previous = claimed.get("payout_previous_status") or PAYOUT_HELD
    stripe.api_key = STRIPE_API_KEY
    try:
        destination = claimed.get("seller_stripe_account")
        if not destination:
            seller = await db.users.find_one({"id": claimed["seller_id"]}, {"_id": 0, "stripe_account_id": 1})
            destination = seller and seller.get("stripe_account_id")
        if not destination:
            raise RuntimeError("Il venditore non ha un account Stripe")
        transfer = stripe.Transfer.create(
            amount=int(round(claimed["seller_net"] * 100)),
            currency="eur",
            destination=destination,
            source_transaction=await _charge_for(claimed),
            transfer_group=claimed["payment_tx_id"],
            metadata={"transaction_id": claimed["id"], "listing_id": claimed["listing_id"]},
            idempotency_key=f"release-{claimed['id']}",
        )
    except Exception as e:
        logger.error(f"Trasferimento al venditore fallito per {claimed['id']}: {e}")
        await db.transactions.update_one(
            {"id": claimed["id"], "payout_status": PAYOUT_RELEASING},
            {"$set": {"payout_status": previous, "payout_error": str(e)[:300],
                      "payout_error_at": datetime.now(timezone.utc).isoformat()}},
        )
        return await db.transactions.find_one({"id": claimed["id"]}, {"_id": 0})
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.transactions.update_one(
        {"id": claimed["id"]},
        {"$set": {"payout_status": PAYOUT_RELEASED, "transfer_id": transfer.id, "released_at": now_iso,
                  "released_by": by},
         "$unset": {"payout_error": "", "payout_error_at": "", "auto_release_at": ""}},
    )
    seller = await db.users.find_one({"id": claimed["seller_id"]}, {"_id": 0, "email": 1, "name": 1})
    if seller:
        send_email(seller["email"], f"Pagamento sbloccato: {claimed['listing_title']}",
                   f"<p>Ciao {esc(seller.get('name'))},</p><p>Abbiamo trasferito {claimed['seller_net']:.2f} € per "
                   f"\"{esc(claimed['listing_title'])}\" sul tuo account Stripe. Arriveranno sul tuo conto "
                   f"con il prossimo bonifico di Stripe.</p>")
    await _post_system_message(claimed["id"], "Pagamento sbloccato: il venditore ha ricevuto il denaro. Grazie!")
    notify(claimed["seller_id"], "Pagamento sbloccato",
           f"{claimed['seller_net']:.2f} € per \"{claimed['listing_title']}\" sono sul tuo account Stripe.",
           {"type": "earnings"})
    return await db.transactions.find_one({"id": claimed["id"]}, {"_id": 0})


async def release_due_payouts():
    """Release every sale whose buyer did not confirm nor dispute within AUTO_RELEASE_DAYS."""
    now_iso = datetime.now(timezone.utc).isoformat()
    due = await db.transactions.find(
        {"payout_status": PAYOUT_HANDED_OVER, "auto_release_at": {"$lte": now_iso}}, {"_id": 0}
    ).to_list(200)
    for tx in due:
        await _release_payout(tx, by="auto")
    return len(due)


async def _payout_loop():
    while True:
        try:
            await release_due_payouts()
        except Exception as e:
            logger.error(f"Rilascio automatico pagamenti fallito: {e}")
        await asyncio.sleep(600)


async def _post_system_message(transaction_id: str, text: str):
    await db.chats.update_one({"transaction_id": transaction_id}, {"$push": {"messages": {
        "id": str(uuid.uuid4()), "sender_id": "system", "sender_name": "Second Chance Market",
        "text": text, "created_at": datetime.now(timezone.utc).isoformat()}}})


async def _get_party_transaction(transaction_id: str, user: dict) -> dict:
    tx = await db.transactions.find_one({"id": transaction_id}, {"_id": 0})
    if not tx or user["id"] not in (tx["buyer_id"], tx["seller_id"]):
        raise HTTPException(status_code=404, detail="Vendita non trovata")
    return tx


def _public_transaction(tx: dict, user: dict) -> dict:
    role = "buyer" if user["id"] == tx["buyer_id"] else "seller"
    status = tx.get("payout_status")
    return {
        **{k: v for k, v in tx.items() if k not in ("payment_intent_id", "seller_stripe_account", "transfer_id",
                                                     "payout_error", "payout_previous_status", "session_id")},
        "role": role,
        "can_hand_over": role == "seller" and status == PAYOUT_HELD,
        "can_confirm": role == "buyer" and status in (PAYOUT_HELD, PAYOUT_HANDED_OVER),
        "can_dispute": role == "buyer" and status in (PAYOUT_HELD, PAYOUT_HANDED_OVER),
        "auto_release_days": AUTO_RELEASE_DAYS,
    }


class DisputeCreate(BaseModel):
    reason: str
    description: str = ""


@api_router.get("/transactions/{transaction_id}")
async def get_transaction(transaction_id: str, user=Depends(get_current_user)):
    return _public_transaction(await _get_party_transaction(transaction_id, user), user)


@api_router.post("/transactions/{transaction_id}/handover")
async def hand_over(transaction_id: str, user=Depends(get_current_user)):
    """Seller: the item has been handed over. The buyer then has AUTO_RELEASE_DAYS to confirm or dispute."""
    tx = await _get_party_transaction(transaction_id, user)
    if user["id"] != tx["seller_id"]:
        raise HTTPException(status_code=403, detail="Solo il venditore può segnare la consegna")
    release_at = datetime.now(timezone.utc) + timedelta(days=AUTO_RELEASE_DAYS)
    result = await db.transactions.update_one(
        {"id": transaction_id, "payout_status": PAYOUT_HELD},
        {"$set": {"payout_status": PAYOUT_HANDED_OVER, "handed_over_at": datetime.now(timezone.utc).isoformat(),
                  "auto_release_at": release_at.isoformat()}},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="Questa vendita non è in attesa di consegna")
    await _post_system_message(transaction_id,
        f"Il venditore ha segnato l'oggetto come consegnato. Acquirente: conferma il ritiro, oppure apri una "
        f"contestazione se c'è un problema. Senza risposta il pagamento si sblocca da solo tra {AUTO_RELEASE_DAYS} giorni.")
    notify(tx["buyer_id"], "Hai ritirato l'oggetto?",
           f"Conferma il ritiro di \"{tx['listing_title']}\" o segnala un problema entro {AUTO_RELEASE_DAYS} giorni.",
           {"type": "transaction", "transaction_id": transaction_id})
    buyer = await db.users.find_one({"id": tx["buyer_id"]}, {"_id": 0, "email": 1, "name": 1})
    if buyer:
        send_email(buyer["email"], f"Hai ritirato \"{tx['listing_title']}\"?",
                   f"<p>Ciao {esc(buyer.get('name'))},</p><p>Il venditore dice di averti consegnato "
                   f"\"{esc(tx['listing_title'])}\". Apri la chat nell'app per confermare il ritiro o segnalare un "
                   f"problema. Senza risposta il pagamento al venditore si sblocca tra {AUTO_RELEASE_DAYS} giorni.</p>")
    return _public_transaction(await db.transactions.find_one({"id": transaction_id}, {"_id": 0}), user)


@api_router.post("/transactions/{transaction_id}/confirm")
async def confirm_pickup(transaction_id: str, user=Depends(get_current_user)):
    """Buyer: item received and as described. The money goes to the seller now."""
    tx = await _get_party_transaction(transaction_id, user)
    if user["id"] != tx["buyer_id"]:
        raise HTTPException(status_code=403, detail="Solo l'acquirente può confermare il ritiro")
    if tx.get("payout_status") not in (PAYOUT_HELD, PAYOUT_HANDED_OVER):
        raise HTTPException(status_code=400, detail="Questa vendita non è in attesa di conferma")
    await db.transactions.update_one({"id": transaction_id}, {"$set": {"confirmed_at": datetime.now(timezone.utc).isoformat()}})
    updated = await _release_payout(tx, allowed=(PAYOUT_HELD, PAYOUT_HANDED_OVER), by="buyer")
    if updated.get("payout_status") != PAYOUT_RELEASED:
        # Transfer failed (Stripe down, seller account restricted): retried by the automatic release.
        await db.transactions.update_one(
            {"id": transaction_id, "payout_status": {"$in": [PAYOUT_HELD, PAYOUT_HANDED_OVER]}},
            {"$set": {"payout_status": PAYOUT_HANDED_OVER, "auto_release_at": datetime.now(timezone.utc).isoformat()}},
        )
        updated = await db.transactions.find_one({"id": transaction_id}, {"_id": 0})
    return _public_transaction(updated, user)


@api_router.post("/transactions/{transaction_id}/dispute")
async def open_dispute(transaction_id: str, data: DisputeCreate, user=Depends(get_current_user)):
    """Buyer: something is wrong. The payment is frozen until an admin decides."""
    tx = await _get_party_transaction(transaction_id, user)
    if user["id"] != tx["buyer_id"]:
        raise HTTPException(status_code=403, detail="Solo l'acquirente può aprire una contestazione")
    reason = data.reason.strip()[:200]
    if not reason:
        raise HTTPException(status_code=400, detail="Indica il motivo della contestazione")
    result = await db.transactions.update_one(
        {"id": transaction_id, "payout_status": {"$in": [PAYOUT_HELD, PAYOUT_HANDED_OVER]}},
        {"$set": {"payout_status": PAYOUT_DISPUTED, "dispute": {
            "reason": reason, "description": data.description.strip()[:2000], "opened_by": user["id"],
            "opened_at": datetime.now(timezone.utc).isoformat(), "status": "open"}},
         "$unset": {"auto_release_at": ""}},
    )
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="Non puoi più contestare questa vendita: il pagamento è già stato sbloccato")
    await _post_system_message(transaction_id,
        "L'acquirente ha aperto una contestazione. Il pagamento resta bloccato: lo staff di Second Chance Market "
        "vi contatterà per risolvere.")
    send_email(SUPPORT_EMAIL, f"Contestazione aperta: {tx['listing_title']}",
               f"<p>Vendita {esc(transaction_id)} — {esc(tx['listing_title'])} ({tx['price']:.2f} €)</p>"
               f"<p>Acquirente: {esc(tx['buyer_name'])} — Venditore: {esc(tx['seller_name'])}</p>"
               f"<p>Motivo: {esc(reason)}</p><p>{esc(data.description)}</p>")
    notify(tx["seller_id"], "Contestazione aperta",
           f"L'acquirente ha segnalato un problema con \"{tx['listing_title']}\". Il pagamento è sospeso.",
           {"type": "transaction", "transaction_id": transaction_id})
    seller = await db.users.find_one({"id": tx["seller_id"]}, {"_id": 0, "email": 1, "name": 1})
    if seller:
        send_email(seller["email"], f"Contestazione su \"{tx['listing_title']}\"",
                   f"<p>Ciao {esc(seller.get('name'))},</p><p>L'acquirente ha segnalato un problema con "
                   f"\"{esc(tx['listing_title'])}\". Il pagamento resta in sospeso finché lo staff non verifica: "
                   f"ti contatteremo a breve.</p>")
    return _public_transaction(await db.transactions.find_one({"id": transaction_id}, {"_id": 0}), user)


# --- Stripe Connect (seller payouts) ---
async def _refresh_connect_status(user_id: str, account_id: str) -> dict:
    stripe.api_key = STRIPE_API_KEY
    account = stripe.Account.retrieve(account_id)
    status = {
        "stripe_charges_enabled": bool(account.charges_enabled),
        "stripe_payouts_enabled": bool(account.payouts_enabled),
        "stripe_details_submitted": bool(account.details_submitted),
    }
    await db.users.update_one({"id": user_id}, {"$set": status})
    return status


def _connect_status_response(user: dict, status: Optional[dict] = None) -> dict:
    status = status or {}
    has_account = bool(user.get("stripe_account_id"))
    charges = status.get("stripe_charges_enabled", user.get("stripe_charges_enabled", False))
    return {
        "has_account": has_account,
        "charges_enabled": charges,
        "payouts_enabled": status.get("stripe_payouts_enabled", user.get("stripe_payouts_enabled", False)),
        "details_submitted": status.get("stripe_details_submitted", user.get("stripe_details_submitted", False)),
        "ready": has_account and charges,
        "commission_rate": COMMISSION_RATE,
    }


@api_router.post("/stripe/connect/onboard")
async def stripe_connect_onboard(user=Depends(get_current_user)):
    """Create (once) the seller's Stripe Express account and return the onboarding link."""
    stripe.api_key = STRIPE_API_KEY
    account_id = user.get("stripe_account_id")
    try:
        if not account_id:
            account = stripe.Account.create(
                type="express",
                country="IT",
                email=user["email"],
                capabilities={"card_payments": {"requested": True}, "transfers": {"requested": True}},
                business_type="individual",
                business_profile={"product_description": "Vendita di oggetti usati su Second Chance Market"},
                metadata={"user_id": user["id"]},
            )
            account_id = account.id
            await db.users.update_one({"id": user["id"]}, {"$set": {"stripe_account_id": account_id}})
        link = stripe.AccountLink.create(
            account=account_id,
            refresh_url=f"{PUBLIC_BASE_URL}/connect-refresh",
            return_url=f"{PUBLIC_BASE_URL}/connect-return",
            type="account_onboarding",
        )
    except Exception as e:
        logger.error(f"Stripe Connect onboarding failed: {e}")
        raise HTTPException(status_code=502, detail="Impossibile avviare la configurazione dei pagamenti, riprova")
    return {"url": link.url, "account_id": account_id}


@api_router.get("/stripe/connect/status")
async def stripe_connect_status(user=Depends(get_current_user)):
    if not user.get("stripe_account_id"):
        return _connect_status_response(user)
    try:
        status = await _refresh_connect_status(user["id"], user["stripe_account_id"])
    except Exception as e:
        logger.error(f"Stripe Connect status failed: {e}")
        status = None
    return _connect_status_response(user, status)


@api_router.post("/stripe/connect/dashboard")
async def stripe_connect_dashboard(user=Depends(get_current_user)):
    """One-time link to the seller's Stripe Express dashboard (payouts, IBAN)."""
    if not user.get("stripe_account_id"):
        raise HTTPException(status_code=400, detail="Configura prima i pagamenti")
    stripe.api_key = STRIPE_API_KEY
    try:
        link = stripe.Account.create_login_link(user["stripe_account_id"])
    except Exception as e:
        logger.error(f"Stripe login link failed: {e}")
        raise HTTPException(status_code=502, detail="Impossibile aprire la dashboard pagamenti")
    return {"url": link.url}


@api_router.get("/users/me/earnings")
async def my_earnings(user=Depends(get_current_user)):
    """What the seller earned: price, SCM commission and net amount for each sale."""
    sales = await db.transactions.find({"seller_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    items = []
    for t in sales:
        commission = t.get("commission", 0)
        net = t.get("seller_net", round(t.get("price", 0) - commission, 2))
        items.append({
            "transaction_id": t["id"], "listing_title": t.get("listing_title", ""),
            "price": t.get("price", 0), "commission": commission, "seller_net": net,
            "payout_mode": t.get("payout_mode", "manual"), "payout_status": t.get("payout_status", "to_pay"),
            "auto_release_at": t.get("auto_release_at"),
            "created_at": t.get("created_at", ""),
        })
    counted = [i for i in items if i["payout_status"] != PAYOUT_REFUNDED]
    return {
        "commission_rate": COMMISSION_RATE,
        "auto_release_days": AUTO_RELEASE_DAYS,
        "total_sales": round(sum(i["price"] for i in counted), 2),
        "total_commission": round(sum(i["commission"] for i in counted), 2),
        "total_net": round(sum(i["seller_net"] for i in counted), 2),
        "pending": round(sum(i["seller_net"] for i in items if i["payout_status"] in PAYOUT_OPEN_STATES), 2),
        "to_pay": round(sum(i["seller_net"] for i in items if i["payout_status"] == "to_pay"), 2),
        "sales": items,
    }


@api_router.get("/admin/payouts")
async def admin_payouts(user=Depends(get_current_user)):
    """Sales paid before the seller set up Stripe: SCM must pay these sellers by hand."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    return await db.transactions.find({"payout_status": "to_pay"}, {"_id": 0}).sort("created_at", 1).to_list(500)


@api_router.put("/admin/payouts/{transaction_id}/paid")
async def admin_mark_payout_paid(transaction_id: str, user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Accesso non autorizzato")
    result = await db.transactions.update_one(
        {"id": transaction_id, "payout_status": "to_pay"},
        {"$set": {"payout_status": "paid_manually", "payout_paid_at": datetime.now(timezone.utc).isoformat(),
                  "payout_paid_by": user["id"]}},
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Pagamento non trovato o già segnato")
    return {"message": "Pagamento al venditore segnato come eseguito"}


# --- Transaction Routes ---
@api_router.get("/transactions")
async def get_transactions(user=Depends(get_current_user)):
    txs = await db.transactions.find(
        {"$or": [{"buyer_id": user["id"]}, {"seller_id": user["id"]}]},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return [_public_transaction(t, user) for t in txs]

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
            stripe.Transfer.create_reversal(tx["transfer_id"], idempotency_key=f"reverse-{transaction_id}")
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
    for uid in (tx["buyer_id"], tx["seller_id"]):
        notify(uid, "Vendita annullata", f"\"{tx['listing_title']}\": l'acquirente è stato rimborsato.",
               {"type": "transaction", "transaction_id": transaction_id})
        u = await db.users.find_one({"id": uid}, {"_id": 0, "email": 1, "name": 1})
        if u:
            send_email(u["email"], f"Vendita annullata: {tx['listing_title']}",
                       f"<p>Ciao {esc(u.get('name'))},</p><p>La vendita di \"{esc(tx['listing_title'])}\" è stata "
                       f"annullata dallo staff e l'acquirente è stato rimborsato ({tx['total']:.2f} €).</p>"
                       + (f"<p>Nota dello staff: {esc(data.note)}</p>" if data.note else ""))
    return await db.transactions.find_one({"id": transaction_id}, {"_id": 0})


# /admin/seed was removed: it was public and created an admin with a fixed password.
# To make someone admin, set role "admin" on their user directly in MongoDB.

# --- Chat Routes ---
MAX_MESSAGE_LEN = 2000


def _chat_message(sender_id: str, sender_name: str, text: str, **extra) -> dict:
    return {"id": str(uuid.uuid4()), "sender_id": sender_id, "sender_name": sender_name, "text": text,
            "created_at": datetime.now(timezone.utc).isoformat(), **extra}


async def _push_message(chat_id: str, message: dict):
    await db.chats.update_one({"id": chat_id}, {"$push": {"messages": message},
                                                "$set": {"last_message_at": message["created_at"]}})


def _unread(chat: dict, user_id: str) -> bool:
    last = (chat.get("messages") or [None])[-1]
    if not last or last.get("sender_id") == user_id:
        return False
    return last.get("created_at", "") > (chat.get("read_at") or {}).get(user_id, "")


async def _get_or_create_listing_chat(listing: dict, buyer: dict) -> dict:
    """One chat per listing and buyer, opened before (or without) buying."""
    chat = await db.chats.find_one({"listing_id": listing["id"], "buyer_id": buyer["id"]}, {"_id": 0})
    if chat:
        return chat
    now_iso = datetime.now(timezone.utc).isoformat()
    chat = {
        "id": str(uuid.uuid4()),
        "transaction_id": None,
        "listing_id": listing["id"],
        "listing_title": listing["title"],
        "listing_image": _cover(listing),
        "buyer_id": buyer["id"],
        "buyer_name": buyer["name"],
        "seller_id": listing["seller_id"],
        "seller_name": listing.get("seller_name", ""),
        "messages": [],
        "created_at": now_iso,
        "last_message_at": now_iso,
    }
    try:
        await db.chats.insert_one(chat)
    except DuplicateKeyError:
        pass  # opened at the same time by another request
    return await db.chats.find_one({"listing_id": listing["id"], "buyer_id": buyer["id"]}, {"_id": 0})


@api_router.post("/listings/{listing_id}/chat")
async def open_listing_chat(listing_id: str, user=Depends(get_current_user)):
    """Buyer: write to the seller before buying."""
    listing = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    if not listing:
        raise HTTPException(status_code=404, detail="Annuncio non trovato")
    if listing["seller_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="È un tuo annuncio")
    existing = await db.chats.find_one({"listing_id": listing_id, "buyer_id": user["id"]}, {"_id": 0, "id": 1})
    if not existing and listing.get("status") not in ("active", "reserved"):
        raise HTTPException(status_code=400, detail="Questo annuncio non è più disponibile")
    chat = await _get_or_create_listing_chat(listing, user)
    return {"chat_id": chat["id"]}


@api_router.get("/chats")
async def get_chats(user=Depends(get_current_user)):
    chats = await db.chats.find(
        {"$or": [{"buyer_id": user["id"]}, {"seller_id": user["id"]}]},
        {"_id": 0, "messages": {"$slice": -1}}
    ).sort([("last_message_at", -1), ("created_at", -1)]).to_list(200)
    for chat in chats:
        chat["unread"] = _unread(chat, user["id"])
        chat.pop("read_at", None)
    return chats


@api_router.get("/chats/{chat_id}")
async def get_chat(chat_id: str, user=Depends(get_current_user)):
    chat = await db.chats.find_one({"id": chat_id}, {"_id": 0})
    if not chat:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    if user["id"] not in [chat["buyer_id"], chat["seller_id"]]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.chats.update_one({"id": chat_id}, {"$set": {f"read_at.{user['id']}": datetime.now(timezone.utc).isoformat()}})
    chat.pop("read_at", None)
    if chat.get("transaction_id"):
        tx = await db.transactions.find_one({"id": chat["transaction_id"]}, {"_id": 0})
        chat["transaction"] = _public_transaction(tx, user) if tx else None
    listing = await db.listings.find_one({"id": chat["listing_id"]}, {"_id": 0, "status": 1, "price": 1})
    chat["listing_status"] = listing.get("status") if listing else "deleted"
    chat["listing_price"] = listing.get("price") if listing else None
    offers = await db.offers.find({"chat_id": chat_id}, {"_id": 0}).sort("created_at", 1).to_list(100)
    chat["offers"] = [_public_offer(o, user) for o in offers]
    return chat


@api_router.post("/chats/{chat_id}/messages")
async def send_message(chat_id: str, data: MessageCreate, user=Depends(get_current_user)):
    chat = await db.chats.find_one({"id": chat_id})
    if not chat:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    if user["id"] not in [chat["buyer_id"], chat["seller_id"]]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    text = (data.text or "").strip()
    if not text or len(text) > MAX_MESSAGE_LEN:
        raise HTTPException(status_code=400, detail=f"Il messaggio deve avere tra 1 e {MAX_MESSAGE_LEN} caratteri")
    message = _chat_message(user["id"], user["name"], text)
    await _push_message(chat_id, message)
    other = chat["seller_id"] if user["id"] == chat["buyer_id"] else chat["buyer_id"]
    notify(other, user["name"], text[:140], {"type": "chat", "chat_id": chat_id})
    return message


# --- Offers (price proposals in a listing chat) ---
OFFER_ANSWER_HOURS = 48   # seller has this long to answer
OFFER_PAY_HOURS = 24      # buyer has this long to pay an accepted offer


class OfferCreate(BaseModel):
    amount: float


def _public_offer(offer: dict, user: dict) -> dict:
    status = offer["status"]
    now_iso = datetime.now(timezone.utc).isoformat()
    if status in ("pending", "accepted") and offer.get("expires_at", "") < now_iso:
        status = "expired"
    is_seller = user["id"] == offer["seller_id"]
    return {**offer, "status": status,
            "can_answer": is_seller and status == "pending",
            "can_withdraw": not is_seller and status == "pending",
            "can_pay": not is_seller and status == "accepted"}


async def _offer_for_party(offer_id: str, user: dict) -> dict:
    offer = await db.offers.find_one({"id": offer_id}, {"_id": 0})
    if not offer or user["id"] not in (offer["buyer_id"], offer["seller_id"]):
        raise HTTPException(status_code=404, detail="Offerta non trovata")
    return offer


def _euro(amount: float) -> str:
    return f"{amount:.2f} €".replace(".", ",")


@api_router.post("/listings/{listing_id}/offers")
async def make_offer(listing_id: str, data: OfferCreate, user=Depends(get_current_user)):
    listing = await db.listings.find_one({"id": listing_id}, {"_id": 0})
    if not listing or listing.get("status") != "active":
        raise HTTPException(status_code=400, detail="Questo annuncio non è disponibile")
    if listing["seller_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="Non puoi fare offerte sul tuo annuncio")
    amount = round(float(data.amount), 2)
    if not math.isfinite(amount) or amount < 1:
        raise HTTPException(status_code=400, detail="L'offerta minima è 1 €")
    if amount >= listing["price"]:
        raise HTTPException(status_code=400, detail="L'offerta deve essere inferiore al prezzo: altrimenti acquista direttamente")
    now = datetime.now(timezone.utc)
    open_offer = await db.offers.find_one({"listing_id": listing_id, "buyer_id": user["id"],
                                           "status": {"$in": ["pending", "accepted"]},
                                           "expires_at": {"$gt": now.isoformat()}})
    if open_offer:
        raise HTTPException(status_code=400, detail="Hai già un'offerta aperta su questo annuncio")
    chat = await _get_or_create_listing_chat(listing, user)
    offer = {
        "id": str(uuid.uuid4()), "listing_id": listing_id, "chat_id": chat["id"],
        "buyer_id": user["id"], "seller_id": listing["seller_id"], "amount": amount,
        "listing_price": listing["price"], "status": "pending",
        "created_at": now.isoformat(), "expires_at": (now + timedelta(hours=OFFER_ANSWER_HOURS)).isoformat(),
    }
    await db.offers.insert_one(offer)
    offer.pop("_id", None)
    await _push_message(chat["id"], _chat_message(user["id"], user["name"],
                        f"Offerta: {_euro(amount)} (prezzo {_euro(listing['price'])})", type="offer", offer_id=offer["id"]))
    notify(listing["seller_id"], "Nuova offerta", f"{user['name']} offre {_euro(amount)} per \"{listing['title']}\"",
           {"type": "chat", "chat_id": chat["id"]})
    return _public_offer(offer, user)


async def _answer_offer(offer_id: str, user: dict, accept: bool):
    offer = await _offer_for_party(offer_id, user)
    if user["id"] != offer["seller_id"]:
        raise HTTPException(status_code=403, detail="Solo il venditore può rispondere")
    now = datetime.now(timezone.utc)
    if accept:
        listing = await db.listings.find_one({"id": offer["listing_id"]}, {"_id": 0, "status": 1})
        if not listing or listing.get("status") != "active":
            raise HTTPException(status_code=400, detail="L'annuncio non è più disponibile")
    update = ({"status": "accepted", "accepted_at": now.isoformat(),
               "expires_at": (now + timedelta(hours=OFFER_PAY_HOURS)).isoformat()} if accept
              else {"status": "rejected", "rejected_at": now.isoformat()})
    result = await db.offers.update_one(
        {"id": offer_id, "status": "pending", "expires_at": {"$gt": now.isoformat()}}, {"$set": update})
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="L'offerta non è più in attesa di risposta")
    updated = await db.offers.find_one({"id": offer_id}, {"_id": 0})
    text = (f"Offerta di {_euro(offer['amount'])} accettata: l'acquirente può pagarla entro {OFFER_PAY_HOURS} ore."
            if accept else f"Offerta di {_euro(offer['amount'])} rifiutata.")
    await _push_message(offer["chat_id"], _chat_message("system", "Second Chance Market", text,
                                                        type="offer_update", offer_id=offer_id))
    notify(offer["buyer_id"], "Offerta accettata" if accept else "Offerta rifiutata", text,
           {"type": "chat", "chat_id": offer["chat_id"]})
    return _public_offer(updated, user)


@api_router.post("/offers/{offer_id}/accept")
async def accept_offer(offer_id: str, user=Depends(get_current_user)):
    return await _answer_offer(offer_id, user, True)


@api_router.post("/offers/{offer_id}/reject")
async def reject_offer(offer_id: str, user=Depends(get_current_user)):
    return await _answer_offer(offer_id, user, False)


@api_router.post("/offers/{offer_id}/withdraw")
async def withdraw_offer(offer_id: str, user=Depends(get_current_user)):
    offer = await _offer_for_party(offer_id, user)
    if user["id"] != offer["buyer_id"]:
        raise HTTPException(status_code=403, detail="Solo chi ha fatto l'offerta può ritirarla")
    result = await db.offers.update_one({"id": offer_id, "status": "pending"}, {"$set": {"status": "withdrawn"}})
    if result.modified_count != 1:
        raise HTTPException(status_code=400, detail="L'offerta non è più in attesa")
    updated = await db.offers.find_one({"id": offer_id}, {"_id": 0})
    await _push_message(offer["chat_id"], _chat_message("system", "Second Chance Market",
                        f"Offerta di {_euro(offer['amount'])} ritirata.", type="offer_update", offer_id=offer_id))
    return _public_offer(updated, user)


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
    send_email(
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
            success_url=f"{PUBLIC_BASE_URL}/valuation-success?session_id={{CHECKOUT_SESSION_ID}}&valuation_id={valuation_id}",
            cancel_url=f"{PUBLIC_BASE_URL}/valuation-cancel?valuation_id={valuation_id}",
            metadata={
                'valuation_id': valuation_id,
                'user_id': user["id"],
            }
        )
        return {"checkout_url": session.url, "valuation_id": valuation_id}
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
        send_email(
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
    send_email(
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

app.include_router(api_router)

# --- Serve Admin Panel ---
@app.get("/api/admin-panel", response_class=HTMLResponse)
async def serve_admin_panel():
    admin_html_path = ROOT_DIR / "admin_panel.html"
    with open(admin_html_path, "r") as f:
        return HTMLResponse(
            content=f.read(),
            headers={
                "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; "
                                           "style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; "
                                           "connect-src 'self'; frame-ancestors 'none'",
                "X-Frame-Options": "DENY",
            },
        )


# --- Stripe return pages (shown in the in-app browser after checkout) ---
def _return_page(title: str, text: str, deep_link: str) -> HTMLResponse:
    page = f"""<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<style>
body {{ font-family: -apple-system, Helvetica, Arial, sans-serif; background:#F7F5F0; color:#2B2B2B;
       display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; }}
.card {{ background:#fff; border-radius:16px; padding:32px 24px; max-width:360px; text-align:center;
        box-shadow:0 4px 20px rgba(0,0,0,.06); }}
h1 {{ color:#2D5A3D; font-size:22px; margin:0 0 12px; }}
p {{ line-height:1.5; margin:0 0 20px; }}
a {{ display:inline-block; background:#2D5A3D; color:#fff; padding:12px 22px; border-radius:999px;
     text-decoration:none; font-weight:600; }}
</style></head>
<body><div class="card"><h1>{esc(title)}</h1><p>{esc(text)}</p>
<a href="{esc(deep_link)}">Torna all'app</a></div></body></html>"""
    return HTMLResponse(content=page)


@app.get("/payment-success", response_class=HTMLResponse)
async def payment_success_page():
    return _return_page("Pagamento completato",
                        "Grazie! Chiudi questa pagina per tornare all'app: troverai la chat con il venditore nella sezione Chat.",
                        "secondchancemarket://chats")


@app.get("/payment-cancel", response_class=HTMLResponse)
async def payment_cancel_page():
    return _return_page("Pagamento annullato",
                        "Non ti è stato addebitato nulla. Chiudi questa pagina per tornare all'app.",
                        "secondchancemarket://")


@app.get("/valuation-success", response_class=HTMLResponse)
async def valuation_success_page():
    return _return_page("Pagamento completato",
                        "Grazie! Chiudi questa pagina e torna all'app: un operatore valuterà il tuo oggetto.",
                        "secondchancemarket://my-valuations")


@app.get("/valuation-cancel", response_class=HTMLResponse)
async def valuation_cancel_page():
    return _return_page("Pagamento annullato",
                        "Non ti è stato addebitato nulla. Chiudi questa pagina per tornare all'app.",
                        "secondchancemarket://")


@app.get("/connect-return", response_class=HTMLResponse)
async def connect_return_page():
    return _return_page("Pagamenti configurati",
                        "Grazie! Chiudi questa pagina e torna all'app: lì vedrai se Stripe ha bisogno di altri dati.",
                        "secondchancemarket://profile")


@app.get("/connect-refresh", response_class=HTMLResponse)
async def connect_refresh_page():
    return _return_page("Link scaduto",
                        "Il link per configurare i pagamenti è scaduto. Torna all'app e premi di nuovo \"Ricevi pagamenti\".",
                        "secondchancemarket://profile")


@app.get("/verify-email", response_class=HTMLResponse)
async def verify_email_page(token: str = ""):
    try:
        await verify_email(token)
    except HTTPException as e:
        return _return_page("Verifica non riuscita", e.detail, "secondchancemarket://profile")
    return _return_page("Email verificata", "Grazie! Il tuo indirizzo email è confermato. Puoi tornare all'app.",
                        "secondchancemarket://profile")


@app.get("/")
async def root():
    return {"status": "ok", "service": "Second Chance Market API"}


app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,  # The API uses Bearer tokens, not cookies
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
async def startup():
    if os.environ.get("DISABLE_BACKGROUND_JOBS") != "1":
        app.state.payout_task = asyncio.create_task(_payout_loop())
    # Index creation must never stop the API from starting (e.g. MongoDB slow or paused).
    try:
        await _create_indexes()
        logger.info("Indici MongoDB pronti")
    except Exception as e:
        logger.error(f"Creazione indici MongoDB fallita, l'API parte comunque: {e}")


@app.get("/api/health")
async def health():
    try:
        await db.command("ping")
        return {"status": "ok", "database": "ok"}
    except Exception:
        return {"status": "degraded", "database": "unreachable"}


async def _create_indexes():
    await db.users.create_index("email", unique=True)
    await db.users.create_index("id", unique=True)
    await db.listings.create_index("id", unique=True)
    await db.listings.create_index("category")
    await db.listings.create_index("seller_id")
    await db.listings.create_index("status")
    await db.transactions.create_index("id", unique=True)
    await db.listings.create_index([("status", 1), ("reserved_until", 1)])
    try:
        # Guarantees a payment creates at most one sale, even with concurrent confirmations.
        await db.transactions.create_index("payment_tx_id", unique=True, sparse=True)
    except Exception as e:
        logger.error(f"Indice unico payment_tx_id non creato (duplicati esistenti?): {e}")
    await db.chats.create_index("id", unique=True)
    await db.chats.create_index([("buyer_id", 1), ("last_message_at", -1)])
    await db.chats.create_index([("seller_id", 1), ("last_message_at", -1)])
    try:
        await db.chats.create_index([("listing_id", 1), ("buyer_id", 1)], unique=True)
    except Exception as e:
        logger.error(f"Indice unico chat annuncio/acquirente non creato: {e}")
    await db.offers.create_index("id", unique=True)
    await db.offers.create_index([("listing_id", 1), ("buyer_id", 1), ("status", 1)])
    await db.offers.create_index("chat_id")
    await db.transactions.create_index([("payout_status", 1), ("auto_release_at", 1)])
    await db.transactions.create_index("payment_intent_id", sparse=True)
    await db.users.create_index("push_tokens")
    await db.payment_transactions.create_index("id", unique=True)
    await db.payment_transactions.create_index("session_id", unique=True)
    await db.reports.create_index("id", unique=True)
    await db.reports.create_index("status")
    await db.ratings.create_index("id", unique=True)
    await db.ratings.create_index("rated_id")
    await db.ratings.create_index("transaction_id")
    await db.valuations.create_index("id", unique=True)
    await db.valuations.create_index("user_id")
    await db.valuations.create_index("status")
    logger.info("Second Chance Market API avviata con Stripe")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()