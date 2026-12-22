# FeastUs

Plans event food from RSVPs, prices it with Swiggy, takes payment through a real-time gateway, and reports the result to the sponsor. The marketing site lives in `landing/` (Next.js, deployed on Vercel).

## Run

Needs Node.js 22.9 or newer.

    npm install
    cp .env.example .env    # optional: database and payment settings
    npm start

| Screen | Address |
|---|---|
| Organiser | http://localhost:3000/organiser (only on this computer) |
| Participant | http://YOUR-IP:3000/join (the organiser screen shows the exact link) |
| Sponsor report | http://YOUR-IP:3000/sponsor |

`npm test` runs the whole flow (RSVPs, Swiggy stand-in, declined and approved payments, live payment stream, restart) on a throwaway embedded database. Set `TEST_DATABASE_URL` to run it on a Postgres branch instead.

## Database

State lives in Postgres: `events`, `rsvps`, `payments`, `payment_events` and `kv` (see `db/schema.js`, applied on every start). Every change runs in one transaction that locks the event row, so many servers can share the database safely.

- With `DATABASE_URL` set (for example Neon: `neon env pull --project-id <id> --file .env -e DATABASE_URL`), the app uses that database over TLS.
- Without it, the app uses an embedded Postgres (PGlite) in `.data/pg`, so it runs with no setup.
- On first start against an empty database, an old `.data/state.json` is imported automatically.
- Every change is saved before the request is answered.

## Hosting on Vercel

The app runs on Vercel as one Express function (project `feastus-app`, region `sin1` next to the Neon database). Pages and `/assets` are served from the CDN (`vercel.json`).

Set these in the Vercel project (Settings → Environment Variables), then redeploy:

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Neon connection string (same as in `.env`) |
| `ORGANISER_PASSWORD` | Password for the organiser screen |
| `PUBLIC_URL` | `https://feastus-app.vercel.app` (already set) |
| `ARC_TREASURY_ADDRESS`, `RAZORPAY_*` | Optional, to turn on those payment methods |

Hosted, the organiser screen needs the password (a signed, HttpOnly cookie keeps you logged in for 12 hours). Guests use `/join`, sponsors `/sponsor`. Payment progress is worked out from the database on every check, so live updates work across serverless instances. Live Swiggy sign-in needs Swiggy to accept the hosted callback address (`/callback`); until then the app uses demo restaurants.

## Payments

Pick a method in step 4 of the organiser screen. Status updates stream to the page live (Server-Sent Events) and every step is stored in `payment_events`.

| Method | Turned on by | What happens |
|---|---|---|
| Simulated gateway | always | Approve or decline; it authorises, broadcasts and counts 3 confirmations in real time. No money moves. |
| Arc testnet USDC | `ARC_TREASURY_ADDRESS` | Pay the exact amount of test USDC from a browser wallet (or any wallet and paste the hash). The server watches Arc testnet for the transfer; it never holds a private key. Test USDC: https://faucet.circle.com/ |
| Razorpay | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay Checkout; the signature is checked on the server, and `POST /api/webhooks/razorpay` (with `RAZORPAY_WEBHOOK_SECRET`) confirms it too. Use test keys first. |

Paying locks the meal count. While a payment is in progress the plan cannot be edited; cancel the payment to change it. No Swiggy order is ever placed.

## Swiggy

The app starts with invented demo restaurants. Click **Connect Swiggy** to sign in with your phone number and OTP on Swiggy's page and use live data. Keep port 3000 and open the app as `localhost`, because the sign-in returns to `http://localhost:3000/callback`.

- Tools used: `get_addresses`, `search_restaurants`, `get_restaurant_menu`, `update_food_cart`, `get_food_cart`, `fetch_food_coupons`, `apply_food_coupon`, `flush_food_cart`.
- **No real orders:** `place_food_order` is not in the allowed list in `swiggy.js`, so the app cannot call it.
- "Check price" replaces what is in your real Swiggy cart. "Clear basket" empties it.
- Swiggy limits these orders to ₹1,000. The app prices one of each dish and scales up, so event totals are estimates.
- Dishes with sizes are not selectable.
- Your sign-in is stored in `.data/`. Do not share or commit that folder.
- Apply at https://mcp.swiggy.com/builders/access/ before hosting this publicly.

## Meal maths

meals = round(RSVPs × (1 − no-show rate)) × (1 + spare), rounded up.
The default no-show rate, 7.1%, comes from headcounts reported for five 2026 campus events (1,432 expected, 1,330 came). Change it on the organiser screen.

Not affiliated with Swiggy.
