// Loads and saves the app state (one event, its RSVPs, its paid order) in Postgres.
// Every change runs as one transaction that locks the event row, so requests on different
// servers (Vercel runs many) can never overwrite each other's changes.
const EVENT_ID = 'main';

export function createStore(db) {
  async function load(fresh, q = (s, p) => db.query(s, p)) {
    const s = fresh();
    const { rows: [e] } = await q('SELECT * FROM events WHERE id = $1', [EVENT_ID]);
    if (!e) return null;
    s.event = { name: e.name, date: e.event_date, venue: e.venue, expected: e.expected, sponsor: e.sponsor, budget: Number(e.budget), noShowPct: Number(e.no_show_pct), bufferPct: Number(e.buffer_pct), basis: e.basis };
    s.walkIns = e.walk_ins; s.closed = e.closed; s.food = e.food;
    const { rows } = await q('SELECT id, name, diet, status, code, served, demo FROM rsvps WHERE event_id = $1 ORDER BY created_at, id', [EVENT_ID]);
    s.rsvps = rows.map(r => ({ id: r.id, name: r.name, diet: r.diet, status: r.status, code: r.code.trim(), served: r.served, ...(r.demo && { demo: true }) }));
    // The order is paid when a payment for this event is paid (payments are written by the payment service).
    const { rows: [p] } = await q("SELECT * FROM payments WHERE event_id = $1 AND status = 'paid' ORDER BY paid_at DESC NULLS LAST LIMIT 1", [EVENT_ID]);
    if (p) s.payment = paymentSummary(p);
    return s;
  }

  async function write(s, q) {
    const e = s.event;
    if (s.resetPayments) await q('DELETE FROM payments WHERE event_id = $1', [EVENT_ID]);
    await q(`INSERT INTO events (id, name, event_date, venue, sponsor, expected, budget, no_show_pct, buffer_pct, basis, walk_ins, closed, food, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now())
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, event_date=EXCLUDED.event_date, venue=EXCLUDED.venue, sponsor=EXCLUDED.sponsor, expected=EXCLUDED.expected,
        budget=EXCLUDED.budget, no_show_pct=EXCLUDED.no_show_pct, buffer_pct=EXCLUDED.buffer_pct, basis=EXCLUDED.basis, walk_ins=EXCLUDED.walk_ins, closed=EXCLUDED.closed,
        food=EXCLUDED.food, updated_at=now()`,
      [EVENT_ID, e.name, e.date || '', e.venue, e.sponsor, e.expected, e.budget, e.noShowPct, e.bufferPct, e.basis, s.walkIns, s.closed, s.food ? JSON.stringify(s.food) : null]);
    const rs = JSON.stringify(s.rsvps.map(r => ({ id: r.id, name: r.name, diet: r.diet, status: r.status, code: r.code, served: !!r.served, demo: !!r.demo })));
    await q('DELETE FROM rsvps WHERE event_id = $1 AND id NOT IN (SELECT (x->>\'id\')::uuid FROM jsonb_array_elements($2::jsonb) x)', [EVENT_ID, rs]);
    await q(`INSERT INTO rsvps (id, event_id, name, diet, status, code, served, demo)
      SELECT r.id, $1, r.name, r.diet, r.status, r.code, r.served, r.demo FROM jsonb_to_recordset($2::jsonb) AS r(id uuid, name text, diet text, status text, code text, served boolean, demo boolean)
      ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, diet=EXCLUDED.diet, status=EXCLUDED.status, served=EXCLUDED.served, demo=EXCLUDED.demo, updated_at=now()
      WHERE (rsvps.name, rsvps.diet, rsvps.status, rsvps.served, rsvps.demo) IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.diet, EXCLUDED.status, EXCLUDED.served, EXCLUDED.demo)`,
      [EVENT_ID, rs]);
  }

  // Runs fn(state) with the event row locked; fn returns { result, state } and that state is saved.
  async function transact(fresh, fn) {
    return db.tx(async t => {
      await t.query('SELECT id FROM events WHERE id = $1 FOR NO KEY UPDATE', [EVENT_ID]);
      const s = (await load(fresh, t.query)) ?? fresh();
      const { result, state } = await fn(s);
      await write(state, t.query);
      return result;
    });
  }

  return { load, transact, EVENT_ID };
}

export function paymentSummary(p) {
  const o = p.order_snapshot;
  return {
    id: p.id, provider: p.provider, simulated: p.provider === 'simulated', at: new Date(p.paid_at ?? p.created_at).toISOString(),
    meals: o.meals, veg: o.veg, nonveg: o.nonveg, amount: Number(p.amount_inr), discount: o.discount, restaurant: o.restaurant, source: o.source,
    currency: p.currency, amountUnits: String(p.amount_units), network: p.network, txHash: p.tx_hash, payer: p.payer, explorerUrl: o.explorerUrl ?? null,
  };
}
