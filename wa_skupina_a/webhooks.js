import crypto from 'node:crypto';
import { db, save } from './storage.js';

const RETRY_DELAYS_MS = [10_000, 60_000, 300_000];
const TIMEOUT_MS = 3000;

export function sign(secret, timestamp, body) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export async function addSubscriber(url) {
  const challenge = crypto.randomBytes(16).toString('hex');
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'verification', challenge }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = await res.json();
    if (!res.ok || answer.challenge !== challenge) return null;
  } catch {
    return null;
  }

  const subscriber = { id: 'sub_' + crypto.randomBytes(4).toString('hex'), url, secret: crypto.randomBytes(24).toString('hex') };
  db.subscribers.push(subscriber);
  save();
  return subscriber;
}

export function removeSubscriber(id) {
  const before = db.subscribers.length;
  db.subscribers = db.subscribers.filter((s) => s.id !== id);
  if (db.subscribers.length === before) return false;
  save();
  return true;
}

export function broadcast(event, deal) {
  const payload = {
    event,
    eventId: 'evt_' + crypto.randomUUID(),
    occurredAt: new Date().toISOString(),
    deal: event === 'deal.expired' ? { id: deal.id } : deal,
  };
  for (const subscriber of db.subscribers) deliver(subscriber, payload);
}

async function deliver(subscriber, payload, attempt = 0) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const res = await fetch(subscriber.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Event-Id': payload.eventId,
        'X-Timestamp': timestamp,
        'X-Signature': sign(subscriber.secret, timestamp, body),
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status < 500) {
      console.log(`${payload.event} ${payload.deal.id} → ${subscriber.url}: ${res.status}`);
      return;
    }
    throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    if (!db.subscribers.some((s) => s.id === subscriber.id)) return;
    if (attempt < RETRY_DELAYS_MS.length) {
      const delay = RETRY_DELAYS_MS[attempt];
      console.log(`${payload.event} → ${subscriber.url} selhalo (${err.message}), další pokus za ${delay / 1000} s`);
      setTimeout(() => deliver(subscriber, payload, attempt + 1), delay);
    } else {
      console.log(`${payload.event} → ${subscriber.url}: doručení vzdáno po ${attempt + 1} pokusech`);
    }
  }
}
