// FeastUs server. Runs locally (npm start) or on Vercel as one function.
// All state lives in Postgres; nothing that matters is kept in memory between requests.
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Swiggy, CART_LIMIT } from './swiggy.js';
import { DemoSwiggy } from './demo.js';
import { openDb } from './lib/db.js';
import { createStore } from './lib/store.js';
import { createPayments } from './payments/index.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOSTED = !!process.env.VERCEL;
const PORT = Number(process.env.PORT || 3000);
const DATA = process.env.DATA_DIR || (HOSTED ? path.join(os.tmpdir(), 'feastus') : path.join(ROOT, '.data'));
const ASSETS = path.join(ROOT, 'public', 'assets');
const PUBLIC_URL = (process.env.PUBLIC_URL || (HOSTED && process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://localhost:${PORT}`)).replace(/\/$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(DATA, { recursive: true });

// ---------- state ----------
const fresh = () => ({
  event: { name: 'Demo Hackathon', date: '', venue: 'Main auditorium', expected: 45, sponsor: 'Demo Sponsor', budget: 8000, noShowPct: 7.1, bufferPct: 3, basis: 'rsvp' },
  rsvps: [], walkIns: 0, food: null, payment: null, closed: false,
});

let pgdb, store, payments, setupError = null;
try {
  if (HOSTED && !process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Add it in the Vercel project settings, then redeploy.');
  pgdb = await openDb({ dataDir: DATA });
  store = createStore(pgdb);
  payments = createPayments({ db: pgdb, eventId: store.EVENT_ID });
  if (!(await store.load(fresh))) {
    // First run on this database: bring in the old .data/state.json if there is one.
    let s = fresh(), old = null;
    try { s = { ...s, ...JSON.parse(fs.readFileSync(path.join(DATA, 'state.json'), 'utf8')) }; old = s.payment; s.payment = null; } catch { /* nothing to import */ }
    await store.transact(fresh, async () => ({ result: null, state: s }));
    if (old?.id) await payments.importPaid(old, { meals: old.meals, veg: old.veg, nonveg: old.nonveg, amount: old.amount, discount: old.discount, restaurant: old.restaurant, source: old.source });
  }
} catch (e) { setupError = e.message; console.error('FeastUs could not start:', e.message); }

// Swiggy sign-in is kept in Postgres (key per callback address), so every server instance can use it.
const kv = key => ({
  load: async () => (await pgdb.query('SELECT value FROM kv WHERE key = $1', [key])).rows[0]?.value ?? null,
  save: v => pgdb.query('INSERT INTO kv (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()', [key, JSON.stringify(v)]),
  clear: () => pgdb.query('DELETE FROM kv WHERE key = $1', [key]),
});
const live = new Swiggy({ url: process.env.SWIGGY_MCP_URL || 'https://mcp.swiggy.com/food', redirectUrl: `${PUBLIC_URL}/callback`, storage: kv(`swiggy:${PUBLIC_URL}/callback`) });
const demo = new DemoSwiggy();
const food = async () => ((await live.ensure()) ? live : demo);
if (!setupError && !HOSTED) {
  // One-time move of an old file-based Swiggy sign-in into the database.
  const old = path.join(DATA, 'swiggy-auth.json');
  try { if (fs.existsSync(old) && !(await live.linked())) { const { client, tokens } = JSON.parse(fs.readFileSync(old, 'utf8')); await kv(`swiggy:${PUBLIC_URL}/callback`).save({ client, tokens }); } } catch { /* ignore */ }
}

// Requests on one server take turns; across servers the event row lock in the store keeps them apart.
let db = fresh();
const lock = (() => { let last = Promise.resolve(); return fn => { const run = last.then(fn, fn); last = run.then(() => {}, () => {}); return run; }; })();
const withState = (write, fn) => lock(async () => {
  if (!write) { db = (await store.load(fresh)) ?? fresh(); return fn(); }
  return store.transact(fresh, async s => { db = s; const result = await fn(); return { result, state: db }; });
});
const save = () => {}; // the request's state is saved when its transaction commits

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
if (HOSTED) app.set('trust proxy', true);
class Bad extends Error { constructor(m, s = 400) { super(m); this.status = s; } }
// opts.state: false = no event state needed; opts.write: save the state (default: for anything but GET)
const wrap = (fn, opts = {}) => (req, res, next) => {
  if (setupError) return res.status(503).json({ error: `FeastUs is not set up yet: ${setupError}` });
  const write = opts.write ?? req.method !== 'GET';
  const run = opts.state === false ? Promise.resolve().then(() => fn(req, res)) : withState(write, () => fn(req, res));
  run.then(v => { if (!res.headersSent) res.json(v ?? { ok: true }); }).catch(next);
};
// Razorpay calls this from the internet; it needs the raw body for the signature check.
app.post('/api/webhooks/razorpay', express.raw({ type: 'application/json', limit: '100kb' }), wrap(req => payments.razorpayWebhook(req.body, req.get('x-razorpay-signature') || ''), { state: false }));
app.use(express.json({ limit: '50kb' }));
const text = (v, max, name) => { const s = String(v ?? '').trim(); if (!s || s.length > max) throw new Bad(`${name} is needed (up to ${max} characters).`); return s; };
const num = (v, lo, hi, name) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < lo || n > hi) throw new Bad(`${name} must be between ${lo} and ${hi}.`); return n; };
const DIET = ['veg', 'nonveg'];
const appHeader = req => ['feastus', 'mealproof'].includes(req.get('x-app'));

// ---------- organiser login ----------
// Locally the organiser screen works on this computer without a password. Hosted (or FORCE_LOGIN=1),
// it needs ORGANISER_PASSWORD; a signed, HttpOnly cookie keeps the organiser logged in for 12 hours.
const ORG_PASS = process.env.ORGANISER_PASSWORD || '';
const FORCE_LOGIN = HOSTED || process.env.FORCE_LOGIN === '1';
const sessionKey = crypto.createHash('sha256').update(`feastus-session\0${process.env.SESSION_SECRET || ''}\0${ORG_PASS}\0${process.env.DATABASE_URL || ''}`).digest();
const sign = exp => crypto.createHmac('sha256', sessionKey).update(String(exp)).digest('base64url');
const sameBytes = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim()).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
const validSession = req => { const [exp, sig] = String(cookies(req).fs_org || '').split('.'); return !!ORG_PASS && !!exp && Number(exp) > Date.now() && sameBytes(sign(exp), sig || ''); };
const isLocal = req => ['localhost', '127.0.0.1'].includes(req.hostname) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const authed = req => (!FORCE_LOGIN && isLocal(req)) || validSession(req);
const sessionCookie = (req, value, maxAge) => `fs_org=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${HOSTED || req.secure ? '; Secure' : ''}`;
const orgGuard = (req, res, next) => {
  if (req.method !== 'GET' && !appHeader(req)) return res.status(403).json({ error: 'Blocked.' });
  if (authed(req)) return next();
  if (!ORG_PASS) return res.status(FORCE_LOGIN ? 503 : 403).json({ error: FORCE_LOGIN ? 'Organiser login is not set up yet. Add ORGANISER_PASSWORD in the Vercel project settings, then redeploy.' : 'Open the organiser screen on the computer running the app.' });
  return res.status(401).json({ error: 'Please log in as the organiser.', login: true });
};
const tries = new Map();
app.post('/api/login', async (req, res) => {
  if (!appHeader(req)) return res.status(403).json({ error: 'Blocked.' });
  if (!ORG_PASS) return res.status(503).json({ error: 'Organiser login is not set up yet.' });
  const who = req.ip || 'local', t = tries.get(who) || { n: 0, until: 0 };
  if (t.until > Date.now()) return res.status(429).json({ error: 'Too many tries. Wait a minute and try again.' });
  const digest = v => crypto.createHash('sha256').update(String(v)).digest();
  if (!crypto.timingSafeEqual(digest(req.body?.password ?? ''), digest(ORG_PASS))) {
    t.n++; if (t.n >= 5) { t.n = 0; t.until = Date.now() + 60_000; } tries.set(who, t);
    await sleep(600);
    return res.status(401).json({ error: 'Wrong password.' });
  }
  tries.delete(who);
  const exp = Date.now() + 12 * 3600_000;
  res.setHeader('set-cookie', sessionCookie(req, `${exp}.${sign(exp)}`, 43200));
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { res.setHeader('set-cookie', sessionCookie(req, '', 0)); res.json({ ok: true }); });

// ---------- pages ----------
// On Vercel the pages and /assets come straight from the CDN (see vercel.json); these routes serve them locally.
const page = f => (_q, res) => res.sendFile(path.join(ASSETS, f));
app.get('/', (req, res) => res.redirect(HOSTED || isLocal(req) ? '/organiser' : '/join'));
app.get('/organiser', page('organiser.html'));
app.get('/join', page('participant.html'));
app.get('/sponsor', page('sponsor.html'));
app.use('/assets', express.static(ASSETS));

// ---------- participant ----------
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

// ---------- organiser ----------
const org = express.Router(); org.use(orgGuard); app.use('/api/org', org);
// The address guests' phones can reach: prefer Wi-Fi/Ethernet over VirtualBox, Hyper-V, Docker or WSL adapters. PUBLIC_HOST overrides it.
const lan = () => {
  if (process.env.PUBLIC_HOST) return process.env.PUBLIC_HOST;
  const virtual = /virtual|vbox|vmware|vethernet|hyper-v|docker|wsl|tailscale|zerotier/i;
  const score = ({ name, address }) => (virtual.test(name) || /^192\.168\.56\./.test(address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address) ? 0 : 2) + (/wi-?fi|wlan|wireless/i.test(name) ? 1 : 0);
  return Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list || []).filter(i => i.family === 'IPv4' && !i.internal).map(i => ({ name, address: i.address })))
    .sort((a, b) => score(b) - score(a))[0]?.address;
};
const joinUrl = () => (HOSTED || process.env.PUBLIC_URL ? `${PUBLIC_URL}/join` : `http://${lan() || 'localhost'}:${PORT}/join`);
const state = async () => ({
  event: db.event, plan: plan(), estimate: estimate(), food: db.food, payment: db.payment, closed: db.closed, walkIns: db.walkIns,
  counts: { yes: going().length, no: db.rsvps.length - going().length, veg: going().filter(r => r.diet === 'veg').length, served: db.rsvps.filter(r => r.served).length, demo: db.rsvps.filter(r => r.demo).length },
  joinUrl: joinUrl(), live: live.connected || await live.linked(), cartLimit: CART_LIMIT,
  pending: await payments.pending(), providers: payments.providers(), database: pgdb.kind, hosted: HOSTED, login: FORCE_LOGIN,
});
const unpaid = async () => {
  if (db.payment) throw new Bad('Payment is done, so the plan is locked.');
  if (await payments.pending()) throw new Bad('A payment is in progress. Finish or cancel it to change the plan.');
};
org.get('/state', wrap(state));
org.put('/event', wrap(async req => {
  await unpaid(); const b = req.body;
  db.event = {
    name: text(b.name, 80, 'Event name'), date: String(b.date || '').slice(0, 10), venue: text(b.venue, 80, 'Venue'), sponsor: text(b.sponsor, 80, 'Sponsor'),
    expected: Math.round(num(b.expected, 1, 5000, 'Expected headcount')), budget: num(b.budget, 0, 1e7, 'Food budget'),
    noShowPct: num(b.noShowPct, 0, 90, 'No-show rate'), bufferPct: num(b.bufferPct, 0, 50, 'Spare meals'), basis: b.basis === 'expected' ? 'expected' : 'rsvp',
  };
  save(); return state();
}));
org.post('/demo-guests', wrap(async () => {
  await unpaid();
  for (let i = 0; i < 40; i++) addRsvp(`Simulated guest ${db.rsvps.length + 1}`, i % 5 < 2 ? 'veg' : 'nonveg', { demo: true });
  save(); return state();
}));
// The event's payments are deleted when this transaction commits, so none is pending any more.
org.post('/reset', wrap(async () => { db = { ...fresh(), resetPayments: true }; return { ...(await state()), pending: null }; }));

