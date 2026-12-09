// Сайтын автомат шалгалт — Playwright (жинхэнэ браузер) + axe-core (хүртээмж).
// Хэрэглээ:  node scripts/site-check.mjs            → repo-г локал серверээр шалгана
//            SITE_URL=https://arishopkorea.vercel.app node scripts/site-check.mjs → амьд сайтыг
// Шаардлага: npm i --no-save playwright @axe-core/playwright && npx playwright install chromium
// Гаралт: out/site-check/report.md (+ дэлгэцийн зураг). Ноцтой алдаа байвал exit 1.
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'out', 'site-check');
fs.mkdirSync(OUT, { recursive: true });

// --- Локал статик сервер (SITE_URL өгөөгүй үед) ---
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let server = null, BASE = process.env.SITE_URL;
if (!BASE) {
  const REWRITE = { '/': '/index.html', '/track': '/track.html', '/admin': '/admin.html' };
  server = http.createServer((req, res) => {
    let u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    u = REWRITE[u] || u;
    const f = path.join(ROOT, path.normalize(u));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  BASE = 'http://127.0.0.1:' + server.address().port;
}
BASE = BASE.replace(/\/$/, '');

// Гадны үйлчилгээний (Firestore, CDN, /api) алдаа нь сайтын кодын алдаа биш — тусад нь тоолно
const isExternalNoise = (t) => /Failed to load resource|net::ERR_|firestore|googleapis|\/api\/|CORS|status of 404/i.test(t);

const PAGES = [
  { name: 'Нүүр (утас)', url: '/', viewport: { width: 390, height: 844 }, checks: ['title', 'og', 'top10', 'overflow'] },
  { name: 'Нүүр (компьютер)', url: '/', viewport: { width: 1366, height: 900 }, checks: ['overflow'] },
  { name: 'Захиалга хянах', url: '/track', viewport: { width: 390, height: 844 }, checks: ['overflow'] },
];

const browser = await chromium.launch();
const results = [];
let fatal = 0;

for (const pg of PAGES) {
  const ctx = await browser.newContext({ viewport: pg.viewport });
  const page = await ctx.newPage();
  const jsErrors = [], noise = [];
  page.on('pageerror', (e) => jsErrors.push(e.message.slice(0, 200)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text().slice(0, 200);
    (isExternalNoise(t) ? noise : jsErrors).push(t);
  });
  const r = { name: pg.name, problems: [], notes: [] };
  const t0 = Date.now();
  try {
    const resp = await page.goto(BASE + pg.url, { waitUntil: 'load', timeout: 60000 });
    if (!resp || resp.status() >= 400) r.problems.push('HTTP ' + (resp && resp.status()));
    await page.waitForTimeout(5000); // bundler template задрах, ТОП 10 зурах хугацаа
    r.notes.push('Ачаалах хугацаа: ' + ((Date.now() - t0 - 5000) / 1000).toFixed(1) + 'с');

    const info = await page.evaluate(() => ({
      title: document.title,
      text: document.body.innerText,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      imgs: document.images.length,
      brokenImgs: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.src && !/googleapis|firebasestorage/.test(i.src)).map((i) => i.src.slice(-60)).slice(0, 5),
    }));
    if (pg.checks.includes('title') && (!info.title || /Bundled Page/i.test(info.title))) r.problems.push('Гарчиг (title) буруу: "' + info.title + '"');
    if (pg.checks.includes('og')) {
      // FB/Google мөлхөгч JS ажиллуулахгүй — анхны HTML-ийн <head>-ийг шалгана
      const raw = (await resp.text()).slice(0, 20000);
      if (!/property="og:image"/.test(raw) || !/property="og:title"/.test(raw)) r.problems.push('og:image / og:title анхны HTML-д алга — FB-д хуваалцахад зураг гарахгүй');
    }
    if (pg.checks.includes('top10') && !/ТОП 10/.test(info.text)) r.notes.push('⚠️ "ТОП 10" хэсэг харагдсангүй (top10.json эсвэл нэрс шалга)');
    if (pg.checks.includes('overflow') && info.overflow > 2) r.problems.push('Хэвтээ гүйлгэх зай ' + info.overflow + 'px (дэлгэцээс хальж байна)');
    if (info.brokenImgs.length) r.notes.push('Ачаалагдаагүй зураг: ' + info.brokenImgs.join(', '));
    r.notes.push('Зураг: ' + info.imgs);

    // Хүртээмж (axe-core): critical/serious-ийг тоолно
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    r.a11y = axe.violations.map((v) => ({ impact: v.impact, id: v.id, n: v.nodes.length, help: v.help,
      sample: v.nodes[0]?.target?.join(' ').slice(0, 80) }));

    await page.screenshot({ path: path.join(OUT, pg.name.replace(/[^\wа-яөүё]+/gi, '_') + '.png') });
  } catch (e) {
    r.problems.push('Хуудас ачаалагдсангүй: ' + e.message.slice(0, 200));
  }
  if (jsErrors.length) r.problems.push('JS алдаа ' + jsErrors.length + ': ' + [...new Set(jsErrors)].slice(0, 3).join(' | '));
  if (noise.length) r.notes.push('Гадны үйлчилгээний алдаа (сүлжээ/API): ' + noise.length);
  fatal += r.problems.length;
  results.push(r);
  await ctx.close();
}
await browser.close();
if (server) server.close();

// --- Тайлан ---
let md = '# Сайтын шалгалт\n\n' + 'Хаяг: ' + (process.env.SITE_URL || 'локал repo') + ' · ' + new Date().toISOString().slice(0, 16) + ' UTC\n\n';
for (const r of results) {
  md += '## ' + (r.problems.length ? '❌ ' : '✅ ') + r.name + '\n';
  for (const p of r.problems) md += '- ❌ ' + p + '\n';
  for (const n of r.notes) md += '- ' + n + '\n';
  const serious = (r.a11y || []).filter((v) => v.impact === 'critical' || v.impact === 'serious');
  md += '- Хүртээмж (axe): ' + (r.a11y || []).length + ' төрлийн зөрчил, үүнээс ноцтой ' + serious.length + '\n';
  for (const v of (r.a11y || []).slice(0, 8)) md += '  - `' + v.impact + '` ' + v.id + ' ×' + v.n + ' — ' + v.help + (v.sample ? ' (`' + v.sample + '`)' : '') + '\n';
  md += '\n';
}
fs.writeFileSync(path.join(OUT, 'report.md'), md);
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
process.exit(fatal ? 1 : 0);
