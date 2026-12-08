import express from 'express';
import { fileURLToPath } from 'node:url';
import {
  deleteDeal,
  getPresets,
  listDeals,
  listShops,
  processReport,
  removeExpired,
  resolveReportInput,
  updateDeal,
  validateReport,
} from './deals.js';
import { addSubscriber, broadcast, removeSubscriber } from './webhooks.js';

try {
  process.loadEnvFile();
} catch {}

const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.json());
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

function sendError(res, status, code, message, details) {
  res.status(status).json({ error: { code, message, details } });
}

app.post('/reports', (req, res) => {
  const input = resolveReportInput(req.body);
  const errors = validateReport(input);
  if (errors.length > 0) return sendError(res, 422, 'VALIDATION_ERROR', 'Neplatné hlášení.', errors);

  const result = processReport(input);
  broadcast('deal.verified', result.deal);
  res.status(201).json({
    isDeal: result.deal.isDeal,
    isNew: result.isNew,
    ...(result.reason ? { reason: result.reason } : {}),
    deal: result.deal,
  });
});

app.get('/deals', (req, res) => res.json({ deals: listDeals() }));

app.patch('/deals/:id', (req, res) => {
  const input = resolveReportInput(req.body);
  const errors = validateReport(input);
  if (errors.length > 0) return sendError(res, 422, 'VALIDATION_ERROR', 'Neplatná úprava nabídky.', errors);

  const deal = updateDeal(req.params.id, input);
  if (!deal) return sendError(res, 404, 'NOT_FOUND', 'Nabídka neexistuje.');
  broadcast('deal.verified', deal);
  res.json({ deal });
});

app.delete('/deals/:id', (req, res) => {
  if (!deleteDeal(req.params.id)) return sendError(res, 404, 'NOT_FOUND', 'Nabídka neexistuje.');
  broadcast('deal.expired', { id: req.params.id });
  res.status(204).end();
});

app.get('/shops', (req, res) => res.json({ shops: listShops() }));

app.post('/subscribers', async (req, res) => {
  const url = req.body && typeof req.body === 'object' ? req.body.url : undefined;
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) {
    return sendError(res, 422, 'VALIDATION_ERROR', 'url musí být adresa začínající http:// nebo https://');
  }
  const subscriber = await addSubscriber(url);
  if (!subscriber) {
    return sendError(res, 422, 'URL_VERIFICATION_FAILED', 'Adresa neodpověděla správným challenge.');
  }
  console.log(`nový odběratel ${subscriber.url}`);
  res.status(201).json(subscriber);
});

app.delete('/subscribers/:id', (req, res) => {
  if (!removeSubscriber(req.params.id)) return sendError(res, 404, 'NOT_FOUND', 'Odběratel neexistuje.');
  res.status(204).end();
});

app.get('/presets', (req, res) => res.json(getPresets()));

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.use((req, res) => sendError(res, 404, 'NOT_FOUND', 'Neznámý endpoint.'));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return sendError(res, 400, 'INVALID_JSON', 'Tělo požadavku není platný JSON.');
  console.error(err);
  sendError(res, 500, 'INTERNAL_ERROR', 'Chyba serveru.');
});

setInterval(() => {
  for (const id of removeExpired()) broadcast('deal.expired', { id });
}, 60_000);

app.listen(PORT, () => console.log(`Aplikace A běží na http://localhost:${PORT}`));