org.post('/swiggy/connect', wrap(async () => { const r = await live.connect(); if (r.connected && !db.payment) db.food = null; return r; }));
org.post('/swiggy/disconnect', wrap(async () => { await live.disconnect(); if (!db.payment) db.food = null; return state(); }));
org.post('/swiggy/clear-cart', wrap(async () => { await (await food()).clearCart(); if (!db.payment) db.food = null; return state(); }));
org.get('/swiggy/addresses', wrap(async () => (await food()).addresses()));
org.get('/swiggy/restaurants', wrap(async req => (await food()).restaurants(text(req.query.addressId, 200, 'Address'), text(req.query.q, 60, 'Search'))));
org.get('/swiggy/menu', wrap(async req => (await food()).menu(text(req.query.addressId, 200, 'Address'), text(req.query.restaurantId, 200, 'Restaurant'))));
org.post('/swiggy/cart', wrap(async req => {
  await unpaid();
  const addressId = text(req.body.addressId, 200, 'Address');
  const dish = (d, n) => ({ id: text(d?.id, 200, n), name: text(d?.name, 200, n), price: num(d?.price, 0, 1e5, 'Price') });
  const restaurant = { id: text(req.body.restaurant?.id, 200, 'Restaurant'), name: text(req.body.restaurant?.name, 200, 'Restaurant') };
  const veg = dish(req.body.veg, 'A veg dish'), nonveg = req.body.nonveg ? dish(req.body.nonveg, 'Non-veg dish') : null;
  const f = await food();
  const cart = await f.setCart(addressId, restaurant, [veg, nonveg].filter(Boolean));
  if (cart.toPay > CART_LIMIT) throw new Bad(`This sample basket is over Swiggy's ₹${CART_LIMIT} limit. Pick cheaper dishes.`);
  db.food = { addressId, restaurant, veg, nonveg, cart, source: f.live ? 'swiggy' : 'demo' };
  return state();
}));
const needFood = () => { if (!db.food) throw new Bad('Choose dishes and check the price first.'); return db.food; };
org.get('/swiggy/coupons', wrap(async () => { const f = needFood(); return (await food()).coupons(f.addressId, f.restaurant.id); }));
org.post('/swiggy/coupon', wrap(async req => {
  await unpaid(); const f = needFood();
  const cart = await (await food()).applyCoupon(f.addressId, f.restaurant, text(req.body.code, 80, 'Coupon'));
  if (!cart.discount) throw new Bad('Swiggy gave no discount for this coupon.');
  f.cart = cart; return state();
}));

