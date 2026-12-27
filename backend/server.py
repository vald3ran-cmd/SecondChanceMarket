"""Second Chance Market API.

The routes live in separate modules; this file assembles the app (Render runs `server:app`)
and serves the HTML pages (admin panel, Stripe return pages, email verification).
"""
import core
from core import *  # noqa: F401,F403
from core import _rate_buckets  # noqa: F401  (used by tests)

# Importing the modules registers their routes on core.api_router.
import accounts  # noqa: F401
import listings  # noqa: F401
import chat  # noqa: F401
import escrow  # noqa: F401
import balance  # noqa: F401
import checkout  # noqa: F401
import valuations  # noqa: F401
import community  # noqa: F401
import admin  # noqa: F401
from accounts import verify_email
from escrow import _payout_loop, release_due_payouts  # noqa: F401  (release_due_payouts used by tests)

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
                        "secondchancemarket://earnings")


@app.get("/connect-refresh", response_class=HTMLResponse)
async def connect_refresh_page():
    return _return_page("Link scaduto",
                        "Il link per configurare i pagamenti è scaduto. Torna all'app e apri di nuovo \"Incassi e pagamenti\".",
                        "secondchancemarket://earnings")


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
    try:
        archived = await escrow.archive_test_connect_accounts()
        if archived:
            logger.info(f"Stripe live: {archived} account venditore di prova messi da parte")
    except Exception as e:
        logger.error(f"Archiviazione account Stripe di prova fallita: {e}")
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
    # Which commit is running and whether Stripe uses the live key (never the key itself).
    info = {"version": os.environ.get("RENDER_GIT_COMMIT", "")[:7],
            "payments": "live" if escrow.stripe_is_live() else "test"}
    try:
        await db.command("ping")
        return {"status": "ok", "database": "ok", **info}
    except Exception:
        return {"status": "degraded", "database": "unreachable", **info}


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
