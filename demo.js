// Offline stand-in with the same methods as the live adapter. All restaurants and prices are invented.
const R = [
  { id: 'd1', name: 'Demo Biryani House', cuisines: ['Biryani', 'Mughlai'], rating: 4.3, area: 'Sample Area', distanceKm: 2.1, eta: '35 min', offer: '₹40 off', open: true },
  { id: 'd2', name: 'Demo Thali Kitchen', cuisines: ['Thali', 'North Indian'], rating: 4.1, area: 'Sample Area', distanceKm: 1.4, eta: '30 min', offer: '', open: true },
  { id: 'd3', name: 'Demo Roll Corner', cuisines: ['Rolls', 'Snacks'], rating: 4.0, area: 'Sample Area', distanceKm: 3.0, eta: '40 min', offer: '', open: true },
];
const M = {
  d1: [['Veg Biryani Box', 120, 1], ['Paneer Biryani Box', 150, 1], ['Chicken Biryani Box', 160, 0], ['Egg Biryani Box', 130, 0]],
  d2: [['Rajma Rice Bowl', 95, 1], ['Mini Veg Thali', 130, 1], ['Chicken Curry Rice Bowl', 145, 0]],
  d3: [['Paneer Roll', 90, 1], ['Veg Roll', 70, 1], ['Chicken Roll', 100, 0], ['Egg Roll', 65, 0]],
};
const COUPONS = [
  { id: 'DEMO40', title: '₹40 off', detail: 'On baskets of ₹150 or more', min: 150, off: 40 },
  { id: 'DEMO100', title: '₹100 off', detail: 'On baskets of ₹500 or more', min: 500, off: 100 },
];
export class DemoSwiggy {
  live = false; connected = false; #cart = null;
  async addresses() { return [{ id: 'demo-campus', label: 'Campus', line: 'Demo address' }]; }
  async restaurants(_a, q) {
    const k = q.toLowerCase();
    const hit = R.filter(r => [r.name, ...r.cuisines, ...M[r.id].map(m => m[0])].join(' ').toLowerCase().includes(k));
    return hit.length ? hit : R;
  }
  async menu(_a, id) {
    return (M[id] || []).map(([name, price, veg], i) => ({ id: `${id}-${i}`, name, price, veg: !!veg, category: 'Meals', usable: true }));
  }
  #view() {
    const itemTotal = this.#cart.items.reduce((s, i) => s + i.price * i.qty, 0);
    const c = COUPONS.find(x => x.id === this.#cart.coupon);
    const taxes = Math.round(itemTotal * 0.05), delivery = 30, discount = c?.off || 0;
    return { items: this.#cart.items, itemTotal, taxes, delivery, discount, coupon: c?.id || null, toPay: itemTotal + taxes + delivery - discount };
  }
  async setCart(a, r, dishes) {
    const menu = await this.menu(a, r.id);
    const items = dishes.map(d => menu.find(m => m.id === d.id)).filter(Boolean).map(m => ({ id: m.id, name: m.name, qty: 1, price: m.price }));
    if (items.length !== dishes.length) throw new Error('Dish not found.');
    this.#cart = { items, coupon: null };
    return this.#view();
  }
  async coupons() {
    const t = this.#cart ? this.#view().itemTotal : 0;
    return COUPONS.map(({ id, title, detail, min }) => ({ id, title, detail, ok: t >= min }));
  }
  async applyCoupon(_a, _r, code) {
    if (!this.#cart) throw new Error('Check the price first.');
    if (!(await this.coupons()).find(c => c.id === code)?.ok) throw new Error('This coupon does not fit the basket.');
    this.#cart.coupon = code;
    return this.#view();
  }
  async clearCart() { this.#cart = null; }
}