// Payment: the organiser picks a gateway; status streams back over SSE. No Swiggy order is placed.
org.get('/payments/providers', wrap(() => payments.providers(), { state: false }));
org.post('/pay', wrap(async req => {
  if (db.payment) throw new Bad('Payment is done, so the plan is locked.');
  const f = needFood(), q = estimate();
  if (q.meals < 1) throw new Bad('There are no meals to order.');
  const snapshot = { meals: q.meals, veg: q.veg, nonveg: q.nonveg, amount: q.total, discount: q.discount, restaurant: f.restaurant.name, source: f.source };
  await payments.create(String(req.body?.provider || 'simulated'), { amountInr: q.total, snapshot });
  return state();
}, { write: false }));
org.get('/payments/:id', wrap(req => payments.get(req.params.id), { state: false }));
// Live status: the server re-reads the payment every 0.7 s and sends changes; browsers reconnect after 50 s.
org.get('/payments/:id/events', async (req, res, next) => {
  if (setupError) return res.status(503).json({ error: setupError });
  let v;
  try { v = await payments.get(req.params.id); } catch (e) { return next(e); }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  let closed = false, last = '';
  req.on('close', () => { closed = true; });
  const send = x => { const s = JSON.stringify(x); if (s !== last) { last = s; res.write(`event: payment\ndata: ${s}\n\n`); } };
  res.write('retry: 1500\n\n'); send(v);
  const until = Date.now() + 50_000;
  try {
    while (!closed && v.status === 'pending' && Date.now() < until) {
      await sleep(700);
      try { v = await payments.get(req.params.id); } catch { v = { id: req.params.id, status: 'cancelled', note: 'This payment no longer exists.' }; }
      send(v);
    }
  } catch (e) { console.error('Payment stream:', e.message); }
  res.end();
});
org.post('/payments/:id/simulate', wrap(req => payments.simulate(req.params.id, req.body?.outcome === 'decline' ? 'decline' : 'approve'), { state: false }));
org.post('/payments/:id/tx', wrap(req => payments.submitTx(req.params.id, String(req.body?.hash || '').trim()), { state: false }));
org.post('/payments/:id/razorpay', wrap(req => payments.razorpayConfirm(req.params.id, req.body || {}), { state: false }));
org.post('/payments/:id/cancel', wrap(async req => { await payments.cancel(req.params.id); return state(); }, { write: false }));

