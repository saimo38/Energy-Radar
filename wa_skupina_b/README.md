# Energy Radar – aplikace B

Aplikace ukazuje slevy na energy drinky v okolí uživatele. Slevy dostává od **aplikace A**
přes podepsané webhooky. Prohlížeč se připojí přes **WebSocket**, pošle svou polohu, značku
(např. Monster) a okruh. Server mu vrátí slevy v tomto okruhu seřazené od nejbližší
a při každé nové slevě mu pošle aktualizovaný seznam.

Co aplikace dělá s daty od A:
- počítá vzdálenost obchodu od uživatele a řadí nabídky podle blízkosti,
- filtruje podle značky, okruhu a přepínače **Jen ve slevě** (všechny nahlášené ceny vs. jen slevy),
- po startu a po každém obnovení spojení s A si stáhne aktuální nabídky (`GET /deals`), takže není prázdná, dokud nepřijde první webhook,
- ignoruje duplicitní webhooky (podle `eventId`),
- skrývá nabídky po platnosti,
- hlídá dostupnost aplikace A a upozorní uživatele, když neodpovídá.

## Spuštění

Potřeba je Node.js 22 nebo novější.

```bash
npm install
npm start
```

Aplikace běží na http://localhost:3001. Nastavení jde přes proměnné prostředí nebo soubor `.env`:

| Proměnná | Význam |
|---|---|
| `PORT` | port, výchozí 3001 |
| `WEBHOOK_SECRET` | secret od aplikace A pro ověření podpisu |
| `PARTNER_URL` | adresa aplikace A, např. `http://localhost:3000` (kontrola dostupnosti a načtení nabídek) |

### Napojení na aplikaci A

1. Spusťte aplikaci B.
2. Zaregistrujte ji u A (A ověří adresu, B ji potvrdí automaticky):
   ```bash
   curl -X POST http://localhost:3000/subscribers -H "Content-Type: application/json" \
     -d '{"url": "http://localhost:3001/webhooks/deals"}'
   ```
3. Vrácený `secret` dejte do `WEBHOOK_SECRET` a B restartujte.

### Vyzkoušení bez aplikace A

```bash
WEBHOOK_SECRET=dev-secret PARTNER_URL=http://localhost:3000 npm start
WEBHOOK_SECRET=dev-secret npm run mock-a      # ve druhém terminálu
```

`mock-a.js` každých 5 s pošle podepsaný webhook (nová sleva, konec slevy, nebo stejnou
událost znovu, aby šla vidět deduplikace). Když ho vypnete, stránka do 30 s ukáže,
že aplikace A je nedostupná.

## Soubory

| Soubor | Obsah |
|---|---|
| `server.js` | Express server, webhook endpoint, WebSocket, kontrola dostupnosti A |
| `webhook.js` | ověření podpisu a validace webhooku |
| `deals.js` | uložení slev, deduplikace, výpočet vzdálenosti, filtr a řazení |
| `public/` | stránka pro prohlížeč |
| `mock-a.js` | simulátor aplikace A |

## Dokumentace rozhraní

Popis webhooků (payload, podpis, odpovědi), chování při nedostupnosti partnera
a WebSocket zprávy: [docs/kontrakt.md](docs/kontrakt.md)
