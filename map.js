'use strict';
// Staff portfolio map. All data stays in this browser (localStorage); files come in only when you pick them.
const E = window.Engine, $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(String(u)) ? u : '');
const QCOL = { rising_star: '#44702F', promising_concept: '#C08A2E', safe_play: '#33607F', niche: '#8F4423' };
const QNAME = { rising_star: 'Rising Star', promising_concept: 'Promising Concept', safe_play: 'Safe Play', niche: 'Niche Opportunity' };
let data = { version: 1, ventures: [] }, tab = 'map', current = null, loaded = false;
let seen = null; // the stored text this window's data came from
const STORE = 'venture-map-data-v1', PREVIOUS = 'venture-map-previous-v1', SETTINGS = 'venture-map-settings-v1';
const MAX_IMPORT_BYTES = 1024 * 1024, MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const UP_MAIL = /^[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]+\.)*up\.edu\.ph$/i;

const normName = (s) => String(s ?? '').trim().toLowerCase();
const normText = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
function validIsoTs(s) {
  if (typeof s !== 'string') return '';
  const t = s.trim();
  if (!ISO_TS_RE.test(t)) return '';
  const ms = Date.parse(t);
  if (!Number.isFinite(ms)) return '';
  const iso = new Date(ms).toISOString();
  if (t.endsWith('Z') && !iso.startsWith(t.slice(0, 19))) return '';
  return iso;
}
function compareAssessmentTime(a, b) {
  const da = String(a.date || ''), db = String(b.date || '');
  if (da !== db) return da < db ? -1 : 1;
  const ta = validIsoTs(a.submittedAt), tb = validIsoTs(b.submittedAt);
  if (ta && tb) {
    const ma = Date.parse(ta), mb = Date.parse(tb);
    if (ma !== mb) return ma < mb ? -1 : 1;
  }
  return 0;
}
const isVer = (a) => Boolean(a && a.verified);
const sameSlot = (a, b) => normName(a.by) === normName(b.by) && isVer(a) === isVer(b);
const assessmentType = (a) => (a && a.verified ? 'verified' : a && a.selfSubmitted ? 'self-reported' : 'other');
const typeLabel = (a) => (a && a.verified ? 'TTBDO verified' : a && a.selfSubmitted ? 'Self-reported' : 'Other');
function matchScoreFilter(a) {
  const sf = $('#scoreFilter') ? $('#scoreFilter').value : 'all';
  if (sf === 'self') return Boolean(a && a.selfSubmitted) && !isVer(a);
  if (sf === 'verified') return isVer(a);
  return true;
}
const dedupeNames = (list) => {
  const out = [], seen = new Set();
  for (const raw of list) { const n = String(raw ?? '').trim(), k = normName(n); if (k && !seen.has(k)) { seen.add(k); out.push(n); } }
  return out;
};
const addInventor = (v, name) => {
  const n = String(name ?? '').trim();
  if (!n || n === 'Workbook (unattributed)') return false;
  if (!v.inventors.some((x) => normName(x) === normName(n))) { v.inventors.push(n); return true; }
  return false;
};
const sameScores = (a, b) => {
  const sa = a || {}, sb = b || {};
  for (const k of new Set([...Object.keys(sa), ...Object.keys(sb)])) {
    const va = sa[k] == null ? null : Number(sa[k]), vb = sb[k] == null ? null : Number(sb[k]);
    if (va !== vb) return false;
  }
  return true;
};
const sameAssessment = (a, b) => String(a.date || '') === String(b.date || '') && String(a.note || '').trim() === String(b.note || '').trim() && sameScores(a.scores, b.scores);
function putAssessment(v, next, { isImport = false } = {}) {
  const prev = v.assessments.filter((x) => sameSlot(x, next));
  const rest = v.assessments.filter((x) => !sameSlot(x, next));
  const inHist = (item) => Array.isArray(v.history) && v.history.some((x) => sameSlot(x, item) && sameAssessment(x, item));
  if (!prev.length) { v.assessments = rest.concat(next); return 'added'; }
  if (isImport) {
    const same = prev.find((old) => sameAssessment(old, next));
    if (same) { // identical answers sent again later: remember the later time so an in-between file cannot replace them
      if (compareAssessmentTime(next, same) > 0) { same.submittedAt = next.submittedAt; return 'updated'; }
      return 'unchanged';
    }
    // A file already in history stays there, unless it is provably newer (the inventor changed answers back).
    if (!prev.every((old) => compareAssessmentTime(next, old) > 0) && inHist(next)) return 'unchanged';
    if (prev.some((old) => compareAssessmentTime(next, old) < 0)) {
      if (!Array.isArray(v.history)) v.history = [];
      v.history.push(next);
      return 'older';
    }
    for (const old of prev) {
      if (!sameAssessment(old, next) && !inHist(old)) {
        if (!Array.isArray(v.history)) v.history = [];
        v.history.push(old);
      }
    }
    v.assessments = rest.concat(next);
    return 'updated';
  }
  let pushed = false;
  for (const old of prev) {
    if (!sameAssessment(old, next)) {
      if (!inHist(old)) {
        if (!Array.isArray(v.history)) v.history = [];
        v.history.push(old);
      }
      pushed = true;
    }
  }
  v.assessments = rest.concat(next);
  return pushed ? 'updated' : 'unchanged';
}

