// End-to-end test: GitHub Pages + Mixpanel, no server, one form for every new device.
// Each browser context is a separate device with its own storage.
//   1 Yoav opens his link                     -> form, his own email -> Yoav
//   2 Yoav, same device, plain address        -> no form, still Yoav
//   3 Yoav on his phone                       -> form, his email in capitals -> same Yoav, 2 devices
//   4 Anna opens Yoav's forwarded link        -> form -> forwarded by Yoav
//   5 Ben opens the link Anna forwards        -> form -> forwarded by Anna
//   6 Anna again on a second device           -> form, same email -> one Anna, 2 devices
//   7 Someone opens Yoav's link and leaves    -> "left at the form"
//   8 Cara opens the plain address            -> form -> "no personal link"
//   9 Bad email on Anna's link                -> rejected, form stays
// Run with MP_TOKEN + MP_FORWARD to send the events on to a real Mixpanel project.
const { chromium, devices } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const PORT = 8787;
const BASE = `http://localhost:${PORT}`;
const BRIEF = 'acme-robotics-a41c07';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readAll(page) {
  for (const s of ['problem-1', 'problem-2', 'pov', 'next-steps']) {
    await page.locator(`[data-section="${s}"]`).scrollIntoViewIfNeeded();
    await sleep(250);
  }
}
async function signIn(page, name, email) {
  await page.locator('#gate').waitFor({ state: 'visible' });
  await page.fill('#g-name', name);
  await page.fill('#g-email', email);
  await page.click('#gate button[type="submit"]');
}
const opened = (page) => page.locator('#gate').waitFor({ state: 'hidden' });

