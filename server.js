import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Swiggy, CART_LIMIT } from './swiggy.js';
import { DemoSwiggy } from './demo.js';
import { openDb } from './lib/db.js';
import { createStore, paymentSummary } from './lib/store.js';
import { createPayments } from './payments/index.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA = process.env.DATA_DIR || path.join(ROOT, '.data');
fs.mkdirSync(DATA, { recursive: true });

// ---------- state ----------
const fresh = () => ({
  event: { name: 'Demo Hackathon', date: '', venue: 'Main auditorium', expected: 45, sponsor: 'Demo Sponsor', budget: 8000, noShowPct: 7.1, bufferPct: 3, basis: 'rsvp' },
  rsvps: [], walkIns: 0, food: null, payment: null, closed: false,
});
const STATE = path.join(DATA, 'state.json');
const pgdb = await openDb({ dataDir: DATA });
const store = createStore(pgdb);
let db = fresh();
const save = () => store.save(db);
const payments = createPayments({
  db: pgdb, eventId: store.EVENT_ID,
  onPaid: async row => { db.payment = paymentSummary(row); await save(); },
});
const loaded = await store.load(fresh);
if (loaded) db = loaded;
else {
  // First run on this database: bring in the old state.json if there is one.
  try { db = { ...db, ...JSON.parse(fs.readFileSync(STATE, 'utf8')) }; } catch { /* nothing to import */ }
  const old = db.payment; db.payment = null;
  await save();
  if (old?.id) {
    const row = await payments.importPaid(old, { meals: old.meals, veg: old.veg, nonveg: old.nonveg, amount: old.amount, discount: old.discount, restaurant: old.restaurant, source: old.source });
    if (row) { db.payment = paymentSummary(row); await save(); }
  }
}
await payments.start();

const live = new Swiggy({ url: process.env.SWIGGY_MCP_URL || 'https://mcp.swiggy.com/food', redirectUrl: `http://localhost:${PORT}/callback`, dataDir: DATA });
const demo = new DemoSwiggy();
const food = () => (live.connected ? live : demo);

// ---------- maths ----------
const going = () => db.rsvps.filter(r => r.status === 'yes');
function plan() {
  const e = db.event, yes = going();
  const fromRsvp = e.basis === 'rsvp' && yes.length > 0;
  const base = fromRsvp ? yes.length : e.expected;
  const forecast = Math.round(base * (1 - e.noShowPct / 100));
  const meals = Math.ceil(forecast * (1 + e.bufferPct / 100));
  const vegShare = yes.length ? yes.filter(r => r.diet === 'veg').length / yes.length : 0.5;
  const veg = db.food && !db.food.nonveg ? meals : Math.round(meals * vegShare);
  return { basis: fromRsvp ? 'rsvp' : 'expected', base, forecast, meals, veg, nonveg: meals - veg, vegShare };
}
// Scale a one-of-each Swiggy basket up to the whole event. This is an estimate, not a Swiggy quote.
function estimate() {
  const f = db.food; if (!f) return null;
  const p = plan(), c = f.cart, r2 = n => Math.round(n * 100) / 100;
  const price = d => (d ? c.items.find(i => i.id === d.id)?.price ?? d.price : 0);
  const items = p.veg * price(f.veg) + p.nonveg * price(f.nonveg);
  const taxes = c.itemTotal ? items * (c.taxes / c.itemTotal) : 0;
  const total = Math.max(0, items + taxes + c.delivery - c.discount);
  return { ...p, items: r2(items), taxes: r2(taxes), delivery: c.delivery, discount: c.discount, total: r2(total), carts: Math.ceil(total / CART_LIMIT) };
}
function report() {
  const e = db.event, pay = db.payment, yes = going();
  const served = db.rsvps.filter(r => r.served).length + db.walkIns;
  const ordered = pay?.meals ?? null;
  const left = ordered == null ? null : Math.max(0, ordered - served);
  return {
    event: { name: e.name, date: e.date, venue: e.venue, sponsor: e.sponsor, budget: e.budget, expected: e.expected },
    closed: db.closed, simulatedGuests: db.rsvps.some(r => r.demo), source: pay?.source ?? null, restaurant: pay?.restaurant ?? null,
    rsvps: yes.length, served, walkIns: db.walkIns, ordered, left, leftPct: ordered ? left / ordered : null,
    noShows: db.closed ? yes.filter(r => !r.served).length : null,
    spend: pay?.amount ?? null, discount: pay?.discount ?? null,
    costPerServed: pay && served ? pay.amount / served : null,
    leftValue: pay ? left * (pay.amount / ordered) : null,
    fewerThanExpected: ordered == null ? null : e.expected - ordered,
  };
}

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
// Changes are answered only once they are safely in Postgres.
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).then(async v => { if (req.method !== 'GET') await store.flush(); if (!res.headersSent) res.json(v ?? { ok: true }); }).catch(next);
// Razorpay calls this from the internet; it needs the raw body for the signature check.
app.post('/api/webhooks/razorpay', express.raw({ type: 'application/json', limit: '100kb' }), wrap(req => payments.razorpayWebhook(req.body, req.get('x-razorpay-signature') || '')));
app.use(express.json({ limit: '50kb' }));
class Bad extends Error { constructor(m, s = 400) { super(m); this.status = s; } }
const text = (v, max, name) => { const s = String(v ?? '').trim(); if (!s || s.length > max) throw new Bad(`${name} is needed (up to ${max} characters).`); return s; };
const num = (v, lo, hi, name) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < lo || n > hi) throw new Bad(`${name} must be between ${lo} and ${hi}.`); return n; };
const DIET = ['veg', 'nonveg'];

