// Runs the whole flow twice: demo data, then a local stand-in for Swiggy with OAuth.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn } from 'node:child_process';
import { startFake } from './fake-swiggy.js';
const PORT = 3457, B = `http://localhost:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-'));
const fake = await startFake(3458);
// DATABASE_URL is blanked so the test always uses a throwaway embedded Postgres, never the real database.
const start = () => { const a = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT, DATA_DIR: dir, DATABASE_URL: process.env.TEST_DATABASE_URL || '', ARC_TREASURY_ADDRESS: '', RAZORPAY_KEY_ID: '', SIM_STEP_MS: '40', PAYMENT_POLL_MS: '200', SWIGGY_MCP_URL: 'http://localhost:3458/food' }, stdio: ['ignore', 'pipe', 'inherit'] }); return new Promise(ok => a.stdout.once('data', () => ok(a))); };
let app = await start();
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function pay(provider = 'simulated') {
  let s = await api('/org/pay', 'POST', { provider }); const id = s.pending.id;
  // the live stream sends the current status straight away
  const ctl = new AbortController(), r = await fetch(`${B}/api/org/payments/${id}/events`, { signal: ctl.signal });
  assert.match(r.headers.get('content-type'), /text\/event-stream/);
  const rd = r.body.getReader(); const first = new TextDecoder().decode((await rd.read()).value); ctl.abort();
  assert.match(first, /event: payment/); assert.ok(first.includes(id));
  return id;
}
const api = async (p, method = 'GET', body, want = 200, h = { 'x-app': 'mealproof' }) => { const r = await fetch(B + '/api' + p, { method, headers: { ...h, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); const d = await r.json(); assert.equal(r.status, want, `${method} ${p}: ${JSON.stringify(d)}`); return d; };
async function flow(addressId, coupon) {
  const me = await api('/rsvp', 'POST', { name: 'Test <b>', diet: 'veg' });
  await api('/rsvp', 'POST', { name: '', diet: 'veg' }, 400);
  await api('/rsvp/' + me.id, 'PATCH', { status: 'no' }); await api('/rsvp/' + me.id, 'PATCH', { status: 'yes' });
  let s = await api('/org/demo-guests', 'POST');
  assert.equal(s.plan.base, 41); assert.equal(s.plan.forecast, 38); assert.equal(s.plan.meals, 40);
  await api('/org/pay', 'POST', undefined, 400);
  const [r] = await api(`/org/swiggy/restaurants?addressId=${addressId}&q=biryani`);
  const m = (await api(`/org/swiggy/menu?addressId=${addressId}&restaurantId=${r.id}`)).filter(d => d.usable);
  s = await api('/org/swiggy/cart', 'POST', { addressId, restaurant: r, veg: m.find(d => d.veg), nonveg: m.find(d => !d.veg) });
  const before = s.estimate.total; assert.ok((await api('/org/swiggy/coupons')).some(c => c.id === coupon && c.ok));
  s = await api('/org/swiggy/coupon', 'POST', { code: coupon }); assert.ok(s.estimate.total < before);
  await api('/org/pay', 'POST', { provider: 'arc' }, 400); // off until a treasury address is set
  const declined = await pay(); await api(`/org/payments/${declined}/simulate`, 'POST', { outcome: 'decline' });
  for (let i = 0; i < 100 && (await api('/org/state')).pending; i++) await sleep(30);
  assert.equal((await api('/org/payments/' + declined)).status, 'failed');
  const id = await pay(); assert.match(id, /^SIM-/);
  await api('/org/swiggy/coupon', 'POST', { code: coupon }, 400); // plan is frozen while paying
  await api(`/org/payments/${id}/simulate`, 'POST', { outcome: 'approve' });
  for (let i = 0; i < 200 && !(s = await api('/org/state')).payment; i++) await sleep(30);
  assert.equal(s.payment.id, id); assert.equal(s.pending, null); await api('/org/pay', 'POST', undefined, 400);
  await api('/rsvp', 'POST', { name: 'Late', diet: 'veg' }, 400);
  await api('/org/serve', 'POST', { code: me.code }); await api('/org/serve', 'POST', { code: me.code }, 400);
  await api('/org/walk-in', 'POST'); await api('/org/demo-serve', 'POST'); await api('/org/close', 'POST');
  const rep = await api('/report'); assert.equal(rep.served + rep.left, rep.ordered); assert.ok(!JSON.stringify(rep).includes('Test'));
  return { ...rep, estimate: s.estimate };
}
try {
  const d = await flow('demo-campus', 'DEMO40'); assert.equal(d.source, 'demo');
  await api('/org/reset', 'POST', undefined, 403, {}); await api('/org/reset', 'POST');
  const { authUrl } = await api('/org/swiggy/connect', 'POST'); assert.ok(authUrl.includes('code_challenge'));
  assert.equal((await fetch(`${B}/callback?code=abc&state=wrong`)).status, 400);
  await fetch(authUrl); assert.equal((await api('/org/state')).live, true);
  const l = await flow('a1', 'SAVE50'); assert.equal(l.source, 'swiggy');
  assert.ok(!fake.calls.includes('place_food_order'));
  // everything survives a restart (it lives in Postgres now)
  const before = await api('/org/state'); app.kill(); await sleep(300); app = await start();
  const after = await api('/org/state');
  assert.equal(after.payment.id, before.payment.id); assert.equal(after.closed, true); assert.equal(after.counts.served, before.counts.served); assert.equal(after.database, process.env.TEST_DATABASE_URL ? 'postgres' : 'pglite');
  console.log('PASS', { demo: { ordered: d.ordered, served: d.served, left: d.left, spend: d.spend }, live: { ordered: l.ordered, spend: l.spend, est: l.estimate }, tools: [...new Set(fake.calls)] });
} finally { app.kill(); fake.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
