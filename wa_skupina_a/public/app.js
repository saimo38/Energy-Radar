let presets = { products: [], shops: [], subscribersCount: 0 };
let editingDealId = null;

const czk = (n) => n.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kč';

function defaultValidUntil() {
  return new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
}

function toggleCustomProduct(show) {
  const box = document.getElementById('customProductBox');
  box.hidden = !show;
  document.getElementById('brand').required = show;
  document.getElementById('product').required = show;
}

function toggleCustomShop(show) {
  const box = document.getElementById('customShopBox');
  box.hidden = !show;
  document.getElementById('shopName').required = show;
  document.getElementById('lat').required = show;
  document.getElementById('lon').required = show;
}

function renderDropdowns(selectedProductKey = null, selectedShopName = null) {
  const productSelect = document.getElementById('productPreset');
  productSelect.innerHTML = '';
  presets.products.forEach((p, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = `${p.brand} ${p.product}`;
    productSelect.append(opt);
  });
  const customProduct = document.createElement('option');
  customProduct.value = '__custom__';
  customProduct.textContent = '+ Jiný produkt…';
  productSelect.append(customProduct);

  if (selectedProductKey) {
    const matchIdx = presets.products.findIndex(
      (p) => `${p.brand.toLowerCase()}::${p.product.toLowerCase()}` === selectedProductKey,
    );
    if (matchIdx >= 0) {
      productSelect.value = String(matchIdx);
      toggleCustomProduct(false);
    } else {
      productSelect.value = '__custom__';
      toggleCustomProduct(true);
    }
  } else if (presets.products.length > 0) {
    productSelect.value = '0';
    toggleCustomProduct(false);
  } else {
    productSelect.value = '__custom__';
    toggleCustomProduct(true);
  }

  const shopSelect = document.getElementById('shopPreset');
  shopSelect.innerHTML = '';
  presets.shops.forEach((s, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = `${s.name}${s.city ? ` (${s.city})` : ''}`;
    shopSelect.append(opt);
  });
  const customShop = document.createElement('option');
  customShop.value = '__new__';
  customShop.textContent = '+ Nová adresa…';
  shopSelect.append(customShop);

  if (selectedShopName) {
    const matchIdx = presets.shops.findIndex((s) => s.name.toLowerCase() === selectedShopName.toLowerCase());
    if (matchIdx >= 0) {
      shopSelect.value = String(matchIdx);
      toggleCustomShop(false);
    } else {
      shopSelect.value = '__new__';
      toggleCustomShop(true);
    }
  } else if (presets.shops.length > 0) {
    shopSelect.value = '0';
    toggleCustomShop(false);
  } else {
    shopSelect.value = '__new__';
    toggleCustomShop(true);
  }
}

async function loadPresets(selectedProductKey = null, selectedShopName = null) {
  const res = await fetch('/presets');
  presets = await res.json();

  const statusText = document.querySelector('#subscribersInfo .status-text');
  if (statusText) {
    const n = presets.subscribersCount;
    statusText.textContent = n === 1 ? '1 odběratel webhooků' : `${n} odběratelů webhooků`;
  }

  renderDropdowns(selectedProductKey, selectedShopName);
}

async function loadDeals() {
  const res = await fetch('/deals');
  const { deals } = await res.json();

  const list = document.getElementById('dealsList');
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

    li.innerHTML = `
      <div class="deal-head">
        <strong class="deal-title"></strong>
        <span class="${badgeClass}">${badgeText}</span>
      </div>
      <div class="shop muted"></div>
      <div class="deal-footer">
        <span class="muted">
          <strong>${czk(deal.pricePerCan)} / ks</strong>
          · ${deal.cans}× ${deal.volumeMl} ml (${czk(deal.price)}) · do ${until} · ${deal.confirmations}× potvrzeno
        </span>
        <div class="deal-actions">
          <button type="button" class="btn-secondary btn-sm edit-btn">Upravit</button>
          <button type="button" class="btn-danger btn-sm delete-btn">Smazat</button>
        </div>
      </div>`;

    li.querySelector('.deal-title').textContent = `${deal.brand} ${deal.product}`;
    li.querySelector('.shop').textContent =
      `${deal.shop.name}${deal.shop.city ? ', ' + deal.shop.city : ''} · ${deal.shop.lat}, ${deal.shop.lon}`;
    li.querySelector('.edit-btn').addEventListener('click', () => startEdit(deal));
    li.querySelector('.delete-btn').addEventListener('click', () => removeDeal(deal));
    list.append(li);
  }

  const count = document.getElementById('dealsCount');
  count.textContent =
    deals.length === 1 ? '1 nabídka' : deals.length >= 2 && deals.length <= 4 ? `${deals.length} nabídky` : `${deals.length} nabídek`;
  document.getElementById('dealsEmpty').hidden = deals.length > 0;
}

