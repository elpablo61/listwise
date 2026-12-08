// Listwise — SoloHost AI agent that audits a Pi Network app against Pi's
// official Mainnet Listing Requirements and returns a scored readiness report.
// Stack: Node 22+, ZERO npm dependencies (node:http / node:fs / node:child_process).
// External fetching is done with the `curl` subprocess (VM egress needs the
// proxy; curl handles it). Never use Node fetch for external URLs.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const PORT = parseInt(process.env.PORT || '8080', 10);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PI_API_KEY = process.env.PI_API_KEY || '';
const PUBLIC_DIR = path.join(__dirname, 'public');
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Listwise/1.0';

fs.mkdirSync(DATA_DIR, { recursive: true });
const CHECKS_FILE = path.join(DATA_DIR, 'checks.json');

// ---------------------------------------------------------------- data store
function loadChecks() {
  try {
    const raw = fs.readFileSync(CHECKS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function saveChecks(checks) {
  // Atomic write: tmp file in same dir, then rename.
  const tmp = CHECKS_FILE + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(checks, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, CHECKS_FILE);
}

// ---------------------------------------------------------------- curl fetch
function curlOnce(targetUrl) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listwise-'));
    const headerFile = path.join(dir, 'headers.txt');
    const bodyFile = path.join(dir, 'body.html');
    const args = ['-s', '-S', '-D', headerFile, '-o', bodyFile,
      '--max-time', '20', '-A', UA, targetUrl];
    execFile('curl', args, { timeout: 25000 }, (err) => {
      try {
        const headersRaw = fs.existsSync(headerFile) ? fs.readFileSync(headerFile, 'utf8') : '';
        const body = fs.existsSync(bodyFile) ? fs.readFileSync(bodyFile, 'utf8') : '';
        fs.rmSync(dir, { recursive: true, force: true });
        if (err && !headersRaw && !body) {
          return reject(new Error('Fetch failed: ' + (err.message || 'curl error')));
        }
        const lines = headersRaw.split(/\r?\n/);
        const statusLine = lines[0] || '';
        const m = statusLine.match(/HTTP\/\S+\s+(\d{3})/);
        const status = m ? parseInt(m[1], 10) : 0;
        const headers = {};
        let location = null;
        for (const line of lines.slice(1)) {
          const idx = line.indexOf(':');
          if (idx > 0) {
            const k = line.slice(0, idx).trim().toLowerCase();
            const v = line.slice(idx + 1).trim();
            headers[k] = v;
            if (k === 'location') location = v;
          }
        }
        resolve({ status, headers, location, body, statusLine });
      } catch (e) { reject(e); }
    });
  });
}

async function fetchPage(targetUrl, maxRedirects = 3) {
  const chain = [];
  let current = targetUrl;
  let result = null;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    result = await curlOnce(current);
    chain.push({ url: current, status: result.status, location: result.location || null });
    const isRedirect = [301, 302, 303, 307, 308].includes(result.status);
    if (isRedirect && result.location) {
      if (hop === maxRedirects) break;
      try { current = new URL(result.location, current).toString(); }
      catch { break; }
      continue;
    }
    break;
  }
  return { finalUrl: current, status: result.status, body: result.body, chain };
}

// ---------------------------------------------------------------- helpers
function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function snippetAround(text, idx, len = 90) {
  const s = Math.max(0, idx - 40);
  return text.slice(s, Math.min(text.length, idx + len)).trim();
}
function hostOf(u) { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } }

// ---------------------------------------------------------------- checker
const WEIGHTS = { auth: 20, trademark: 15, piOnly: 15, redirects: 10, privacy: 10, metadata: 15, pinet: 5, smoke: 10 };

