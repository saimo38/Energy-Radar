import crypto from 'node:crypto';

const MAX_AGE_SEC = 300;

export function sign(secret, timestamp, body) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export function isSignatureValid(req, secret) {
  const timestamp = req.get('X-Timestamp');
  const signature = req.get('X-Signature');
  if (!secret || !timestamp || !signature || !req.rawBody) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!(age <= MAX_AGE_SEC)) return false;

  const expected = Buffer.from(sign(secret, timestamp, req.rawBody));
  const received = Buffer.from(signature);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

export function validateEvent(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return ['tělo webhooku musí být JSON objekt'];
  }
  const errors = [];
  if (!['deal.verified', 'deal.expired'].includes(body.event)) errors.push('event musí být deal.verified nebo deal.expired');
  if (!isText(body.eventId)) errors.push('chybí eventId');
  if (!isText(body.deal?.id)) errors.push('chybí deal.id');
  if (body.event !== 'deal.verified' || errors.length) return errors;
  return validateDeal(body.deal);
}

export function validateDeal(deal) {
  if (!deal || typeof deal !== 'object' || Array.isArray(deal)) return ['deal musí být objekt'];
  const errors = [];
  if (!isText(deal.id)) errors.push('chybí deal.id');
  if (!isText(deal.brand)) errors.push('chybí deal.brand');
  if (!isText(deal.product)) errors.push('chybí deal.product');
  if (!isText(deal.shop?.name)) errors.push('chybí deal.shop.name');
  if (!isNumber(deal.shop?.lat) || Math.abs(deal.shop.lat) > 90) errors.push('deal.shop.lat musí být číslo -90 až 90');
  if (!isNumber(deal.shop?.lon) || Math.abs(deal.shop.lon) > 180) errors.push('deal.shop.lon musí být číslo -180 až 180');
  for (const field of ['price', 'cans', 'volumeMl', 'pricePerCan']) {
    if (!isNumber(deal[field]) || deal[field] < 0) errors.push(`deal.${field} musí být nezáporné číslo`);
  }
  if (!isNumber(deal.discountPct)) errors.push('deal.discountPct musí být číslo');
  if (deal.isDeal !== undefined && typeof deal.isDeal !== 'boolean') errors.push('deal.isDeal musí být boolean');
  if (Number.isNaN(Date.parse(deal.validUntil))) errors.push('deal.validUntil musí být datum (ISO 8601)');
  return errors;
}
