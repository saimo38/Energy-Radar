import crypto from 'node:crypto';
import http from 'node:http';
import { sign } from './webhook.js';

try {
  process.loadEnvFile();
} catch {}

const SECRET = process.env.WEBHOOK_SECRET || 'dev-secret';
const TARGET = process.env.B_URL || 'http://localhost:3001/webhooks/deals';

const shops = [
  { name: 'Albert Národní', city: 'Praha', lat: 50.0817, lon: 14.4183 },
  { name: 'Lidl Florenc', city: 'Praha', lat: 50.0905, lon: 14.4396 },
  { name: 'Billa Vinohrady', city: 'Praha', lat: 50.0755, lon: 14.452 },
  { name: 'Kaufland Smíchov', city: 'Praha', lat: 50.07, lon: 14.4035 },
  { name: 'Globus Zličín', city: 'Praha', lat: 50.0523, lon: 14.29 },
];
const products = [
  ['Monster', 'Ultra White'], ['Monster', 'Mango Loco'], ['Red Bull', 'Original'],
  ['Rockstar', 'Original'], ['Big Shock', 'Original'],
];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const activeIds = [];
let lastEvent = null;

function newDeal() {
  const [brand, product] = pick(products);
  const isDeal = Math.random() >= 0.35;
  const pricePerCan = Math.round((isDeal ? 20 + Math.random() * 12 : 36 + Math.random() * 10) * 100) / 100;
  const discountPct = isDeal ? Math.round(10 + Math.random() * 30) : Math.round(-10 + Math.random() * 18);
  return {
    id: 'd_' + crypto.randomBytes(3).toString('hex'),
    brand,
    product,
    shop: pick(shops),
    price: pricePerCan,
    cans: 1,
    volumeMl: 500,
    pricePerCan,
    discountPct,
    isDeal,
    confirmations: 2,
    validUntil: new Date(Date.now() + 3 * 86_400_000).toISOString(),
  };
}

async function sendWebhook(payload) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const res = await fetch(TARGET, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Event-Id': payload.eventId,
        'X-Timestamp': timestamp,
        'X-Signature': sign(SECRET, timestamp, body),
      },
      body,
    });
    console.log(payload.event, payload.deal.id, '→', res.status, await res.text());
  } catch {
    console.log(payload.event, payload.deal.id, '→ aplikace B nedostupná');
  }
}

setInterval(() => {
  const roll = Math.random();
  if (roll < 0.15 && lastEvent) {
    console.log('posílám stejnou událost znovu (test deduplikace)');
  } else if (roll < 0.3 && activeIds.length > 3) {
    const id = activeIds.splice(Math.floor(Math.random() * activeIds.length), 1)[0];
    lastEvent = { event: 'deal.expired', eventId: crypto.randomUUID(), occurredAt: new Date().toISOString(), deal: { id } };
  } else {
    const deal = newDeal();
    activeIds.push(deal.id);
    lastEvent = { event: 'deal.verified', eventId: crypto.randomUUID(), occurredAt: new Date().toISOString(), deal };
  }
  sendWebhook(lastEvent);
}, 5000);

http
  .createServer((req, res) => {
    res.writeHead(req.url === '/health' ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
  })
  .listen(3000, () => console.log(`Simulátor A běží na :3000, webhooky posílá na ${TARGET}`));
