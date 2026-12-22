// Payment service: one interface over the simulated gateway, Arc testnet USDC and Razorpay.
// It keeps nothing in memory. Every attempt is a row in `payments` and every step a row in
// `payment_events`; progress is worked out from the database whenever anyone looks, so it runs
// the same on one local server or on many short-lived serverless instances.
import crypto from 'node:crypto';
import { simulatedProvider } from './simulated.js';
import { arcProvider } from './arc.js';
import { razorpayProvider } from './razorpay.js';

const PREFIX = { simulated: 'SIM', arc: 'ARC', razorpay: 'RZP' };
const TTL_MIN = { simulated: 15, arc: 30, razorpay: 30 };
const CONFIRMATIONS = 3;
const WAITING = { simulated: 'Waiting for you to approve the payment.', arc: 'Waiting for the USDC transfer on Arc testnet.', razorpay: 'Waiting for Razorpay checkout.' };
const COLS = `*, EXTRACT(EPOCH FROM (now() - sim_started_at)) AS sim_elapsed, (expires_at < now()) AS is_expired`;
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const iso = v => (v ? new Date(v).toISOString() : null);

export function createPayments({ db, eventId, env = process.env, log = console }) {
  const providers = { simulated: simulatedProvider(env), arc: arcProvider(env, log), razorpay: razorpayProvider(env) };
  const stepSec = Number(env.SIM_STEP_MS || 900) / 1000;
  const arcEveryMs = Number(env.PAYMENT_POLL_MS || 2000);

  function view(row) {
    if (!row) return null;
    const p = providers[row.provider];
    const v = {
      id: row.id, provider: row.provider, label: p?.info.label ?? row.provider, status: row.status,
      amountInr: Number(row.amount_inr), currency: row.currency, amountUnits: String(row.amount_units),
      network: row.network, chainId: row.chain_id, payTo: row.pay_to, txHash: row.tx_hash, payer: row.payer,
      providerOrderId: row.provider_order_id, createdAt: iso(row.created_at), expiresAt: iso(row.expires_at), paidAt: iso(row.paid_at),
      stage: row.status === 'pending' ? (row.stage || 'awaiting') : row.status, note: row.note ?? null,
      confirmations: Number(row.confirmations || 0), required: CONFIRMATIONS,
    };
    if (row.provider === 'arc') Object.assign(v, {
      amount: p.format(row.amount_units), token: p.info.token, chainHex: p.info.chainHex, chainName: p.info.chainName, rpcUrl: p.info.rpcUrl,
      explorerUrl: p.info.explorerUrl, txUrl: p.txUrl(row.tx_hash), faucetUrl: p.info.faucetUrl,
      head: row.scan_block != null ? String(BigInt(String(row.scan_block)) - 1n) : null,
    });
    if (row.provider === 'razorpay') v.keyId = p.info.keyId;
    return v;
  }

  const one = async (sql, params) => (await db.query(sql, params)).rows[0] ?? null;
  const getRow = id => one(`SELECT ${COLS} FROM payments WHERE id = $1 AND event_id = $2`, [id, eventId]);
  async function record(id, type, data) {
    try { await db.query('INSERT INTO payment_events (payment_id, type, data) VALUES ($1, $2, $3)', [id, type, data ? JSON.stringify(data) : null]); }
    catch (e) { log.error('Could not record payment event:', e.message); }
  }
  // Saves a step once, even when several viewers notice it at the same moment.
  async function step(row, stage, note, { confirmations = null, txHash = null } = {}) {
    const r = await one(`UPDATE payments SET stage = $2, note = $3, confirmations = COALESCE($4::int, confirmations), tx_hash = COALESCE($5, tx_hash), updated_at = now()
      WHERE id = $1 AND status = 'pending' AND (stage IS DISTINCT FROM $2 OR note IS DISTINCT FROM $3 OR confirmations IS DISTINCT FROM COALESCE($4::int, confirmations)) RETURNING *`,
      [row.id, stage, note, confirmations, txHash]);
    if (r) await record(row.id, stage, { note, confirmations, txHash });
    return r ?? row;
  }
  async function markPaid(id, { txHash = null, payer = null, providerPaymentId = null } = {}) {
    const p = await getRow(id); if (!p) return null;
    const explorerUrl = p.provider === 'arc' ? providers.arc.txUrl(txHash ?? p.tx_hash) : null;
    const row = await one(`UPDATE payments SET status = 'paid', stage = 'paid', note = 'Payment confirmed.', paid_at = now(), updated_at = now(),
        tx_hash = COALESCE($2, tx_hash), payer = COALESCE($3, payer), provider_payment_id = COALESCE($4, provider_payment_id), order_snapshot = order_snapshot || $5::jsonb
      WHERE id = $1 AND status = 'pending' RETURNING *`, [id, txHash, payer, providerPaymentId, JSON.stringify({ explorerUrl })]);
    if (row) await record(id, 'paid', { txHash: row.tx_hash, payer: row.payer });
    return row;
  }
  async function fail(id, reason, status = 'failed') {
    const row = await one(`UPDATE payments SET status = $2, stage = $2, note = $3, updated_at = now() WHERE id = $1 AND status = 'pending' RETURNING *`, [id, status, reason]);
    if (row) await record(id, status, { reason });
    return row;
  }
  const settle = async (r, id) => r ?? getRow(id);

  // Moves a pending payment forward based on time (simulated) or the chain (Arc).
  async function advance(row) {
    if (!row || row.status !== 'pending') return row;
    if (row.is_expired) return settle(await fail(row.id, 'The payment window ran out.', 'expired'), row.id);

    if (row.provider === 'simulated' && row.sim_started_at) {
      const t = Number(row.sim_elapsed) / stepSec;
      if (row.sim_outcome === 'decline') return t >= 1 ? settle(await fail(row.id, 'The simulated bank declined the payment.'), row.id) : row;
      const txHash = '0x' + crypto.createHash('sha256').update('feastus-sim:' + row.id).digest('hex');
      if (t >= 1 + CONFIRMATIONS + 0.5) return settle(await markPaid(row.id, { txHash, payer: 'simulated-payer' }), row.id);
      if (t >= 2) { const c = Math.min(CONFIRMATIONS, Math.floor(t - 1)); return step(row, 'confirming', `${c} of ${CONFIRMATIONS} confirmations`, { confirmations: c, txHash }); }
      if (t >= 1) return step(row, 'broadcast', 'Transaction broadcast to the simulated network.', { txHash });
      return row;
    }

    if (row.provider === 'arc' && providers.arc.info.enabled) {
      // Only one viewer checks the chain every couple of seconds, however many are watching.
      const claim = await one(`UPDATE payments SET checked_at = now() WHERE id = $1 AND status = 'pending'
        AND (checked_at IS NULL OR checked_at < now() - make_interval(secs => $2::float8 / 1000)) RETURNING id`, [row.id, arcEveryMs]);
      if (!claim) return row;
      try {
        if (row.tx_hash) {
          const r = await providers.arc.checkTx(row.tx_hash, row.amount_units);
          if (r.state === 'paid') return settle(await markPaid(row.id, { txHash: r.txHash, payer: r.from }), row.id);
          if (r.state === 'failed') {
            await db.query(`UPDATE payments SET tx_hash = NULL WHERE id = $1 AND status = 'pending'`, [row.id]);
            return step({ ...row, tx_hash: null }, 'awaiting', r.reason);
          }
          if (row.stage === 'submitted') row = await step(row, 'confirming', 'Waiting for Arc to confirm the transaction…');
        }
        const { found, head } = await providers.arc.scanFrom(BigInt(String(row.scan_block ?? row.from_block)));
        const next = await one(`UPDATE payments SET scan_block = $2 WHERE id = $1 RETURNING *`, [row.id, (head + 1n).toString()]);
        const hit = found.find(f => f.value === BigInt(String(row.amount_units)));
        if (hit) return settle(await markPaid(row.id, { txHash: hit.txHash, payer: hit.from }), row.id);
        return next ?? row;
      } catch (e) { log.error('Arc check failed:', e.message); return row; }
    }
    return row;
  }

  async function pendingRow(id, provider) {
    const row = await advance(await getRow(id));
    if (!row) throw bad('Payment not found.', 404);
    if (row.status !== 'pending') throw bad(`This payment is already ${row.status}.`);
    if (provider && row.provider !== provider) throw bad('Wrong payment method for this payment.');
    return row;
  }

  async function cancelAll(reason) {
    const { rows } = await db.query(`UPDATE payments SET status = 'cancelled', stage = 'cancelled', note = $2, updated_at = now() WHERE event_id = $1 AND status = 'pending' RETURNING id`, [eventId, reason]);
    for (const r of rows) await record(r.id, 'cancelled', { reason });
  }

  async function create(name, { amountInr, snapshot }) {
    const p = providers[name];
    if (!p) throw bad('Unknown payment method.');
    if (!p.info.enabled) throw bad(p.info.reason);
    if (!(amountInr > 0)) throw bad('There is nothing to pay.');
    await cancelAll('Replaced by a new payment.');
    const id = `${PREFIX[name]}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const prep = await p.prepare(amountInr, new Set(), id);
    const fromBlock = prep.fromBlock != null ? prep.fromBlock.toString() : null;
    const row = await one(`INSERT INTO payments (id, event_id, provider, status, stage, note, amount_inr, currency, amount_units, network, chain_id, pay_to, provider_order_id, from_block, scan_block, order_snapshot, expires_at)
      VALUES ($1, $2, $3, 'pending', 'awaiting', $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $13, now() + make_interval(mins => $14::int)) RETURNING *`,
      [id, eventId, name, WAITING[name], amountInr, prep.currency, prep.amountUnits.toString(), prep.network, prep.chainId, prep.payTo, prep.providerOrderId ?? null, fromBlock, JSON.stringify(snapshot), TTL_MIN[name]]);
    await record(id, 'created', { amountInr, currency: prep.currency, amountUnits: prep.amountUnits.toString() });
    return view(row);
  }

  // Simulated gateway: approve plays authorise -> broadcast -> 3 confirmations -> paid in real time; decline fails it.
  async function simulate(id, outcome) {
    await pendingRow(id, 'simulated');
    const r = await one(`UPDATE payments SET sim_started_at = now(), sim_outcome = $2, stage = 'authorising', note = 'The gateway is checking the payment…', updated_at = now()
      WHERE id = $1 AND status = 'pending' AND sim_started_at IS NULL RETURNING *`, [id, outcome]);
    if (!r) throw bad('This payment is already being processed.');
    await record(id, 'authorising', { outcome });
    return view(r);
  }

  // Arc fast path: the browser reports the transaction hash right after the wallet sends it.
  async function submitTx(id, hash) {
    await pendingRow(id, 'arc');
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw bad('That is not a transaction hash.');
    try {
      await db.query(`UPDATE payments SET tx_hash = $2, stage = 'submitted', note = 'Transaction sent. Waiting for Arc to include it…', checked_at = NULL, updated_at = now()
        WHERE id = $1 AND status = 'pending'`, [id, hash.toLowerCase()]);
    } catch (e) {
      if (e.code === '23505' || /duplicate key/.test(e.message)) throw bad('That transaction already paid for another order.');
      throw e;
    }
    await record(id, 'submitted', { txHash: hash });
    return view(await advance(await getRow(id)));
  }

  async function razorpayConfirm(id, body) {
    const row = await pendingRow(id, 'razorpay');
    if (!providers.razorpay.verifyCheckout(row.provider_order_id, body)) throw bad('Razorpay signature check failed.');
    return view(await settle(await markPaid(id, { providerPaymentId: String(body.razorpay_payment_id) }), id));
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
    return view(await settle(await fail(id, 'Cancelled by the organiser.', 'cancelled'), id));
  }

  // Brings in a payment made before the database existed (from the old state.json).
  async function importPaid(old, snapshot) {
    return one(`INSERT INTO payments (id, event_id, provider, status, stage, amount_inr, currency, amount_units, order_snapshot, paid_at, created_at)
      VALUES ($1, $2, 'simulated', 'paid', 'paid', $3, 'INR', $4, $5, $6, $6) ON CONFLICT (id) DO NOTHING RETURNING *`,
      [old.id, eventId, old.amount, Math.round(old.amount * 100).toString(), JSON.stringify(snapshot), old.at || new Date().toISOString()]);
  }

  async function pending() {
    const row = await advance(await one(`SELECT ${COLS} FROM payments WHERE event_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [eventId]));
    return row?.status === 'pending' ? view(row) : null;
  }

  return {
    create, simulate, submitTx, razorpayConfirm, razorpayWebhook, cancel, importPaid, pending,
    get: async id => { const r = await advance(await getRow(id)); if (!r) throw bad('Payment not found.', 404); return view(r); },
    providers: () => Object.values(providers).map(({ info: i }) => ({ name: i.name, label: i.label, blurb: i.blurb, enabled: i.enabled, reason: i.reason, testnet: i.testnet })),
  };
}