async function main() {
  fs.rmSync(DATA, { recursive: true, force: true });
  const server = spawn('node', [path.join(ROOT, 'server/local-server.js')], { stdio: 'inherit', env: { ...process.env, PORT: String(PORT), MP_RELAY: '1' } });
  await sleep(600);

  const links = JSON.parse(execFileSync('node', [path.join(ROOT, 'tools/make-links.js'), BRIEF, BASE,
    JSON.stringify([{ name: 'Yoav Test', email: 'yoav@acme-robotics.example', role: 'champion' }])]).toString());
  const yoavLink = links[0].link;
  console.log('Personal link:', yoavLink);

  const browser = await chromium.launch();
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message]); } };
  const device = () => browser.newContext({ viewport: { width: 1200, height: 800 } });

  // 1
  const laptop = await device();
  let page = await laptop.newPage();
  await page.goto(yoavLink);
  await check('1 recipient sees the form on first open', async () => assert.equal(await page.locator('#gate').isVisible(), true));
  await signIn(page, 'Yoav Test', 'yoav@acme-robotics.example');
  await opened(page);
  const yoavDeviceUrl = page.url();
  await readAll(page);
  await sleep(1500);
  await page.close({ runBeforeUnload: true });

  // 2
  page = await laptop.newPage();
  await page.goto(`${BASE}/${BRIEF}/`);
  await sleep(800);
  await check('2 same device: opens with no form', async () => {
    assert.equal(await page.locator('#gate').isHidden(), true);
    assert.equal(page.url(), yoavDeviceUrl);
  });
  await sleep(1200);
  await page.close({ runBeforeUnload: true });

  // 3
  const phone = await browser.newContext({ ...devices['iPhone 13'] });
  page = await phone.newPage();
  await page.goto(yoavLink);
  await signIn(page, 'Yoav', 'YOAV@acme-robotics.example');
  await opened(page);
  await sleep(1500);
  await page.close({ runBeforeUnload: true });

  // 4
  const anna = await device();
  page = await anna.newPage();
  await page.goto(yoavLink);
  await signIn(page, 'Anna Test', 'anna@acme-robotics.example');
  await opened(page);
  const annaUrl = page.url();
  await check('4 a forwarded reader gets her own link in the address bar', async () => assert.notEqual(annaUrl, yoavLink));
  await readAll(page);
  await sleep(1500);
  await page.close({ runBeforeUnload: true });

  // 5
  const ben = await device();
  page = await ben.newPage();
  await page.goto(annaUrl);
  await signIn(page, 'Ben Test', 'ben@partner.example');
  await opened(page);
  await page.locator('[data-section="pov"]').scrollIntoViewIfNeeded();
  await sleep(1500);
  await page.close({ runBeforeUnload: true });

  // 6
  const anna2 = await device();
  page = await anna2.newPage();
  await page.goto(yoavLink);
  await signIn(page, 'Anna Test', 'Anna@acme-robotics.example');
  await opened(page);
  await sleep(1500);
  await page.close({ runBeforeUnload: true });

  // 7
  const quitter = await device();
  page = await quitter.newPage();
  await page.goto(yoavLink);
  await page.locator('#gate').waitFor({ state: 'visible' });
  await sleep(1500);
  await page.close();

  // 8
  const cara = await device();
  page = await cara.newPage();
  await page.goto(`${BASE}/${BRIEF}/`);
  await check('8 plain address on a new device: form', async () => assert.equal(await page.locator('#gate').isVisible(), true));
  await signIn(page, 'Cara Test', 'cara@other.example');
  await opened(page);
  await sleep(1500);
  await page.close({ runBeforeUnload: true });

  // 9
  const bad = await device();
  page = await bad.newPage();
  await page.goto(annaUrl);
  await signIn(page, 'X', 'not-an-email');
  await sleep(500);
  await check('9 bad email rejected, form stays', async () => {
    assert.ok((await page.locator('[data-gate-error]').textContent()).length > 0);
    assert.equal(await page.locator('#gate').isVisible(), true);
  });
  await page.close();

  await sleep(1500);
  await browser.close();

  const report = JSON.parse(execFileSync('node', [path.join(ROOT, 'tools/r8-report.js'), '--json']).toString());
  const by = Object.fromEntries(report.people.map((p) => [p.name, p]));
  await check('R8: Yoav recognised by email, not as a forward, 3 views on 2 devices', async () => {
    assert.equal(by['Yoav Test'].forwarded_by, null);
    assert.equal(by['Yoav Test'].views, 3);
    assert.equal(by['Yoav Test'].devices, 2);
  });
  await check('R8: Anna one person on 2 devices, forwarded by Yoav, read all 4 sections', async () => {
    assert.equal(by['Anna Test'].devices, 2);
    assert.equal(by['Anna Test'].forwarded_by, 'Yoav Test');
    assert.equal(by['Anna Test'].sections.length, 4);
  });
  await check('R8: Ben forwarded by Anna', async () => assert.equal(by['Ben Test'].forwarded_by, 'Anna Test'));
  await check('R8: Cara came without a personal link', async () => assert.equal(by['Cara Test'].source, 'no link'));
  await check('R8: time on page recorded', async () => assert.ok(by['Anna Test'].seconds > 0));
  await check('R8: one left the form on Yoav\'s link, one on Anna\'s', async () => {
    const y = report.gate_left.find((x) => x.via === 'Yoav Test');
    const a = report.gate_left.find((x) => x.via === 'Anna Test');
    assert.equal(y && y.count, 1, JSON.stringify(report.gate_left));
    assert.equal(a && a.count, 1, JSON.stringify(report.gate_left));
  });
  await check('Nothing about any person is published with the page', async () => {
    const dir = path.join(ROOT, 'docs', BRIEF);
    const files = fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile());
    assert.deepEqual(files, ['index.html']);
    assert.ok(!/Yoav|acme-robotics\.example/.test(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')));
  });

  console.log('\n' + execFileSync('node', [path.join(ROOT, 'tools/r8-report.js')]).toString());
  for (const r of results) console.log(r.join('  '));
  server.kill();
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
