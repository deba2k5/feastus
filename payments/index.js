// Payment service: one interface over the simulated gateway, Arc testnet USDC and Razorpay.
// Every attempt is a row in `payments`; every step is a row in `payment_events` and is pushed to
// listeners (the organiser's browser, over SSE) the moment it happens.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { simulatedProvider } from './simulated.js';
import { arcProvider } from './arc.js';
import { razorpayProvider } from './razorpay.js';

const PREFIX = { simulated: 'SIM', arc: 'ARC', razorpay: 'RZP' };
const TTL_MIN = { simulated: 15, arc: 30, razorpay: 30 };
const CONFIRMATIONS = 3;
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const iso = v => (v ? new Date(v).toISOString() : null);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function createPayments({ db, eventId, env = process.env, onPaid, log = console }) {
  const providers = { simulated: simulatedProvider(env), arc: arcProvider(env, log), razorpay: razorpayProvider(env) };
  const bus = new EventEmitter(); bus.setMaxListeners(200);
  const live = new Map();          // payment id -> { stage, note, confirmations, cancelled, head }
  let current = null;              // the pending payment, if any (kept in memory so idle polling never touches the database)
  const stepMs = Number(env.SIM_STEP_MS || 900);

  function view(row) {
    if (!row) return null;
    const p = providers[row.provider], l = live.get(row.id) || {};
    const v = {
      id: row.id, provider: row.provider, label: p?.info.label ?? row.provider, status: row.status,
      amountInr: Number(row.amount_inr), currency: row.currency, amountUnits: String(row.amount_units),
      network: row.network, chainId: row.chain_id, payTo: row.pay_to, txHash: row.tx_hash, payer: row.payer,
      providerOrderId: row.provider_order_id, createdAt: iso(row.created_at), expiresAt: iso(row.expires_at), paidAt: iso(row.paid_at),
      stage: row.status === 'pending' ? (l.stage ?? 'awaiting') : row.status, note: l.note ?? null, confirmations: l.confirmations ?? 0, required: CONFIRMATIONS,
    };
    if (row.provider === 'arc') Object.assign(v, {
      amount: p.format(row.amount_units), token: p.info.token, chainHex: p.info.chainHex, chainName: p.info.chainName, rpcUrl: p.info.rpcUrl,
      explorerUrl: p.info.explorerUrl, txUrl: p.txUrl(row.tx_hash), faucetUrl: p.info.faucetUrl, head: l.head ?? null,
    });
    if (row.provider === 'razorpay') v.keyId = p.info.keyId;
    return v;
  }

  const one = async (sql, params) => (await db.query(sql, params)).rows[0] ?? null;
  const get = id => one('SELECT * FROM payments WHERE id = $1 AND event_id = $2', [id, eventId]);
  async function record(id, type, data) {
    try { await db.query('INSERT INTO payment_events (payment_id, type, data) VALUES ($1, $2, $3)', [id, type, data ? JSON.stringify(data) : null]); }
    catch (e) { log.error('Could not record payment event:', e.message); }
  }
  function emit(row) {
    if (!row) return;
    const v = view(row);
    if (row.status === 'pending') current = v; else if (current?.id === row.id) current = null;
    bus.emit('update', v);
  }
  async function stage(id, name, note, extra = {}) {
    const l = live.get(id) || {}; if (l.cancelled) return false;
    Object.assign(l, { stage: name, note }, extra); live.set(id, l);
    await record(id, name, { note, ...extra });
    emit(await get(id));
    return true;
  }
  async function pendingRow(id, provider) {
    const row = await get(id);
    if (!row) throw bad('Payment not found.', 404);
    if (row.status !== 'pending') throw bad(`This payment is already ${row.status}.`);
    if (provider && row.provider !== provider) throw bad('Wrong payment method for this payment.');
    return row;
  }

  async function markPaid(id, { txHash = null, payer = null, providerPaymentId = null } = {}) {
    const p = await get(id); if (!p) return null;
    const explorerUrl = p.provider === 'arc' ? providers.arc.txUrl(txHash ?? p.tx_hash) : null;
    const row = await one(`UPDATE payments SET status = 'paid', paid_at = now(), updated_at = now(), tx_hash = COALESCE($2, tx_hash), payer = COALESCE($3, payer),
        provider_payment_id = COALESCE($4, provider_payment_id), order_snapshot = order_snapshot || $5::jsonb
      WHERE id = $1 AND status = 'pending' RETURNING *`, [id, txHash, payer, providerPaymentId, JSON.stringify({ explorerUrl })]);
    if (!row) return null;
    live.set(id, { ...live.get(id), stage: 'paid', note: 'Payment confirmed.' });
    if (current?.id === id) current = null;   // never show it as both pending and paid
    await onPaid(row);
    emit(row);
    await record(id, 'paid', { txHash: row.tx_hash, payer: row.payer });
    return row;
  }
  async function fail(id, reason, status = 'failed') {
    const row = await one(`UPDATE payments SET status = $2, updated_at = now() WHERE id = $1 AND status = 'pending' RETURNING *`, [id, status]);
    if (!row) return null;
    live.set(id, { ...live.get(id), cancelled: true, note: reason });
    await record(id, status, { reason });
    emit(row);
    return row;
  }

  async function cancelAll(reason) {
    const { rows } = await db.query(`UPDATE payments SET status = 'cancelled', updated_at = now() WHERE event_id = $1 AND status = 'pending' RETURNING *`, [eventId]);
    for (const row of rows) { live.set(row.id, { ...live.get(row.id), cancelled: true, note: reason }); await record(row.id, 'cancelled', { reason }); emit(row); }
  }

  async function create(name, { amountInr, snapshot }) {
    const p = providers[name];
    if (!p) throw bad('Unknown payment method.');
    if (!p.info.enabled) throw bad(p.info.reason);
    if (!(amountInr > 0)) throw bad('There is nothing to pay.');
    await cancelAll('Replaced by a new payment.');
    const id = `${PREFIX[name]}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const prep = await p.prepare(amountInr, new Set(), id);
    const row = await one(`INSERT INTO payments (id, event_id, provider, status, amount_inr, currency, amount_units, network, chain_id, pay_to, provider_order_id, from_block, order_snapshot, expires_at)
      VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7, $8, $9, $10, $11, $12, now() + make_interval(mins => $13::int)) RETURNING *`,
      [id, eventId, name, amountInr, prep.currency, prep.amountUnits.toString(), prep.network, prep.chainId, prep.payTo, prep.providerOrderId ?? null, prep.fromBlock?.toString() ?? null, JSON.stringify(snapshot), TTL_MIN[name]]);
    live.set(id, { stage: 'awaiting', note: name === 'arc' ? 'Waiting for the USDC transfer on Arc testnet.' : name === 'razorpay' ? 'Waiting for Razorpay checkout.' : 'Waiting for you to approve the payment.' });
    await record(id, 'created', { amountInr, currency: prep.currency, amountUnits: prep.amountUnits.toString() });
    emit(row);
    return view(row);
  }

  // Simulated gateway: approve runs the full real-time sequence; decline fails it.
  async function simulate(id, outcome) {
    const row = await pendingRow(id, 'simulated');
    const l = live.get(id) || {};
    if (l.running) throw bad('This payment is already being processed.');
    l.running = true; live.set(id, l);
    (async () => {
      try {
        if (!await stage(id, 'authorising', 'The gateway is checking the payment…')) return;
        await sleep(stepMs);
        if (outcome === 'decline') { await fail(id, 'The simulated bank declined the payment.'); return; }
        const txHash = '0x' + crypto.randomBytes(32).toString('hex');
        await db.query('UPDATE payments SET tx_hash = $2, updated_at = now() WHERE id = $1 AND status = $3', [id, txHash, 'pending']);
        if (!await stage(id, 'broadcast', 'Transaction broadcast to the simulated network.', { txHash })) return;
        for (let c = 1; c <= CONFIRMATIONS; c++) {
          await sleep(stepMs);
          if (!await stage(id, 'confirming', `${c} of ${CONFIRMATIONS} confirmations`, { confirmations: c })) return;
        }
        await sleep(stepMs / 2);
        if (!live.get(id)?.cancelled) await markPaid(id, { txHash, payer: 'simulated-payer' });
      } catch (e) { log.error('Simulated payment stopped:', e.message); }
      finally { const x = live.get(id); if (x) x.running = false; }
    })();
    return view(row);
  }

  // Arc fast path: the browser reports the hash; we confirm it in the background (the watcher also finds it).
  async function submitTx(id, hash) {
    const row = await pendingRow(id, 'arc');
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw bad('That is not a transaction hash.');
    await stage(id, 'submitted', 'Transaction sent. Waiting for Arc to include it…', { txHash: hash });
    (async () => {
      try {
        const r = await providers.arc.verifyTx(hash, row.amount_units);
        if (r.state === 'paid') await markPaid(id, { txHash: r.txHash, payer: r.from });
        else if (r.state === 'failed') await stage(id, 'awaiting', r.reason);
        else await stage(id, 'confirming', 'Still waiting for the transaction to confirm. The watcher keeps checking.');
      } catch (e) {
        await stage(id, 'awaiting', e.message?.includes('duplicate key') ? 'That transaction already paid for another order.' : `Could not check that transaction: ${e.message}`);
      }
    })();
    return view(await get(id));
  }

  async function razorpayConfirm(id, body) {
    const row = await pendingRow(id, 'razorpay');
    if (!providers.razorpay.verifyCheckout(row.provider_order_id, body)) throw bad('Razorpay signature check failed.');
    return view(await markPaid(id, { providerPaymentId: String(body.razorpay_payment_id) }));
  }
  async function razorpayWebhook(raw, signature) {
    if (!providers.razorpay.verifyWebhook(raw, signature)) throw bad('Bad signature.', 401);
    const evt = JSON.parse(raw.toString('utf8'));
    const orderId = evt.payload?.order?.entity?.id ?? evt.payload?.payment?.entity?.order_id;
    const paymentId = evt.payload?.payment?.entity?.id ?? null;
    if (!['order.paid', 'payment.captured'].includes(evt.event) || !orderId) return { ok: true, ignored: true };
    const row = await one(`SELECT id FROM payments WHERE provider = 'razorpay' AND provider_order_id = $1`, [orderId]);
    if (row) await markPaid(row.id, { providerPaymentId: paymentId });
    return { ok: true };
  }

  async function cancel(id) {
    await pendingRow(id);
    return view(await fail(id, 'Cancelled by the organiser.', 'cancelled'));
  }

  // Bring in a payment made before the database existed (from the old state.json).
  async function importPaid(old, snapshot) {
    return one(`INSERT INTO payments (id, event_id, provider, status, amount_inr, currency, amount_units, order_snapshot, paid_at, created_at)
      VALUES ($1, $2, 'simulated', 'paid', $3, 'INR', $4, $5, $6, $6) ON CONFLICT (id) DO NOTHING RETURNING *`,
      [old.id, eventId, old.amount, Math.round(old.amount * 100).toString(), JSON.stringify(snapshot), old.at || new Date().toISOString()]);
  }

  // Watcher: expiry and Arc chain scanning. It does nothing at all unless a payment is pending.
  let busy = false, lastErr = 0;
  async function tick() {
    if (busy || !current) return; busy = true;
    try {
      if (Date.parse(current.expiresAt) < Date.now()) { await fail(current.id, 'The payment window ran out.', 'expired'); return; }
      if (current.provider === 'arc' && providers.arc.info.enabled) {
        const row = await get(current.id); if (!row || row.status !== 'pending') return;
        const found = await providers.arc.scan(BigInt(row.from_block));
        const l = live.get(row.id) || {}; l.head = String(providers.arc.head() ?? ''); live.set(row.id, l);
        const hit = found.find(f => f.value === BigInt(String(row.amount_units)));
        if (hit) await markPaid(row.id, { txHash: hit.txHash, payer: hit.from });
        else bus.emit('update', view(row)); // pushes the latest block height to the browser
      }
    } catch (e) {
      if (Date.now() - lastErr > 60_000) { lastErr = Date.now(); log.error('Payment watcher:', e.message); }
    } finally { busy = false; }
  }
  const timer = setInterval(tick, Number(env.PAYMENT_POLL_MS || 2000)); timer.unref();

  async function start() {
    const row = await one(`SELECT * FROM payments WHERE event_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [eventId]);
    current = view(row);
    if (current && current.provider === 'simulated') live.set(current.id, { stage: 'awaiting', note: 'Waiting for you to approve the payment.' });
  }
  function reset() { for (const l of live.values()) l.cancelled = true; current = null; providers.arc.rewind(); }

  return {
    start, create, simulate, submitTx, razorpayConfirm, razorpayWebhook, cancel, importPaid, reset, tick,
    get: async id => { const r = await get(id); if (!r) throw bad('Payment not found.', 404); return view(r); },
    current: () => current,
    providers: () => Object.values(providers).map(({ info: i }) => ({ name: i.name, label: i.label, blurb: i.blurb, enabled: i.enabled, reason: i.reason, testnet: i.testnet })),
    subscribe: fn => { bus.on('update', fn); return () => bus.off('update', fn); },
  };
}
