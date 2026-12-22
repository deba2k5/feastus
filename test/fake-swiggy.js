// Local stand-in for Swiggy's Food MCP server, including OAuth. Response shapes follow Swiggy's public docs.
import express from 'express';
import crypto from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
export function startFake(port) {
  const base = `http://localhost:${port}`, calls = [], codes = new Map(); let cart = [], coupon = false;
  const app = express(); app.use(express.json(), express.urlencoded({ extended: false }));
  app.get('/.well-known/oauth-protected-resource*', (_q, r) => r.json({ resource: `${base}/food`, authorization_servers: [base] }));
  app.get('/.well-known/oauth-authorization-server', (_q, r) => r.json({ issuer: base, authorization_endpoint: `${base}/auth/authorize`, token_endpoint: `${base}/auth/token`, registration_endpoint: `${base}/auth/register`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] }));
  app.post('/auth/register', (q, r) => r.status(201).json({ ...q.body, client_id: 'c1' }));
  app.get('/auth/authorize', (q, r) => { codes.set('abc', q.query.code_challenge); r.redirect(`${q.query.redirect_uri}?code=abc&state=${q.query.state}`); });
  app.post('/auth/token', (q, r) => crypto.createHash('sha256').update(q.body.code_verifier || '').digest('base64url') === codes.get(q.body.code) ? r.json({ access_token: 'tok', token_type: 'Bearer', expires_in: 432000 }) : r.status(400).json({ error: 'invalid_grant' }));
  const P = { v: 110, n: 170 };
  const view = () => { const t = cart.reduce((s, i) => s + P[i.menu_item_id] * i.quantity, 0), d = coupon ? 50 : 0;
    return { cart_id: 'k', items: cart.map(i => ({ menu_item_id: i.menu_item_id, name: i.menu_item_id, quantity: i.quantity, subtotal: P[i.menu_item_id], total: P[i.menu_item_id], final_price: P[i.menu_item_id] })), pricing: { item_total: t, delivery_charge: 25, taxes_and_charges: 14, to_pay: t + 39 - d }, offers: { coupon_applied: coupon ? 'SAVE50' : null, coupon_discount: d } }; };
  const T = {
    get_addresses: () => ({ addresses: [{ id: 'a1', addressLine: 'Campus', addressCategory: 'Work' }] }),
    search_restaurants: () => ({ restaurants: [{ id: 'r1', name: 'Fake Live Kitchen', cuisines: ['Biryani'], avgRating: 4.2, availabilityStatus: 'OPEN' }, { id: 'r2', name: 'Shut Shop', cuisines: [], availabilityStatus: 'CLOSED' }] }),
    get_restaurant_menu: a => a.page === 1 ? { categories: [{ title: 'Veg', items: [{ id: 'v', name: 'Veg Box', price: 110, inStock: 1, isVeg: true }] }], hasMore: true } : { categories: [{ title: 'More', subcategories: [{ title: 'Non-veg', items: [{ id: 'n', name: 'Chicken Box', price: 170, inStock: 1, isVeg: false }, { id: 'z', name: 'Sized Dish', price: 9, inStock: 1, hasVariants: true }] }] }], hasMore: false },
    update_food_cart: a => { cart = a.cartItems; coupon = false; return view(); }, get_food_cart: () => ({ addressId: 'a1', data: view() }),
    fetch_food_coupons: () => ({ coupon_sections: [{ coupons: [{ id: 'SAVE50', title: '₹50 off', applicable: true }, { id: 'NOPE', title: 'No', applicable: false }] }] }),
    apply_food_coupon: a => { coupon = a.couponCode === 'SAVE50'; return { statusCode: 0, data: view() }; }, flush_food_cart: () => { cart = []; return {}; },
  };
  app.all('/food', async (q, r) => {
    if (q.get('authorization') !== 'Bearer tok') return r.status(401).set('WWW-Authenticate', `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`).end();
    if (q.method !== 'POST') return r.status(405).end();
    const s = new Server({ name: 'fake', version: '1' }, { capabilities: { tools: {} } });
    s.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [] }));
    s.setRequestHandler(CallToolRequestSchema, m => { const { name, arguments: a } = m.params; calls.push(name); return { content: [{ type: 'text', text: 'summary' }], structuredContent: { success: true, data: T[name](a) } }; });
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); await s.connect(t); await t.handleRequest(q, r, q.body);
  });
  return new Promise(ok => { const h = app.listen(port, () => ok({ calls, stop: () => h.close() })); });
}
