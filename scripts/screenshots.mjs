// Capture the main screens of the running app at desktop and mobile widths.
//
// Runs inside a Playwright container (nothing is installed on the host). From the repo root, with the
// app reachable in demo mode (ENABLE_DEMO_MODE=true, default synthetic demo password):
//
//   docker run --rm --network container:<app-container> \
//     -v "$PWD/scripts:/scripts:ro" -v "$PWD/docs/screenshots:/out" \
//     mcr.microsoft.com/playwright:v1.49.0-noble \
//     sh -c "apt-get update -qq && apt-get install -y -qq fonts-noto-core >/dev/null \
//            && mkdir /w && cd /w && npm init -y >/dev/null && npm i playwright@1.49.0 >/dev/null \
//            && cp /scripts/screenshots.mjs . && node screenshots.mjs"
//
// fonts-noto-core gives the container Latin and Arabic faces with real bold weights; the app itself
// ships no fonts and uses the viewer's system fonts.
//
// BASE_URL must equal the app's APP_BASE_URL, otherwise the CSRF origin check rejects the sign-in.
import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const OUT_DIR = process.env.OUT_DIR ?? '/out';
const PASSWORD = process.env.DEMO_USER_PASSWORD ?? 'DemoBidForge!2026';
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean);

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};

const problems = [];

async function shot(page, name, { fullPage = true } = {}) {
  if (ONLY.length > 0 && !ONLY.some((o) => name.includes(o))) return;
  await page.waitForTimeout(350); // let entry animations settle
  // Hide the Next.js dev-mode indicator so it never appears in the captures.
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});
  // caret: 'initial' stops Playwright injecting a style attribute into inputs mid-hydration.
  await page.screenshot({ path: `${OUT_DIR}/${name}.png`, fullPage, caret: 'initial' });
  console.log(`saved ${name}.png`);
}

async function signIn(context, email) {
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`[console] ${page.url()} :: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`[pageerror] ${page.url()} :: ${err.message}`));
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type="submit"]');
  // Client-side navigation: wait for the destination heading rather than a full page load.
  await page.getByRole('heading', { level: 1, name: 'Bids' }).waitFor({ timeout: 120_000 });
  await page.waitForLoadState('networkidle');
  return page;
}

async function openStep(page, key) {
  // Large screens show the step rail (#bid-tab-*), phones the row of step chips (#bid-chip-*).
  await page.locator(`#bid-tab-${key}:visible, #bid-chip-${key}:visible`).first().click();
  await page.waitForTimeout(250);
}

async function captureViewport(browser, kind) {
  const viewport = VIEWPORTS[kind];
  const deviceScaleFactor = kind === 'mobile' ? 2 : 1;

  // ---- Signed out ----
  let context = await browser.newContext({ viewport, deviceScaleFactor });
  let page = await context.newPage();
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await shot(page, `${kind}-01-login`);
  await page.click('button[type="submit"]'); // empty submit: inline validation messages
  await shot(page, `${kind}-02-login-validation`);
  await context.close();

  // ---- Bid owner ----
  context = await browser.newContext({ viewport, deviceScaleFactor });
  page = await signIn(context, 'owner@demo-najd.example');
  await shot(page, `${kind}-03-bids`);

  await page.getByRole('button', { name: /new bid/i }).first().click();
  await page.waitForSelector('dialog[open]');
  await shot(page, `${kind}-04-new-bid-dialog`, { fullPage: false });
  await page.getByRole('button', { name: /^create bid$/i }).click(); // show validation
  await shot(page, `${kind}-05-new-bid-validation`, { fullPage: false });
  await page.keyboard.press('Escape');

  const bidHref = await page.locator('a[href^="/bids/"]').first().getAttribute('href');
  if (!bidHref) throw new Error('No bid link found on the dashboard');
  await page.goto(`${BASE_URL}${bidHref}`, { waitUntil: 'networkidle' });
  await shot(page, `${kind}-06-bid-intake`);
  await openStep(page, 'requirements');
  await shot(page, `${kind}-07-bid-requirements`);
  await openStep(page, 'draft');
  await shot(page, `${kind}-08-bid-draft`);
  const edit = page.getByRole('radio', { name: /^edit$/i });
  if (await edit.count()) {
    await edit.click();
    await shot(page, `${kind}-09-bid-draft-edit`);
    await page.getByRole('radio', { name: /^read$/i }).click();
  }
  await openStep(page, 'estimate');
  await shot(page, `${kind}-10-bid-estimate`);
  await openStep(page, 'review');
  await shot(page, `${kind}-11-bid-review`);

  await page.getByRole('button', { name: /^preview$/i }).first().click();
  await page.waitForSelector('dialog[open]', { timeout: 60_000 });
  await shot(page, `${kind}-12-bid-preview`, { fullPage: false });
  await page.keyboard.press('Escape');

  await page.goto(`${BASE_URL}/knowledge`, { waitUntil: 'networkidle' });
  await shot(page, `${kind}-13-knowledge`);

  await page.goto(`${BASE_URL}/bids/does-not-exist`, { waitUntil: 'networkidle' });
  await shot(page, `${kind}-14-not-found`, { fullPage: false });

  // Right-to-left layout check on the bids list.
  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /layout direction/i }).click();
  await shot(page, `${kind}-15-bids-rtl`);
  await context.close();

  // ---- Administrator ----
  context = await browser.newContext({ viewport, deviceScaleFactor });
  page = await signIn(context, 'admin@demo-najd.example');
  await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
  await shot(page, `${kind}-16-admin-profiles`);
  for (const [i, tab] of ['Templates', 'Users', 'Settings', 'Privacy register', 'Audit trail'].entries()) {
    await page.getByRole('tab', { name: tab }).click();
    await shot(page, `${kind}-${17 + i}-admin-${tab.toLowerCase().replace(/\s+/g, '-')}`);
  }
  await context.close();
}

const browser = await chromium.launch();
try {
  for (const kind of Object.keys(VIEWPORTS)) {
    await captureViewport(browser, kind);
  }
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.log(`\n${problems.length} browser problem(s):`);
  for (const p of [...new Set(problems)]) console.log(`- ${p}`);
  process.exitCode = 1;
} else {
  console.log('\nNo browser console errors.');
}
