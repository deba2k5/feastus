import { $, esc, rs, pct, api, say, run } from '/assets/common.js';
let S, restaurant, dishes = [], veg = null, nonveg = null, es = null, payWith = 'simulated';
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
  $('#payBox').innerHTML = payBox(s);
  bindPay(s);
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
// ---------- start ----------
function showLogin() {
  if (document.querySelector('.login')) return;
  const box = document.createElement('div'); box.className = 'login';
  box.innerHTML = `<form class="login-card"><img src="/assets/feastus-logo.png" alt="FeastUs" height="64"><h2>Organiser login</h2>
    <label>Password<input type="password" name="password" autocomplete="current-password" required></label><button>Log in</button>
    <p class="mute">Guests don't need this. They use the join link you share.</p></form>`;
  document.body.append(box); box.querySelector('input').focus();
  box.querySelector('form').onsubmit = ev => { ev.preventDefault(); run(ev.submitter, async () => { await api('/login', 'POST', { password: new FormData(ev.target).get('password') }); location.reload(); }); };
}
window.addEventListener('feastus:login', showLogin);
$('#logout').onclick = ev => { ev.preventDefault(); run(null, async () => { await api('/logout', 'POST'); location.reload(); }); };
(async () => {
  try {
    const s = await api('/org/state');
    draw(s, true);
    $('#logout').hidden = !s.login;
    $('#joinHint').textContent = s.hosted ? 'Share this link with your guests:' : 'Share this link with guests on the same Wi-Fi:';
    await loadAddresses().catch(e => say(e.message, true));
  } catch (e) {
    if (e.status === 401) return showLogin();
    say(e.message, true);
    if (e.status === 503 || e.status === 403) document.querySelector('main, .wrap, body').insertAdjacentHTML('afterbegin', `<div class="note" style="margin:16px">${esc(e.message)}</div>`);
  }
})();