// Organiser pages work only on the organiser's own computer, because they can touch a real Swiggy cart.
const isLocal = req => ['localhost', '127.0.0.1'].includes(req.hostname) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const localOnly = (req, res, next) => {
  if (!isLocal(req)) return res.status(403).send('Open the organiser screen on the computer running the app.');
  if (req.method !== 'GET' && req.get('x-app') !== 'mealproof') return res.status(403).json({ error: 'Blocked.' });
  next();
};
const page = f => (_q, res) => res.sendFile(path.join(ROOT, 'public', f));
app.get('/', (req, res) => res.redirect(isLocal(req) ? '/organiser' : '/join'));
app.get('/organiser', localOnly, page('organiser.html'));
app.get('/join', page('participant.html'));
app.get('/sponsor', page('sponsor.html'));
app.use('/assets', express.static(path.join(ROOT, 'public')));

// Participant
const pub = r => ({ id: r.id, name: r.name, diet: r.diet, status: r.status, code: r.code, served: r.served });
const mine = req => db.rsvps.find(r => r.id === req.params.id) || (() => { throw new Bad('RSVP not found.', 404); })();
app.get('/api/event', wrap(() => { const { name, date, venue, sponsor } = db.event; return { name, date, venue, sponsor, locked: !!db.payment, closed: db.closed, dishes: db.food && { veg: db.food.veg.name, nonveg: db.food.nonveg?.name ?? null } }; }));
function addRsvp(name, diet, extra = {}) {
  let code; do code = String(crypto.randomInt(1000, 10000)); while (db.rsvps.some(r => r.code === code));
  const r = { id: crypto.randomUUID(), name, diet, status: 'yes', code, served: false, ...extra };
  db.rsvps.push(r); return r;
}
app.post('/api/rsvp', wrap(req => {
  if (db.payment) throw new Bad('The food order is final, so RSVPs are closed. Ask at the food counter.');
  if (db.rsvps.length >= 2000) throw new Bad('This event is full.');
  const name = text(req.body.name, 60, 'Your name');
  if (!DIET.includes(req.body.diet)) throw new Bad('Choose a meal.');
  const r = addRsvp(name, req.body.diet); save(); return pub(r);
}));
app.get('/api/rsvp/:id', wrap(req => pub(mine(req))));
app.patch('/api/rsvp/:id', wrap(req => {
  const r = mine(req);
  if (r.served || db.closed) throw new Bad('This meal pass can no longer be changed.');
  const { status, diet } = req.body;
  if (status !== undefined) { if (!['yes', 'no'].includes(status)) throw new Bad('Bad status.'); if (db.payment && status === 'yes' && r.status === 'no') throw new Bad('The food order is final. Ask at the food counter.'); r.status = status; }
  if (diet !== undefined) { if (!DIET.includes(diet)) throw new Bad('Choose a meal.'); if (db.payment) throw new Bad('The food order is final, so the meal cannot be changed.'); r.diet = diet; }
  save(); return pub(r);
}));

// Sponsor: totals only, no names
app.get('/api/report', wrap(() => report()));

