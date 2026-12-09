'use strict';
// Run: NODE_PATH=<folder with playwright>/node_modules node test/test.js   (CHROME=<path> to pick a browser)
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'vm-shots-'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/venture-map\//, '/');
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, path.normalize(p));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});

(async () => {
  // ---------- scoring matches Imbento ----------
  const mine = require('../scoring.js'), src = path.join(ROOT, '..', 'imbento', 'engine.js');
  if (fs.existsSync(src)) {
    const theirs = require(src);
    let same = true;
    for (let i = 0; i < 5000; i++) {
      const sc = {}; for (const it of mine.READINESS_ITEMS) if (Math.random() > .1) sc[it.code] = [0, 2, 4, 6, 8, 10, 7, 11, -1, '4', 'x'][Math.floor(Math.random() * 11)];
      if (JSON.stringify(mine.readiness(sc)) !== JSON.stringify(theirs.readiness(sc))) same = false;
    }
    ok('scoring: identical to imbento/engine.js on 5,000 inputs', same);
  }
  // ---------- the offline list covers every published file ----------
  const sw = read('sw.js');
  const published = ['index.html', 'map.html', 'theme.css', 'scoring.js', 'data.js', 'form.js', 'map.js', 'pwa.js', 'manifest.webmanifest', ...fs.readdirSync(path.join(ROOT, 'fonts')).filter((f) => f.endsWith('.woff2')).map((f) => 'fonts/' + f), ...fs.readdirSync(path.join(ROOT, 'icons')).map((f) => 'icons/' + f)];
  ok('offline list has every file', published.every((f) => sw.includes(`'${f}'`)), published.filter((f) => !sw.includes(`'${f}'`)));
  ok('offline version matches the files (run: node test/stamp.js)', sw.includes(`'${require('./stamp.js').version()}'`));
  // ---------- nothing private in the published files ----------
  const all = published.filter((f) => /\.(html|js|css|webmanifest)$/.test(f)).map(read).join('\n') + read('README.md');
  ok('no email address in published files', !/[A-Za-z0-9._%+-]+@(?!font-face)[A-Za-z0-9-]+\.(com|ph)\b/.test(all.replace(/name@up\.edu\.ph/g, '')));
  const real = path.join(ROOT, '..', 'imbento-portfolio', 'data', 'ventures.json');
  const realData = fs.existsSync(real) ? JSON.parse(fs.readFileSync(real, 'utf8')) : null;
  if (realData) {
    const words = realData.ventures.flatMap((v) => [v.name, v.source, v.notes, ...v.inventors]).filter((w) => w && w.length > 3);
    ok('no real venture name, inventor, source or note in published files', words.every((w) => !all.toLowerCase().includes(w.toLowerCase())));
  }

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/venture-map/`;
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const errors = [], offsite = [];
  const newCtx = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, ...opts });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    ctx.on('request', (r) => { if (!r.url().startsWith(BASE) && !/^(blob|data|mailto):/.test(r.url())) offsite.push(r.url()); });
    ctx.on('page', (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) errors.push(m.text()); }); p.on('dialog', (d) => d.accept()); });
    return ctx;
  };
  const noOverflow = async (p, name) => { const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); const wide = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.scroll,.grid .card,svg')).map((e) => e.tagName + '#' + e.id + '.' + e.className).slice(0, 5)); ok('fits the screen: ' + name, o <= 0 && !wide.length, { o, wide }); };
  const downloadOf = async (p, selector) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(selector)]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') }; };

  // ---------- questionnaire ----------
  const ctx = await newCtx({ viewport: { width: 360, height: 740 } });
  const f = await ctx.newPage();
  await f.goto(BASE + '#id=NEW-07&name=' + encodeURIComponent('<img src=x onerror=window.pwn=1>Dryer') + '&cu=' + encodeURIComponent('UP Manila') + '&to=thief%40evil.example');
  ok('link: venture details filled in', await f.inputValue('#f-id') === 'NEW-07' && await f.inputValue('#f-cu') === 'UP Manila' && (await f.inputValue('#f-name')).includes('Dryer'));
  ok('link: non-UP return address refused (falls back to the default)', await f.evaluate(() => SEND_TO) === 'jpechardo@up.edu.ph');
  for (const bad of ['a@up.edu.ph.evil.com', 'a@fakeup.edu.ph', 'a@up.edu.ph,b@evil.com', 'a@up.edu.ph?bcc=b@evil.com']) ok('link: refuses ' + bad, await f.evaluate((b) => cleanLink({ to: b }).to, bad) === '');
  await f.goto(BASE + '#id=NEW-07&name=Test%20Dryer&cu=UP%20Manila&to=jpechardo%40up.edu.ph'); await f.waitForFunction(() => document.querySelector('#f-name').value === 'Test Dryer');
  ok('link: the default return address is accepted', await f.evaluate(() => SEND_TO) === 'jpechardo@up.edu.ph');
  ok('link: another up.edu.ph address is ignored', await f.evaluate(() => cleanLink({ to: 'someone.else@up.edu.ph' }).to) === '' && await f.evaluate(() => SEND_TO) === 'jpechardo@up.edu.ph');
  ok('button reads Send it to Pech', (await f.textContent('#mail')).trim() === 'Send it to Pech');
  { const bctx = await newCtx({ viewport: { width: 360, height: 740 } }); const bare = await bctx.newPage(); await bare.goto(BASE + 'index.html'); // no invite link at all
    ok('bare link: return address is the default', await bare.evaluate(() => SEND_TO) === 'jpechardo@up.edu.ph');
    ok('bare link: page says where answers go', (await bare.textContent('#how')).includes('jpechardo@up.edu.ph') && (await bare.textContent('#how')).includes('Send it to Pech'));
    { const planted = await bctx.newPage(); await planted.goto(BASE + 'index.html'); // a stale or planted saved address must not stick
      await planted.evaluate(() => localStorage.setItem('ttbdo-venture-form-link', JSON.stringify({ to: 'someone.else@up.edu.ph' }))); await planted.reload();
      ok('planted saved return address is ignored', await planted.evaluate(() => SEND_TO) === 'jpechardo@up.edu.ph' && (await planted.textContent('#how')).includes('jpechardo@up.edu.ph') && !(await planted.textContent('#how')).includes('someone.else')); }
    await bctx.close(); }
  await f.screenshot({ path: path.join(SHOTS, 'form-intro.png') }); await noOverflow(f, 'intro');
  await f.click('#next'); await noOverflow(f, 'venture');
  await f.selectOption('#f-path', 'Technology Licensing');
  const expectedPathHelp = await f.evaluate(() => OPTION_HELP.pathway['Technology Licensing']);
  ok('venture: pathway hint shows OPTION_HELP line', (await f.textContent('#h-path')) === expectedPathHelp && expectedPathHelp.length > 0);
  ok('venture: What do these mean lists exist for all four selects', await f.evaluate(() => ['#d-trl', '#d-cluster', '#d-path', '#d-ip'].every((id) => { const d = document.querySelector(id); return d && d.querySelector('summary') && d.querySelector('summary').textContent.trim() === 'What do these mean?' && d.querySelectorAll('dt').length > 0 && d.querySelectorAll('dt').length === d.querySelectorAll('dd').length; })));
  await noOverflow(f, 'venture with hint');
  await f.click('#next');
  await f.fill('#f-by', 'Test Inventor'); await f.fill('#f-email', 'inventor@example.com'); await f.click('#next');
  for (let i = 0; i < 17; i++) {
    const s = f.locator(`[data-step="q${i}"]`);
    await s.locator('.opt').nth(4).click();
    if (i === 3) { await noOverflow(f, 'question'); await f.screenshot({ path: path.join(SHOTS, 'form-question.png') }); }
    await f.click('#next');
  }
  ok('result: quadrant shown', (await f.textContent('#result')).includes('Rising Star'));
  await noOverflow(f, 'result'); await f.screenshot({ path: path.join(SHOTS, 'form-result.png'), fullPage: true });
  await f.click('#next');
  ok('send: #share, #dl, #cp do not exist', await f.locator('#share, #dl, #cp').count() === 0);
  ok('send: disabled before consent', await f.evaluate(() => document.querySelector('#mail').classList.contains('off') && !document.querySelector('#mail').hasAttribute('href')));
  await f.check('#f-consent');
  const mailHref = await f.getAttribute('#mail', 'href');
  ok('send: mail goes to jpechardo@up.edu.ph', mailHref.startsWith('mailto:jpechardo@up.edu.ph?subject='));
  const mailBody = new URL(mailHref).searchParams.get('body') || '';
  ok('send: mail body has greeting and result summary', mailBody.startsWith('Hello Pech,') && mailBody.split('\n').some((l) => l.startsWith('Result:')), mailBody.slice(0, 200));
  await noOverflow(f, 'send');
  const subMatch = mailBody.match(/\n-----\n([\s\S]*?)\n-----\n/);
  const sub = { name: 'submission.json', text: subMatch ? subMatch[1] : '' }, subObj = JSON.parse(sub.text);
  ok('send: submission has all 17 scores and consent', Object.keys(subObj.scores).length === 17 && subObj.consent === true && subObj.venture.id === 'NEW-07');
  await f.goto(BASE); // the installed app opens without the link
  ok('draft and link survive reopening without the link', await f.inputValue('#f-by') === 'Test Inventor' && await f.evaluate(() => Object.keys(ans).length) === 17);
  ok('consent is never remembered', !(await f.isChecked('#f-consent')));
  await f.click('#clear');
  await f.waitForLoadState('load'); await f.waitForFunction(() => typeof SEND_TO === 'string' && document.querySelector('#f-id').value === '');
  ok('clear removes answers', await f.inputValue('#f-by') === '' && await f.evaluate(() => Object.keys(ans).length) === 0);
  ok('clear in the installed app forgets the venture', await f.inputValue('#f-name') === '');
  await f.goto(BASE + '#id=K1&name=Kept'); await f.waitForFunction(() => document.querySelector('#f-id').value === 'K1'); await f.click('#clear');
  ok('clear with a link keeps its venture', await f.inputValue('#f-id') === 'K1' && await f.inputValue('#f-name') === 'Kept');
  ok('no injected script ran', !(await f.evaluate(() => window.pwn)));

  // ---------- staff map ----------
  const sctx = await newCtx({ viewport: { width: 360, height: 740 } });
  const m = await sctx.newPage();
  await m.goto(BASE + 'map.html');
  const stored = () => m.evaluate(() => JSON.parse(localStorage.getItem('venture-map-data-v1')));
  ok('map: starts empty', (await m.textContent('#chartwrap')).includes('No ventures yet'));
  await noOverflow(m, 'map empty');
  await m.click('#tabs [data-tab=import]');
  await m.fill('#toMail', 'x@gmail.com'); await m.dispatchEvent('#toMail', 'change');
  ok('map: non-UP return email refused', !(await m.evaluate(() => settings().to)));
  await m.fill('#toMail', 'test.address@up.edu.ph'); await m.dispatchEvent('#toMail', 'change');
  await m.click('#general');
  ok('map: general invite link', await m.evaluate(() => navigator.clipboard.readText()) === BASE + '#to=test.address%40up.edu.ph');
  await noOverflow(m, 'data and links'); await m.screenshot({ path: path.join(SHOTS, 'map-data.png'), fullPage: true });
  await m.click('#tabs [data-tab=score]');
  await m.fill('#newName', 'Alpha & Beta #1'); await m.selectOption('#newCu', 'UP Manila'); await m.click('#addV');
  ok('map: venture added and saved', (await stored()).ventures[0].id === 'NEW-01');
  await m.click('#invite');
  const link = await m.evaluate(() => navigator.clipboard.readText());
  ok('map: details only after the # sign', link.startsWith(BASE + '#id=NEW-01&name=Alpha%20%26%20Beta%20%231&cu=UP%20Manila&to='), link);
  const inv = await newCtx(), ip = await inv.newPage(); await ip.goto(link);
  ok('invite link round trip', await ip.inputValue('#f-name') === 'Alpha & Beta #1' && await ip.inputValue('#f-id') === 'NEW-01');
  await inv.close();
  await m.fill('#by', 'Reviewer'); for (const s of await m.locator('#items select').all()) await s.selectOption('6'); await m.check('#verified'); await m.click('#saveA');
  ok('map: assessment saved', (await stored()).ventures[0].assessments[0].verified === true);
  await noOverflow(m, 'ventures'); await m.screenshot({ path: path.join(SHOTS, 'map-venture.png'), fullPage: true });
  await m.click('#tabs [data-tab=import]');
  await m.setInputFiles('#impfiles', { name: sub.name, mimeType: 'application/json', buffer: Buffer.from(sub.text) });
  await m.waitForFunction(() => document.querySelector('#impout').textContent.includes('Summary'));
  ok('import: submission added', (await stored()).ventures.length === 2, await m.textContent('#impout'));
  await m.setInputFiles('#impfiles', { name: 'again.txt', mimeType: 'text/plain', buffer: Buffer.from(sub.text) });
  await m.waitForFunction(() => document.querySelector('#impout').textContent.includes('again.txt'));
  ok('import: same file twice changes nothing (.txt too)', (await m.textContent('#impout')).includes('No changes'));
  await m.setInputFiles('#impfiles', { name: 'big.json', mimeType: 'application/json', buffer: Buffer.alloc(1024 * 1024 + 1, 'a') });
  await m.waitForFunction(() => document.querySelector('#impout').textContent.includes('big.json'));
  ok('import: oversized file skipped', (await m.textContent('#impout')).includes('larger than 1 MB'));
  for (const tab of ['map', 'inventors', 'table']) { await m.click(`#tabs [data-tab=${tab}]`); await noOverflow(m, tab); await m.screenshot({ path: path.join(SHOTS, `map-${tab}.png`), fullPage: true }); }
  await m.click('#tabs [data-tab=map]');
  ok('map: two dots, numbered on a phone', await m.locator('#chartwrap g[data-id]').count() === 2 && await m.locator('.maplist li').count() === 2);
  const svg = await downloadOf(m, '#svgdl'); ok('map: SVG download', svg.text.includes('<svg') && svg.text.includes('Georgia'));
  const csv = await downloadOf(m, '#csv'); ok('map: CSV download', csv.text.split('\n').length === 3, csv.text);
  await m.setViewportSize({ width: 1280, height: 900 }); await m.waitForTimeout(200);
  ok('map: wide screens label the dots', await m.locator('.maplist li').count() === 0 && (await m.textContent('#chartwrap')).includes('Alpha'));
  await m.screenshot({ path: path.join(SHOTS, 'map-desktop.png'), fullPage: true });
  await m.setViewportSize({ width: 360, height: 740 });

  // backup, erase, restore, undo
  await m.click('#tabs [data-tab=import]');
  const backup = await downloadOf(m, '#backup');
  ok('backup holds everything', JSON.parse(backup.text).ventures.length === 2);
  await m.click('#erase');
  ok('erase removes data, earlier copy and settings', await m.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('venture-map-')).length) === 0);
  const restore = async (body, expect) => { await m.setInputFiles('#restore', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(body) }); await m.waitForFunction((e) => document.querySelector('#dataMsg').textContent.includes(e), expect); };
  await restore(backup.text, 'Restored 2');
  ok('restore gives back the same data', JSON.stringify(await stored()) === JSON.stringify(await m.evaluate((t) => cleanData(JSON.parse(t)), backup.text)));
  for (const [body, msg] of [['not json', 'could not be read'], ['{"ventures":5}', 'not a Venture Map'], ['null', 'not a Venture Map'], [sub.text, 'not a Venture Map']]) await restore(body, msg);
  ok('bad restore files change nothing', (await stored()).ventures.length === 2);
  const evil = '"><img src=x onerror=window.pwn=1>';
  await restore(JSON.stringify({ ventures: [null, 7, { id: evil, name: evil, cu: evil, source: 'javascript:window.pwn=1', inventors: [evil, 5, {}], assessments: [null, { by: evil, date: evil, scores: { OV: 10, D1: 'zz', __proto__: 1 }, note: evil }], history: 'x', trl: {}, extra: evil }, { id: 'A1', name: '=HYPERLINK(1)', inventors: 'no' }, { id: 'a1', name: 'dup' }] }), 'Restored 3');
  const clean = await stored();
  ok('hostile restore: ids repaired and unique', new Set(clean.ventures.map((v) => v.id.toLowerCase())).size === 3 && clean.ventures.every((v) => /^[A-Za-z0-9_-]{1,20}$/.test(v.id)) && !('extra' in clean.ventures[0]));
  for (const tab of ['map', 'inventors', 'score', 'table', 'import']) await m.click(`#tabs [data-tab=${tab}]`);
  await m.click('#tabs [data-tab=score]');
  ok('hostile restore: nothing ran, no markup injected', !(await m.evaluate(() => window.pwn)) && await m.locator('img').count() === 0 && await m.locator('a[href^="javascript"]').count() === 0);
  await m.click('#tabs [data-tab=import]'); await m.click('#undo');
  await m.waitForFunction(() => document.querySelector('#dataMsg').textContent.includes('brought back'));
  ok('undo returns the replaced data', (await stored()).ventures.length === 2);
  // deleted IDs are not reused
  await m.click('#tabs [data-tab=score]'); await m.fill('#newName', 'Gamma'); await m.click('#addV');
  const gid = (await stored()).ventures.at(-1).id; await m.click('#delV');
  ok('delete removes the venture', (await stored()).ventures.length === 2);
  await m.fill('#newName', 'Delta'); await m.click('#addV');
  ok('deleted ID is not reused', (await stored()).ventures.at(-1).id !== gid, gid);
  // two windows
  const m2 = await sctx.newPage(); await m2.goto(BASE + 'map.html'); await m2.click('#tabs [data-tab=score]'); await m2.fill('#newName', 'From window two'); await m2.click('#addV');
  await m.waitForTimeout(300); await m.fill('#newName', 'From window one'); await m.click('#addV');
  const names = (await stored()).ventures.map((v) => v.name);
  ok('two windows do not overwrite each other', names.includes('From window two') && names.includes('From window one'), names);
  await m2.close();
  // a sleeping window that missed the notice must not overwrite newer data
  await m.evaluate(() => { const d = JSON.parse(localStorage.getItem('venture-map-data-v1')); d.ventures.push({ id: 'X9', name: 'Saved elsewhere', cu: '', inventors: [], assessments: [] }); localStorage.setItem('venture-map-data-v1', JSON.stringify(d)); });
  await m.fill('#newName', 'Stale change'); await m.click('#addV');
  const after = (await stored()).ventures.map((v) => v.name);
  ok('stale window: newer data kept and the user is told', after.includes('Saved elsewhere') && !after.includes('Stale change') && (await m.textContent('#status')).includes('another window'), after);
  await m.fill('#newName', 'Redone'); await m.click('#addV');
  ok('stale window: saving works again', (await stored()).ventures.some((v) => v.name === 'Redone'));
  // staff edits keep the inventor's details
  const kept = await m.evaluate(() => { const v = { assessments: [{ by: 'A', date: '2026-01-01', scores: { OV: 4 }, selfSubmitted: true, email: 'e@x', submittedAt: '2026-01-01T00:00:00.000Z' }] }; const same = { by: 'a', date: '2026-01-01', scores: { OV: 4 }, note: 'n' }, changed = { by: 'A', date: '2026-01-01', scores: { OV: 8 } }; keepOrigin(v, same); keepOrigin(v, changed); return { same, changed }; });
  ok('edit: note change stays self-reported', kept.same.selfSubmitted && kept.same.email === 'e@x' && kept.same.submittedAt);
  ok('edit: new scores keep contact but are not self-reported', kept.changed.email === 'e@x' && !kept.changed.selfSubmitted && !kept.changed.submittedAt);
  await m.click('#tabs [data-tab=import]');
  await m.fill('#imptext', JSON.stringify({ ...subObj, created: '2099-01-01', submittedAt: '2099-01-01T00:00:00.000Z' })); await m.click('#impgo');
  ok('import: future-dated file refused', (await m.textContent('#impout')).includes('dated in the future'));
  await m.click('#tabs [data-tab=score]');
  // failed save is reported
  await m.evaluate(() => { window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await m.fill('#newName', 'Unsaved'); await m.click('#addV');
  ok('failed save shows a warning', await m.isVisible('#status') && (await m.textContent('#status')).includes('Could not save'));
  await m.evaluate(() => { Storage.prototype.setItem = window.realSet; });
  // damaged storage is never overwritten
  await m.evaluate(() => localStorage.setItem('venture-map-data-v1', '{broken')); await m.reload();
  await m.click('#tabs [data-tab=score]'); await m.fill('#newName', 'Nope'); await m.click('#addV');
  await m.click('#tabs [data-tab=import]'); await m.fill('#imptext', sub.text); await m.click('#impgo');
  ok('damaged data is kept as it was', await m.evaluate(() => localStorage.getItem('venture-map-data-v1')) === '{broken' && await m.isVisible('#status'));
  await restore(backup.text, 'Restored 2');
  ok('damaged data can be replaced by a backup', (await stored()).ventures.length === 2);
  // the real workbook data restores without loss (read locally only, never published)
  if (realData) {
    await restore(JSON.stringify(realData), `Restored ${realData.ventures.length}`);
    const got = await stored(), strip = (d) => d.ventures.map((v) => ({ id: v.id, name: v.name, cu: v.cu, trl: String(v.trl), stage: v.stage, cluster: v.cluster, pathway: v.pathway, ip: v.ip, source: v.source, notes: v.notes, inventors: v.inventors, a: v.assessments.map((x) => ({ by: x.by, date: x.date, scores: Object.entries(x.scores).sort() })) }));
    const a = strip(realData), b = strip(got), diff = a.flatMap((v, i) => Object.keys(v).filter((k) => JSON.stringify(v[k]) !== JSON.stringify(b[i] && b[i][k])));
    ok('existing portfolio file restores with nothing lost', !diff.length, [...new Set(diff)]);
  }

  // ---------- install and offline ----------
  const o = await newCtx(), op = await o.newPage();
  await op.goto(BASE); await op.evaluate(() => navigator.serviceWorker.ready); await op.waitForFunction(() => navigator.serviceWorker.controller);
  const cdp = await o.newCDPSession(op);
  const man = await cdp.send('Page.getAppManifest'); ok('manifest has no errors', man.errors.length === 0, man.errors);
  const inst = await cdp.send('Page.getInstallabilityErrors'); ok('installable', inst.installabilityErrors.filter((e) => e.errorId !== 'in-incognito').length === 0, inst.installabilityErrors);
  await o.setOffline(true);
  await op.reload(); ok('offline: questionnaire opens', await op.locator('.opt').count() === 17 * 6);
  await op.goto(BASE + '#id=Z1&name=Offline'); await op.waitForFunction(() => document.querySelector('#f-name') && document.querySelector('#f-name').value === 'Offline'); ok('offline: invite link opens', await op.inputValue('#f-name') === 'Offline');
  await op.click('.switcher a[href="map.html"]'); await op.waitForSelector('#chartwrap h2, #chartwrap svg'); ok('offline: map opens', true);
  ok('offline: heading font loaded', await op.evaluate(async () => { await document.fonts.ready; return document.fonts.check('900 20px Fraunces'); }));

  ok('no page errors or blocked content', !errors.length, errors);
  ok('no requests to other sites', !offsite.length, offsite);
  await browser.close(); server.close();
  console.log(`\n${pass} passed, ${fail} failed   screenshots: ${SHOTS}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