const canServe = () => { if (!db.payment) throw new Bad('Pay for the order first.'); if (db.closed) throw new Bad('Food service is closed.'); if (report().left < 1) throw new Bad('No meals left.'); };
org.post('/serve', wrap(async req => {
  canServe();
  const r = db.rsvps.find(x => x.code === String(req.body.code || '').trim());
  if (!r) throw new Bad('No meal pass has this code.');
  if (r.served) throw new Bad(`${r.name} has already been served.`);
  r.status = 'yes'; r.served = true; return { ...(await state()), served: { name: r.name, diet: r.diet } };
}));
org.post('/walk-in', wrap(() => { canServe(); db.walkIns++; return state(); }));
org.post('/demo-serve', wrap(() => {
  canServe(); let left = report().left;
  db.rsvps.filter(r => r.demo && r.status === 'yes' && !r.served).forEach((r, i) => { if (left > 0 && i % 13 !== 12) { r.served = true; left--; } });
  return state();
}));
org.post('/close', wrap(() => { if (!db.payment) throw new Bad('Pay for the order first.'); db.closed = true; return state(); }));

// Swiggy sends the organiser back here after sign-in.
app.get('/callback', async (req, res) => {
  try {
    if (setupError) throw new Error(setupError);
    if (!authed(req)) throw new Error('Log in on the organiser screen first, then connect Swiggy again.');
    if (req.query.error) throw new Error('Swiggy sign-in was cancelled.');
    await live.finishAuth(String(req.query.code || ''), String(req.query.state || ''));
    await withState(true, () => { if (!db.payment) db.food = null; });
    res.redirect('/organiser#food');
  } catch (e) { console.error(e.message); res.status(400).type('text').send(`${e.message}\n\nGo back to ${PUBLIC_URL}/organiser`); }
});
app.use((e, _q, res, _n) => { const s = e.status || 502; if (s >= 500) console.error(e); if (res.headersSent) return res.end(); res.status(s).json({ error: e.message || 'Something went wrong.' }); });

if (!HOSTED) {
  const on = setupError ? 'none' : payments.providers().filter(p => p.enabled).map(p => p.label).join(', ');
  app.listen(PORT, () => console.log(`Organiser:   http://localhost:${PORT}/organiser\nParticipant: ${joinUrl()}\nSponsor:     ${joinUrl().replace(/\/join$/, '/sponsor')}\nDatabase:    ${setupError ? 'not connected' : `${pgdb.label} (${pgdb.kind})`}\nPayments:    ${on}`));
  const stop = async () => { await pgdb?.close().catch(() => {}); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
export default app;
