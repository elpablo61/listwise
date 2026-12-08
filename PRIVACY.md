# Listwise — Privacy Policy

Last updated: 8 December 2026.

## Local-first

Listwise is a SoloHost app. It runs on your own server and stores check results in a local JSON file on that server. There is no central Listwise database, and we do not sell data.

## What is collected

Only what is essential to run a check:

- The URL you submit for checking.
- The fetched homepage content (used only to run the checks, then summarised into the report as evidence snippets).
- The resulting readiness report (score, verdict, per-check evidence and fixes).
- If you sign in with Pi: your Pi username, for the session only, via the official Pi SDK (`Pi.authenticate`). No password is ever handled by Listwise.

## What is not collected

- No email addresses, no passwords, no third-party logins (Google / Facebook / Apple are not used and are flagged by the checker).
- No payment card or fiat payment data. Payments, if used, are in Pi only through the official Pi Platform API.
- No tracking, no advertising identifiers, no analytics cookies.

## Data retention and control

Check history lives in the server's local data directory (the `DATA_DIR` environment variable, default `./data`) as `checks.json`. The server operator can delete any stored check by deleting that file or its entries. Data is not transmitted to any third party except as described below.

## External requests

- The server fetches only the URL you ask it to check, plus its `/privacy` and `/privacy-policy` candidates, using `curl`.
- The browser loads the official Pi JS SDK (`https://sdk.minepi.com/pi-sdk.js`) when Pi sign-in or Pi payments are used.
- The server calls the Pi Platform API (`https://api.minepi.com/v2/payments/…`) only when a Pi payment is approved/completed, and only when the `PI_API_KEY` environment variable is set.

## Contact

Listwise is a Pi Next hackathon entry. For questions about this policy, contact the developer through the Pi Next listing page once published.
