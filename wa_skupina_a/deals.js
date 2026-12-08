import crypto from 'node:crypto';
import { db, save } from './storage.js';

const MIN_DISCOUNT_PCT = 10;
const HISTORY_SIZE = 30;
const MIN_SHOPS = 2;

const DEFAULT_SHOPS = [
  { name: 'Albert Národní', city: 'Praha', lat: 50.0817, lon: 14.4183 },
  { name: 'Billa Vinohrady', city: 'Praha', lat: 50.0755, lon: 14.452 },
  { name: 'Lidl Florenc', city: 'Praha', lat: 50.0905, lon: 14.4396 },
  { name: 'Kaufland Smíchov', city: 'Praha', lat: 50.07, lon: 14.4035 },
  { name: 'Tesco Karlín', city: 'Praha', lat: 50.092, lon: 14.445 },
  { name: 'Globus Zličín', city: 'Praha', lat: 50.0523, lon: 14.29 },
];

function ensureShops() {
  if (db.shops.length > 0) return;
  const shopMap = new Map();
  for (const shop of [...DEFAULT_SHOPS, ...db.deals.map((d) => d.shop)]) {
    if (shop?.name && !shopMap.has(shop.name.toLowerCase())) {
      shopMap.set(shop.name.toLowerCase(), {
        name: shop.name,
        city: shop.city ?? '',
        lat: shop.lat,
        lon: shop.lon,
      });
    }
  }
  db.shops = [...shopMap.values()];
  save();
}

ensureShops();

function findShopByName(name) {
  if (typeof name !== 'string') return null;
  const needle = name.trim().toLowerCase();
  return db.shops.find((s) => s.name.toLowerCase() === needle) ?? null;
}

function upsertShop(shop) {
  const clean = { name: shop.name.trim(), city: (shop.city ?? '').trim(), lat: shop.lat, lon: shop.lon };
  const idx = db.shops.findIndex((s) => s.name.toLowerCase() === clean.name.toLowerCase());
  if (idx >= 0) db.shops[idx] = clean;
  else db.shops.push(clean);
}

export function resolveReportInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const shop = body.shop && typeof body.shop === 'object' ? { ...body.shop } : body.shop;
  if (shop && typeof shop.name === 'string' && (shop.lat === undefined || shop.lon === undefined)) {
    const saved = findShopByName(shop.name);
    if (saved) {
      shop.name = saved.name;
      if (shop.city === undefined || shop.city === '') shop.city = saved.city;
      if (shop.lat === undefined) shop.lat = saved.lat;
      if (shop.lon === undefined) shop.lon = saved.lon;
    }
  }
  return {
    ...body,
    shop,
    cans: body.cans ?? 1,
    volumeMl: body.volumeMl ?? 500,
  };
}

export function validateReport(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return ['tělo požadavku musí být JSON objekt'];
  }
  const errors = [];
  const isText = (v) => typeof v === 'string' && v.trim() !== '';
  const isPositive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

  if (!isText(body.brand)) errors.push('brand je povinný text');
  if (!isText(body.product)) errors.push('product je povinný text');
  if (!isText(body.shop?.name)) errors.push('shop.name je povinný text');
  if (body.shop?.city !== undefined && typeof body.shop.city !== 'string') errors.push('shop.city musí být text');
  if (typeof body.shop?.lat !== 'number' || !Number.isFinite(body.shop.lat) || Math.abs(body.shop.lat) > 90) {
    errors.push('shop.lat musí být číslo -90 až 90');
  }
  if (typeof body.shop?.lon !== 'number' || !Number.isFinite(body.shop.lon) || Math.abs(body.shop.lon) > 180) {
    errors.push('shop.lon musí být číslo -180 až 180');
  }
  if (!isPositive(body.price)) errors.push('price musí být kladné číslo');
  if (!Number.isInteger(body.cans) || body.cans < 1) errors.push('cans musí být celé číslo alespoň 1');
  if (!isPositive(body.volumeMl)) errors.push('volumeMl musí být kladné číslo');
  if (!(Date.parse(body.validUntil) > Date.now())) errors.push('validUntil musí být datum v budoucnosti');
  return errors;
}

const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const round2 = (value) => Math.round(value * 100) / 100;
const sameProduct = (a, b) =>
  a.brand.toLowerCase() === b.brand.toLowerCase() && a.product.toLowerCase() === b.product.toLowerCase();

export function usualPrice(product) {
  const pricesByShop = new Map();
  const history = db.reports.filter((r) => r.shop && sameProduct(r, product)).slice(-HISTORY_SIZE);
  for (const r of history) {
    const key = r.shop.toLowerCase();
    if (!pricesByShop.has(key)) pricesByShop.set(key, []);
    pricesByShop.get(key).push(r.pricePerLiter);
  }
  const shopAverages = [...pricesByShop.values()].map(average);
  return {
    shops: shopAverages.length,
    pricePerLiter: shopAverages.length > 0 ? average(shopAverages) : null,
  };
}

