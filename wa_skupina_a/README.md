# Energy Radar – aplikace A

Aplikace přijímá hlášení cen energy drinků v obchodech a pozná, jestli je cena sleva:
cenu za litr porovná s průměrnou cenou stejného produktu v různých obchodech.
Pokud je aspoň o 10 % nižší, označí ji jako slevu (`isDeal: true`), jinak jako běžnou cenu (`isDeal: false`), a rozešle všem odběratelům podepsaný **webhook** (`deal.verified`).
Jedním z odběratelů je **aplikace B**, která ceny a slevy ukazuje uživatelům v okolí.

Co aplikace dělá s daty:
- přepočítá cenu na litr, takže jde porovnat jedna plechovka s vícebalením,
- spočítá obvyklou cenu jako průměr přes obchody: z posledních 30 běžných hlášení produktu vezme průměrnou cenu
  v každém obchodě a z nich udělá průměr (každý obchod má stejnou váhu, ať z něj přišlo hlášení kolik chce),
- spočítá rozdíl v % (`discountPct`) a příznak `isDeal`; slevu jde poznat, až když cenu známe aspoň ze 2 obchodů,
- do historie běžných cen zapisuje jen neslevové ceny, takže akce obvyklou cenu nesnižují,
- každý produkt má v jednom obchodě jen jednu aktivní nabídku:
  - stejná cena znovu → jen se zvýší počet potvrzení (deduplikace),
  - jiná cena → nabídka se přepíše novou cenou a `isDeal` (stejné `id`, odběratelé dostanou `deal.verified`),
- nabídky po platnosti (`validUntil`) smaže a pošle `deal.expired`.

## Uložená data

Všechna data jsou v souboru `data.json`: historie cen (`reports`), aktivní nabídky (`deals`), uložené adresy obchodů se souřadnicemi (`shops`) a odběratelé (`subscribers`).
Soubor je v projektu už předvyplněný historií cen za 30 dní (6 produktů v 6 obchodech), aby měl průměr
od začátku s čím počítat. Každý záznam historie má značku, příchuť, obchod a cenu za litr. Při každé změně (nové hlášení, nový nebo odhlášený odběratel,
vypršená sleva) se soubor přepíše, takže po restartu aplikace nic nezmizí.

Pro návrat k původním datům stačí vrátit `data.json` z repozitáře.

## Spuštění

Potřeba je Node.js 22 nebo novější.

```bash
npm install
npm start
```

Aplikace běží na http://localhost:3000 (port jde změnit proměnnou `PORT`). Na adrese `http://localhost:3000/` je také webové rozhraní pro snadné hlášení cen (výběr z uložených adres nebo přidání nové adresy) a správu aktivních nabídek (přehled, úprava, smazání).

## Endpointy

| Metoda a cesta | Popis |
|---|---|
| `GET /` | webový formulář a správa nabídek |
| `GET /presets` | známé produkty a uložené obchody pro předvyplnění formuláře |
| `GET /deals` | seznam aktivních nabídek (aplikace B si ho stahuje po startu, viz kontrakt) |
| `PATCH /deals/:id` | úprava existující nabídky (rozešle `deal.verified`) |
| `DELETE /deals/:id` | smazání nabídky (rozešle `deal.expired`) |
| `GET /shops` | seznam uložených obchodů se souřadnicemi |
| `POST /reports` | hlášení ceny (`shop.lat`/`lon` se doplní z `shops`, pokud je obchod uložený) |
| `POST /subscribers` | registrace odběratele webhooků |
| `DELETE /subscribers/:id` | odhlášení odběratele |
| `GET /health` | kontrola, že aplikace běží |

Chyby mají formát `{ "error": { "code", "message", "details" } }`:
400 neplatný JSON, 404 neexistující odběratel nebo endpoint, 422 nevalidní data.

### Registrace odběratele

Odběratel musí běžet, protože A nejdřív ověří jeho adresu (pošle `challenge`, který musí vrátit).

```bash
curl -X POST http://localhost:3000/subscribers -H "Content-Type: application/json" \
  -d '{"url": "http://localhost:3001/webhooks/deals"}'
```

Odpověď obsahuje `id` a `secret`, kterým odběratel ověřuje podpis webhooků.

### Hlášení ceny

```bash
curl -X POST http://localhost:3000/reports -H "Content-Type: application/json" -d '{
  "brand": "Monster", "product": "Ultra White",
  "shop": { "name": "Albert Národní", "city": "Praha", "lat": 50.0817, "lon": 14.4183 },
  "price": 29.9, "cans": 1, "volumeMl": 500,
  "validUntil": "2026-12-31T23:59:00Z"
}'
```

Obvyklá cena Monsteru v předvyplněných datech je kolem 39 Kč za plechovku, takže 29,90 Kč je sleva
a odběratelé dostanou `deal.verified`. Odpověď ukáže, jestli šlo o slevu:

```json
{ "isDeal": true, "isNew": true, "deal": { "id": "d_20b2ec00", "discountPct": 23, "...": "..." } }
```

Když stejné hlášení pošlete znovu, nevznikne nová sleva, jen se zvýší `confirmations`.
Když pošlete stejný produkt ze stejného obchodu s jinou cenou, sleva se přepíše.

Produkty v předvyplněných datech: Monster (Ultra White, Mango Loco, Original), Red Bull Original,
Rockstar Original, Big Shock Original. U jiných produktů je potřeba nejdřív běžná cena
aspoň ze 2 různých obchodů, než jde slevu poznat.

## Webhooky

Každý webhook je podepsaný HMAC-SHA256 (hlavičky `X-Event-Id`, `X-Timestamp`, `X-Signature`).
Když odběratel neodpoví do 3 s nebo vrátí 5xx, A to zkusí znovu po 10 s, 1 min a 5 min.

Payloady, podpis, odpovědi a chování při nedostupnosti partnera:
[docs/kontrakt.md](docs/kontrakt.md)

## Soubory

| Soubor | Obsah |
|---|---|
| `server.js` | Express server a endpointy |
| `deals.js` | validace hlášení, průměr cen přes obchody, detekce slevy, deduplikace a přepis nabídek |
| `storage.js` | načtení a ukládání `data.json` |
| `data.json` | uložená data (předvyplněná historie cen) |
| `webhooks.js` | odběratelé, ověření adresy, podpis, odesílání a opakování |
| `public/` | webový formulář pro hlášení cen |
