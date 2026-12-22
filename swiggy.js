// Live Swiggy Food MCP adapter.
// Safety: only tools in ALLOWED can be called. place_food_order is deliberately absent.
import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';

const ALLOWED = new Set([
  'get_addresses', 'search_restaurants', 'get_restaurant_menu', 'update_food_cart',
  'get_food_cart', 'fetch_food_coupons', 'apply_food_coupon', 'flush_food_cart',
]);
export const CART_LIMIT = 1000; // Swiggy's cap per order, in rupees

export class Swiggy {
  live = true;
  #client = null; #authUrl = null; #failedAt = 0;

  // storage: { load(): Promise<object|null>, save(obj): Promise, clear(): Promise } - kept in Postgres so any server can use it.
  constructor({ url, redirectUrl, storage }) {
    this.url = new URL(url);
    this.redirectUrl = redirectUrl;
    this.storage = storage;
  }

  async #get(k) { return (await this.storage.load())?.[k]; }
  async #put(k, v) { const cur = (await this.storage.load()) || {}; if (v === undefined) delete cur[k]; else cur[k] = v; await this.storage.save(cur); }

  // OAuth 2.1 + PKCE. The SDK handles discovery, client registration and token refresh.
  #provider() {
    const self = this;
    return {
      get redirectUrl() { return self.redirectUrl; },
      get clientMetadata() {
        return {
          client_name: 'FeastUs', redirect_uris: [self.redirectUrl],
          grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
          token_endpoint_auth_method: 'none', scope: 'mcp:tools',
        };
      },
      state: async () => { const st = crypto.randomBytes(16).toString('hex'); await self.#put('state', st); return st; },
      clientInformation: () => self.#get('client'),
      saveClientInformation: v => self.#put('client', v),
      tokens: () => self.#get('tokens'),
      saveTokens: v => self.#put('tokens', v),
      saveCodeVerifier: v => self.#put('verifier', v),
      codeVerifier: () => self.#get('verifier'),
      redirectToAuthorization(u) { self.#authUrl = u.toString(); },
      async invalidateCredentials(scope) {
        const cur = (await self.storage.load()) || {};
        if (scope === 'all' || scope === 'client') delete cur.client;
        if (scope === 'all' || scope === 'tokens') delete cur.tokens;
        if (scope === 'all' || scope === 'verifier') delete cur.verifier;
        await self.storage.save(cur);
      },
    };
  }

  get connected() { return !!this.#client; }
  async linked() { return !!(await this.#get('tokens')); }

  // Connects with the saved sign-in if there is one. Failures are remembered for 30 s so pages stay fast.
  async ensure() {
    if (this.#client) return true;
    if (Date.now() - this.#failedAt < 30_000 || !(await this.linked())) return false;
    try { if ((await this.connect()).connected) return true; } catch (e) { console.error('Swiggy reconnect failed:', e.message); }
    this.#failedAt = Date.now();
    return false;
  }

  // Returns { connected: true } or { authUrl } for the organiser to open.
  async connect() {
    if (this.#client) return { connected: true };
    this.#authUrl = null;
    const transport = new StreamableHTTPClientTransport(this.url, { authProvider: this.#provider() });
    const client = new Client({ name: 'feastus', version: '0.2.0' });
    try {
      await client.connect(transport);
      this.#client = client; this.#failedAt = 0;
      return { connected: true };
    } catch (e) {
      if (e instanceof UnauthorizedError && this.#authUrl) return { authUrl: this.#authUrl };
      throw e;
    }
  }

  // Works on any server: the state and PKCE verifier come from storage, not memory.
  async finishAuth(code, state) {
    const saved = await this.#get('state');
    if (!saved || !state || state !== saved || !(await this.#get('verifier'))) throw new Error('Sign-in expired. Start again from the organiser screen.');
    await this.#put('state', undefined);
    const transport = new StreamableHTTPClientTransport(this.url, { authProvider: this.#provider() });
    await transport.finishAuth(code);
    const r = await this.connect();
    if (!r.connected) throw new Error('Swiggy did not accept the sign-in. Try again.');
  }

  async disconnect() {
    await this.#client?.close().catch(() => {});
    this.#client = null;
    await this.storage.clear();
  }

  async #call(name, args = {}) {
    if (!ALLOWED.has(name)) throw new Error(`Blocked tool: ${name}`);
    if (!this.#client) throw new Error('Swiggy is not connected.');
    let r;
    try { r = await this.#client.callTool({ name, arguments: args }); }
    catch (e) {
      if (e instanceof UnauthorizedError) { this.#client = null; throw new Error('Swiggy session ended. Connect again.'); }
      throw e;
    }
    const s = r.structuredContent;
    if (r.isError || s?.success === false) {
      throw new Error(s?.error?.message || r.content?.find(c => c.type === 'text')?.text?.slice(0, 200) || `${name} failed`);
    }
    if (!s) throw new Error(`${name} returned no structured data.`);
    return s.success === true && s.data ? s.data : s; // unwrap { success, data } if present
  }

  async addresses() {
    const d = await this.#call('get_addresses');
    return (d.addresses || []).map(a => ({ id: a.id, label: a.addressCategory || 'Address', line: a.addressLine || '' }));
  }

  async restaurants(addressId, query) {
    const d = await this.#call('search_restaurants', { addressId, query });
    return (d.restaurants || []).filter(r => r.id).map(r => ({
      id: r.id, name: r.name, cuisines: r.cuisines || [], rating: r.avgRating ?? null, area: r.areaName || '',
      distanceKm: r.distanceKm ?? null, eta: r.deliveryTimeRange || (r.deliveryTimeMinutes ? `${r.deliveryTimeMinutes} min` : ''),
      offer: r.offer || '', open: r.availabilityStatus === 'OPEN',
    }));
  }

  async menu(addressId, restaurantId) {
    const out = new Map();
    for (let page = 1; page <= 4; page++) {
      const d = await this.#call('get_restaurant_menu', { addressId, restaurantId, page, pageSize: 8 });
      for (const c of d.categories || []) {
        for (const sub of c.subcategories || [c]) {
          for (const i of sub.items || []) {
            out.set(i.id, {
              id: i.id, name: i.name, price: i.price ?? null, veg: i.isVeg === true, category: sub.title || c.title,
              // Dishes with sizes need extra choices, so this prototype does not select them.
              usable: !!i.inStock && !i.hasVariants && i.price != null,
            });
          }
        }
      }
      if (!d.hasMore) break;
    }
    return [...out.values()];
  }

  async setCart(addressId, restaurant, dishes) {
    const d = await this.#call('update_food_cart', {
      addressId, restaurantId: restaurant.id, restaurantName: restaurant.name,
      cartItems: dishes.map(x => ({ menu_item_id: x.id, quantity: 1 })),
    });
    if ((d.data || d).modifier_issue) throw new Error('Swiggy needs extra choices for one of these dishes. Pick another dish.');
    return this.cart(addressId, restaurant);
  }

  async cart(addressId, restaurant) {
    const raw = await this.#call('get_food_cart', { addressId, restaurantName: restaurant.name });
    const d = raw.pricing ? raw : raw.data || {};
    if (!d.pricing) throw new Error('Swiggy returned an empty cart.');
    const p = d.pricing;
    return {
      items: (d.items || []).map(i => ({ id: i.menu_item_id, name: i.name, qty: i.quantity, price: i.subtotal / i.quantity })),
      itemTotal: p.item_total, delivery: p.delivery_charge || 0, taxes: p.taxes_and_charges || 0, toPay: p.to_pay,
      coupon: d.offers?.coupon_discount > 0 ? d.offers.coupon_applied : null, discount: d.offers?.coupon_discount || 0,
    };
  }

  async coupons(addressId, restaurantId) {
    const d = await this.#call('fetch_food_coupons', { addressId, restaurantId });
    return (d.coupon_sections || []).flatMap(s => s.coupons || []).filter(c => c.id)
      .map(c => ({ id: c.id, title: c.title || c.id, detail: c.subtitle || c.description || '', ok: !!c.applicable }));
  }

  async applyCoupon(addressId, restaurant, couponCode) {
    await this.#call('apply_food_coupon', { addressId, couponCode });
    return this.cart(addressId, restaurant);
  }

  async clearCart() { await this.#call('flush_food_cart'); }
}
