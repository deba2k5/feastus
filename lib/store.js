// Loads and saves the app state (one event, its RSVPs, its paid order) in Postgres.
// The server keeps working state in memory; every change is written through, in order.
const EVENT_ID = 'main';

export function createStore(db) {
  async function load(fresh) {
    const s = fresh();
    const { rows: [e] } = await db.query('SELECT * FROM events WHERE id = $1', [EVENT_ID]);
    if (!e) return null;
    s.event = { name: e.name, date: e.event_date, venue: e.venue, expected: e.expected, sponsor: e.sponsor, budget: Number(e.budget), noShowPct: Number(e.no_show_pct), bufferPct: Number(e.buffer_pct), basis: e.basis };
    s.walkIns = e.walk_ins; s.closed = e.closed; s.food = e.food;
    const { rows } = await db.query('SELECT id, name, diet, status, code, served, demo FROM rsvps WHERE event_id = $1 ORDER BY created_at, id', [EVENT_ID]);
    s.rsvps = rows.map(r => ({ id: r.id, name: r.name, diet: r.diet, status: r.status, code: r.code.trim(), served: r.served, ...(r.demo && { demo: true }) }));
    if (e.payment_id) {
      const { rows: [p] } = await db.query("SELECT * FROM payments WHERE id = $1 AND status = 'paid'", [e.payment_id]);
      if (p) s.payment = paymentSummary(p);
    }
    return s;
  }

  async function write(s) {
    const e = s.event;
    await db.tx(async t => {
      await t.query(`INSERT INTO events (id, name, event_date, venue, sponsor, expected, budget, no_show_pct, buffer_pct, basis, walk_ins, closed, food, payment_id, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
        ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, event_date=EXCLUDED.event_date, venue=EXCLUDED.venue, sponsor=EXCLUDED.sponsor, expected=EXCLUDED.expected,
          budget=EXCLUDED.budget, no_show_pct=EXCLUDED.no_show_pct, buffer_pct=EXCLUDED.buffer_pct, basis=EXCLUDED.basis, walk_ins=EXCLUDED.walk_ins, closed=EXCLUDED.closed,
          food=EXCLUDED.food, payment_id=EXCLUDED.payment_id, updated_at=now()`,
        [EVENT_ID, e.name, e.date || '', e.venue, e.sponsor, e.expected, e.budget, e.noShowPct, e.bufferPct, e.basis, s.walkIns, s.closed, s.food ? JSON.stringify(s.food) : null, s.payment?.id ?? null]);
      const rs = JSON.stringify(s.rsvps.map(r => ({ id: r.id, name: r.name, diet: r.diet, status: r.status, code: r.code, served: !!r.served, demo: !!r.demo })));
      await t.query('DELETE FROM rsvps WHERE event_id = $1 AND id NOT IN (SELECT (x->>\'id\')::uuid FROM jsonb_array_elements($2::jsonb) x)', [EVENT_ID, rs]);
      await t.query(`INSERT INTO rsvps (id, event_id, name, diet, status, code, served, demo)
        SELECT r.id, $1, r.name, r.diet, r.status, r.code, r.served, r.demo FROM jsonb_to_recordset($2::jsonb) AS r(id uuid, name text, diet text, status text, code text, served boolean, demo boolean)
        ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, diet=EXCLUDED.diet, status=EXCLUDED.status, served=EXCLUDED.served, demo=EXCLUDED.demo, updated_at=now()
        WHERE (rsvps.name, rsvps.diet, rsvps.status, rsvps.served, rsvps.demo) IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.diet, EXCLUDED.status, EXCLUDED.served, EXCLUDED.demo)`,
        [EVENT_ID, rs]);
    });
  }

  // Saves run one after another so a slow write can never land after a newer one.
  let chain = Promise.resolve(), pending = null;
  function save(s) {
    pending = structuredClone(s);
    chain = chain.then(async () => {
      if (!pending) return; const snap = pending; pending = null;
      try { await write(snap); } catch (err) { console.error('Saving to Postgres failed:', err.message); }
    });
    return chain;
  }
  // A reset removes the event's payments too, so a later "pay" starts clean.
  async function reset(s) { await chain; await db.query('DELETE FROM events WHERE id = $1', [EVENT_ID]); await write(s); }
  return { load, save, reset, flush: () => chain, EVENT_ID };
}

export function paymentSummary(p) {
  const o = p.order_snapshot;
  return {
    id: p.id, provider: p.provider, simulated: p.provider === 'simulated', at: new Date(p.paid_at ?? p.created_at).toISOString(),
    meals: o.meals, veg: o.veg, nonveg: o.nonveg, amount: Number(p.amount_inr), discount: o.discount, restaurant: o.restaurant, source: o.source,
    currency: p.currency, amountUnits: String(p.amount_units), network: p.network, txHash: p.tx_hash, payer: p.payer, explorerUrl: o.explorerUrl ?? null,
  };
}