async function runCheck(targetUrl) {
  const startedAt = new Date().toISOString();
  let fetched;
  try {
    fetched = await fetchPage(targetUrl);
  } catch (e) {
    // Honest failure record — never invent results.
    const checks = [
      { id: 'smoke', name: 'Functionality smoke test', weight: WEIGHTS.smoke, status: 'fail', score: 0, evidence: ['Fetch failed: ' + e.message], fix: 'Make the homepage reachable over plain HTTPS (HTTP 200) from a standard browser. Check DNS, hosting and TLS, then re-run the check.' },
    ];
    const result = {
      id: crypto.randomUUID(), url: targetUrl, finalUrl: targetUrl, checkedAt: startedAt,
      status: 'error', error: e.message, redirectChain: [], checks,
      score: 0, verdict: 'NOT READY', sample: false, note: 'Fetch failed — no page content was retrieved, so no other checks could run.',
    };
    return result;
  }

  const { finalUrl, status, body, chain } = fetched;
  const html = body || '';
  const text = visibleText(html);
  const targetHost = hostOf(targetUrl);
  const finalHost = hostOf(finalUrl);
  const checks = [];

  // 1. Trademark & naming
  {
    const evidence = [];
    let statusC = 'pass';
    if (targetHost.startsWith('pi') || finalHost.startsWith('pi')) {
      statusC = 'fail';
      evidence.push('Hostname starts with "pi": ' + (finalHost || targetHost));
    }
    const logoHits = [];
    // Asset references only (URLs/file paths) — prose mentions of "Pi logo"
    // (e.g. a page explaining it does NOT use Pi branding) are not violations.
    const logoRe = /(minepi\.com\/[^\s"'<>]*logo[^\s"'<>]*|pi_network[^\s"'<>]*\.(png|svg|jpg))/gi;
    let m;
    while ((m = logoRe.exec(html)) !== null && logoHits.length < 5) logoHits.push(m[0]);
    if (logoHits.length) {
      if (statusC !== 'fail') statusC = 'warn';
      evidence.push('Possible Pi official logo asset reference: ' + logoHits.join(' | '));
    }
    if (!evidence.length) evidence.push('Hostname "' + targetHost + '" does not start with "pi"; no Pi logo asset references found in HTML.');
    checks.push({
      id: 'trademark', name: 'Trademark & naming', weight: WEIGHTS.trademark, status: statusC,
      score: statusC === 'pass' ? 1 : statusC === 'warn' ? 0.5 : 0, evidence,
      fix: 'Rename the domain/URL so it does not start with "pi" and remove any Pi logo or Pi-brand imagery. Use your own original name and logo (Listwise uses its own teal checklist mark, not Pi branding). See https://developers.minepi.com/docs/build-first-app/MainnetListing',
    });
  }

  // 2. Pi Authentication
  {
    const evidence = [];
    let statusC;
    const sdk = html.includes('sdk.minepi.com/pi-sdk.js');
    const hasAuth = /Pi\.authenticate\s*\(/.test(html);
    const hasInit = /Pi\.init\s*\(/.test(html);
    if (sdk) evidence.push('Pi SDK script detected: sdk.minepi.com/pi-sdk.js');
    if (hasAuth) evidence.push('Pi.authenticate(…) call detected');
    if (hasInit) evidence.push('Pi.init(…) call detected');
    const emailForm = /<form[^>]*>[\s\S]{0,2000}?type\s*=\s*["'](?:password|email)["']/i.test(html) || /type\s*=\s*["']password["']/i.test(html);
    const oauth = [];
    for (const pat of [/sign in with google/i, /continue with google/i, /sign in with facebook/i, /continue with facebook/i, /sign in with apple/i, /continue with apple/i, /accounts\.google\.com/i, /facebook\.com\/.*oauth/i]) {
      const mm = html.match(pat); if (mm) oauth.push(mm[0]);
    }
    if (emailForm) evidence.push('Email/password login form detected: <input type="password"> (or email field inside a login form)');
    if (oauth.length) evidence.push('Third-party OAuth button/link detected: ' + [...new Set(oauth)].join(' | '));
    if (sdk || hasAuth || hasInit) statusC = 'pass';
    else if (emailForm || oauth.length) statusC = 'fail';
    else { statusC = 'warn'; evidence.push('No Pi SDK, Pi.authenticate, or third-party login detected — authentication method is unclear.'); }
    checks.push({
      id: 'auth', name: 'Pi Authentication (login)', weight: WEIGHTS.auth, status: statusC,
      score: statusC === 'pass' ? 1 : statusC === 'warn' ? 0.5 : 0, evidence,
      fix: 'Use the Pi Authentication SDK ONLY for logins — no email/password forms and no Google/Facebook/Apple login. Add:\n<script src="https://sdk.minepi.com/pi-sdk.js"></script>\n<script>Pi.init({ version: "2.0" });\nasync function signIn() { const auth = await Pi.authenticate(["username"], (p) => {}); }</script>',
    });
  }

  // 3. Pi-only transactions
  {
    const evidence = [];
    let statusC;
    const payRe = /\b(USD|EUR|IDR|USDT|USDC|ETH|BTC|SOL|fiat)\b|\$\s?\d|\b\d+\s?(?:USD|EUR|IDR)\b/gi;
    const hits = [];
    let m;
    while ((m = payRe.exec(text)) !== null && hits.length < 8) {
      hits.push('"' + snippetAround(text, m.index, 60) + '"');
    }
    const piPay = /π|pay (?:in|with) pi\b|\bpi\s*(?:payment|payments|price|amount)\b|amount in pi/i.test(text);
    if (hits.length) {
      statusC = 'warn';
      evidence.push('Fiat / other-token payment mention(s) in page text (warn only — a single ambiguous match never auto-fails): ' + hits.join(' ; '));
    } else if (piPay) {
      statusC = 'pass';
      evidence.push('Pi (π) appears as the payment unit and no fiat/other-token payment mentions were found in visible text.');
    } else {
      statusC = 'warn';
      evidence.push('No fiat/other-token mentions found, but no Pi payment unit was detected either — confirm all prices are denominated in Pi only.');
    }
    checks.push({
      id: 'piOnly', name: 'Pi-only transactions', weight: WEIGHTS.piOnly, status: statusC,
      score: statusC === 'pass' ? 1 : 0.5, evidence,
      fix: 'Price and charge everything in Pi (π) only. Remove fiat amounts (USD/EUR/IDR) and other-token prices (USDT/ETH/BTC/SOL) from payment flows, and use Pi.createPayment for payments. See https://developers.minepi.com/docs/build-first-app/MainnetListing',
    });
  }

  // 4. External redirects
  {
    const evidence = [];
    let statusC = 'pass';
    const crossHostRedirect = chain.some((c, i) => i > 0 && hostOf(c.url) !== targetHost);
    if (crossHostRedirect) {
      statusC = 'fail';
      evidence.push('HTTP redirect to a different host: ' + chain.map(c => c.url + ' (' + c.status + ')').join(' → '));
    }
    const metaRe = /<meta[^>]*http-equiv\s*=\s*["']refresh["'][^>]*content\s*=\s*["'][^"']*url\s*=\s*([^"'\s>]+)/i;
    const metaM = html.match(metaRe);
    if (metaM) {
      const dest = metaM[1];
      if (hostOf(dest) && hostOf(dest) !== targetHost) {
        statusC = 'fail';
        evidence.push('Meta refresh redirect to another host: ' + dest);
      } else evidence.push('Meta refresh present (same host): ' + dest);
    }
    const jsRe = /location\.(?:replace|assign)\s*\(\s*["'](https?:\/\/[^"']+)["']|location\.href\s*=\s*["'](https?:\/\/[^"']+)["']/gi;
    let jm;
    while ((jm = jsRe.exec(html)) !== null) {
      const dest = jm[1] || jm[2];
      if (dest && hostOf(dest) !== targetHost) {
        statusC = 'fail';
        evidence.push('JS redirect to another host: ' + dest);
      }
    }
    // External links count
    const hrefRe = /href\s*=\s*["'](https?:\/\/[^"'\s>]+)["']/gi;
    const external = new Set();
    let hm;
    while ((hm = hrefRe.exec(html)) !== null) {
      if (hostOf(hm[1]) && hostOf(hm[1]) !== targetHost) external.add(hm[1]);
    }
    evidence.push('External links: ' + external.size + (external.size ? ' (e.g. ' + [...external].slice(0, 3).join(', ') + ')' : ''));
    if (statusC !== 'fail') statusC = external.size >= 3 ? 'warn' : 'pass';
    checks.push({
      id: 'redirects', name: 'External redirects & links', weight: WEIGHTS.redirects, status: statusC,
      score: statusC === 'pass' ? 1 : statusC === 'warn' ? 0.5 : 0, evidence,
      fix: 'Keep users inside your app: remove redirects to other hosts (HTTP redirects, meta refresh, location.replace), and keep external links to a minimum (0–2). Listing requires avoiding redirection to external sites.',
    });
  }

  // 5. Privacy policy
  {
    const evidence = [];
    let statusC = 'fail';
    const anchorRe = /<a[^>]*href\s*=\s*["']([^"']*privacy[^"']*)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi;
    let am;
    while ((am = anchorRe.exec(html)) !== null) {
      evidence.push('Privacy link: ' + am[1] + ' (text: "' + visibleText(am[2]).slice(0, 80) + '")');
      statusC = 'pass';
    }
    if (statusC !== 'pass' && /privacy/i.test(html)) {
      evidence.push('The word "privacy" appears in the page, but no privacy-policy link (anchor href containing "privacy") was found.');
    }
    if (statusC !== 'pass') {
      // Try candidate URLs before failing.
      for (const cand of ['/privacy-policy', '/privacy']) {
        try {
          const r = await curlOnce(new URL(cand, finalUrl).toString());
          if (r.status === 200 && r.body && r.body.length > 200) {
            statusC = 'pass';
            evidence.push('Privacy page reachable at ' + new URL(cand, finalUrl).toString() + ' (HTTP 200) — link it from the homepage.');
            break;
          }
        } catch { /* ignore candidate failure */ }
      }
    }
    if (statusC !== 'pass' && !evidence.length) evidence.push('No privacy-policy link found on the homepage and /privacy and /privacy-policy did not return a usable page.');
    checks.push({
      id: 'privacy', name: 'Privacy policy', weight: WEIGHTS.privacy, status: statusC,
      score: statusC === 'pass' ? 1 : 0, evidence,
      fix: 'Publish a plain-English privacy policy and link it from the homepage (anchor href containing "privacy", e.g. /privacy-policy). State what data you collect (limit it to what is essential), where it is stored, and that you do not sell it.',
    });
  }

  // 6. Metadata & presentation
  {
    const subs = [];
    const titleM = html.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i);
    subs.push({ name: 'Title tag', pass: !!(titleM && titleM[1].trim()), evidence: titleM ? 'Title: "' + titleM[1].trim().slice(0, 120) + '"' : 'No <title> tag found' });
    const descM = html.match(/<meta[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']+)["']/i) || html.match(/<meta[^>]*content\s*=\s*["']([^"']+)["'][^>]*name\s*=\s*["']description["']/i);
    subs.push({ name: 'Meta description', pass: !!descM, evidence: descM ? 'Meta description: "' + descM[1].slice(0, 120) + '"' : 'No meta description found' });
    const ogM = /<meta[^>]*property\s*=\s*["']og:image["']/i.test(html);
    const imgCount = (html.match(/<img\b/gi) || []).length;
    subs.push({ name: 'Preview image (og:image or img)', pass: ogM || imgCount >= 1, evidence: ogM ? 'og:image present' : (imgCount + ' <img> tag(s) found' + (imgCount ? '' : ' — no og:image and no images')) });
    const vpM = /<meta[^>]*name\s*=\s*["']viewport["']/i.test(html);
    subs.push({ name: 'Viewport meta (mobile)', pass: vpM, evidence: vpM ? 'Viewport meta present' : 'No viewport meta tag found' });
    const passed = subs.filter(s => s.pass).length;
    const statusC = passed === 4 ? 'pass' : passed >= 2 ? 'warn' : 'fail';
    checks.push({
      id: 'metadata', name: 'Metadata & presentation', weight: WEIGHTS.metadata, status: statusC,
      score: passed / 4, subResults: subs,
      evidence: subs.map(s => (s.pass ? '✓ ' : '✗ ') + s.name + ' — ' + s.evidence),
      fix: 'Add a descriptive <title>, a <meta name="description">, an og:image (or at least one image), and <meta name="viewport" content="width=device-width, initial-scale=1">. A professional, complete presentation is a listing requirement.',
    });
  }

  // 7. PiNet readiness
  {
    const evidence = [];
    let statusC = 'pass';
    if (status === 200 && finalUrl.startsWith('https://')) {
      evidence.push('Page reachable over plain HTTPS (HTTP 200) in a standard browser fetch — PiNet-compatible transport.');
    } else if (status === 200) {
      statusC = 'warn';
      evidence.push('Page returned HTTP 200 but the final URL is not HTTPS (' + finalUrl + ') — PiNet apps must be served over HTTPS.');
    } else {
      statusC = 'warn';
      evidence.push('Page did not return HTTP 200 (got ' + status + ') — PiNet listing requires a working HTTPS page.');
    }
    const gateRe = /(open|only|requires?|must be opened) in (the )?pi browser|pi browser only|requires pi browser/gi;
    // A match only counts as a gate when it is not negated in its immediate
    // context — prose explaining there is NO such gate (e.g. "no 'Pi Browser
    // only' gate") is not a gate.
    let gateHit = null;
    for (const src of [text, html]) {
      for (const m of src.matchAll(gateRe)) {
        const before = src.slice(Math.max(0, m.index - 30), m.index).toLowerCase();
        if (/\b(no|not|without|never|doesn'?t|isn'?t|aren'?t|don'?t|can'?t)\b/.test(before)) continue;
        gateHit = m[0];
        break;
      }
      if (gateHit) break;
    }
    if (gateHit) { statusC = 'warn'; evidence.push('Possible "Pi Browser only" gate text: "' + gateHit + '" — PiNet apps should work in a standard browser too.'); }
    checks.push({
      id: 'pinet', name: 'PiNet readiness', weight: WEIGHTS.pinet, status: statusC,
      score: statusC === 'pass' ? 1 : 0.5, evidence,
      fix: 'Serve the app over HTTPS with no "Pi Browser only" gate. PiNet (minepi.com / PiNet) renders your app in a standard browser, so it must work there — Pi Browser features should enhance, not gate, the experience.',
    });
  }

  // 8. Functionality smoke
  {
    const evidence = [];
    let statusC = 'pass';
    if (status !== 200) { statusC = 'fail'; evidence.push('HTTP status is ' + status + ', not 200.'); }
    else evidence.push('HTTP 200, HTML received (' + html.length + ' bytes).');
    const interactive = (html.match(/<button\b/gi) || []).length + (html.match(/<form\b/gi) || []).length + (html.match(/<a\s+href/gi) || []).length;
    if (interactive === 0) {
      if (statusC !== 'fail') statusC = 'warn';
      const spa = /id\s*=\s*["']root["']|__NEXT_DATA__|data-reactroot|ng-app|id\s*=\s*["']app["']/i.test(html);
      evidence.push('No interactive elements found in the static HTML (no buttons, forms or links)' + (spa ? ' — the page looks client-rendered (SPA root detected), so interactive elements may only appear after JavaScript runs; Listwise fetches static HTML only.' : '.'));
    }
    else evidence.push(interactive + ' interactive element(s) (buttons/forms/links).');
    const placeholder = /(under construction|coming soon|site is under maintenance)/i.exec(text);
    if (placeholder) { statusC = 'fail'; evidence.push('Placeholder text found: "' + placeholder[0] + '" — the app is not fully functional yet.'); }
    checks.push({
      id: 'smoke', name: 'Functionality smoke test', weight: WEIGHTS.smoke, status: statusC,
      score: statusC === 'pass' ? 1 : statusC === 'warn' ? 0.5 : 0, evidence,
      fix: 'Ship a fully functional app: HTTP 200, real interactive elements (buttons/forms/links that work), and no "under construction" / "coming soon" placeholder text.',
    });
  }

  const score = Math.round(checks.reduce((sum, c) => sum + c.score * c.weight, 0));
  const verdict = score >= 85 ? 'READY' : score >= 60 ? 'NEEDS WORK' : 'NOT READY';
  return {
    id: crypto.randomUUID(), url: targetUrl, finalUrl, checkedAt: startedAt,
    status: 'ok', httpStatus: status, redirectChain: chain, checks,
    score, verdict, sample: false,
    note: 'Developer KYC is a manual step before listing and cannot be checked automatically — see the About section.',
  };
}

// ---------------------------------------------------------------- Ask Listwise
const RULES = [
  { id: 'functional', title: 'Fully functional app, professional UI', text: 'Your app must be fully functional with a professional UI — no placeholder or "coming soon" pages.', link: 'https://developers.minepi.com/docs/build-first-app/MainnetListing' },
  { id: 'kyc', title: 'Developer KYC before listing', text: 'The developer must complete KYC before the app can be listed. This is a manual step Listwise cannot do for you.', link: 'https://developers.minepi.com/docs/build-first-app/MainnetListing' },
  { id: 'trademark', title: 'No trademark violations', text: 'The app URL/domain must NOT start with "pi", and you must not use the Pi logo or Pi brand colours.', link: 'https://developers.minepi.com/docs/build-first-app/MainnetListing' },
  { id: 'auth', title: 'Pi Authentication SDK only for logins', text: 'Logins must use the Pi Authentication SDK only — no email/password logins and no Google/Facebook/Apple OAuth.', link: 'https://developers.minepi.com/docs/build-first-app/MainnetListing' },
  { id: 'pionly', title: 'Pi-only transactions', text: 'All transactions in the app must be in Pi only — no fiat and no other tokens.', link: 'https://developers.minepi.com/docs/build-first-app/MainnetListing' },
  { id: 'redirects', title: 'Avoid redirection to external sites', text: 'Avoid redirecting users to external sites; keep users inside your app.', link: 'https://developers.minepi.com/docs/build-first-app/MainnetListing' },
  { id: 'privacy', title: 'Limit data collection to what is essential', text: 'Collect only the data that is essential for the app to work, and publish a privacy policy that says so.', link: 'https://developers.minepi.com/docs/build-first-app/MainnetListing' },
];

function answerQuestion(question, check) {
  const q = (question || '').toLowerCase().trim();
  // Out-of-scope guard first: never stretch a report/rules keyword (e.g. the
  // word "price") into an answer about something Listwise does not cover.
  if (/\b(tomorrow|forecast|predict|prediction|weather|stock market|price of (bitcoin|btc|eth|sol|pi)|will .* (go up|go down|rise|fall)|what.* (bitcoin|btc) .* worth)\b/.test(q)
      && !/check|rule|listing|fix|fail|score|verdict/.test(q)) {
    return { answer: 'I don\'t have information on that in the current report or the 7 official listing rules, so I won\'t guess. Ask me about a specific check ("why did auth fail?", "how do I fix the privacy check?"), the score/verdict, or the listing rules themselves.', sources: ['https://developers.minepi.com/docs/build-first-app/MainnetListing'] };
  }
  const byId = {};
  if (check) for (const c of check.checks || []) byId[c.id] = c;
  const mention = (id) => byId[id];

  const failLine = (c) => {
    if (!c) return null;
    return 'In the latest report for ' + check.url + ' (score ' + check.score + '/100, ' + check.verdict + '), "' + c.name + '" is ' + c.status.toUpperCase() + '. Evidence: ' + c.evidence.join(' | ') + ' Fix: ' + c.fix;
  };

  // Why did check X fail / how do I fix it?
  const topics = [
    { keys: ['trademark', 'logo', 'name', 'domain', 'starts with pi'], id: 'trademark', rule: RULES[2] },
    { keys: ['auth', 'login', 'sign in', 'sdk', 'authenticate', 'oauth', 'email login', 'password'], id: 'auth', rule: RULES[3] },
    { keys: ['fiat', 'usd', 'payment', 'pay', 'price', 'token', 'usdt', 'pi-only', 'pi only', 'transaction'], id: 'piOnly', rule: RULES[4] },
    { keys: ['redirect', 'external link', 'external site'], id: 'redirects', rule: RULES[5] },
    { keys: ['privacy', 'data collection', 'collect data'], id: 'privacy', rule: RULES[6] },
    { keys: ['metadata', 'title', 'description', 'og:image', 'viewport', 'presentation'], id: 'metadata', rule: RULES[0] },
    { keys: ['pinet', 'pi net', 'browser'], id: 'pinet', rule: RULES[0] },
    { keys: ['smoke', 'functional', 'under construction', 'coming soon', 'not working'], id: 'smoke', rule: RULES[0] },
    { keys: ['score', 'verdict', 'ready'], id: null, rule: null },
    { keys: ['kyc'], id: null, rule: RULES[1] },
  ];

  for (const t of topics) {
    if (t.keys.some(k => q.includes(k))) {
      if (t.id === null && t.rule) {
        if (t.rule.id === 'kyc') return { answer: 'Developer KYC is a manual step before listing — Listwise cannot do KYC for you. ' + t.rule.text + ' Source: ' + t.rule.link, sources: [t.rule.link] };
        // score/verdict
        if (check) return { answer: 'Latest report for ' + check.url + ': score ' + check.score + '/100, verdict ' + check.verdict + '. Verdicts: READY ≥ 85, NEEDS WORK 60–84, NOT READY < 60. Weights: auth 20, trademark 15, Pi-only 15, metadata 15, redirects 10, privacy 10, smoke 10, PiNet 5. Failing checks: ' + (check.checks.filter(c => c.status === 'fail').map(c => c.name).join(', ') || 'none') + '.', sources: ['https://developers.minepi.com/docs/build-first-app/MainnetListing'] };
        return { answer: 'Verdicts: READY ≥ 85, NEEDS WORK 60–84, NOT READY < 60. Run a check first and I can explain its score. Weights: auth 20, trademark 15, Pi-only 15, metadata 15, redirects 10, privacy 10, smoke 10, PiNet 5.', sources: ['https://developers.minepi.com/docs/build-first-app/MainnetListing'] };
      }
      const c = mention(t.id);
      const base = c ? failLine(c) : 'No report is loaded for this check yet — run a check first, then ask again.';
      let extra = '';
      if (t.id === 'auth') extra = '\n\nPi SDK auth snippet:\n<script src="https://sdk.minepi.com/pi-sdk.js"></script>\n<script>\nPi.init({ version: "2.0" });\nasync function signIn() {\n  const auth = await Pi.authenticate(["username"], (payment) => {});\n  console.log("Signed in as", auth.user.username);\n}\n</script>';
      if (t.id === 'piOnly') extra = '\n\nPi payment snippet:\nconst payment = await Pi.createPayment({ amount: 1, memo: "Example item", metadata: { item: "example" } }, {\n  onReadyForServerApproval: (paymentId) => fetch("/api/payments/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paymentId }) }),\n  onReadyForServerCompletion: (paymentId, txid) => fetch("/api/payments/complete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paymentId, txid }) }),\n  onCancel: (paymentId) => {},\n  onError: (error) => {}\n});';
      return { answer: base + extra + '\n\nRule: ' + t.rule.title + ' — ' + t.rule.text + ' Source: ' + t.rule.link, sources: [t.rule.link] };
    }
  }

  if (q.includes('what') && (q.includes('rule') || q.includes('requirement') || q.includes('listing'))) {
    return { answer: 'Pi Mainnet Listing Requirements (7 rules):\n' + RULES.map((r, i) => (i + 1) + '. ' + r.title + ' — ' + r.text).join('\n') + '\nSource: https://developers.minepi.com/docs/build-first-app/MainnetListing', sources: ['https://developers.minepi.com/docs/build-first-app/MainnetListing'] };
  }
  if (q.includes('how') && q.includes('listwise')) {
    return { answer: 'Listwise fetches your app homepage (plus privacy candidates), runs 8 checks (auth 20, trademark 15, Pi-only 15, metadata 15, redirects 10, privacy 10, smoke 10, PiNet 5), scores 0–100 and gives a verdict (READY ≥85, NEEDS WORK 60–84, NOT READY <60) with evidence and a concrete fix per check. Paste a URL in "Run a check" to start.', sources: [] };
  }
  return { answer: 'I don\'t have information on that in the current report or the 7 official listing rules, so I won\'t guess. Ask me about a specific check ("why did auth fail?", "how do I fix the privacy check?"), the score/verdict, or the listing rules themselves.', sources: ['https://developers.minepi.com/docs/build-first-app/MainnetListing'] };
}

// ---------------------------------------------------------------- Pi payments
function piApiCall(action, paymentId, extra) {
  return new Promise((resolve) => {
    if (!PI_API_KEY) return resolve({ ok: false, error: 'PI_API_KEY is not set. Set the PI_API_KEY env var to enable server-side payment approval/completion. Nothing was charged.' });
    const body = JSON.stringify(extra || {});
    const args = ['-s', '-S', '-X', 'POST', 'https://api.minepi.com/v2/payments/' + encodeURIComponent(paymentId) + '/' + action,
      '-H', 'Authorization: Key ' + PI_API_KEY, '-H', 'Content-Type: application/json', '-d', body, '--max-time', '20'];
    execFile('curl', args, { timeout: 25000 }, (err, stdout) => {
      if (err) return resolve({ ok: false, error: 'Pi API call failed: ' + err.message });
      try { resolve({ ok: true, pi: JSON.parse(stdout || '{}') }); }
      catch { resolve({ ok: true, pi: stdout }); }
    });
  });
}

// ---------------------------------------------------------------- pages
function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function mdInline(s) {
  let out = escHtml(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return out;
}
function mdToHtml(md) {
  const lines = md.split(/\r?\n/);
  let html = '';
  let inList = false;
  for (const line of lines) {
    if (/^### /.test(line)) { if (inList) { html += '</ul>'; inList = false; } html += '<h3>' + mdInline(line.slice(4)) + '</h3>'; }
    else if (/^## /.test(line)) { if (inList) { html += '</ul>'; inList = false; } html += '<h2>' + mdInline(line.slice(3)) + '</h2>'; }
    else if (/^# /.test(line)) { if (inList) { html += '</ul>'; inList = false; } html += '<h1>' + mdInline(line.slice(2)) + '</h1>'; }
    else if (/^- /.test(line)) { if (!inList) { html += '<ul>'; inList = true; } html += '<li>' + mdInline(line.slice(2)) + '</li>'; }
    else if (line.trim() === '') { if (inList) { html += '</ul>'; inList = false; } }
    else { if (inList) { html += '</ul>'; inList = false; } html += '<p>' + mdInline(line) + '</p>'; }
  }
  if (inList) html += '</ul>';
  return html;
}
function chromePage(title, description, bodyHtml) {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="description" content="' + escHtml(description) + '"><title>' + escHtml(title) + ' — Listwise</title>'
    + '<link rel="stylesheet" href="/styles.css"><link rel="icon" href="/logo.svg" type="image/svg+xml"></head><body>'
    + '<header><img src="/logo.svg" alt="Listwise logo — a teal checklist mark"><div><h1>Listwise</h1><p>' + escHtml(title) + '</p></div></header>'
    + '<main><section>' + bodyHtml + '<p><a href="/">← Back to Listwise</a></p></section></main>'
    + '<footer>Listwise — a SoloHost, local-first readiness checker for Pi Network apps. Not affiliated with Pi Network. Pi is a trademark of its owners; Listwise uses its own name and logo and does not use Pi branding.<br><a href="/privacy">Privacy policy</a> · <a href="/pinet">PiNet</a></footer>'
    + '</body></html>';
}
function privacyPageHtml() {
  const md = fs.readFileSync(path.join(__dirname, 'PRIVACY.md'), 'utf8');
  return chromePage('Privacy policy', 'Listwise privacy policy — local-first, no tracking, no ads.', mdToHtml(md));
}
const PINET_BODY = '<h2>Listwise on PiNet</h2>'
  + '<p><strong>PiNet</strong> lets people open part of a Pi app in a standard web browser — Chrome, Safari, Brave — without downloading Pi Browser. Listwise is built for exactly that flow: the whole app works in a plain browser. Signing in with Pi is an optional button (<code>Pi.authenticate</code> runs only when you click it, never on page load), and in a plain browser the app shows a clearly-labelled demo mode instead of a login. There is no “Pi Browser only” gate or landing page anywhere in Listwise. Pi features enhance the experience in Pi Browser (real sign-in, Pi tip payments) but never block it.</p>'
  + '<h2>What a PiNet URL needs</h2>'
  + '<p>A <code>*.pinet.com</code> URL is provisioned in the Developer Portal (Application Checklist → “PiNet Subdomain”). Per the official PiNet documentation, <strong>an app must first be listed in the Mainnet Ecosystem</strong>, and the subdomain must be a subdomain of the app’s previously verified app domain (a random 4–5 digit number is appended, e.g. <code>AppExample12345.pinet.com</code>).</p>'
  + '<p>Listwise is a Testnet SoloHost app: it runs on the operator’s own computer and has no public domain yet, so <strong>no pinet.com URL can be provisioned for it right now</strong>. Once Listwise is listed in the Mainnet Ecosystem with a verified domain, the PiNet subdomain is a console step — no code change is needed, because the app already follows the PiNet user flow (view without login; Pi SDK only where interaction requires it).</p>'
  + '<p>Sources: <a href="https://pi-apps.github.io/pi-sdk-docs/pitopics/PiNet" target="_blank" rel="noopener">PiNet (official Pi developer docs)</a> · <a href="https://developers.minepi.com/docs/build-first-app/MainnetListing" target="_blank" rel="noopener">Pi Mainnet Listing Requirements</a></p>';

// ---------------------------------------------------------------- HTTP server
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 200000) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('Invalid JSON body')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    const p = u.pathname;

    if (req.method === 'GET' && p === '/healthz') return sendJson(res, 200, { ok: true });
    if (req.method === 'GET' && p === '/') return sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
    if (req.method === 'GET' && (p === '/privacy' || p === '/privacy-policy')) {
      const html = privacyPageHtml();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html) });
      return res.end(html);
    }
    if (req.method === 'GET' && p === '/pinet') {
      const html = chromePage('PiNet', 'How Listwise works on PiNet — full app in a standard browser, Pi sign-in optional.', PINET_BODY);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html) });
      return res.end(html);
    }
    if (req.method === 'GET' && p === '/api/rules') return sendJson(res, 200, { rules: RULES });
    if (req.method === 'GET' && p === '/api/checks') return sendJson(res, 200, { checks: loadChecks() });
    if (req.method === 'GET' && p.startsWith('/api/checks/')) {
      const id = decodeURIComponent(p.slice('/api/checks/'.length));
      const found = loadChecks().find(c => c.id === id);
      return found ? sendJson(res, 200, found) : sendJson(res, 404, { ok: false, error: 'Check not found' });
    }
    if (req.method === 'GET' && p.startsWith('/fixtures/')) {
      const fp = path.join(FIXTURES_DIR, path.basename(p));
      return sendFile(res, fp);
    }
    if (req.method === 'GET' && (p === '/app.js' || p === '/styles.css' || p === '/logo.svg')) {
      return sendFile(res, path.join(PUBLIC_DIR, path.basename(p)));
    }
    if (req.method === 'POST' && p === '/api/check') {
      const body = await readBody(req);
      const target = (body.url || '').trim();
      if (!/^https?:\/\//i.test(target)) return sendJson(res, 400, { ok: false, error: 'URL must start with http:// or https://' });
      const result = await runCheck(target);
      const checks = loadChecks();
      checks.unshift(result);
      saveChecks(checks.slice(0, 100));
      return sendJson(res, 200, result);
    }
    if (req.method === 'POST' && p === '/api/ask') {
      const body = await readBody(req);
      const question = (body.question || '').trim();
      if (!question) return sendJson(res, 400, { ok: false, error: 'Ask a question first.' });
      let check = null;
      const all = loadChecks();
      if (body.checkId) check = all.find(c => c.id === body.checkId) || null;
      if (!check) check = all[0] || null;
      const { answer, sources } = answerQuestion(question, check);
      return sendJson(res, 200, { ok: true, question, answer, sources, checkId: check ? check.id : null, checkUrl: check ? check.url : null });
    }
    if (req.method === 'POST' && (p === '/api/payments/approve' || p === '/api/payments/complete')) {
      const body = await readBody(req);
      if (!body.paymentId) return sendJson(res, 400, { ok: false, error: 'paymentId is required' });
      const action = p.endsWith('/approve') ? 'approve' : 'complete';
      const out = await piApiCall(action, body.paymentId, action === 'complete' ? { txid: body.txid } : {});
      return sendJson(res, out.ok ? 200 : 501, out);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  } catch (e) {
    console.error('Request error:', e);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: e.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Listwise listening on port ' + PORT + ' (DATA_DIR=' + DATA_DIR + ', PI_API_KEY ' + (PI_API_KEY ? 'set' : 'not set') + ')');
});
