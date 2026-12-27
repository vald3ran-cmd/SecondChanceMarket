"""Request bodies shared by the API modules."""
import core
from core import *  # noqa: F401,F403  shared config, db, helpers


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
    pickup: bool = True
    shipping: bool = False
    shipping_price: float = 0  # paid by the buyer on top of the price, goes to the seller
    latitude: Optional[float] = None
    longitude: Optional[float] = None

class ListingUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    price: Optional[float] = None
    category: Optional[str] = None
    condition: Optional[str] = None
    images: Optional[List[str]] = None
    pickup: Optional[bool] = None
    shipping: Optional[bool] = None
    shipping_price: Optional[float] = None

class MessageCreate(BaseModel):
    text: str

class PurchaseRequest(BaseModel):
    listing_id: str
    origin_url: str = ""  # ignored: kept for older app versions
    offer_id: Optional[str] = None  # pay the price of an accepted offer
    delivery: str = "pickup"  # "pickup" or "shipping"
    buyer_fee_shown: bool = False  # the app has shown price + buyer protection before paying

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
