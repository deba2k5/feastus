// Razorpay (for later). Turns on when RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set in .env.
// Flow: server creates an Order -> browser opens Razorpay Checkout with order_id -> browser posts back
// {razorpay_order_id, razorpay_payment_id, razorpay_signature} -> server checks the HMAC signature.
// A webhook (order.paid / payment.captured) confirms it too, in case the browser closes early.
import crypto from 'node:crypto';

export function razorpayProvider(env) {
  const keyId = env.RAZORPAY_KEY_ID, secret = env.RAZORPAY_KEY_SECRET, hookSecret = env.RAZORPAY_WEBHOOK_SECRET;
  const why = keyId && secret ? null : 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env to use Razorpay.';
  const info = { name: 'razorpay', label: keyId?.startsWith('rzp_test_') ? 'Razorpay · test mode' : 'Razorpay', blurb: 'Cards, UPI and netbanking through Razorpay Checkout.', enabled: !why, reason: why, keyId: keyId || null, testnet: keyId?.startsWith('rzp_test_') ?? false };

  async function prepare(amountInr, _taken, receipt) {
    if (why) throw Object.assign(new Error(why), { status: 400 });
    const paise = BigInt(Math.round(amountInr * 100));
    const r = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(`${keyId}:${secret}`).toString('base64') },
      body: JSON.stringify({ amount: Number(paise), currency: 'INR', receipt, notes: { app: 'mealproof' } }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error?.description || `Razorpay returned ${r.status}.`), { status: 502 });
    return { currency: 'INR', amountUnits: paise, network: null, chainId: null, payTo: keyId, providerOrderId: d.id };
  }

  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  function verifyCheckout(orderId, { razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
    if (razorpay_order_id !== orderId) return false;
    const want = crypto.createHmac('sha256', secret).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest('hex');
    return same(want, razorpay_signature);
  }
  function verifyWebhook(rawBody, signature) {
    if (!hookSecret) return false;
    return same(crypto.createHmac('sha256', hookSecret).update(rawBody).digest('hex'), signature);
  }
  return { info, prepare, verifyCheckout, verifyWebhook };
}