function showBanner(msg, withDownload) {
  const b = $('#status'); if (!b) return;
  b.hidden = false;
  b.innerHTML = `<span>${esc(msg)}</span>` + (withDownload ? ' <button id="bannerDl" type="button">Download the data</button>' : '');
  if (withDownload) $('#bannerDl').onclick = () => downloadText(loaded ? JSON.stringify(data, null, 1) : String(readKey(STORE) || ''), backupName());
}
function clearBanner() { const b = $('#status'); if (!b) return; b.hidden = true; b.innerHTML = ''; }
function readKey(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
function writeKey(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
function dropKey(k) { try { window.localStorage.removeItem(k); return true; } catch (e) { return false; } }
function settings() { try { const o = JSON.parse(readKey(SETTINGS)); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
const setSetting = (k, v) => writeKey(SETTINGS, JSON.stringify({ ...settings(), [k]: v }));
function downloadText(text, name, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const backupName = () => `venture-map-backup-${new Date().toISOString().slice(0, 10)}.json`;

// Anything read from storage or from a backup file is rebuilt field by field before the page uses it.
const text = (x, n) => (typeof x === 'string' || typeof x === 'number' ? String(x).slice(0, n) : '');
const isRec = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
function cleanAssessment(a) {
  if (!isRec(a)) return null;
  const scores = {}; for (const it of E.READINESS_ITEMS) { const n = E.scoreOf(a.scores && a.scores[it.code]); if (n !== null) scores[it.code] = n; }
  const out = { by: text(a.by, 200), date: text(a.date, 10), scores };
  if (a.email !== undefined) out.email = text(a.email, 200);
  if (a.note !== undefined) out.note = text(a.note, 5000);
  if (a.selfSubmitted === true) out.selfSubmitted = true;
  if (a.verified === true) out.verified = true;
  if (validIsoTs(a.submittedAt)) out.submittedAt = validIsoTs(a.submittedAt);
  return out;
}
function cleanData(d) {
  if (!isRec(d) || !Array.isArray(d.ventures)) throw new Error('This is not a Venture Map data file.');
  const list = (x) => (Array.isArray(x) ? x : []);
  const used = new Set();
  let lastNew = Number.isInteger(d.lastNew) && d.lastNew > 0 && d.lastNew < 1e6 ? d.lastNew : 0;
  const ventures = list(d.ventures).filter(isRec).slice(0, 2000).map((v) => {
    const out = {};
    for (const [k, n] of [['id', 20], ['name', 200], ['cu', 60], ['trl', 4], ['stage', 100], ['cluster', 150], ['pathway', 100], ['ip', 100], ['source', 500], ['notes', 5000]]) out[k] = text(v[k], n);
    out.inventors = dedupeNames(list(v.inventors).slice(0, 100).map((n) => text(n, 200)));
    out.assessments = list(v.assessments).slice(0, 500).map(cleanAssessment).filter(Boolean);
    if (Array.isArray(v.history)) out.history = v.history.slice(-1000).map(cleanAssessment).filter(Boolean);
    return out;
  });
  // IDs must be well formed and unique: invite links and imports match on them.
  for (const v of ventures) {
    if (/^[A-Za-z0-9_-]{1,20}$/.test(v.id) && !used.has(v.id.toLowerCase())) used.add(v.id.toLowerCase()); else v.id = '';
  }
  for (const v of ventures) if (!v.id) { do { lastNew++; v.id = 'NEW-' + String(lastNew).padStart(2, '0'); } while (used.has(v.id.toLowerCase())); used.add(v.id.toLowerCase()); }
  return { version: 1, lastNew, ventures };
}

function load() {
  let raw;
  try { raw = window.localStorage.getItem(STORE); seen = raw; }
  catch (e) { loaded = false; showBanner('This browser is blocking storage, so nothing can be saved. Turn off private browsing or allow site data.', false); render(); return; }
  try {
    data = raw === null ? { version: 1, ventures: [] } : cleanData(JSON.parse(raw));
    loaded = true; clearBanner();
  } catch (e) {
    loaded = false; data = { version: 1, ventures: [] };
    showBanner('The saved data could not be read. Nothing will be overwritten. Download it, then restore a backup under Data & links.', true);
  }
  fillWho(); render();
}
// Saved at once, so closing the app cannot lose a change.
function save() {
  if (!loaded) return false;
  if (readKey(STORE) !== seen) { load(); showBanner('The data changed in another window, so your last change was not saved. The latest data is shown now: please make the change again.', false); return false; }
  const next = JSON.stringify(data);
  if (!writeKey(STORE, next)) { showBanner('Could not save on this device (storage is full or blocked). Download a backup now.', true); return false; }
  seen = next;
  setSetting('unsaved', true);
  clearBanner();
  return true;
}
// Another window of this app changed the data: take its copy rather than overwrite it.
// A sleeping window may miss that notice, so also check on waking.
const sync = () => { if (readKey(STORE) !== seen) load(); };
window.addEventListener('storage', (e) => { if (e.key === STORE || e.key === null) sync(); });
window.addEventListener('pageshow', sync); window.addEventListener('focus', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
const inventors = () => dedupeNames(data.ventures.flatMap((v) => [...v.inventors, ...v.assessments.map((a) => a.by)])).sort();
function fillWho() { const w = $('#who'), cur = w.value; w.innerHTML = '<option value="">All</option>' + inventors().map((n) => `<option>${esc(n)}</option>`).join(''); w.value = cur; }

function summarizeAssessments(list, mode) {
  if (!list.length) return null;
  if (mode === 'latest') list = [list.reduce((m, x) => (compareAssessmentTime(x.a, m.a) >= 0 ? x : m))];
  const rr = list.reduce((s, x) => s + x.r.rr, 0) / list.length, ov = list.reduce((s, x) => s + x.r.ov, 0) / list.length;
  const ob = E.ovBand(ov), rb = E.rrBand(rr);
  const q = ob === 'high' ? (rb === 'high' ? 'rising_star' : 'promising_concept') : (rb === 'high' ? 'safe_play' : 'niche');
  return { rr, ov, q, n: list.length };
}
// Venture result, honouring the inventor filter, scores filter, and average/latest mode.
function result(v) {
  const who = $('#who').value, mode = $('#mode').value;
  const list = v.assessments.filter((a) => (!who || normName(a.by) === normName(who)) && matchScoreFilter(a)).map((a) => ({ a, r: E.readiness(a.scores) })).filter((x) => x.r.rr !== null && x.r.ov !== null);
  return summarizeAssessments(list, mode);
}
function verifiedResult(v) {
  const who = $('#who').value, mode = $('#mode').value;
  const list = v.assessments.filter((a) => (!who || normName(a.by) === normName(who)) && isVer(a)).map((a) => ({ a, r: E.readiness(a.scores) })).filter((x) => x.r.rr !== null && x.r.ov !== null);
  return summarizeAssessments(list, mode);
}
const mine = (v) => { const who = $('#who').value; return !who || v.inventors.some((n) => normName(n) === normName(who)) || v.assessments.some((a) => normName(a.by) === normName(who)); };

function renderMap() {
  if (!data.ventures.length) {
    $('#chartwrap').innerHTML = '<div class="panel"><h2>No ventures yet</h2><p>Restore a backup, import inventor submissions, or add a venture.</p><p class="actions"><button type="button" class="primary" data-go="import">Import or restore</button><button type="button" data-go="score">Add a venture</button></p></div>';
    $('#legend').innerHTML = '';
    return;
  }
  const small = window.innerWidth < 700;
  const W = small ? 360 : 760, H = small ? 420 : 520, m = small ? { l: 36, r: 12, t: 12, b: 38 } : { l: 50, r: 20, t: 20, b: 44 };
  const x = (rr) => m.l + (rr / 130) * (W - m.l - m.r), y = (ov) => H - m.b - (ov / 10) * (H - m.t - m.b);
  const pts = data.ventures.filter(mine).map((v) => ({ v, r: result(v) })).filter((p) => p.r);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Portfolio map">`;
  s += `<rect x="${x(85)}" y="${y(10)}" width="${x(130) - x(85)}" height="${y(7) - y(10)}" fill="${QCOL.rising_star}" opacity=".08"/>`;
  s += `<line x1="${x(85)}" x2="${x(85)}" y1="${y(0)}" y2="${y(10)}" stroke="currentColor" stroke-dasharray="4" opacity=".4"/><line x1="${x(0)}" x2="${x(130)}" y1="${y(7)}" y2="${y(7)}" stroke="currentColor" stroke-dasharray="4" opacity=".4"/>`;
  s += `<text class="q" x="${x(2)}" y="${y(9.6)}">Promising Concept</text><text class="q" x="${x(128)}" y="${y(9.6)}" text-anchor="end">Rising Star</text><text class="q" x="${x(2)}" y="${y(0.4)}">Niche Opportunity</text><text class="q" x="${x(128)}" y="${y(0.4)}" text-anchor="end">Safe Play</text>`;
  for (let i = 0; i <= 130; i += small ? 20 : 10) s += `<text x="${x(i)}" y="${H - m.b + 16}" text-anchor="middle">${i}</text>`;
  for (let i = 0; i <= 10; i += 2) s += `<text x="${m.l - 8}" y="${y(i) + 4}" text-anchor="end">${i}</text>`;
  s += `<text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle">Risk Reduction (0–130) →</text><text transform="rotate(-90)" x="${-(H - m.b) / 2}" y="11" text-anchor="middle">Opportunity Value (0–10) →</text>`;
  // Phones get numbered dots with the names listed underneath; wider screens label each dot.
  const placed = [];
  pts.forEach(({ v, r }, i) => {
    const title = `<title>${esc(v.name)}: RR ${r.rr.toFixed(0)}, OV ${r.ov.toFixed(1)}, ${QNAME[r.q]} (${r.n} assessment${r.n > 1 ? 's' : ''})</title>`;
    let label;
    if (small) label = `<text class="dotnum" x="${x(r.rr)}" y="${y(r.ov) + 3.5}" text-anchor="middle">${i + 1}</text>`;
    else { let dy = 4; while (placed.some((q) => Math.abs(q.x - x(r.rr)) < 90 && Math.abs(q.y - (y(r.ov) + dy)) < 13)) dy += 13; placed.push({ x: x(r.rr), y: y(r.ov) + dy }); const left = r.rr > 105; label = `<text x="${x(r.rr) + (left ? -11 : 11)}" y="${y(r.ov) + dy}" text-anchor="${left ? 'end' : 'start'}">${esc(v.name)}</text>`; }
    s += `<g data-id="${esc(v.id)}"><circle class="dot" cx="${x(r.rr)}" cy="${y(r.ov)}" r="${small ? 10 : 8}" fill="${QCOL[r.q]}">${title}</circle>${label}</g>`;
  });
  $('#chartwrap').innerHTML = s + '</svg>';
  const unscored = data.ventures.filter(mine).length - pts.length;
  $('#legend').innerHTML = `<h2 class="section-title">${pts.length} on the map</h2>` + Object.keys(QNAME).map((q) => `<div><span class="q-${q}">●</span> ${QNAME[q]}: ${pts.filter((p) => p.r.q === q).length}</div>`).join('') +
    (small && pts.length ? `<ol class="maplist">${pts.map((p) => `<li><button type="button" data-open="${esc(p.v.id)}">${esc(p.v.name)}</button></li>`).join('')}</ol>` : '') +
    `<p><button id="svgdl" type="button">Download map (SVG)</button></p><p class="muted small">${unscored} not yet fully scored (need OV and all 13 Desirability, Viability, Feasibility and Adaptability items). Tap a dot to open it.</p>`;
  $('#svgdl').onclick = () => { const svg = $('#chartwrap svg').cloneNode(true); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.setAttribute('width', W); svg.setAttribute('height', H);
    // The saved picture carries its own colours as attributes, so it looks right outside the app.
    svg.querySelectorAll('text').forEach((t) => { t.setAttribute('font-family', 'Georgia, serif'); t.setAttribute('font-size', t.classList.contains('q') ? '13' : '11'); t.setAttribute('fill', t.classList.contains('dotnum') ? '#fff' : '#3E2A20'); });
    svg.querySelectorAll('line').forEach((l) => l.setAttribute('stroke', '#3E2A20'));
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', '#FBF5EC'); svg.insertBefore(bg, svg.firstChild);
    downloadText(new XMLSerializer().serializeToString(svg), 'portfolio-map.svg', 'image/svg+xml'); };
  $('#chartwrap').querySelectorAll('g[data-id]').forEach((g) => g.addEventListener('click', () => { current = g.dataset.id; go('score'); }));
}

function renderInventors() {
  const names = inventors(), el = $('#inventors');
  const card = (name, vs) => `<div class="card"><h3>${esc(name)}</h3>` + (vs.length ? '<table>' + vs.map((v) => {
    const matches = v.assessments.filter((x) => normName(x.by) === normName(name) && matchScoreFilter(x)).map((x) => ({ x, r: E.readiness(x.scores) }));
    if (!matches.length) return `<tr><td><a href="#" data-open="${esc(v.id)}">${esc(v.name)}</a></td><td class="n">–</td><td class="n"></td><td>not scored</td></tr>`;
    return matches.map(({ x, r }) => `<tr><td><a href="#" data-open="${esc(v.id)}">${esc(v.name)}</a>${isVer(x) ? ' <span class="tag">verified</span>' : ''}</td><td class="n">${r.rr !== null ? r.rr + '/130' : '–'}</td><td class="n">${r.ov !== null ? 'OV ' + r.ov : ''}</td><td>${r.quadrant ? esc(r.quadrantName) : `${r.answered}/17 scored`}</td></tr>`).join('');
  }).join('') + '</table>' : '<span class="muted">No ventures</span>') + '</div>';
  const unassigned = data.ventures.filter((v) => !v.inventors.length);
  el.innerHTML = `<p class="muted">Each inventor's own scores for the ventures they are on. Add inventors to a venture in "Score a venture".</p><div class="grid">` +
    names.map((n) => card(n, data.ventures.filter((v) => v.inventors.some((x) => normName(x) === normName(n)) || v.assessments.some((a) => normName(a.by) === normName(n) && matchScoreFilter(a))))).join('') +
    `<div class="card"><h3>No inventor assigned (${unassigned.length})</h3>${unassigned.map((v) => `<div><a href="#" data-open="${esc(v.id)}">${esc(v.name)}</a></div>`).join('')}</div></div>`;
}

function inviteLink(v) {
  const to = String(settings().to || '');
  const parts = [];
  if (v) parts.push('id=' + encodeURIComponent(v.id), 'name=' + encodeURIComponent(v.name.slice(0, 120)), 'cu=' + encodeURIComponent(v.cu));
  if (UP_MAIL.test(to)) parts.push('to=' + encodeURIComponent(to));
  // After the # sign, so the web host never receives these details.
  return new URL('./', window.location.href).href.split('#')[0] + (parts.length ? '#' + parts.join('&') : '');
}
async function copyLink(link, msg) {
  try { await navigator.clipboard.writeText(link); msg.textContent = 'Link copied. Paste it into your email to the inventor.' + (settings().to ? '' : ' Tip: set your return email under Data & links.'); }
  catch (e) { window.prompt('Copy this link:', link); }
}
const cuOptions = () => '<option value="">–</option>' + CARD.lists.cus.map((c) => `<option>${esc(c)}</option>`).join('');
const addForm = () => `<div class="panel"><h3>Add a venture</h3><div class="row"><label>Venture name <input id="newName" maxlength="120"></label><label>University <select id="newCu">${cuOptions()}</select></label><button id="addV" type="button">Add venture</button></div><div id="addMsg" class="small"></div></div>`;
function wireAdd() {
  $('#addV').onclick = () => {
    const name = cap($('#newName').value, 120);
    if (!name) { $('#addMsg').textContent = 'Type the venture name first.'; return; }
    if (!loaded) { $('#addMsg').textContent = 'Saving is off until the saved data is fixed.'; return; }
    const v = { id: nextNewId(), name, cu: $('#newCu').value, trl: '', stage: '', cluster: '', pathway: '', ip: '', source: '', notes: '', inventors: [], assessments: [] };
    data.ventures.push(v); current = v.id; save(); renderScore();
  };
}

function keepOrigin(v, a) {
  const old = v.assessments.find((x) => sameSlot(x, a));
  if (!old) return;
  if (old.email) a.email = old.email;
  if (sameScores(old.scores, a.scores)) { if (old.selfSubmitted) a.selfSubmitted = true; if (old.submittedAt && old.date === a.date) a.submittedAt = old.submittedAt; }
}
function renderScore() {
  const el = $('#score');
  const v = data.ventures.find((x) => x.id === current) || data.ventures[0];
  if (!v) { el.innerHTML = addForm(); wireAdd(); return; }
  current = v.id;
  const dl = `<datalist id="names">${inventors().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
  el.innerHTML = `${dl}<div class="row"><label>Venture <select id="vsel">${data.ventures.map((x) => `<option value="${esc(x.id)}"${x.id === v.id ? ' selected' : ''}>${esc(x.name)} (${esc(x.cu)})</option>`).join('')}</select></label>
    <label>Inventors (comma-separated) <input id="invs" value="${esc(v.inventors.join(', '))}"></label></div>
    <p class="muted">ID: <b>${esc(v.id)}</b> · ${esc(v.cluster)} · ${esc(v.pathway)} · TRL ${esc(v.trl)} · ${esc(v.ip)} ${safeUrl(v.source) ? '· <a target="_blank" rel="noopener" href="' + esc(safeUrl(v.source)) + '">source</a>' : ''}</p>
    <p class="actions"><button id="invite" type="button" class="primary">Copy invite link for this venture</button><button id="delV" type="button" class="danger">Delete venture</button></p><div id="inviteMsg" class="small"></div>
    <h2 class="section-title">Existing assessments</h2>${v.assessments.length ? '<div class="scroll"><table><tr><th>By</th><th>Type</th><th>Date</th><th>RR</th><th>OV</th><th>Quadrant</th><th></th></tr>' + v.assessments.map((a, i) => { const r = E.readiness(a.scores); return `<tr><td>${esc(a.by)}</td><td>${esc(typeLabel(a))}</td><td>${esc(a.date)}</td><td class="n">${r.rr ?? '–'}</td><td class="n">${r.ov ?? '–'}</td><td>${esc(r.quadrantName || r.answered + '/17')}</td><td><button data-edit="${i}">Edit</button> <button data-del="${i}">Delete</button></td></tr>`; }).join('') + '</table></div>' : '<p class="muted">None yet.</p>'}
    <h2 class="section-title">New or updated assessment</h2><div class="row"><label>Scored by <input id="by" list="names" placeholder="inventor name"></label><label>Date <input id="date" type="date" value="${new Date().toISOString().slice(0, 10)}"></label><label class="inlinecheck"><input type="checkbox" id="verified"> TTBDO verified assessment</label></div>
    <div id="items"></div><div class="row"><textarea id="note" rows="3" placeholder="Evidence behind these scores"></textarea></div>
    <div id="live" class="card"></div><div class="row"><button id="saveA" type="button" class="primary">Save assessment</button><span class="muted">Saving with the same name updates that person's assessment (earlier version kept in history; verified and non-verified are kept separately).</span></div>${addForm()}`;
  wireAdd();
  $('#invite').onclick = () => copyLink(inviteLink(v), $('#inviteMsg'));
  $('#delV').onclick = () => { if (confirm(`Delete "${v.name}" and all its assessments? This cannot be undone.`)) { data.ventures = data.ventures.filter((x) => x !== v); current = null; save(); fillWho(); renderScore(); } };
  let lens = '';
  $('#items').innerHTML = E.READINESS_ITEMS.map((it) => { const h = it.lens !== lens ? `<div class="lens">${esc(E.READINESS_LENSES[lens = it.lens].name)}</div>` : ''; return `${h}<div class="item"><span title="${esc(it.action)}">${it.code} ${esc(it.label)}</span><select aria-label="${it.code} score" data-s="${it.code}"><option value="">–</option>${[0, 2, 4, 6, 8, 10].map((n) => `<option>${n}</option>`).join('')}</select></div>`; }).join('');
  const read = () => { const sc = {}; $('#items').querySelectorAll('select').forEach((s) => { if (s.value !== '') sc[s.dataset.s] = Number(s.value); }); return sc; };
  const live = () => { const r = E.readiness(read()); $('#live').innerHTML = `<b>${r.answered}/17 scored</b> · RR ${r.rr ?? '–'}/130 · OV ${r.ov ?? '–'} · <b>${esc(r.quadrantName || 'no quadrant yet')}</b>${r.gaps.length ? '<br><span class="muted">Evidence gaps: ' + r.gaps.map((g) => g.code + ' ' + esc(g.label)).join(', ') + '</span>' : ''}`; };
  const fill = (a) => { $('#by').value = a ? a.by : ''; $('#date').value = a ? a.date : $('#date').value; $('#note').value = a ? a.note || '' : ''; $('#verified').checked = Boolean(a && a.verified); $('#items').querySelectorAll('select').forEach((s) => { s.value = a && a.scores[s.dataset.s] !== undefined ? a.scores[s.dataset.s] : ''; }); live(); };
  $('#items').addEventListener('change', live); live();
  $('#vsel').onchange = (e) => { current = e.target.value; renderScore(); };
  $('#invs').onchange = (e) => { v.inventors = dedupeNames(e.target.value.split(',')); save(); fillWho(); };
  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => fill(v.assessments[b.dataset.edit])));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { if (confirm('Delete this assessment?')) { v.assessments.splice(b.dataset.del, 1); save(); renderScore(); } }));
  $('#saveA').onclick = () => {
    const by = $('#by').value.trim(); if (!by) return alert('Enter who scored this.');
    const a = { by, date: $('#date').value, scores: read(), note: $('#note').value.trim() };
    if ($('#verified').checked) a.verified = true;
    keepOrigin(v, a);
    putAssessment(v, a, { isImport: false });
    addInventor(v, by);
    save(); fillWho(); renderScore();
  };
}

function renderTable() {
  const who = $('#who').value;
  const rows = data.ventures.filter(mine).map((v) => ({
    v,
    r: result(v),
    vr: verifiedResult(v),
    count: v.assessments.filter((a) => (!who || normName(a.by) === normName(who)) && matchScoreFilter(a)).length,
  }));
  $('#table').innerHTML = '<table><tr><th>ID</th><th>Venture</th><th>University</th><th>Cluster</th><th>TRL</th><th>Inventors</th><th>Assessments</th><th>RR</th><th>OV</th><th>Quadrant</th><th>Verified</th></tr>' +
    rows.map(({ v, r, vr, count }) => `<tr><td>${esc(v.id)}</td><td><a href="#" data-open="${esc(v.id)}">${esc(v.name)}</a></td><td>${esc(v.cu)}</td><td>${esc(v.cluster)}</td><td>${esc(v.trl)}</td><td>${esc(v.inventors.join(', '))}</td><td class="n">${count}</td><td class="n">${r ? r.rr.toFixed(0) : '–'}</td><td class="n">${r ? r.ov.toFixed(1) : '–'}</td><td>${r ? `<span class="tag q-${r.q}">${QNAME[r.q]}</span>` : '<span class="muted">not fully scored</span>'}</td><td>${vr ? `<span class="tag q-${vr.q}">${QNAME[vr.q]}</span>` : '–'}</td></tr>`).join('') + '</table>';
}

function csvCell(v) {
  let s = String(v ?? '');
  if (typeof v !== 'number' && /^(?:[\t\r]|\s*[=+\-@])/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function csv() {
  const codes = E.READINESS_ITEMS.map((i) => i.code);
  const lines = [['venture_id', 'venture', 'university', 'cluster', 'trl', 'scored_by', 'date', ...codes, 'rr', 'ov', 'quadrant', 'type'].join(',')];
  for (const v of data.ventures) for (const a of v.assessments) { const r = E.readiness(a.scores); lines.push([v.id, v.name, v.cu, v.cluster, v.trl, a.by, a.date, ...codes.map((c) => a.scores[c] ?? ''), r.rr ?? '', r.ov ?? '', r.quadrantName, assessmentType(a)].map(csvCell).join(',')); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })); a.download = 'venture-assessments.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}


// ---- Import inventor submissions (files made by dist/inventor-form.html) ----
const cap = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
function cleanSubmission(o) {
  if (!o || o.kind !== 'ttbdo-venture-submission' || !o.venture || !o.inventor) throw new Error('not a TTBDO submission file');
  const rawId = cap(o.venture.id, 20);
  const id = /^[A-Za-z0-9_-]{1,20}$/.test(rawId) ? rawId : '';
  const venture = { id, name: cap(o.venture.name, 120), cu: cap(o.venture.cu, 60), trl: cap(o.venture.trl, 2), cluster: cap(o.venture.cluster, 100), pathway: cap(o.venture.pathway, 60), ip: cap(o.venture.ip, 40) };
  const by = cap(o.inventor.name, 120);
  if (!venture.name || !by) throw new Error('missing venture or inventor name');
  const scores = {}; for (const it of E.READINESS_ITEMS) { const n = E.scoreOf(o.scores && o.scores[it.code]); if (n !== null) scores[it.code] = n; }
  const co = Array.isArray(o.inventor.coInventors) ? o.inventor.coInventors.slice(0, 20).map((n) => cap(n, 120)).filter(Boolean) : [];
  const submittedAt = validIsoTs(o.submittedAt);
  const date = typeof o.created === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.created) ? o.created : (submittedAt ? submittedAt.slice(0, 10) : new Date().toISOString().slice(0, 10));
  const limit = Date.now() + 2 * 86400000;
  if (Date.parse(date) > limit || (submittedAt && Date.parse(submittedAt) > limit)) throw new Error('dated in the future: ask the inventor to correct their device date and send it again');
  return { venture, by, email: cap(o.inventor.email, 120), co, scores, note: cap(o.note, 1500), date, submittedAt };
}
function nextNewId() {
  const max = data.ventures.reduce((m, x) => {
    const mt = /^NEW-(\d+)$/.exec(String(x.id || ''));
    return mt ? Math.max(m, Number(mt[1])) : m;
  }, data.lastNew || 0);
  data.lastNew = max + 1;
  return 'NEW-' + String(max + 1).padStart(2, '0');
}
function mergeSubmission(c) {
  const key = (x) => normText(x.name) + '|' + normText(x.cu);
  const notes = [];
  let v = null;
  if (c.venture.id) {
    v = data.ventures.find((x) => String(x.id || '').toLowerCase() === c.venture.id.toLowerCase());
    if (v) {
      if (normText(v.name) !== normText(c.venture.name)) notes.push(`matched ID ${v.id} (name differs: "${v.name}" vs "${c.venture.name}")`);
    }
  }
  if (!v) {
    v = data.ventures.find((x) => key(x) === key(c.venture));
    if (c.venture.id) {
      notes.push(v ? `unknown ID ${c.venture.id}, fell back to name+university (${v.id})` : `unknown ID ${c.venture.id}, fell back to name+university (created new)`);
    }
  }
  const isNew = !v;
  if (!v) {
    v = { id: nextNewId(), name: c.venture.name, cu: c.venture.cu, trl: c.venture.trl, stage: '', cluster: c.venture.cluster, pathway: c.venture.pathway, ip: c.venture.ip, source: '', notes: 'Self-submitted by inventor; to be verified with them.', inventors: [], assessments: [] };
    data.ventures.push(v);
  }
  let invAdded = false;
  for (const n of [c.by, ...c.co]) if (addInventor(v, n)) invAdded = true;
  const next = { by: c.by, email: c.email, date: c.date, scores: c.scores, note: c.note, selfSubmitted: true };
  if (c.submittedAt) next.submittedAt = c.submittedAt;
  const status = putAssessment(v, next, { isImport: true });
  const r = E.readiness(c.scores);
  const tag = isNew ? 'NEW' : status === 'updated' ? 'UPDATED (earlier answers were kept)' : status === 'older' ? 'OLDER (kept the newer answers)' : status === 'unchanged' ? 'UNCHANGED' : 'ADDED';
  const noteStr = notes.length ? ' [' + notes.join('; ') + ']' : '';
  const line = `${tag}: ${c.venture.name} (${c.by}) → ${r.quadrantName || r.answered + '/17 answered, not mappable yet'}${r.rr !== null ? ' · RR ' + r.rr + ' · OV ' + r.ov : ''}${noteStr}`;
  return { line, changed: isNew || invAdded || status !== 'unchanged', status: isNew ? 'new' : status };
}
function splitJson(t) {
  const out = []; let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"' && depth > 0) inStr = true; else if (c === '{') { if (depth++ === 0) start = i; } else if (c === '}' && depth > 0 && --depth === 0) out.push(t.slice(start, i + 1)); }
  return out;
}
const subSortKey = (sub) => String(sub.date || '') + '|' + (validIsoTs(sub.submittedAt) || '');
function importBatch(texts, skipped = []) {
  sync();
  if (!loaded) { const o = $('#impout'); if (o) o.textContent = 'Saving is off until the saved data is fixed, so nothing was imported.'; return null; }
  const valid = [], bad = [], log = [];
  for (const [label, t] of texts) {
    const parts = splitJson(String(t ?? ''));
    if (!parts.length) { bad.push({ label, error: 'no submission found' }); continue; }
    for (const p of parts) {
      try { valid.push({ label, sub: cleanSubmission(JSON.parse(p)) }); }
      catch (e) { bad.push({ label, error: e.message }); }
    }
  }
  valid.sort((a, b) => subSortKey(a.sub).localeCompare(subSortKey(b.sub)) || a.label.localeCompare(b.label));
  const counts = { new: 0, added: 0, updated: 0, older: 0, unchanged: 0, bad: bad.length, skipped: skipped.length };
  let anyChanged = false;
  for (const item of valid) {
    const res = mergeSubmission(item.sub);
    if (counts[res.status] !== undefined) counts[res.status]++;
    if (res.changed) anyChanged = true;
    log.push('✔ ' + item.label + ': ' + res.line);
  }
  for (const b of bad) log.push('✘ ' + b.label + ': ' + b.error);
  for (const s of skipped) log.push('⊘ ' + s.name + ': skipped (' + s.reason + ')');
  log.push(`Summary: ${counts.new} new, ${counts.added} added, ${counts.updated} updated, ${counts.older} older, ${counts.unchanged} unchanged, ${counts.bad} bad, ${counts.skipped} skipped.${anyChanged ? '' : ' No changes.'}`);
  if (anyChanged) { if (!save()) log.push('NOT SAVED: see the warning at the top, then import again.'); fillWho(); }
  const out = $('#impout');
  if (out) out.innerHTML = log.map((l) => `<div>${esc(l)}</div>`).join('');
  return { counts, anyChanged, log };
}
function importTexts(texts) { return importBatch(texts, []); }

async function importFiles(files) {
  const texts = [], skipped = [];
  for (const f of [...files].slice(0, 500)) {
    if (f.size > MAX_IMPORT_BYTES) skipped.push({ name: f.name, reason: 'larger than 1 MB' });
    else texts.push([f.name, await f.text()]);
  }
  importBatch(texts, skipped);
}
function replaceData(next) {
  const old = readKey(STORE), older = readKey(PREVIOUS), text = JSON.stringify(next);
  if (old !== null && !writeKey(PREVIOUS, old)) return false;
  if (!writeKey(STORE, text)) { if (older !== null) writeKey(PREVIOUS, older); return false; }
  seen = text; data = next; loaded = true; current = null; clearBanner(); fillWho();
  return true;
}
async function restoreFile(file) {
  const msg = () => $('#dataMsg');
  if (!file) return;
  let next;
  try {
    if (file.size > MAX_BACKUP_BYTES) throw new Error('That file is larger than 5 MB.');
    next = cleanData(JSON.parse(await file.text()));
  } catch (e) { msg().textContent = e instanceof SyntaxError ? 'That file is not a backup: it could not be read.' : e.message; return; }
  if ((data.ventures.length || !loaded) && !confirm(`Replace the ${loaded ? data.ventures.length + ' venture(s)' : 'unreadable data'} on this device with the ${next.ventures.length} venture(s) in this file?`)) return;
  const ok = replaceData(next);
  renderImport();
  msg().textContent = ok ? `Restored ${next.ventures.length} venture(s).` : 'Could not save on this device, so nothing was changed.';
}
function renderImport() {
  const s = settings(), hasPrev = readKey(PREVIOUS) !== null;
  $('#import').innerHTML = `<div class="panel"><h3>Invite inventors</h3>
      <label>Return email (UP address) <input id="toMail" type="email" maxlength="120" placeholder="name@up.edu.ph" value="${esc(s.to || '')}"></label>
      <p class="actions"><button id="general" type="button" class="primary">Copy general invite link</button></p>
      <p class="small muted">For a venture already listed, use "Copy invite link" under Ventures. The link fills in the venture name, and your email if set here.</p><div id="linkMsg" class="small"></div></div>
    <div class="panel"><h3>Import inventor submissions</h3>
      <label>Choose submission files <input type="file" id="impfiles" accept=".json,.txt,application/json,text/plain" multiple></label>
      <p><label>Or paste the submission text <textarea id="imptext" rows="3"></textarea></label></p>
      <p class="actions"><button id="impgo" type="button">Import pasted text</button></p><div id="impout" class="log"></div>
      <p class="small muted">A venture already listed (same Venture ID, or same name and university) gets the assessment added; otherwise it is created as NEW-nn. Older files never overwrite newer answers.</p></div>
    <div class="panel"><h3>Backup and move between devices</h3>
      <p class="small">Data is only on this device and does not sync. Clearing browser data erases it, so keep a backup. To move it, download a backup here and restore it on the other device.</p>
      <p class="actions"><button id="backup" type="button" class="primary">Download backup</button>${hasPrev ? '<button id="undo" type="button">Bring back the data replaced by the last restore</button>' : ''}<button id="erase" type="button" class="danger">Erase all data on this device</button></p>
      <label>Restore from a backup (replaces what is here) <input type="file" id="restore" accept=".json,application/json"></label>
      <p class="small">${s.unsaved ? '<b>There are changes since your last backup.</b>' : s.lastBackup ? 'Last backup: ' + esc(s.lastBackup) : 'No backup yet.'}</p><div id="dataMsg" class="small" role="status"></div></div>`;
  $('#toMail').onchange = (e) => {
    const to = e.target.value.trim();
    if (to && !UP_MAIL.test(to)) { $('#linkMsg').textContent = 'Use a UP address (ending in up.edu.ph). Links only accept those.'; return; }
    setSetting('to', to); $('#linkMsg').textContent = to ? 'Saved on this device.' : 'Removed.';
  };
  $('#general').onclick = () => copyLink(inviteLink(null), $('#linkMsg'));
  $('#impfiles').onchange = async (e) => { await importFiles(e.target.files); e.target.value = ''; };
  $('#impgo').onclick = () => { if ($('#imptext').value.trim()) { importTexts([['pasted text', $('#imptext').value]]); $('#imptext').value = ''; } };
  $('#backup').onclick = () => {
    const raw = loaded ? JSON.stringify(data, null, 1) : String(readKey(STORE) || '');
    downloadText(raw, backupName()); setSetting('unsaved', false); setSetting('lastBackup', new Date().toISOString().slice(0, 10));
    $('#dataMsg').textContent = 'Backup saved to your Downloads. Keep it somewhere private.';
  };
  $('#restore').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; await restoreFile(f); };
  if (hasPrev) $('#undo').onclick = () => {
    let prev; try { prev = cleanData(JSON.parse(readKey(PREVIOUS))); } catch (e) { $('#dataMsg').textContent = 'The earlier data could not be read.'; return; }
    if (!confirm(`Bring back the earlier ${prev.ventures.length} venture(s)?`)) return;
    const ok = replaceData(prev); renderImport(); $('#dataMsg').textContent = ok ? 'Earlier data brought back.' : 'Could not save, so nothing was changed.';
  };
  $('#erase').onclick = () => {
    if (!confirm('Erase every venture and score on this device, including the earlier copy? This cannot be undone.')) return;
    const ok = [STORE, PREVIOUS, SETTINGS].map(dropKey).every(Boolean);
    load(); if (ok) $('#dataMsg').textContent = 'All data erased from this device.';
  };
}

function go(t) { tab = t; document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); ['map', 'inventors', 'score', 'table', 'import'].forEach((id) => ($('#' + id).hidden = id !== t)); render(); }
function render() { $('#filters').hidden = tab === 'score' || tab === 'import'; ({ map: renderMap, inventors: renderInventors, score: renderScore, table: renderTable, import: renderImport })[tab](); }
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => go(b.dataset.tab)));
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-open]'); if (a) { e.preventDefault(); current = a.dataset.open; go('score'); return; }
  const g = e.target.closest('button[data-go]'); if (g) go(g.dataset.go);
});
$('#who').onchange = $('#scoreFilter').onchange = $('#mode').onchange = render; $('#csv').onclick = csv;
let wasSmall = window.innerWidth < 700;
window.addEventListener('resize', () => { const s = window.innerWidth < 700; if (s !== wasSmall) { wasSmall = s; if (tab === 'map') renderMap(); } });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
load();
