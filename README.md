# MealProof prototype

Plans event food from RSVPs, prices it with Swiggy, and reports the result to the sponsor.

## Run

Needs Node.js 20 or newer.

    npm install
    npm start

| Screen | Address |
|---|---|
| Organiser | http://localhost:3000/organiser (only on this computer) |
| Participant | http://YOUR-IP:3000/join (the organiser screen shows the exact link) |
| Sponsor report | http://YOUR-IP:3000/sponsor |

`npm test` runs the whole flow against demo data and a local stand-in for Swiggy.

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
