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
public/logo.svg      — original checklist mark (teal + white only; no Pi orange/gold, no Pi logo)
fixtures/bad-app.html — deliberately-violating fixture (pi- text, email login, USD/BTC, external redirects, no privacy policy)
Dockerfile           — node:22-alpine, apk add curl, EXPOSE 8080, CMD node server.js
.dockerignore
README.md            — this file
PRIVACY.md           — privacy policy text (served at /privacy and /privacy-policy)
PINET.md             — PiNet status: flow implemented, pinet.com URL gated on Mainnet listing
DEMO-SCRIPT.md       — 3-minute demo video script
preview/             — UI preview images (home desktop/mobile, live report, Ask)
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
- [x] Preview images of the UI — `preview/01-home-desktop.png` (Run a check), `preview/02-home-mobile.png`, `preview/03-results-openpay.png` (live 83/100 report), `preview/04-ask.png` (Ask Listwise answer) — re-captured 8 Dec 2026 after the privacy/PiNet/logo changes
- [x] PiNet integration: full app usable in a standard browser with no auth gate — `Pi.authenticate` only on button click, clearly-labelled demo mode; served status page at `/pinet`, full honest write-up in `PINET.md`. A `*.pinet.com` URL itself requires a Mainnet Ecosystem listing + verified app domain (official PiNet doc), which a Testnet SoloHost app cannot provision yet — documented, not faked
- [x] Privacy policy: served as a real page at `/privacy` and `/privacy-policy` (rendered from `PRIVACY.md`) and linked from the home-page footer and the in-app Privacy section — Listwise's own checker passes its privacy check against itself
- [x] SoloHost package validated: `solohost/docker-compose.yml` + `solohost/config_options.yml` — authoritative SoloHost validator `Result: OK` (8 Dec 2026, re-validated after healthcheck switched curl → busybox wget). Image `ghcr.io/elpablo61/listwise:1.0.0`, port 8080, named volume `listwise_data`. Dockerfile is intentionally RUN-free (VM runtime cannot spawn containers); server.js creates DATA_DIR itself.
- [x] Docker image BUILT on VM (8 Dec 2026): `ghcr.io/elpablo61/listwise:1.0.0` (168 MB, RUN-free Dockerfile, vfs driver). Verified serving via plain node: healthz OK, live check of openpay.online = 83 NEEDS WORK.
- [ ] Docker image PUSHED to GHCR — BLOCKED: the VM's GitHub token has scopes `gist, read:org, repo` only (no `write:packages`), so `docker push` is denied; laptop has no Docker/gh. Path forward: GitHub Actions workflow `.github/workflows/docker-publish.yml` (in this repo dir, NOT yet pushed — token also lacks `workflow` scope) must be added via the GitHub web UI; it builds + pushes with GITHUB_TOKEN and sets the package public. Repo: https://github.com/elpablo61/listwise (source pushed 8 Dec 2026, commit f2a8bb3).
- [ ] Demo video ≤ 3 min — script in `DEMO-SCRIPT.md`; record per that script (needs a real browser screen recording — not possible headless in this VM)
- [x] Pi Next registration DONE (8 Dec 2026, @agungdarojah, Indonesia) — up to 3 app entries, deadline 6 Jan 2027 07:59 UTC.
- [x] Pi app registered via MCP: Listwise, Testnet/Staging, app id `6b17b474a3dec08a2b4ccc2d`, slug `listwise-pqpq`.
- [ ] Demo video FILE ready: `demo-video/listwise-demo.mp4` (46.9 s, 1280x720, real Playwright screencast: fixture check → live OpenPay 83 → Ask Listwise → history → tip; silent, no TTS on VM). NOT uploaded — needs a public YouTube (or other) link for entry.
- [ ] SoloHost publish — OWNER step in Pi Desktop: open SoloHost, start a new app, paste `solohost/docker-compose.yml` + `solohost/config_options.yml`, submit → SoloHost App ID → enter it + the demo video link in the Hackathon console (Solohost-by-ID route). Needs the GHCR image public first.
- [ ] Developer KYC — OWNER step in the Pi KYC app on his phone.
- [ ] Pi API key (optional, free, from the Developer Web Console app settings) — only unlocks the Tip flow; app works fully without it.

Developer KYC is a manual step before listing and is flagged as such in every report — Listwise cannot do KYC.
