import { $, esc, rs, pct, api, say, run } from '/assets/common.js';
let S, restaurant, dishes = [], veg = null, nonveg = null;
const stat = (n, l) => `<div><strong>${n}</strong><span>${l}</span></div>`;
const dot = v => `<span class="dot${v ? '' : ' non'}" title="${v ? 'Veg' : 'Non-veg'}"></span>`;

function draw(s, fillForm) {
  S = s; const e = s.event, p = s.plan, q = s.estimate, paid = s.payment;
  $('#title').textContent = e.name;
  if (fillForm) for (const [k, v] of Object.entries(e)) $('#eventForm').elements[k].value = v;
  [...$('#eventForm').elements].forEach(x => (x.disabled = !!paid));
  $('#join').href = $('#join').textContent = s.joinUrl;
  $('#counts').innerHTML = stat(s.counts.yes, 'coming') + stat(s.counts.no, 'cancelled') + stat(s.counts.veg, 'want veg') + stat(p.forecast, 'likely to turn up') + stat(p.meals, 'meals to order');
  $('#planText').textContent = `${p.base} ${p.basis === 'rsvp' ? 'RSVPs' : 'expected people'}, less ${e.noShowPct}% no-shows, plus ${e.bufferPct}% spare = ${p.meals} meals (${p.veg} veg, ${p.nonveg} non-veg).`;
  $('#demoGuests').disabled = !!paid;
  $('#source').textContent = s.live ? 'Connected to your Swiggy account. Restaurants, menus, prices and coupons are live. Ordering is switched off in the code.' : 'Demo data: these restaurants and prices are invented. Connect Swiggy to see real ones.';
  $('#connect').hidden = s.live; $('#disconnect').hidden = !s.live; $('#picker').hidden = !!paid;
  $('#cartWarn').textContent = s.live ? 'This replaces whatever is in your Swiggy cart now.' : '';
  $('#quote').hidden = !s.food;
  if (s.food) {
    const f = s.food, c = f.cart;
    $('#quote').innerHTML = `<h2 style="margin-top:20px">${esc(f.restaurant.name)}</h2><p>Sample basket: ${c.items.map(i => `1 × ${esc(i.name)} (${rs(i.price)})`).join(', ')}. ${f.source === 'swiggy' ? 'Swiggy' : 'Demo'} total ${rs(c.toPay)}.</p>
    ${paid ? '' : `<div class="row"><button class="alt" id="coupons">Find coupons</button></div><div class="list" id="couponList"></div>`}
    <table><caption class="mute" style="text-align:left">Estimate for ${q.meals} meals, scaled up from the sample basket</caption>
    <tr><td>${q.veg} × ${esc(f.veg.name)}${f.nonveg ? `, ${q.nonveg} × ${esc(f.nonveg.name)}` : ''}</td><td>${rs(q.items)}</td></tr><tr><td>Taxes and charges</td><td>${rs(q.taxes)}</td></tr><tr><td>Delivery (one trip)</td><td>${rs(q.delivery)}</td></tr>
    <tr><td>Coupon ${c.coupon ? esc(c.coupon) + ' (counted once)' : ''}</td><td>−${rs(q.discount)}</td></tr><tr class="total"><td>Estimated total</td><td>${rs(q.total)}</td></tr></table>
    ${q.carts > 1 ? `<div class="note">Swiggy limits each order made this way to ${rs(s.cartLimit)}. A real order of this size would need a bulk deal with the restaurant or about ${q.carts} separate orders.</div>` : ''}`;
    if (!paid) $('#coupons').onclick = ev => run(ev.target, showCoupons);
  }
  $('#payBox').innerHTML = paid ? `<p><b>Payment simulated: ${rs(paid.amount)}</b> for ${paid.meals} meals from ${esc(paid.restaurant)}. Reference ${esc(paid.id)}.</p><p class="mute">No money moved and no order was placed.</p>`
    : q ? `<p>${rs(q.total)} of a ${rs(e.budget)} budget${q.total > e.budget ? `. <b>Over budget by ${rs(q.total - e.budget)}.</b>` : '.'}</p><button id="pay">Simulate payment of ${rs(q.total)}</button><p class="mute" style="margin-top:10px">This locks the meal count. No money moves and no order is placed.</p>`
    : '<p class="mute">Choose dishes and check the price first.</p>';
  if ($('#pay')) $('#pay').onclick = ev => run(ev.target, async () => { draw(await api('/org/pay', 'POST')); say('Payment simulated. No order was placed.'); });
  const served = s.counts.served + s.walkIns, off = !paid || s.closed;
  $('#serveStats').innerHTML = paid ? stat(served, 'meals served') + stat(Math.max(0, paid.meals - served), 'meals left') + stat(s.walkIns, 'walk-ins') : '';
  ['#code', '#serve button', '#walkIn', '#demoServe', '#close'].forEach(x => ($(x).disabled = off));
  $('#demoServe').hidden = !s.counts.demo;
  $('#close').textContent = s.closed ? 'Food service closed' : 'Close food service';
}
async function showCoupons() {
  const list = await api('/org/swiggy/coupons');
  $('#couponList').innerHTML = list.length ? list.map(c => `<button class="pick" data-id="${esc(c.id)}" ${c.ok ? '' : 'disabled'}><span><b>${esc(c.title)}</b>${esc(c.detail)}</span><span>${c.ok ? 'Apply' : 'Not for this basket'}</span></button>`).join('') : '<p class="mute">No coupons for this basket.</p>';
  $('#couponList').onclick = ev => { const b = ev.target.closest('.pick'); if (b) run(b, async () => { draw(await api('/org/swiggy/coupon', 'POST', { code: b.dataset.id })); say('Coupon applied.'); }); };
}
async function loadAddresses() { const a = await api('/org/swiggy/addresses'); $('#address').innerHTML = a.map(x => `<option value="${esc(x.id)}">${esc(x.label)}: ${esc(x.line)}</option>`).join(''); if (!a.length) say('Add a delivery address in the Swiggy app first.', true); }
function clearPicker() { restaurant = veg = nonveg = null; $('#restaurants').innerHTML = ''; $('#menuBox').hidden = true; }
function drawMenu() {
  $('#menu').innerHTML = dishes.map((d, i) => `<button class="pick" data-i="${i}" aria-pressed="${d === veg || d === nonveg}" ${d.usable ? '' : 'disabled'}><span><b>${dot(d.veg)}${esc(d.name)}</b><span class="mute">${esc(d.category)}</span></span><span>${d.usable ? rs(d.price) : 'Not available here'}</span></button>`).join('') || '<p class="mute">No dishes found.</p>';
  $('#price').disabled = !veg;
}
$('#eventForm').onsubmit = ev => { ev.preventDefault(); run(ev.submitter, async () => { draw(await api('/org/event', 'PUT', Object.fromEntries(new FormData(ev.target))), true); say('Event saved.'); }); };
$('#search').onsubmit = ev => { ev.preventDefault(); run(ev.submitter, async () => {
  clearPicker(); const list = await api(`/org/swiggy/restaurants?${new URLSearchParams({ addressId: $('#address').value, q: $('#q').value })}`);
  $('#restaurants').innerHTML = list.map((r, i) => `<button class="pick" data-i="${i}" aria-pressed="false" ${r.open ? '' : 'disabled'}><span><b>${esc(r.name)}</b><span class="mute">${esc(r.cuisines.join(', '))}${r.area ? ' · ' + esc(r.area) : ''}${r.distanceKm != null ? ` · ${esc(r.distanceKm)} km` : ''}</span></span><span>${r.open ? `${r.rating ? '★ ' + esc(r.rating) : ''} ${esc(r.eta)}` : 'Closed'}</span></button>`).join('') || '<p class="mute">Nothing found. Try another cuisine.</p>';
  $('#restaurants').onclick = e2 => { const b = e2.target.closest('.pick'); if (b) run(b, async () => {
    restaurant = list[b.dataset.i]; veg = nonveg = null; $('#restaurants').querySelectorAll('.pick').forEach(x => x.setAttribute('aria-pressed', x === b));
    dishes = await api(`/org/swiggy/menu?${new URLSearchParams({ addressId: $('#address').value, restaurantId: restaurant.id })}`);
    $('#menuTitle').textContent = restaurant.name; $('#menuBox').hidden = false; drawMenu(); }); };
}); };
$('#menu').onclick = ev => { const b = ev.target.closest('.pick'); if (!b) return; const d = dishes[b.dataset.i]; if (d.veg) veg = veg === d ? null : d; else nonveg = nonveg === d ? null : d; drawMenu(); };
$('#price').onclick = ev => run(ev.target, async () => { draw(await api('/org/swiggy/cart', 'POST', { addressId: $('#address').value, restaurant, veg, nonveg })); $('#quote').scrollIntoView({ block: 'nearest' }); });
$('#connect').onclick = ev => run(ev.target, async () => { const r = await api('/org/swiggy/connect', 'POST'); if (r.authUrl) location.href = r.authUrl; else { clearPicker(); draw(await api('/org/state')); await loadAddresses(); } });
const post = (id, path, msg, after) => ($(id).onclick = ev => run(ev.target, async () => { const s = await api(path, 'POST'); await after?.(); draw(s, id === '#reset'); if (msg) say(msg); }).then(() => S && draw(S)));
post('#disconnect', '/org/swiggy/disconnect', 'Swiggy disconnected.', () => { clearPicker(); return loadAddresses(); });
post('#clear', '/org/swiggy/clear-cart', 'Basket cleared.');
post('#demoGuests', '/org/demo-guests', '40 simulated guests added.');
post('#walkIn', '/org/walk-in', 'Walk-in served.');
post('#demoServe', '/org/demo-serve', 'Simulated guests served.');
post('#close', '/org/close', 'Closed. The sponsor report is final.');
let armed; const doReset = () => post('#reset', '/org/reset', 'Everything was reset.', () => { clearPicker(); armed = 0; $('#reset').textContent = 'Reset everything'; });
doReset(); const realReset = $('#reset').onclick;
$('#reset').onclick = ev => { if (armed) return realReset(ev); armed = 1; ev.target.textContent = 'Click again to delete all RSVPs and results'; setTimeout(() => { armed = 0; $('#reset').textContent = 'Reset everything'; }, 4000); };
$('#refresh').onclick = ev => run(ev.target, async () => draw(await api('/org/state')));
$('#serve').onsubmit = ev => { ev.preventDefault(); run(null, async () => { const s = await api('/org/serve', 'POST', { code: $('#code').value }); draw(s); $('#code').value = ''; $('#code').focus(); say(`${s.served.name}: ${s.served.diet === 'veg' || !S.food?.nonveg ? 'veg' : 'non-veg'} meal.`); }); };
run(null, async () => { draw(await api('/org/state'), true); await loadAddresses(); });
