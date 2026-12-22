import { $, esc, day, api, say, run } from '/assets/common.js';
const KEY = 'mealproof-pass'; let ev, me, id;
try { id = localStorage.getItem(KEY); } catch { /* storage blocked */ }
const keep = v => { id = v; try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* storage blocked */ } };
function draw() {
  $('#name').textContent = ev.name; $('#when').textContent = [day(ev.date), ev.venue, ev.sponsor && `Food by ${ev.sponsor}`].filter(Boolean).join(' · ');
  $('#dv').textContent = ev.dishes?.veg || ''; $('#dn').textContent = ev.dishes ? ev.dishes.nonveg || 'Veg dish will be served' : '';
  $('#formBox').hidden = !!me || ev.locked; $('#closed').hidden = !!me || !ev.locked; $('#passBox').hidden = !me; if (!me) return;
  const yes = me.status === 'yes', dish = ev.dishes?.[me.diet] || ev.dishes?.veg;
  $('#passBox').innerHTML = me.served ? `<section><h2>Meal collected</h2><p>Enjoy your food, ${esc(me.name)}.</p></section>`
    : yes ? `<div class="pass" style="margin-top:16px"><span class="shine" aria-hidden="true"></span><div>Meal pass for <b>${esc(me.name)}</b></div><div class="code">${esc(me.code)}</div><div><b>${me.diet === 'veg' ? 'Veg' : 'Non-veg'}</b>${dish ? ': ' + esc(dish) : ''}</div></div><p style="margin-top:14px">Show this code at the food counter.</p>
      ${ev.closed ? '' : `<div class="row">${ev.locked ? '' : '<button class="alt" data-a="diet">Switch to ' + (me.diet === 'veg' ? 'non-veg' : 'veg') + '</button>'}<button class="alt" data-a="no">I can’t come</button></div><p class="mute" style="margin-top:12px">Plans changed? Tell us early so your meal isn’t wasted.</p>`}`
    : `<section><h2>You’re not coming</h2><p>Thanks for telling us, ${esc(me.name)}.</p>${ev.locked ? '' : '<button data-a="yes">I can come after all</button>'}</section>`;
}
$('#passBox').onclick = e => { const a = e.target.dataset.a; if (a) run(e.target, async () => { me = await api('/rsvp/' + id, 'PATCH', a === 'diet' ? { diet: me.diet === 'veg' ? 'nonveg' : 'veg' } : { status: a }); draw(); }); };
$('#form').onsubmit = e => { e.preventDefault(); run(e.submitter, async () => { me = await api('/rsvp', 'POST', Object.fromEntries(new FormData(e.target))); keep(me.id); draw(); say('Your meal is saved.'); }); };
async function load() { ev = await api('/event'); if (id) try { me = await api('/rsvp/' + id); } catch (e) { if (e.status !== 404) throw e; keep(null); me = null; } draw(); }
run(null, load); setInterval(() => { if (!document.hidden && me) load().catch(() => {}); }, 8000);
