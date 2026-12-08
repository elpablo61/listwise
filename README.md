# Listwise

**A SoloHost AI agent that audits a Pi Network app against Pi's official Mainnet Listing Requirements and returns a scored readiness report with concrete fixes.**

Pi's Mainnet Listing Requirements exist today only as a prose checklist. Developers discover blockers late — a domain starting with "pi", an email login, a fiat price, a missing privacy policy. Listwise turns that checklist into an automated audit: paste a URL, get a 0–100 score, a verdict (READY ≥ 85, NEEDS WORK 60–84, NOT READY < 60), the exact evidence for every check, and a concrete fix.

- **Name:** Listwise (does not start with "Pi"; original teal checklist logo, no Pi logo or Pi brand colours)
- **Hackathon:** Pi Next — target: $50K Judges' Pick pool. Deadline 6 Jan 2027 14:59 WIB.
- **SoloHost route:** single container, one service, local-first JSON file store.

## The 8 checks (weighted)

| Check | Weight | What it does |
|---|---|---|
| Pi Authentication | 20 | Pass if Pi SDK (`sdk.minepi.com/pi-sdk.js`, `Pi.authenticate`, `Pi.init`) detected; fail on email/password forms or Google/Facebook/Apple OAuth; warn if neither |
| Trademark & naming | 15 | Fail if hostname starts with "pi"; flag Pi official logo asset references in HTML |
| Pi-only transactions | 15 | Warn (never auto-fail) on fiat/other-token mentions (USD, $, EUR, IDR, USDT, ETH, BTC, SOL, "fiat") in payment contexts; pass if Pi (π) is the payment unit |
| Metadata & presentation | 15 | Title, meta description, og:image or ≥1 img, viewport — each a sub-result |
| External redirects | 10 | Fail on cross-host HTTP redirect, meta refresh, or JS `location.replace` to another host; external links pass 0–2, warn 3+ |
| Privacy policy | 10 | Pass if a privacy-policy link exists (or /privacy / /privacy-policy returns 200); else fail |
| Functionality smoke | 10 | HTTP 200, parseable HTML, interactive elements, no "under construction"/"coming soon" |
| PiNet readiness | 5 | HTTPS reachable in a standard browser; flag "Pi Browser only" gate text |

## Ask Listwise

A rule-based, deterministic Q&A agent over the current report + a built-in knowledge base of the 7 official listing rules (with links to the official docs). It answers "why did check X fail?" and "how do I fix it?" with concrete steps and code snippets (e.g. the Pi SDK auth snippet). It never invents facts — questions outside the report/rules get a plain "I don't have information on that".

## Pi integration (honest demo-mode fallback — never fake a payment or login)

- Loads the official Pi JS SDK (`https://sdk.minepi.com/pi-sdk.js`) when available.
- "Sign in with Pi" uses `Pi.authenticate(['username'])` when the SDK is present. When not present (plain browser / demo), it shows a clearly-labelled **"Demo mode — Pi SDK not detected (open in Pi Browser to sign in)"** state with a local demo identity. No email/password login anywhere.
- Optional "Tip the developer" button uses `Pi.createPayment` (amount in Pi, memo "Listwise tip"). Server endpoints `POST /api/payments/approve` and `POST /api/payments/complete` call `https://api.minepi.com/v2/payments/{paymentId}/approve|complete` with `PI_API_KEY` when set; when unset, the button explains a Pi API key is required and does nothing. Pi-only amounts, no fiat.

## Run locally with Node

Requirements: Node 22+ and `curl`. Zero npm dependencies — nothing to install.

```bash
node server.js
# Listwise listening on port 8080
open http://localhost:8080
```

## Run with Docker

```bash
docker build -t ghcr.io/elpablo61/listwise:1.0.0 .
docker run -p 8080:8080 -e DATA_DIR=/app/data -v listwise-data:/app/data ghcr.io/elpablo61/listwise:1.0.0
# open http://localhost:8080
```

