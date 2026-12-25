# Second Chance Market

Marketplace dell'usato: app Expo (branch `frontend`) e API FastAPI + MongoDB (cartella `backend/`, branch `main`).

## Come funziona un acquisto

1. Il venditore attiva gli incassi con Stripe Connect (Profilo > Incassi e pagamenti). Senza, non può pubblicare.
2. L'acquirente può scrivere al venditore e fare un'offerta prima di comprare. Il venditore ha 48 ore per accettarla; l'acquirente poi ha 24 ore per pagarla.
3. L'acquirente paga con Stripe Checkout. Il denaro resta sul conto Stripe di Second Chance Market (pagamento in custodia).
4. Il venditore segna l'oggetto come consegnato. L'acquirente conferma il ritiro, oppure apre una contestazione.
5. Alla conferma, o dopo `AUTO_RELEASE_DAYS` giorni (3) senza risposta, il venditore riceve prezzo meno 5% sul suo account Stripe.
6. Le contestazioni bloccano il pagamento: dal pannello admin si paga il venditore o si rimborsa l'acquirente.

Stati del pagamento di una vendita (`transactions.payout_status`): `held`, `handed_over`, `releasing`, `released`, `disputed`, `refunded`. Le vendite precedenti alla custodia hanno `transferred`, `to_pay` o `paid_manually`.

## Struttura del backend

| File | Contenuto |
|---|---|
| `server.py` | assembla l'app (Render avvia `server:app`), pagine HTML, avvio e indici |
| `core.py` | configurazione, database, router, email, notifiche, autenticazione, costanti |
| `models.py` | corpi delle richieste condivisi |
| `accounts.py` | registrazione, login, profilo, posizione, avatar, token push, eliminazione account |
| `listings.py` | annunci, ricerca per distanza, categorie |
| `chat.py` | chat (anche prima dell'acquisto) e offerte |
| `checkout.py` | pagamento con Stripe Checkout, completamento acquisto, webhook |
| `escrow.py` | custodia del pagamento, consegna, sblocco, contestazioni, Stripe Connect, incassi |
| `admin.py` | API del pannello admin |
| `community.py` | segnalazioni e valutazioni tra utenti |
| `valuations.py` | servizio di valutazione a pagamento |
| `media.py`, `push.py` | foto (R2) e notifiche push (Expo) |

## Variabili d'ambiente del backend

| Variabile | Obbligatoria | Note |
|---|---|---|
| `MONGO_URL`, `DB_NAME` | sì | |
| `JWT_SECRET` | sì | senza, gli utenti vengono disconnessi a ogni riavvio |
| `STRIPE_API_KEY` | sì | `sk_test_...` in prova, `sk_live_...` in produzione |
| `STRIPE_WEBHOOK_SECRET` | sì | segreto dell'endpoint webhook dell'account |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | consigliata | segreto dell'endpoint webhook "Connect" (eventi degli account dei venditori) |
| `PUBLIC_BASE_URL` | no | URL pubblico dell'API, per le pagine di ritorno da Stripe e il link di verifica email. Su Render si ricava da solo (`RENDER_EXTERNAL_URL`); serve solo con un dominio proprio |
| `RESEND_API_KEY` | sì | email |
| `SUPPORT_EMAIL` | no | dove arrivano contestazioni e segnalazioni (default `support@secondchancemarket.store`) |
| `AUTO_RELEASE_DAYS` | no | giorni dopo la consegna prima dello sblocco automatico (default 3) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL` | consigliate | foto su Cloudflare R2; senza, restano in MongoDB ridimensionate |

## Webhook Stripe

Servono due endpoint, entrambi verso `https://<api>/api/webhook/stripe`:

- **Endpoint dell'account** (segreto in `STRIPE_WEBHOOK_SECRET`): `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `charge.dispute.created`.
- **Endpoint Connect** ("Eventi sugli account collegati", segreto in `STRIPE_CONNECT_WEBHOOK_SECRET`): `account.updated`.

## Foto su Cloudflare R2

1. Cloudflare > R2 > crea un bucket (es. `scm-foto`).
2. Nel bucket: Settings > Public access. Per provare basta l'URL `r2.dev`; per la produzione Cloudflare consiglia di collegare un dominio tuo (es. `img.secondchancemarket.store`). Quell'indirizzo va in `R2_PUBLIC_URL`.
3. R2 > Manage API tokens > crea un token con permesso "Object Read & Write" solo su quel bucket: ottieni Access Key ID e Secret.
4. L'Account ID è nella pagina principale di R2.
5. Imposta le variabili su Render, poi converti le foto già esistenti dal Mac:
   ```bash
   cd backend
   python scripts/migrate_photos.py           # prova: mostra cosa farebbe
   python scripts/migrate_photos.py --apply   # converte
   ```

## Test

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest tests_unit -q
```

I test girano senza MongoDB né Stripe (mongomock e Stripe finto). La cartella `backend/tests` contiene i vecchi test d'integrazione che chiamano un server avviato.
