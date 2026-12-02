# Unique Perspective Developer (UPD) — live spike

Sibling product surface for **Mr. Pan / Bradbury Consulting**. Not part of `sios/` ops core.

Turns an issue into a **typed ontology**, runs **parallel Socratic frames**, drafts a **cited perspective**, and requires a named human **ReviewGate** before causal claims leave the room.

**Trust:** hypothetical / synthetic demo ≠ verified intelligence.

## Quick start

```bash
cd upd-app
npm install
npm run build   # App Router API handlers for hosts that run Next
npm start       # Express + shared dispatchApi (binds PORT / 0.0.0.0)
npm run smoke   # asserts /api returns JSON (not HTML) and Jensen loads
```

Open **http://127.0.0.1:8787**

`npm start` is Express. `npm run start:next` runs Next directly. Both share `server/dispatch.js` so `/api/*` cannot fall through to the SPA.

Dev with reload:

```bash
npm run dev
```

## Environment / secrets

| Name | Required | Purpose |
|------|----------|---------|
| `OPENAI_API_KEY` | No | When set, `/api/issue/:id/intelligence/*` calls OpenAI. When unset, a clearly labeled **SAMPLE / offline** deterministic mock is used. |
| `OPENAI_MODEL` | No | Defaults to `gpt-4o-mini`. |
| `UPD_LLM_HOURLY_CAP` | No | Cap on live LLM calls per process hour (default `40`). |
| `PORT` | No | Defaults to `8787`. |

For Cursor `publish-app` / `bind-app-secrets`, declare: **`OPENAI_API_KEY`**.

Never put API keys in the client or in source.

## What beats the Codex offline HTML

| | Codex sample | This spike |
|--|--------------|------------|
| Hosting | Single offline HTML file | Live web app (Express + static UI) |
| Intelligence | “Prepare ChatGPT prompt” copy only | Server-side LLM route + SAMPLE mock |
| Ontology | Free-text evidence / perspectives | Typed entities, events, relations + grades |
| Socratic | Linear questions tab | Parallel frames (Actors → Audience) |
| Causation | Manual discipline | Validators + ReviewGate block `co_occurs` → `caused` |
| Demo | Embedded Jensen/Nvidia case + fictional delays | HTML import **plus** delivery-delays **plus** Nvidia teaching fixture |

Primary seed is the **embedded case** from `unique-perspective.html` (Jensen Huang / Nvidia / China). Stages 01–03 map into reading tabs + server intelligence. Fictional delivery-delays and Nvidia teaching fixtures remain secondary.

## API sketch

- `GET /api/health` · `GET /api/meta` · `GET /api/workspace`
- `GET/POST /api/issue` · `POST /api/fixture/reset` · `POST /api/fixture/codex` · `POST /api/fixture/delivery-delays` · `POST /api/fixture/nvidia` · `POST /api/fixture/both`
- `POST /api/issue/:id/intelligence/views|expand|compose`
- `POST /api/issue/:id/review/package` · `.../review/:pkgId/decide`

## Layout

```
upd-app/
  package.json
  README.md
  server/     # Express API, ontology validators, LLM, ReviewGate
  public/     # Brand-first UI
  data/       # Local workspace JSON (gitignored contents ok)
```
