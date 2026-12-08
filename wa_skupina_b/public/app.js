let ws;
let position = { lat: 50.0755, lon: 14.4378 };
let serverOffline = false;
let partnerOffline = false;

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${protocol}://${location.host}/ws`);

  ws.onopen = () => {
    serverOffline = false;
    updateStatus();
    subscribe();
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'deals') render(msg.deals);
    if (msg.type === 'partner_status') {
      partnerOffline = msg.online === false;
      updateStatus();
    }
    if (msg.type === 'error') alert(`Chyba: ${msg.message}`);
  };

  ws.onclose = () => {
    serverOffline = true;
    updateStatus();
    setTimeout(connect, 3000);
  };
}

function subscribe() {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({
    type: 'subscribe',
    lat: position.lat,
    lon: position.lon,
    brand: document.getElementById('brand').value,
    radiusKm: Number(document.getElementById('radius').value),
    onlySale: document.getElementById('onlySale').checked,
  }));
}

const czk = (n) => n.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kč';

function render(deals) {
  const list = document.getElementById('deals');
  list.innerHTML = '';
  for (const deal of deals) {
    const li = document.createElement('li');
    li.className = 'card deal-card';

    const until = new Date(deal.validUntil).toLocaleDateString('cs-CZ');
    const isSale = deal.isDeal ?? deal.discountPct >= 10;
    const badgeClass = isSale ? 'badge discount' : 'badge regular';
    const badgeText = isSale
      ? `−${Math.round(deal.discountPct)} %`
      : deal.discountPct > 0
        ? `−${Math.round(deal.discountPct)} % · běžná cena`
        : 'běžná cena';

    const confirmationsText = deal.confirmations > 1 ? ` · ${deal.confirmations}× potvrzeno` : '';

    li.innerHTML = `
      <div class="deal-head">
        <strong class="deal-title"></strong>
        <span class="${badgeClass}">${badgeText}</span>
      </div>
      <div class="shop muted"></div>
      <div class="deal-footer">
        <span class="price-hero">${czk(deal.pricePerCan)} <span class="price-unit">/ ks</span></span>
        <span class="deal-meta">${deal.cans}× ${deal.volumeMl} ml (${czk(deal.price)}) · do ${until}${confirmationsText}</span>
      </div>`;
    li.querySelector('.deal-title').textContent = `${deal.brand} ${deal.product}`;
    li.querySelector('.shop').textContent =
      `${deal.shop.name}${deal.shop.city ? ', ' + deal.shop.city : ''} · ${deal.distanceKm.toLocaleString('cs-CZ')} km`;
    list.append(li);
  }

  const onlySale = document.getElementById('onlySale').checked;
  const count = document.getElementById('count');
  count.textContent = deals.length === 1 ? '1 nabídka' : deals.length >= 2 && deals.length <= 4 ? `${deals.length} nabídky` : `${deals.length} nabídek`;

  const empty = document.getElementById('empty');
  empty.textContent = onlySale ? 'Žádné slevy v okolí.' : 'Žádné nahlášené ceny v okolí.';
  empty.hidden = deals.length > 0;
}

function updateStatus() {
  const pill = document.getElementById('statusPill');
  const pillText = pill.querySelector('.status-text');
  const warning = document.getElementById('warning');

  if (serverOffline) {
    pill.className = 'status-pill offline';
    pillText.textContent = 'Odpojeno';
    warning.textContent = 'Spojení se serverem bylo přerušeno, připojuji znovu…';
    warning.hidden = false;
  } else if (partnerOffline) {
    pill.className = 'status-pill offline';
    pillText.textContent = 'Aplikace A nedostupná';
    warning.textContent = 'Zdroj slev (aplikace A) je nedostupný, data nemusí být aktuální.';
    warning.hidden = false;
  } else {
    pill.className = 'status-pill online';
    pillText.textContent = 'Live · online';
    warning.hidden = true;
  }
}

document.getElementById('filter').addEventListener('submit', (event) => event.preventDefault());
document.getElementById('brand').addEventListener('change', subscribe);
document.getElementById('radius').addEventListener('change', subscribe);
document.getElementById('onlySale').addEventListener('change', subscribe);

document.getElementById('locate').addEventListener('click', () => {
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      position = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      document.getElementById('position').textContent = 'Poloha: tvoje aktuální poloha';
      subscribe();
    },
    () => alert('Polohu se nepodařilo zjistit.'),
  );
});

connect();