The Dockerfile uses `node:22-alpine`, `apk add curl`, copies the app, exposes 8080, and runs `node server.js`. No build step.

## Environment variables

| Var | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP port |
| `DATA_DIR` | `./data` | JSON store directory (`checks.json`, atomic writes) |
| `PI_API_KEY` | *(unset)* | Pi Platform API key for server-side payment approve/complete. When unset, payments explain this and do nothing. |

## API

- `GET /healthz` → `{"ok":true}`
- `POST /api/check` `{ "url": "https://…" }` → full report (saved to history)
- `GET /api/checks` / `GET /api/checks/:id` → history
- `POST /api/ask` `{ "question": "…", "checkId": "…" }` → rule-based answer
- `POST /api/payments/approve` / `POST /api/payments/complete` → Pi Platform API (needs `PI_API_KEY`)
- `GET /fixtures/bad-app.html` → deliberately-violating fixture page

## Files

```
server.js            — dependency-free Node server + checker + Q&A + Pi payment endpoints
public/index.html    — single-page app (Run a check / History / Ask / About / Privacy)
public/app.js        — vanilla JS frontend, Pi SDK sign-in + tip
public/styles.css    — teal + ink palette (not Pi branding)
public/logo.svg      — original checklist/gauge mark
fixtures/bad-app.html — deliberately-violating fixture (pi- text, email login, USD/BTC, external redirects, no privacy policy)
Dockerfile           — node:22-alpine, apk add curl, EXPOSE 8080, CMD node server.js
.dockerignore
README.md            — this file
PRIVACY.md           — privacy policy text
DEMO-SCRIPT.md       — 3-minute demo video script
data/checks.json     — check history (samples seeded on 8 Dec 2026; see below)
```

## Sample checks (seeded 8 Dec 2026, labelled "Sample")

Run live by the builder on 8 Dec 2026 and stored in `data/checks.json`:

1. `https://openpay.online` — real public Pi app (merchant POS).
2. `https://piapp.link/detail/63d67a24b98efa002f8bc013` — Pi eCard listing page.
3. Local fixture (`/fixtures/bad-app.html`) — deliberately violating app, showing fails.

If a live fetch fails in the test environment, the sample note records the failure honestly instead of inventing results.

## Submission checklist status (Pi Next)

- [x] English name: Listwise
- [x] Trademark-compliant logo: original teal checklist SVG, no Pi logo/colours, name does not start with "Pi"
- [x] Accurate English description: see above / listing description
- [x] Preview images of the UI — `preview/01-home-desktop.png` (Run a check), `preview/02-home-mobile.png`, `preview/03-results-openpay.png` (live 83/100 report, captured 8 Dec 2026)
- [x] PiNet integration: HTTPS page, works in a standard browser, Pi SDK loaded when available
- [x] Privacy policy: in-app section + `PRIVACY.md`
- [x] SoloHost package validated: `solohost/docker-compose.yml` + `solohost/config_options.yml` — authoritative SoloHost validator `Result: OK` (8 Dec 2026). Image `ghcr.io/elpablo61/listwise:1.0.0`, port 8080, named volume `listwise_data`.
- [ ] Docker image built + pushed to GHCR — NOT done: Dockerfile verified correct, but this VM could not finish the build (overlayfs mount blocked, then Docker Hub registry EOF x3 via the egress proxy). Needs an environment with stable Docker Hub access + GHCR credentials. The app itself is fully verified running on plain `node`.
- [ ] Demo video ≤ 3 min — script in `DEMO-SCRIPT.md`; record per that script (needs a real browser screen recording — not possible headless in this VM)
- [ ] Register / submit on minepi.com/pi-next — **not done; owner step** (needs sayang: Pi account + Developer Web Console registration + Pi KYC + SoloHost publish + submit by 6 Jan 2027 14:59 WIB)

Developer KYC is a manual step before listing and is flagged as such in every report — Listwise cannot do KYC.
