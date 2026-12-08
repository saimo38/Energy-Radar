import express from 'express';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { findDeals, isDuplicate, removeDeal, replaceDeals, saveDeal } from './deals.js';
import { isSignatureValid, validateDeal, validateEvent } from './webhook.js';

try {
  process.loadEnvFile();
} catch {}

const PORT = process.env.PORT || 3001;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;
const PARTNER_URL = process.env.PARTNER_URL;

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
let partnerOnline = null;

function sendError(res, status, code, message, details) {
  res.status(status).json({ error: { code, message, details } });
}

app.use(express.json({ verify: (req, res, buf) => (req.rawBody = buf.toString()) }));
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

app.post('/webhooks/deals', (req, res) => {
  const body = req.body;

  if (body && typeof body === 'object' && body.event === 'verification') {
    return res.json({ challenge: body.challenge });
  }

  if (!isSignatureValid(req, WEBHOOK_SECRET)) {
    return sendError(res, 401, 'INVALID_SIGNATURE', 'Chybějící nebo neplatný podpis.');
  }

  const errors = validateEvent(body);
  if (errors.length > 0) {
    return sendError(res, 422, 'VALIDATION_ERROR', 'Webhook neodpovídá kontraktu.', errors);
  }

  if (isDuplicate(body.eventId)) {
    return res.json({ status: 'duplicate' });
  }

  if (body.event === 'deal.verified') saveDeal(body.deal);
  else removeDeal(body.deal.id);

  console.log(`webhook ${body.event} ${body.deal.id}`);
  setPartnerStatus(true);
  sendDealsToAll();
  res.json({ status: 'ok' });
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return sendError(res, 400, 'INVALID_JSON', 'Tělo požadavku není platný JSON.');
  console.error(err);
  sendError(res, 500, 'INTERNAL_ERROR', 'Chyba serveru.');
});

function send(ws, message) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
}

function sendDeals(ws) {
  send(ws, { type: 'deals', deals: findDeals(ws.filter) });
}

function sendDealsToAll() {
  for (const ws of wss.clients) if (ws.filter) sendDeals(ws);
}

function validateSubscribe(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return 'zpráva musí být JSON objekt';
  if (typeof msg.lat !== 'number' || !Number.isFinite(msg.lat) || Math.abs(msg.lat) > 90) {
    return 'lat musí být číslo -90 až 90';
  }
  if (typeof msg.lon !== 'number' || !Number.isFinite(msg.lon) || Math.abs(msg.lon) > 180) {
    return 'lon musí být číslo -180 až 180';
  }
  if (typeof msg.radiusKm !== 'number' || !Number.isFinite(msg.radiusKm) || msg.radiusKm <= 0 || msg.radiusKm > 100) {
    return 'radiusKm musí být číslo 0–100';
  }
  if (msg.brand !== undefined && typeof msg.brand !== 'string') return 'brand musí být text';
  if (msg.onlySale !== undefined && typeof msg.onlySale !== 'boolean') return 'onlySale musí být boolean';
  return null;
}

wss.on('connection', (ws) => {
  ws.filter = null;
  send(ws, { type: 'partner_status', online: partnerOnline });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return send(ws, { type: 'error', message: 'Zpráva musí být JSON.' });
    }
    if (!msg || typeof msg !== 'object' || msg.type !== 'subscribe') {
      return send(ws, { type: 'error', message: `Neznámý typ zprávy: ${msg?.type}` });
    }
    const error = validateSubscribe(msg);
    if (error) return send(ws, { type: 'error', message: error });

    ws.filter = {
      lat: msg.lat,
      lon: msg.lon,
      brand: msg.brand,
      radiusKm: msg.radiusKm,
      onlySale: msg.onlySale ?? true,
    };
    sendDeals(ws);
  });
});

function setPartnerStatus(online) {
  if (online === partnerOnline) return;
  partnerOnline = online;
  console.log(`aplikace A je ${online ? 'dostupná' : 'NEDOSTUPNÁ'}`);
  for (const ws of wss.clients) send(ws, { type: 'partner_status', online });
  if (online && PARTNER_URL) loadDealsFromPartner();
}

async function loadDealsFromPartner() {
  try {
    const res = await fetch(`${PARTNER_URL}/deals`, { signal: AbortSignal.timeout(3000) });
    const { deals } = await res.json();
    if (!res.ok || !Array.isArray(deals)) throw new Error(`HTTP ${res.status}`);
    const valid = deals.filter((deal) => validateDeal(deal).length === 0);
    replaceDeals(valid);
    console.log(`načteno ${valid.length} nabídek z aplikace A`);
    sendDealsToAll();
  } catch (err) {
    console.log(`nabídky z aplikace A se nepodařilo načíst (${err.message})`);
  }
}

async function checkPartner() {
  if (!PARTNER_URL) return;
  try {
    const res = await fetch(`${PARTNER_URL}/health`, { signal: AbortSignal.timeout(3000) });
    setPartnerStatus(res.ok);
  } catch {
    setPartnerStatus(false);
  }
}

setInterval(() => {
  checkPartner();
  sendDealsToAll();
}, 30_000);
checkPartner();

server.listen(PORT, () => {
  console.log(`Aplikace B běží na http://localhost:${PORT}`);
  if (!WEBHOOK_SECRET) console.log('Pozor: není nastavený WEBHOOK_SECRET, webhooky budou odmítnuty.');
});