function startEdit(deal) {
  editingDealId = deal.id;
  document.getElementById('formTitle').textContent = `Upravit nabídku (${deal.brand} ${deal.product})`;
  document.getElementById('submitBtn').textContent = 'Uložit změny';
  document.getElementById('cancelEdit').hidden = false;

  const productKey = `${deal.brand.toLowerCase()}::${deal.product.toLowerCase()}`;
  renderDropdowns(productKey, deal.shop.name);
  document.getElementById('brand').value = deal.brand;
  document.getElementById('product').value = deal.product;
  document.getElementById('shopName').value = deal.shop.name;
  document.getElementById('shopCity').value = deal.shop.city || '';
  document.getElementById('lat').value = deal.shop.lat;
  document.getElementById('lon').value = deal.shop.lon;

  document.getElementById('price').value = deal.price;
  document.getElementById('validUntil').value = deal.validUntil.slice(0, 10);
  document.getElementById('cans').value = deal.cans;
  document.getElementById('volumeMl').value = deal.volumeMl;
  document.getElementById('packDetails').open = deal.cans !== 1 || deal.volumeMl !== 500;

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetFormMode() {
  editingDealId = null;
  document.getElementById('formTitle').textContent = 'Nové hlášení ceny';
  document.getElementById('submitBtn').textContent = 'Odeslat hlášení';
  document.getElementById('cancelEdit').hidden = true;
  document.getElementById('price').value = '';
  document.getElementById('cans').value = '1';
  document.getElementById('volumeMl').value = '500';
  document.getElementById('validUntil').value = defaultValidUntil();
  document.getElementById('packDetails').open = false;
  renderDropdowns();
}

async function removeDeal(deal) {
  const res = await fetch(`/deals/${encodeURIComponent(deal.id)}`, { method: 'DELETE' });
  if (!res.ok) {
    return showResult('error', 'Nepodařilo se smazat nabídku.');
  }
  if (editingDealId === deal.id) resetFormMode();
  showResult('regular', `Nabídka smazána (${deal.brand} ${deal.product} – ${deal.shop.name})`, 'Odběratelům byla odeslána událost deal.expired.');
  await loadDeals();
}

function showResult(kind, title, detailsText, items = []) {
  const box = document.getElementById('result');
  box.className = `result ${kind}`;
  box.innerHTML = '';

  const strong = document.createElement('strong');
  strong.textContent = title;
  box.append(strong);

  if (detailsText) {
    const p = document.createElement('div');
    p.textContent = detailsText;
    box.append(p);
  }

  if (items.length > 0) {
    const ul = document.createElement('ul');
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = item;
      ul.append(li);
    }
    box.append(ul);
  }
  box.hidden = false;
}

document.getElementById('productPreset').addEventListener('change', (e) => {
  toggleCustomProduct(e.target.value === '__custom__');
});

document.getElementById('shopPreset').addEventListener('change', (e) => {
  toggleCustomShop(e.target.value === '__new__');
});

document.getElementById('cancelEdit').addEventListener('click', resetFormMode);

document.getElementById('locate').addEventListener('click', () => {
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      document.getElementById('lat').value = pos.coords.latitude.toFixed(6);
      document.getElementById('lon').value = pos.coords.longitude.toFixed(6);
    },
    () => alert('Polohu se nepodařilo zjistit.'),
  );
});

document.getElementById('reportForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const productVal = document.getElementById('productPreset').value;
  let brand;
  let product;
  if (productVal === '__custom__') {
    brand = document.getElementById('brand').value.trim();
    product = document.getElementById('product').value.trim();
  } else {
    const picked = presets.products[Number(productVal)];
    brand = picked.brand;
    product = picked.product;
  }

  const shopVal = document.getElementById('shopPreset').value;
  let shop;
  if (shopVal === '__new__') {
    shop = {
      name: document.getElementById('shopName').value.trim(),
      city: document.getElementById('shopCity').value.trim(),
      lat: Number(document.getElementById('lat').value),
      lon: Number(document.getElementById('lon').value),
    };
  } else {
    const pickedShop = presets.shops[Number(shopVal)];
    shop = { name: pickedShop.name };
  }

  const payload = {
    brand,
    product,
    shop,
    price: Number(document.getElementById('price').value),
    cans: Number(document.getElementById('cans').value),
    volumeMl: Number(document.getElementById('volumeMl').value),
    validUntil: `${document.getElementById('validUntil').value}T23:59:00Z`,
  };

  try {
    const isEdit = Boolean(editingDealId);
    const url = isEdit ? `/deals/${encodeURIComponent(editingDealId)}` : '/reports';
    const method = isEdit ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data?.error?.message || 'Odeslání se nezdařilo.';
      const details = Array.isArray(data?.error?.details) ? data.error.details : [];
      return showResult('error', msg, null, details);
    }

    const { deal } = data;
    const kind = deal.isDeal ? 'sale' : 'regular';
    const title = isEdit
      ? `Nabídka upravena (${deal.isDeal ? `−${deal.discountPct} %` : 'běžná cena'})`
      : deal.isDeal
        ? data.isNew
          ? `Nová sleva nahlášena (−${deal.discountPct} %)`
          : `Sleva potvrzena / aktualizována (−${deal.discountPct} %, potvrzení: ${deal.confirmations}×)`
        : data.isNew
          ? 'Běžná cena uložena'
          : `Běžná cena potvrzena / aktualizována (potvrzení: ${deal.confirmations}×)`;

    const summary = `${deal.brand} ${deal.product} v ${deal.shop.name} · ${czk(deal.pricePerCan)}/ks` +
      (data.reason ? ` (${data.reason})` : '') +
      ` · Webhook odeslán (${presets.subscribersCount} odběratelů).`;

    showResult(kind, title, summary);

    const productKey = `${deal.brand.toLowerCase()}::${deal.product.toLowerCase()}`;
    if (isEdit) resetFormMode();
    await loadPresets(isEdit ? null : productKey, isEdit ? null : deal.shop.name);
    await loadDeals();
  } catch {
    showResult('error', 'Nepodařilo se spojit se serverem.');
  }
});

document.getElementById('validUntil').value = defaultValidUntil();
Promise.all([loadPresets(), loadDeals()]);
