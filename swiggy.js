// Live Swiggy Food MCP adapter.
// Safety: only tools in ALLOWED can be called. place_food_order is deliberately absent.
import fs from 'node:fs';
import path from 'node:path';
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
  #client = null; #pending = null; #authUrl = null; #state = null; #store = {};

  constructor({ url, redirectUrl, dataDir }) {
    this.url = new URL(url);
    this.redirectUrl = redirectUrl;
    this.file = path.join(dataDir, 'swiggy-auth.json');
    try { this.#store = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run */ }
  }

  #save() { fs.writeFileSync(this.file, JSON.stringify(this.#store), { mode: 0o600 }); }

  // OAuth 2.1 + PKCE. The SDK handles discovery, client registration and token refresh.
  #provider() {
    const self = this;
    return {
      get redirectUrl() { return self.redirectUrl; },
      get clientMetadata() {
        return {
          client_name: 'MealProof prototype', redirect_uris: [self.redirectUrl],
          grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
          token_endpoint_auth_method: 'none', scope: 'mcp:tools',
        };
      },
      state() { return (self.#state = crypto.randomBytes(16).toString('hex')); },
      clientInformation: () => self.#store.client,
      saveClientInformation(v) { self.#store.client = v; self.#save(); },
      tokens: () => self.#store.tokens,
      saveTokens(v) { self.#store.tokens = v; self.#save(); },
      saveCodeVerifier(v) { self.#store.verifier = v; self.#save(); },
      codeVerifier: () => self.#store.verifier,
      redirectToAuthorization(u) { self.#authUrl = u.toString(); },
      invalidateCredentials(scope) {
        if (scope === 'all' || scope === 'client') delete self.#store.client;
        if (scope === 'all' || scope === 'tokens') delete self.#store.tokens;
        if (scope === 'all' || scope === 'verifier') delete self.#store.verifier;
        self.#save();
      },
    };
  }

  get connected() { return !!this.#client; }

  // Returns { connected: true } or { authUrl } for the organiser to open.
  async connect() {
    if (this.#client) return { connected: true };
    this.#authUrl = null;
    const transport = new StreamableHTTPClientTransport(this.url, { authProvider: this.#provider() });
    const client = new Client({ name: 'mealproof', version: '0.1.0' });
    try {
      await client.connect(transport);
      this.#client = client;
      return { connected: true };
    } catch (e) {
      if (e instanceof UnauthorizedError && this.#authUrl) {
        this.#pending = transport;
        return { authUrl: this.#authUrl };
      }
      throw e;
    }
  }

  async finishAuth(code, state) {
    if (!this.#pending || !this.#state || state !== this.#state) throw new Error('Sign-in expired. Start again from the organiser screen.');
    const t = this.#pending;
    this.#pending = null; this.#state = null;
    await t.finishAuth(code);
    const r = await this.connect();
    if (!r.connected) throw new Error('Swiggy did not accept the sign-in. Try again.');
  }

  async disconnect() {
    await this.#client?.close().catch(() => {});
    this.#client = null; this.#store = {};
    fs.rmSync(this.file, { force: true });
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
