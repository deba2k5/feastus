import { $, esc, rs, pct, day, api, run } from '/assets/common.js';
const stat = (n, l) => `<div><strong>${n}</strong><span>${l}</span></div>`;
const tr = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
async function load() {
  const r = await api('/report'), e = r.event;
  const notes = ['Payment was simulated. No money was spent and no order was placed.', r.simulatedGuests && 'Some guests are simulated.', r.source === 'demo' && 'Restaurant and prices are invented demo data.', r.source === 'swiggy' && 'Costs are estimates scaled up from a small Swiggy basket.'].filter(Boolean).join(' ');
  $('#out').innerHTML = `<div class="titlecard"><h1>${esc(e.name)}</h1><p class="mute">${[esc(day(e.date)), esc(e.venue), 'Prepared for ' + esc(e.sponsor)].filter(Boolean).join(' · ')}</p><div class="note" style="margin-bottom:0">${notes}</div></div>` + (r.ordered == null
    ? '<section><h2>Nothing to report yet</h2><p>Results appear once the organiser has finished the food plan.</p></section>'
    : `<section><h2>${r.closed ? `${r.served} of ${r.ordered} meals were eaten` : `${r.served} of ${r.ordered} meals served so far`}</h2>
      <div class="bar" role="img" aria-label="${r.served} served, ${r.left} left"><i style="flex:${r.served}"></i><u style="flex:${r.left}"></u></div><p class="mute">Solid orange: served. Striped: ${r.closed ? 'left over' : 'still to serve'}.</p>
      <div class="stats">${stat(rs(r.spend), 'food cost')}${stat(rs(r.costPerServed), 'per meal served')}${r.closed ? stat(pct(r.leftPct), 'left over') : ''}${stat(rs(e.budget - r.spend), e.budget >= r.spend ? 'budget left' : 'over budget')}</div></section>
      <section><h2>Where the money went</h2><table>${tr('Sponsor budget', rs(e.budget))}${tr('Restaurant', esc(r.restaurant))}${tr('Coupon savings', rs(r.discount))}${r.closed ? tr('Cost of leftover meals', rs(r.leftValue)) : ''}</table></section>
      <section><h2>Who came</h2><table>${tr('Expected headcount', e.expected)}${tr('RSVPs', r.rsvps)}${tr('Meals ordered', r.ordered)}${r.fewerThanExpected > 0 ? tr('Fewer meals than ordering for everyone expected', r.fewerThanExpected) : ''}${tr('Walk-ins served', r.walkIns)}${r.noShows != null ? tr('RSVPs who did not collect a meal', r.noShows) : ''}</table></section>`);
}
run(null, load); setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 8000);
