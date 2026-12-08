# Kontrakt rozhraní: aplikace A ↔ aplikace B

- **Aplikace A** (webhook): přijímá hlášení cen, pozná slevu a posílá webhooky odběratelům.
- **Aplikace B** (WebSocket): přijímá webhooky od A a ukazuje slevy v okolí v prohlížeči.

Stejný kontrakt je v dokumentaci obou projektů.

## 1. Registrace B u A

B se zaregistruje jako odběratel:

```bash
curl -X POST http://<A>/subscribers \
  -H "Content-Type: application/json" \
  -d '{"url": "http://<B>/webhooks/deals"}'
```

A nejdřív ověří, že adresa existuje. Pošle na ni nepodepsaný požadavek
`{ "event": "verification", "challenge": "<náhodný text>" }` a B musí odpovědět `200`
se stejným textem: `{ "challenge": "<náhodný text>" }`.

Když ověření projde, A vrátí `201` a v odpovědi `secret`. Ten si B uloží do `WEBHOOK_SECRET`.

## 2. Webhook

`POST http://<B>/webhooks/deals`, `Content-Type: application/json`

### Hlavičky

| Hlavička | Obsah |
|---|---|
| `X-Event-Id` | unikátní id události (stejné jako `eventId`) |
| `X-Timestamp` | čas odeslání, unix timestamp v sekundách |
| `X-Signature` | `sha256=` + hex HMAC-SHA256 z textu `"<X-Timestamp>.<tělo požadavku>"`, klíč = secret |

B odmítne zprávu starší než 5 minut.

### Událost `deal.verified` (nová nebo změněná cena / sleva)

Každý produkt má v jednom obchodě nejvýš jednu aktivní nabídku. Když přijde nová cena (ať už jde o slevu `isDeal: true`, nebo běžnou cenu `isDeal: false`), A pošle `deal.verified` se **stejným `id`** a novými hodnotami a B nabídku přepíše.

```json
{
  "event": "deal.verified",
  "eventId": "evt_5b0e1c",
  "occurredAt": "2026-12-08T16:00:00Z",
  "deal": {
    "id": "d_8f3a",
    "brand": "Monster",
    "product": "Ultra White",
    "shop": { "name": "Albert Národní", "city": "Praha", "lat": 50.0817, "lon": 14.4183 },
    "price": 119.0,
    "cans": 4,
    "volumeMl": 500,
    "pricePerCan": 29.75,
    "discountPct": 23,
    "isDeal": true,
    "confirmations": 3,
    "validUntil": "2026-12-14T23:59:00Z"
  }
}
```

| Pole | Typ | Popis |
|---|---|---|
| `id` | text | id nabídky |
| `brand`, `product` | text | značka a příchuť |
| `shop.name`, `shop.city` | text | obchod |
| `shop.lat`, `shop.lon` | číslo | poloha obchodu |
| `price` | číslo | cena celého balení v Kč |
| `cans`, `volumeMl` | číslo | počet plechovek a objem jedné |
| `pricePerCan` | číslo | cena za plechovku v Kč |
| `discountPct` | číslo | rozdíl v % oproti obvyklé ceně (obvyklá cena = průměr cen produktu v různých obchodech; záporné číslo = dražší než průměr) |
| `isDeal` | boolean | `true`, pokud jde o slevu alespoň 10 % pod průměrem obchodů; `false` pro běžnou cenu |
| `confirmations` | číslo | kolikrát byla cena nahlášena |
| `validUntil` | datum ISO 8601 | do kdy nabídka platí |

### Událost `deal.expired` (nabídka skončila)

Posílá se, když nabídka přestane platit (`validUntil`).

```json
{ "event": "deal.expired", "eventId": "evt_77aa02", "occurredAt": "2026-12-14T23:59:05Z", "deal": { "id": "d_8f3a" } }
```

### Odpovědi B

| Kód | Tělo | Význam | A opakuje? |
|---|---|---|---|
| 200 | `{"status":"ok"}` | zpracováno | ne |
| 200 | `{"status":"duplicate"}` | událost s tímto `eventId` už B má | ne |
| 400 | `INVALID_JSON` | tělo není JSON | ne |
| 401 | `INVALID_SIGNATURE` | špatný nebo chybějící podpis | ne |
| 422 | `VALIDATION_ERROR` + seznam chyb | data neodpovídají kontraktu | ne |
| timeout / 5xx | – | B je nedostupná | ano |

Formát chyby: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": ["chybí deal.brand"] } }`

## 3. Když druhá strana nebude dostupná

**B je nedostupná:** A zkusí doručení znovu po 10 s, 1 min a 5 min. Pak to vzdá a zapíše chybu.

**A je nedostupná:** B se každých 30 s ptá `GET http://<A>/health`. Když A neodpoví do 3 s
nebo vrátí chybu, B pošle prohlížečům `partner_status` s `online: false` a stránka ukáže,
že data nemusí být aktuální. Slevy po `validUntil` B skryje sama.

### Načtení aktuálních nabídek

B si nabídky drží jen v paměti. Aby po svém startu nebo po výpadku A nezůstala prázdná nebo
se starými daty, stáhne si celý seznam vždy, když zjistí, že A je (znovu) dostupná:

`GET http://<A>/deals` → `200`

```json
{ "deals": [ { "id": "d_8f3a", "brand": "Monster", "...": "stejná pole jako deal v deal.verified" } ] }
```

B svůj seznam nahradí tím, co A vrátila (nabídky, které neodpovídají kontraktu, přeskočí),
a pošle prohlížečům nový seznam. Když se načtení nepovede, B dál funguje jen z webhooků.

## 4. WebSocket aplikace B (prohlížeč ↔ B)

Adresa: `ws://<B>/ws`

**Prohlížeč → server**: nastavení filtru (posílá se po připojení a při každé změně):

```json
{ "type": "subscribe", "lat": 50.0755, "lon": 14.4378, "brand": "Monster", "radiusKm": 5, "onlySale": true }
```

`brand` může být prázdný text = všechny značky. `radiusKm` je > 0 až 100. `onlySale` (volitelný boolean, výchozí `true`) určuje, zda vrátit jen slevy (`isDeal: true`), nebo všechny nahlášené ceny obchodů.

**Server → prohlížeč**:

| Zpráva | Kdy |
|---|---|
| `{ "type": "deals", "deals": [ ... ] }` | po `subscribe` a po každém webhooku; slevy v okruhu, od nejbližší, každá má navíc `distanceKm` |
| `{ "type": "partner_status", "online": true }` | po připojení a při změně dostupnosti A |
| `{ "type": "error", "message": "..." }` | neplatná zpráva od prohlížeče |

Když spojení spadne, prohlížeč se za 3 s připojí znovu a pošle `subscribe`.
