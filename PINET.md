# Listwise on PiNet — honest status

Last updated: 8 December 2026.

## What PiNet is

PiNet lets people open part of a Pi app in a standard web browser (Chrome,
Safari, Brave) without downloading Pi Browser. PiNet users can view an app
without logging in; they are blocked only at the point where the Pi SDK is
required (sign-in, payments). Apps that invoke `Pi.authenticate` on first
visit must restructure so users can visit without initially requiring
authentication, and apps with a landing page that blocks access from outside
Pi Browser cannot use PiNet until that page is removed or refactored.

Source: https://pi-apps.github.io/pi-sdk-docs/pitopics/PiNet

## What Listwise already does (the PiNet user flow, implemented)

- The whole app works in a plain browser. No "Pi Browser only" gate, no
  landing page that blocks non-Pi-Browser visitors.
- `Pi.authenticate` runs **only** when the user clicks the "Sign in with Pi"
  button — never on page load (`public/app.js`).
- In a plain browser the app shows a clearly-labelled demo mode with a local
  demo identity; it never fakes a login or a payment.
- Pi features enhance the experience in Pi Browser (real sign-in via the Pi
  SDK, Pi tip payments via `Pi.createPayment`) but never block it.
- The checker itself has a "PiNet readiness" check (weight 5): HTTPS
  reachable in a standard browser, flag any "Pi Browser only" gate text.
  The app's own status is documented at the served route `/pinet`.

## What a `*.pinet.com` URL needs (not yet provisionable)

Per the official PiNet documentation, **an app must first be listed in the
Mainnet Ecosystem** to register for a PiNet URL. The steps then are:

1. Register for a PiNet subdomain within the Developer Portal.
2. On the Application Checklist in the Developer Portal, complete the
   "PiNet Subdomain" step with the desired subdomain — it must be a
   subdomain of the app's previously verified app domain.
3. A random 4–5 digit number is appended to prevent domain squatting
   (e.g. `AppExample12345.pinet.com`). All URLs must comply with the
   Pi Trademark Guidelines.

Listwise is a **Testnet SoloHost app**: it runs on the operator's own
computer (loopback port, no public domain) and is not listed in the Mainnet
Ecosystem, so **no `pinet.com` URL can be provisioned for it right now**.
This is not a code gap — it is a console/listing step that requires:

- a Production/Mainnet app,
- a Mainnet Ecosystem listing, and
- a verified app domain.

Once those exist, the PiNet subdomain is a Developer Portal step only —
no code change is needed, because Listwise already follows the PiNet user
flow. (Note: Listwise's own pinet check requires HTTPS; over PiNet the app
is served over HTTPS by the pinet.com proxy, while the SoloHost origin
itself is loopback HTTP on the operator's machine.)

## Pi Next submission note

The Pi Next submission guidelines require every app to "integrate with
PiNet" (https://minepi.com/pi-next/). For a SoloHost app this means the
PiNet user flow above — a standard-browser-usable app with no auth gate —
which Listwise implements. The `*.pinet.com` URL itself follows after a
Mainnet listing, which is outside the SoloHost hackathon route.
