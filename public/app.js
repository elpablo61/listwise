// Listwise frontend — vanilla JS, no frameworks, no CDN.
'use strict';

const $ = (id) => document.getElementById(id);
let currentCheck = null;

// ---- navigation
document.querySelectorAll('nav button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('nav button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('main > section').forEach((s) => s.classList.add('hidden'));
    $('section-' + btn.dataset.section).classList.remove('hidden');
    if (btn.dataset.section === 'history') loadHistory();
  });
});

function showSection(name) {
  document.querySelector(`nav button[data-section="${name}"]`).click();
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderReport(r) {
  currentCheck = r;
  const verdictColor = r.verdict === 'READY' ? 'pass' : r.verdict === 'NEEDS WORK' ? 'warn' : 'fail';
  let html = '<div class="check"><h3>Report — <a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.url) + '</a></h3>'
    + '<p><span class="score">' + esc(r.score) + '/100</span> <span class="badge ' + verdictColor + '">' + esc(r.verdict) + '</span></p>'
    + '<p class="muted">Checked ' + esc(r.checkedAt) + (r.finalUrl && r.finalUrl !== r.url ? ' · Final URL: ' + esc(r.finalUrl) : '')
    + (r.httpStatus ? ' · HTTP ' + esc(r.httpStatus) : '') + (r.sample ? ' · Sample — run ' + esc(r.checkedAt.slice(0, 10)) : '') + '</p>';
  if (r.note) html += '<p class="muted">' + esc(r.note) + '</p>';
  if (r.error) html += '<p><span class="badge fail">FETCH FAILED</span> ' + esc(r.error) + '</p>';
  if (r.redirectChain && r.redirectChain.length > 1) {
    html += '<p class="muted">Redirect chain: ' + esc(r.redirectChain.map((c) => c.url + ' (' + c.status + ')').join(' → ')) + '</p>';
  }
  for (const c of r.checks || []) {
    html += '<div class="check"><header><strong>' + esc(c.name) + '</strong><span><span class="badge ' + esc(c.status) + '">' + esc(c.status).toUpperCase() + '</span> <span class="muted">weight ' + esc(c.weight) + '</span></span></header>';
    if (c.subResults) {
      html += '<ul>' + c.subResults.map((s) => '<li>' + (s.pass ? '✓' : '✗') + ' ' + esc(s.name) + ' — ' + esc(s.evidence) + '</li>').join('') + '</ul>';
    }
    html += '<ul>' + (c.evidence || []).map((e) => '<li>' + esc(e) + '</li>').join('') + '</ul>';
    html += '<p><strong>Fix:</strong></p><pre>' + esc(c.fix) + '</pre></div>';
  }
  html += '<p class="muted">Note: Developer KYC is a manual step before listing and cannot be checked automatically.</p></div>';
  $('results').innerHTML = html;
}

async function runCheck(url) {
  $('checkStatus').textContent = 'Checking ' + url + ' — fetching the homepage and running 8 checks…';
  $('runCheck').disabled = true;
  try {
    const res = await fetch('/api/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Check failed');
    $('checkStatus').textContent = 'Done.';
    renderReport(data);
  } catch (e) {
    $('checkStatus').textContent = 'Error: ' + e.message;
  } finally { $('runCheck').disabled = false; }
}

$('runCheck').addEventListener('click', () => {
  const url = $('urlInput').value.trim();
  if (!/^https?:\/\//i.test(url)) { $('checkStatus').textContent = 'Enter a URL starting with http:// or https://'; return; }
  runCheck(url);
});
$('urlInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('runCheck').click(); });

document.querySelectorAll('[data-sample]').forEach((b) => {
  b.addEventListener('click', () => { $('urlInput').value = b.dataset.sample; runCheck(b.dataset.sample); });
});
document.querySelector('[data-sample-fixture]').addEventListener('click', () => {
  const url = window.location.origin + '/fixtures/bad-app.html';
  $('urlInput').value = url; runCheck(url);
});

// ---- history
async function loadHistory() {
  try {
    const res = await fetch('/api/checks');
    const data = await res.json();
    const list = data.checks || [];
    if (!list.length) { $('historyList').innerHTML = '<p class="muted">No checks yet. Run one above.</p>'; return; }
    $('historyList').innerHTML = list.map((c) =>
      '<div class="history-item"><div><strong>' + esc(c.score) + '/100 — ' + esc(c.verdict) + '</strong><br><span class="muted">' + esc(c.url) + ' · ' + esc(c.checkedAt) + (c.sample ? ' · Sample' : '') + '</span></div>'
      + '<button class="secondary" data-open="' + esc(c.id) + '">Open</button></div>').join('');
    document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', async () => {
      const r = await fetch('/api/checks/' + encodeURIComponent(b.dataset.open));
      const data = await r.json();
      showSection('check');
      renderReport(data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
  } catch (e) { $('historyList').innerHTML = '<p class="muted">Could not load history: ' + esc(e.message) + '</p>'; }
}
loadHistory();

// ---- Ask Listwise
async function ask() {
  const q = $('questionInput').value.trim();
  if (!q) return;
  $('qaAnswer').innerHTML = '<p class="muted">Thinking (rule-based, over your latest report)…</p>';
  try {
    const res = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, checkId: currentCheck ? currentCheck.id : undefined }) });
    const data = await res.json();
    $('qaAnswer').innerHTML = '<div class="qa-answer">' + esc(data.answer || data.error || 'No answer.') + '</div>'
      + (data.sources && data.sources.length ? '<p class="muted">Sources: ' + data.sources.map((s) => '<a href="' + esc(s) + '" target="_blank" rel="noopener">' + esc(s) + '</a>').join(', ') + '</p>' : '');
  } catch (e) { $('qaAnswer').innerHTML = '<p class="muted">Error: ' + esc(e.message) + '</p>'; }
}
$('askBtn').addEventListener('click', ask);
$('questionInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(); });

// ---- Pi SDK (honest demo-mode fallback — never fake a login or payment)
let piReady = false;
function setPiStatus(text) { $('piStatus').textContent = text; }
try {
  if (window.Pi && typeof window.Pi.init === 'function') {
    window.Pi.init({ version: '2.0', sandbox: false });
    piReady = true;
    setPiStatus('Pi SDK detected — sign in with Pi is available.');
  } else {
    setPiStatus('Demo mode — Pi SDK not detected (open in Pi Browser to sign in).');
  }
} catch (e) {
  setPiStatus('Demo mode — Pi SDK not detected (open in Pi Browser to sign in).');
}

$('piSignIn').addEventListener('click', async () => {
  if (!piReady || !window.Pi || typeof window.Pi.authenticate !== 'function') {
    setPiStatus('Demo mode — Pi SDK not detected (open in Pi Browser to sign in). Demo identity: guest (local only, not a real Pi login).');
    return;
  }
  try {
    const auth = await window.Pi.authenticate(['username'], () => {});
    setPiStatus('Signed in with Pi as ' + (auth && auth.user ? auth.user.username : 'unknown') + '.');
  } catch (e) {
    setPiStatus('Pi sign-in was cancelled or failed: ' + (e && e.message ? e.message : e));
  }
});

$('tipBtn').addEventListener('click', async () => {
  const status = $('tipStatus');
  if (!piReady || !window.Pi || typeof window.Pi.createPayment !== 'function') {
    status.textContent = 'Demo mode — Pi SDK not detected, so no payment was started. A Pi API key (PI_API_KEY) is also required on the server for approval/completion.';
    return;
  }
  try {
    await window.Pi.createPayment({ amount: 1, memo: 'Listwise tip', metadata: { kind: 'tip' } }, {
      onReadyForServerApproval: async (paymentId) => {
        const r = await fetch('/api/payments/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId }) });
        const d = await r.json();
        if (!r.ok) status.textContent = 'Payment approval needs a Pi API key: set PI_API_KEY on the server. Nothing was charged.';
        else status.textContent = 'Payment approved on the server.';
      },
      onReadyForServerCompletion: async (paymentId, txid) => {
        await fetch('/api/payments/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId, txid }) });
        status.textContent = 'Thank you — tip completed (1 π).';
      },
      onCancel: () => { status.textContent = 'Tip cancelled.'; },
      onError: (e) => { status.textContent = 'Payment error: ' + (e && e.message ? e.message : e); },
    });
  } catch (e) { status.textContent = 'Payment error: ' + (e && e.message ? e.message : e); }
});
