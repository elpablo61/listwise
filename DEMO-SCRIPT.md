# Listwise — 3-minute demo video script

Target: ≤ 3 minutes. Show the app, not slides. English narration throughout.

## 0:00–0:20 — What it is, who it is for, problem it solves
"Hi, I'm showing Listwise — a readiness checker for Pi Network apps. If you're building a Pi app and want it listed on Mainnet, Pi has seven listing requirements: a functional app, developer KYC, no trademark violations, Pi login only, Pi-only payments, no external redirects, and minimal data collection. Today those rules are just a prose checklist — developers only find out they failed late. Listwise turns that checklist into an automated, scored audit."

## 0:20–1:20 — Walkthrough: run a check
- Open Listwise, paste a Pi app URL (use the bad-app fixture first — it deliberately fails).
- Click "Run readiness check". Show the score (low, NOT READY) and the breakdown.
- Point at two failing checks: "Pi Authentication — email/password login detected" and "Pi-only transactions — USD and BTC prices found", with the exact matched evidence and the concrete fix shown under each.
- Then run a live check against a real Pi app (OpenPay, openpay.online) and show its higher score and which checks pass.

## 1:20–2:00 — Ask Listwise
- Click "Ask Listwise" and ask: "Why did the auth check fail?"
- Show the answer: it cites the report evidence, the official rule, and a Pi SDK auth code snippet.
- Ask: "What are the listing rules?" — show the 7-rule answer with the link to Pi's official docs.

## 2:00–2:40 — How Pi is part of it
- Show "Sign in with Pi" — explain it uses the official Pi SDK (`Pi.authenticate`) when the Pi SDK is present, and in a plain browser it shows a clearly-labelled demo mode instead of faking a login.
- Show the optional "Tip the developer (1 π)" button — Pi-only, via `Pi.createPayment`, approved on the server through the Pi Platform API only when a Pi API key is set.
- Show Check history: past reports stored locally on the SoloHost server — local-first, no central database.

## 2:40–3:00 — Close
"Listwise is self-hosted and local-first: one container, no dependencies, your data stays on your server. It helps Pi developers fix listing blockers before they submit — so more good Pi apps reach Mainnet. Thank you."

## Filming notes
- Record the real app in a browser at 1080p; keep the cursor slow and visible.
- Use the fixture first (guaranteed fails, fast), then one live URL.
- Do not show any real Pi wallet, seed phrase, password, or API key on screen.
- Keep narration under 3:00 total; rehearse once with a timer.