function computeDiscount(pricePerLiter, usual) {
  if (usual.shops < MIN_SHOPS) {
    return { discountPct: 0, isDeal: false, reason: `cenu známe z méně než ${MIN_SHOPS} obchodů, není s čím porovnat` };
  }
  const exactPct = (1 - pricePerLiter / usual.pricePerLiter) * 100;
  const isDeal = exactPct >= MIN_DISCOUNT_PCT;
  const discountPct = Math.trunc(exactPct);
  const reason = isDeal
    ? undefined
    : exactPct > 0
      ? `cena je méně než ${MIN_DISCOUNT_PCT} % pod průměrem obchodů`
      : 'cena není nižší než průměr obchodů';
  return { discountPct, isDeal, reason };
}

export function processReport(report, now = Date.now()) {
  const pricePerLiter = report.price / ((report.cans * report.volumeMl) / 1000);
  const usual = usualPrice(report);

  upsertShop(report.shop);
  const shopName = report.shop.name.trim().toLowerCase();
  const existing = db.deals.find((d) => sameProduct(d, report) && d.shop.name.trim().toLowerCase() === shopName);
  const result = evaluate(report, existing, usual, pricePerLiter);

  if (result.shouldRecordBaseline) {
    db.reports.push({
      brand: report.brand.trim(),
      product: report.product.trim(),
      shop: report.shop.name.trim(),
      pricePerLiter: round2(pricePerLiter),
      reportedAt: now,
    });
  }

  save();
  return { deal: result.deal, isNew: result.isNew, reason: result.reason };
}

function evaluate(report, existing, usual, pricePerLiter) {
  const { discountPct, isDeal, reason } = computeDiscount(pricePerLiter, usual);

  if (
    existing &&
    existing.price === report.price &&
    existing.cans === report.cans &&
    existing.volumeMl === report.volumeMl
  ) {
    existing.confirmations++;
    existing.discountPct = discountPct;
    existing.isDeal = isDeal;
    existing.validUntil = new Date(report.validUntil).toISOString();
    return { deal: existing, isNew: false, shouldRecordBaseline: false };
  }

  const values = {
    brand: report.brand.trim(),
    product: report.product.trim(),
    shop: { name: report.shop.name.trim(), city: (report.shop.city ?? '').trim(), lat: report.shop.lat, lon: report.shop.lon },
    price: report.price,
    cans: report.cans,
    volumeMl: report.volumeMl,
    pricePerCan: round2(report.price / report.cans),
    discountPct,
    isDeal,
    confirmations: 1,
    validUntil: new Date(report.validUntil).toISOString(),
  };

  if (existing) {
    Object.assign(existing, values);
    return { deal: existing, isNew: false, reason, shouldRecordBaseline: !isDeal };
  }
  const deal = { id: 'd_' + crypto.randomBytes(4).toString('hex'), ...values };
  db.deals.push(deal);
  return { deal, isNew: true, reason, shouldRecordBaseline: !isDeal };
}

export function removeExpired(now = Date.now()) {
  const expired = db.deals.filter((d) => Date.parse(d.validUntil) <= now).map((d) => d.id);
  if (expired.length > 0) {
    db.deals = db.deals.filter((d) => !expired.includes(d.id));
    save();
  }
  return expired;
}

export function listDeals() {
  return db.deals;
}

export function listShops() {
  return db.shops;
}

export function updateDeal(id, report) {
  const deal = db.deals.find((d) => d.id === id);
  if (!deal) return null;

  upsertShop(report.shop);
  const pricePerLiter = report.price / ((report.cans * report.volumeMl) / 1000);
  const { discountPct, isDeal } = computeDiscount(pricePerLiter, usualPrice(report));

  Object.assign(deal, {
    brand: report.brand.trim(),
    product: report.product.trim(),
    shop: { name: report.shop.name.trim(), city: (report.shop.city ?? '').trim(), lat: report.shop.lat, lon: report.shop.lon },
    price: report.price,
    cans: report.cans,
    volumeMl: report.volumeMl,
    pricePerCan: round2(report.price / report.cans),
    discountPct,
    isDeal,
    validUntil: new Date(report.validUntil).toISOString(),
  });
  save();
  return deal;
}

export function deleteDeal(id) {
  const before = db.deals.length;
  db.deals = db.deals.filter((d) => d.id !== id);
  if (db.deals.length === before) return false;
  save();
  return true;
}

export function getPresets() {
  const productMap = new Map();
  for (const item of [...db.reports, ...db.deals]) {
    const key = `${item.brand.toLowerCase()}::${item.product.toLowerCase()}`;
    if (!productMap.has(key)) productMap.set(key, { brand: item.brand, product: item.product });
  }

  return {
    products: [...productMap.values()],
    shops: db.shops,
    subscribersCount: db.subscribers.length,
  };
}