// ---------- payment ----------
const STEPS = {
  simulated: [['awaiting', 'Approve'], ['authorising', 'Authorising'], ['broadcast', 'Broadcast'], ['confirming', 'Confirming'], ['paid', 'Paid']],
  arc: [['awaiting', 'Send USDC'], ['submitted', 'Sent'], ['confirming', 'Confirming on Arc'], ['paid', 'Paid']],
  razorpay: [['awaiting', 'Checkout'], ['paid', 'Paid']],
};
const short = h => h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '';
const time = d => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
function payBox(s) {
  const q = s.estimate, e = s.event, paid = s.payment, pend = s.pending;
  if (paid) return `<div class="paid"><p><b>Paid ${rs(paid.amount)}</b>${paid.currency === 'USDC' ? ` (${esc(Number(paid.amountUnits) / 1e6)} test USDC)` : ''} for ${paid.meals} meals from ${esc(paid.restaurant)}.</p>
    <p class="mute">Reference ${esc(paid.id)} · ${esc(paid.provider === 'arc' ? 'Arc testnet' : paid.provider === 'razorpay' ? 'Razorpay' : 'Simulated gateway')}${paid.explorerUrl ? ` · <a href="${esc(paid.explorerUrl)}" target="_blank" rel="noreferrer">View on the Arc explorer</a>` : paid.txHash ? ` · tx ${esc(short(paid.txHash))}` : ''}</p>
    <p class="mute">${paid.provider === 'razorpay' ? 'No Swiggy order was placed.' : 'No real money moved and no Swiggy order was placed.'}</p></div>`;
  if (!q) return '<p class="mute">Choose dishes and check the price first.</p>';
  if (pend) return checkout(pend);
  const provs = s.providers || [];
  if (!provs.some(p => p.name === payWith && p.enabled)) payWith = 'simulated';
  return `<p>${rs(q.total)} of a ${rs(e.budget)} budget${q.total > e.budget ? `. <b>Over budget by ${rs(q.total - e.budget)}.</b>` : '.'}</p>
    <div class="methods" role="radiogroup" aria-label="Payment method">${provs.map(p => `<label class="method${p.enabled ? '' : ' off'}"><input type="radio" name="method" value="${esc(p.name)}" ${p.name === payWith ? 'checked' : ''} ${p.enabled ? '' : 'disabled'}><span><b>${esc(p.label)}</b><small>${esc(p.enabled ? p.blurb : p.reason)}</small></span></label>`).join('')}</div>
    <button id="pay">Pay ${rs(q.total)}</button><p class="mute" style="margin-top:10px">Paying locks the meal count. No Swiggy order is placed.</p>`;
}
function checkout(p) {
  const steps = STEPS[p.provider] || [], at = steps.findIndex(([k]) => k === p.stage);
  const rail = `<ol class="paysteps">${steps.map(([k, l], i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">${esc(l)}${k === 'confirming' && p.stage === 'confirming' && p.provider === 'simulated' ? ` ${p.confirmations}/${p.required}` : ''}</li>`).join('')}</ol>`;
  let body = '';
  if (p.provider === 'simulated') body = p.stage === 'awaiting'
    ? `<div class="row"><button id="approve">Approve ${rs(p.amountInr)}</button><button class="alt" id="decline">Decline</button></div>`
    : `<p class="live"><span class="pulse"></span>${esc(p.note || 'Working…')}${p.txHash ? ` · tx <code>${esc(short(p.txHash))}</code>` : ''}</p>`;
  if (p.provider === 'arc') body = `<div class="kv">
      <span>Amount</span><b><code>${esc(p.amount)}</code> USDC <button class="link" data-copy="${esc(p.amount)}">copy</button></b>
      <span>To</span><b><code>${esc(p.payTo)}</code> <button class="link" data-copy="${esc(p.payTo)}">copy</button></b>
      <span>Network</span><b>${esc(p.chainName)} (chain ${esc(p.chainId)})</b>
      <span>Token</span><b><code>${esc(short(p.token.address))}</code> USDC</b></div>
    <p class="mute">Send exactly this amount: the last digits identify your payment. Need test USDC? <a href="${esc(p.faucetUrl)}" target="_blank" rel="noreferrer">Circle faucet</a> (choose Arc testnet).</p>
    <div class="row"><button id="wallet">Pay with browser wallet</button></div>
    <form id="txForm" class="row"><label>Paid from another wallet? Paste the transaction hash<input id="txHash" placeholder="0x…" pattern="0x[0-9a-fA-F]{64}" required autocomplete="off"></label><button class="alt">Check it</button></form>
    <p class="live"><span class="pulse"></span>${esc(p.note || 'Watching Arc testnet…')}${p.head ? ` · block ${esc(Number(p.head).toLocaleString('en-IN'))}` : ''}${p.txUrl ? ` · <a href="${esc(p.txUrl)}" target="_blank" rel="noreferrer">tx</a>` : ''}</p>`;
  if (p.provider === 'razorpay') body = `<div class="row"><button id="rzp">Open Razorpay checkout</button></div><p class="live"><span class="pulse"></span>${esc(p.note || '')}</p>`;
  return `<div class="checkout"><div class="chk-head"><b>${esc(p.label)}</b><span class="mute">${rs(p.amountInr)} · ref ${esc(p.id)} · expires ${esc(time(p.expiresAt))}</span></div>${rail}${body}
    <p><button class="link" id="cancelPay">Cancel this payment</button></p></div>`;
}
function bindPay(s) {
  const pend = s.pending;
  if (!pend && es) { es.close(); es = null; }
  if (pend) watch(pend.id);
  const box = $('#payBox');
  box.querySelectorAll('input[name=method]').forEach(r => (r.onchange = () => (payWith = r.value)));
  box.querySelectorAll('[data-copy]').forEach(b => (b.onclick = () => navigator.clipboard?.writeText(b.dataset.copy).then(() => say('Copied.'))));
  const on = (id, fn) => { const b = $(id); if (b) b.onclick = ev => run(ev.target, fn); };
  on('#pay', async () => { draw(await api('/org/pay', 'POST', { provider: payWith })); say('Payment started. Updates appear here live.'); });
  if (!pend) return;
  on('#approve', () => api(`/org/payments/${pend.id}/simulate`, 'POST', { outcome: 'approve' }));
  on('#decline', () => api(`/org/payments/${pend.id}/simulate`, 'POST', { outcome: 'decline' }));
  on('#cancelPay', async () => { draw(await api(`/org/payments/${pend.id}/cancel`, 'POST')); say('Payment cancelled.'); });
  on('#wallet', () => walletPay(pend));
  on('#rzp', () => razorpayPay(pend));
  const f = $('#txForm'); if (f) f.onsubmit = ev => { ev.preventDefault(); run(ev.submitter, () => api(`/org/payments/${pend.id}/tx`, 'POST', { hash: $('#txHash').value.trim() })); };
}
function watch(id) {
  if (es && es.pid === id) return;
  es?.close(); es = new EventSource(`/api/org/payments/${encodeURIComponent(id)}/events`); es.pid = id;
  es.addEventListener('payment', async ev => {
    const p = JSON.parse(ev.data);
    if (p.status === 'pending') {
      if (document.activeElement?.id === 'txHash') return; // don't wipe what the organiser is typing
      S.pending = p; $('#payBox').innerHTML = checkout(p); bindPay(S); return;
    }
    es.close(); es = null;
    draw(await api('/org/state').catch(() => S));
    if (p.status === 'paid') say('Payment confirmed. The meal count is locked.');
    else say(p.note || `Payment ${p.status}.`, true);
  });
}
async function walletPay(p) {
  const eth = window.ethereum;
  if (!eth) throw new Error('No browser wallet found. Install MetaMask or Rabby, or send the USDC from any wallet and paste the transaction hash.');
  const [from] = await eth.request({ method: 'eth_requestAccounts' });
  try { await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: p.chainHex }] }); }
  catch (e) {
    if (e.code !== 4902 && e?.data?.originalError?.code !== 4902) throw e;
    await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: p.chainHex, chainName: p.chainName, nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 }, rpcUrls: [p.rpcUrl], blockExplorerUrls: p.explorerUrl ? [p.explorerUrl] : [] }] });
  }
  const word = h => h.padStart(64, '0');
  const data = '0xa9059cbb' + word(p.payTo.slice(2).toLowerCase()) + word(BigInt(p.amountUnits).toString(16));
  const hash = await eth.request({ method: 'eth_sendTransaction', params: [{ from, to: p.token.address, data, value: '0x0' }] });
  say('Transaction sent. Waiting for Arc to confirm it…');
  await api(`/org/payments/${p.id}/tx`, 'POST', { hash });
}
function loadScript(src) { return new Promise((ok, no) => { if ([...document.scripts].some(x => x.src === src)) return ok(); const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = () => no(new Error('Could not load Razorpay checkout.')); document.head.append(t); }); }
async function razorpayPay(p) {
  await loadScript('https://checkout.razorpay.com/v1/checkout.js');
  new window.Razorpay({
    key: p.keyId, order_id: p.providerOrderId, amount: Number(p.amountUnits), currency: 'INR', name: 'FeastUs', description: S.event.name, theme: { color: '#fc8019' },
    handler: r => run(null, () => api(`/org/payments/${p.id}/razorpay`, 'POST', r)),
  }).open();
}
