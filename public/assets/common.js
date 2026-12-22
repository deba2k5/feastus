export const $ = s => document.querySelector(s);
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const rs = n => n == null ? '–' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
export const pct = n => n == null ? '–' : (n * 100).toFixed(1) + '%';
export const day = d => d ? new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
export async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: { 'x-app': 'feastus', ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && d.login) window.dispatchEvent(new Event('feastus:login'));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Try again.'), { status: r.status });
  return d;
}
let t;
export function say(msg, bad) { const e = $('#msg'); e.textContent = msg; e.className = bad ? 'bad show' : 'show'; clearTimeout(t); t = setTimeout(() => (e.className = ''), 5000); }
// Runs an action with the button disabled and shows any error.
export async function run(btn, fn) { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { say(e.message, true); } finally { if (btn) btn.disabled = false; } }
