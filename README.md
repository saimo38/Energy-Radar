# Energy Radar

Dvě propojené aplikace na sledování cen a slev energy drinků v obchodech.

| Aplikace | Typ | Co dělá |
|---|---|---|
| [wa_skupina_a](wa_skupina_a/README.md) | Webhook | Přijímá hlášení cen, pozná slevu podle průměrné ceny v různých obchodech a rozesílá podepsané webhooky odběratelům. |
| [wa_skupina_b](wa_skupina_b/README.md) | WebSocket | Přijímá webhooky od A a v prohlížeči živě ukazuje slevy v okolí seřazené podle vzdálenosti. |

Kontrakt rozhraní mezi aplikacemi (payloady, podpis, chybové odpovědi, chování při nedostupnosti partnera)
je v obou projektech stejný: [wa_skupina_a/docs/kontrakt.md](wa_skupina_a/docs/kontrakt.md).

## Spuštění obou aplikací

Potřeba je Node.js 22 nebo novější.

1. Aplikace A (http://localhost:3000):
   ```bash
   cd wa_skupina_a
   npm install
   npm start
   ```
2. Aplikace B (http://localhost:3001), v druhém terminálu:
   ```bash
   cd wa_skupina_b
   npm install
   cp .env.example .env
   npm start
   ```
3. Registrace B jako odběratele u A:
   ```bash
   curl -X POST http://localhost:3000/subscribers -H "Content-Type: application/json" \
     -d '{"url": "http://localhost:3001/webhooks/deals"}'
   ```
   Vrácený `secret` patří do `WEBHOOK_SECRET` v souboru `wa_skupina_b/.env`. Potom B restartujte.

Aktuální nabídky si B stáhne z A hned po startu. Nové ceny nahlášené v A se v B objeví okamžitě přes webhook.