// Organiser
const org = express.Router(); org.use(localOnly); app.use('/api/org', org);
// The address guests' phones can reach: prefer Wi-Fi/Ethernet over VirtualBox, Hyper-V, Docker or WSL adapters. PUBLIC_HOST overrides it.
const lan = () => {
  if (process.env.PUBLIC_HOST) return process.env.PUBLIC_HOST;
  const virtual = /virtual|vbox|vmware|vethernet|hyper-v|docker|wsl|tailscale|zerotier/i;
  const score = ({ name, address }) => (virtual.test(name) || /^192\.168\.56\./.test(address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address) ? 0 : 2) + (/wi-?fi|wlan|wireless/i.test(name) ? 1 : 0);
  return Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list || []).filter(i => i.family === 'IPv4' && !i.internal).map(i => ({ name, address: i.address })))
    .sort((a, b) => score(b) - score(a))[0]?.address;
};
const state = () => ({
  event: db.event, plan: plan(), estimate: estimate(), food: db.food, payment: db.payment, closed: db.closed, walkIns: db.walkIns,
  counts: { yes: going().length, no: db.rsvps.length - going().length, veg: going().filter(r => r.diet === 'veg').length, served: db.rsvps.filter(r => r.served).length, demo: db.rsvps.filter(r => r.demo).length },
  joinUrl: `http://${lan() || 'localhost'}:${PORT}/join`, live: live.connected, cartLimit: CART_LIMIT,
  pending: payments.current(), providers: payments.providers(), database: pgdb.kind,
});
const unpaid = () => {
  if (db.payment) throw new Bad('Payment is done, so the plan is locked.');
  if (payments.current()) throw new Bad('A payment is in progress. Finish or cancel it to change the plan.');
};
org.get('/state', wrap(state));
org.put('/event', wrap(req => {
  unpaid(); const b = req.body;
  db.event = {
    name: text(b.name, 80, 'Event name'), date: String(b.date || '').slice(0, 10), venue: text(b.venue, 80, 'Venue'), sponsor: text(b.sponsor, 80, 'Sponsor'),
    expected: Math.round(num(b.expected, 1, 5000, 'Expected headcount')), budget: num(b.budget, 0, 1e7, 'Food budget'),
    noShowPct: num(b.noShowPct, 0, 90, 'No-show rate'), bufferPct: num(b.bufferPct, 0, 50, 'Spare meals'), basis: b.basis === 'expected' ? 'expected' : 'rsvp',
  };
  save(); return state();
}));
org.post('/demo-guests', wrap(() => {
  unpaid();
  for (let i = 0; i < 40; i++) addRsvp(`Simulated guest ${db.rsvps.length + 1}`, i % 5 < 2 ? 'veg' : 'nonveg', { demo: true });
  save(); return state();
}));
org.post('/reset', wrap(async () => { payments.reset(); db = fresh(); await store.reset(db); return state(); }));

org.post('/swiggy/connect', wrap(async () => { const r = await live.connect(); if (r.connected && !db.payment) { db.food = null; save(); } return r; }));
org.post('/swiggy/disconnect', wrap(async () => { await live.disconnect(); if (!db.payment) db.food = null; save(); return state(); }));
org.post('/swiggy/clear-cart', wrap(async () => { await food().clearCart(); if (!db.payment) db.food = null; save(); return state(); }));
org.get('/swiggy/addresses', wrap(() => food().addresses()));
org.get('/swiggy/restaurants', wrap(req => food().restaurants(text(req.query.addressId, 200, 'Address'), text(req.query.q, 60, 'Search'))));
org.get('/swiggy/menu', wrap(req => food().menu(text(req.query.addressId, 200, 'Address'), text(req.query.restaurantId, 200, 'Restaurant'))));
org.post('/swiggy/cart', wrap(async req => {
  unpaid();
  const addressId = text(req.body.addressId, 200, 'Address');
  const dish = (d, n) => ({ id: text(d?.id, 200, n), name: text(d?.name, 200, n), price: num(d?.price, 0, 1e5, 'Price') });
  const restaurant = { id: text(req.body.restaurant?.id, 200, 'Restaurant'), name: text(req.body.restaurant?.name, 200, 'Restaurant') };
  const veg = dish(req.body.veg, 'A veg dish'), nonveg = req.body.nonveg ? dish(req.body.nonveg, 'Non-veg dish') : null;
  const cart = await food().setCart(addressId, restaurant, [veg, nonveg].filter(Boolean));
  if (cart.toPay > CART_LIMIT) throw new Bad(`This sample basket is over Swiggy's ₹${CART_LIMIT} limit. Pick cheaper dishes.`);
  unpaid(); db.food = { addressId, restaurant, veg, nonveg, cart, source: food().live ? 'swiggy' : 'demo' };
  save(); return state();
}));
const needFood = () => { if (!db.food) throw new Bad('Choose dishes and check the price first.'); return db.food; };
org.get('/swiggy/coupons', wrap(() => { const f = needFood(); return food().coupons(f.addressId, f.restaurant.id); }));
org.post('/swiggy/coupon', wrap(async req => {
  unpaid(); const f = needFood();
  const cart = await food().applyCoupon(f.addressId, f.restaurant, text(req.body.code, 80, 'Coupon'));
  if (!cart.discount) throw new Bad('Swiggy gave no discount for this coupon.');
  unpaid(); f.cart = cart; save(); return state();
}));

