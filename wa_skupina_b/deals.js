const deals = new Map();
const processedEvents = new Set();

export function isDuplicate(eventId) {
  if (processedEvents.has(eventId)) return true;
  processedEvents.add(eventId);
  return false;
}

export function saveDeal(deal) {
  deals.set(deal.id, { ...deal, isDeal: deal.isDeal ?? deal.discountPct >= 10 });
}

export function removeDeal(id) {
  deals.delete(id);
}

export function replaceDeals(list) {
  deals.clear();
  for (const deal of list) saveDeal(deal);
}

export function distanceKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function findDeals({ lat, lon, brand, radiusKm, onlySale = true }) {
  const now = Date.now();
  return [...deals.values()]
    .filter((deal) => new Date(deal.validUntil).getTime() > now)
    .filter((deal) => !onlySale || deal.isDeal)
    .filter((deal) => !brand || deal.brand.toLowerCase() === brand.toLowerCase())
    .map((deal) => ({ ...deal, distanceKm: Math.round(distanceKm({ lat, lon }, deal.shop) * 10) / 10 }))
    .filter((deal) => deal.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