// Payment: the organiser picks a gateway; status updates stream back over SSE. No Swiggy order is placed.
org.get('/payments/providers', wrap(() => payments.providers()));
org.post('/pay', wrap(async req => {
  if (db.payment) throw new Bad('Payment is done, so the plan is locked.');
  const f = needFood(), q = estimate();
  if (q.meals < 1) throw new Bad('There are no meals to order.');
  const snapshot = { meals: q.meals, veg: q.veg, nonveg: q.nonveg, amount: q.total, discount: q.discount, restaurant: f.restaurant.name, source: f.source };
  await payments.create(String(req.body?.provider || 'simulated'), { amountInr: q.total, snapshot });
  return state();
}));
org.get('/payments/:id', wrap(req => payments.get(req.params.id)));
org.get('/payments/:id/events', async (req, res, next) => {
  try {
    const first = await payments.get(req.params.id);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const send = v => res.write(`event: payment\ndata: ${JSON.stringify(v)}\n\n`);
    send(first);
    const off = payments.subscribe(v => { if (v.id === first.id) send(v); });
    const beat = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.on('close', () => { off(); clearInterval(beat); });
  } catch (e) { next(e); }
});
org.post('/payments/:id/simulate', wrap(req => payments.simulate(req.params.id, req.body?.outcome === 'decline' ? 'decline' : 'approve')));
org.post('/payments/:id/tx', wrap(req => payments.submitTx(req.params.id, String(req.body?.hash || '').trim())));
org.post('/payments/:id/razorpay', wrap(req => payments.razorpayConfirm(req.params.id, req.body || {})));
org.post('/payments/:id/cancel', wrap(async req => { await payments.cancel(req.params.id); return state(); }));

const canServe = () => { if (!db.payment) throw new Bad('Pay for the order first.'); if (db.closed) throw new Bad('Food service is closed.'); if (report().left < 1) throw new Bad('No meals left.'); };
org.post('/serve', wrap(req => {
  canServe();
  const r = db.rsvps.find(x => x.code === String(req.body.code || '').trim());
  if (!r) throw new Bad('No meal pass has this code.');
  if (r.served) throw new Bad(`${r.name} has already been served.`);
  r.status = 'yes'; r.served = true; save(); return { ...state(), served: { name: r.name, diet: r.diet } };
}));
org.post('/walk-in', wrap(() => { canServe(); db.walkIns++; save(); return state(); }));
org.post('/demo-serve', wrap(() => {
  canServe(); let left = report().left;
  db.rsvps.filter(r => r.demo && r.status === 'yes' && !r.served).forEach((r, i) => { if (left > 0 && i % 13 !== 12) { r.served = true; left--; } });
  save(); return state();
}));
org.post('/close', wrap(() => { if (!db.payment) throw new Bad('Pay for the order first.'); db.closed = true; save(); return state(); }));

app.get('/callback', localOnly, async (req, res) => {
  try {
    if (req.query.error) throw new Error('Swiggy sign-in was cancelled.');
    await live.finishAuth(String(req.query.code || ''), String(req.query.state || ''));
    if (!db.payment) { db.food = null; save(); }
    res.redirect('/organiser#food');
  } catch (e) { console.error(e); res.status(400).type('text').send(`${e.message}\n\nGo back to http://localhost:${PORT}/organiser`); }
});
app.use((e, _q, res, _n) => { const s = e.status || 502; if (s >= 500) console.error(e); res.status(s).json({ error: e.message || 'Something went wrong.' }); });

const on = payments.providers().filter(p => p.enabled).map(p => p.label).join(', ');
app.listen(PORT, () => console.log(`Organiser:   http://localhost:${PORT}/organiser\nParticipant: http://${lan() || 'localhost'}:${PORT}/join\nSponsor:     http://${lan() || 'localhost'}:${PORT}/sponsor\nDatabase:    ${pgdb.label} (${pgdb.kind})\nPayments:    ${on}`));
const stop = async () => { await store.flush().catch(() => {}); await pgdb.close().catch(() => {}); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
if (fs.existsSync(live.file)) live.connect().catch(e => console.error('Swiggy reconnect failed:', e.message));
