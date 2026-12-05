// Өдөр бүр "Өдрийн бараа" богино видео (1080x1920, 15 сек) үүсгээд Facebook пэйж дээр тавина.
// GitHub Actions (.github/workflows/daily-video.yml) өдөр бүр ажиллуулна.
// Орчны хувьсагч (GitHub → Settings → Secrets → Actions):
//   FB_PAGE_ID, FB_PAGE_TOKEN, FIREBASE_API_KEY  — Vercel дээрхтэй ижил утга
//   DRY_RUN=1 бол зөвхөн видео үүсгэнэ, Facebook-т тавихгүй.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'out');
const PROJECT = 'arishop-2671a';
const FS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/prices/';
const SITE = 'https://arishopkorea.vercel.app';
const DELIVERY = '7–14 хоногт хүргэнэ';
const FONT = process.env.FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const DRY = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true';

const HOOKS = [
  'Өнөөдрийн онцлох бараа',
  'Солонгосоос шууд захиалаарай!',
  'Өдрийн шилдэг сонголт',
  'Энэ барааг олон хүн захиалж байна',
  'Аришопын өнөөдрийн санал',
];

// api/_catalog.js нь ESM — node-д .mjs болгож уншина
async function loadCatalog() {
  const tmp = path.join(os.tmpdir(), 'catalog-' + process.pid + '.mjs');
  fs.copyFileSync(path.join(ROOT, 'api/_catalog.js'), tmp);
  return (await import(tmp)).default;
}

const fmt = (n) => Number(n).toLocaleString('en-US');

// Үнэ хэдэн хоногоос хуучин бол видео, текстэд тоо бичихгүй (api/fb-post.js-тэй ижил дүрэм;
// Naver Shopping API 2026-07-31-нд хаагдсанаас хойш үнэ шинэчлэгдэхгүй байж болзошгүй)
const STALE_DAYS = Number(process.env.PRICE_STALE_DAYS || 3);
const isFresh = (p) => !!(p && p.updated && Date.now() - p.updated < STALE_DAYS * 86400000);
const priceText = (p) => (isFresh(p) ? fmt(p.mnt) + '₮' : 'Үнийг DM-ээр асуугаарай');

async function getPrice(name) {
  const r = await fetch(FS + encodeURIComponent(name) + '?key=' + process.env.FIREBASE_API_KEY);
  if (!r.ok) return null;
  const f = (await r.json()).fields || {};
  const val = (x) => (x ? (x.stringValue ?? Number(x.integerValue ?? x.doubleValue)) : undefined);
  return { image: val(f.image), mnt: val(f.mnt), updated: Number(val(f.updated)) || 0 };
}

function wrap(text, max) {
  const words = text.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3).join('\n');
}

export function render({ imagePath, name, mnt, price, hook, outFile }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vid-'));
  const t = (file, s) => { const p = path.join(dir, file); fs.writeFileSync(p, s); return p; };
  const files = {
    brand: t('brand.txt', 'АРИШОП  ·  Солонгосоос'),
    hook: t('hook.txt', wrap(hook, 22)),
    name: t('name.txt', wrap(name, 22)),
    price: t('price.txt', price || fmt(mnt) + '₮'),
    ship: t('ship.txt', DELIVERY),
    cta: t('cta.txt', 'arishopkorea.mn  ·  DM бичээрэй'),
  };
  const dt = (file, opts) => `drawtext=fontfile=${FONT}:textfile=${file}:${opts}`;
  const filter = [
    // арын дэвсгэр: зургийг дүүргээд бүдгэрүүлж, харанхуйлна
    `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:5,eq=brightness=-0.25[bg]`,
    // урд талын зураг: цагаан дөрвөлжин дээр, аажим томорно
    `[0:v]scale=860:860:force_original_aspect_ratio=decrease,pad=900:900:(ow-iw)/2:(oh-ih)/2:white,` +
      `zoompan=z='min(zoom+0.0007,1.10)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=450:s=900x900:fps=30[fg]`,
    `[bg][fg]overlay=(W-w)/2:430[v0]`,
    `[v0]` + [
      dt(files.brand, `fontsize=40:fontcolor=white@0.9:x=(w-text_w)/2:y=110`),
      dt(files.hook, `fontsize=68:fontcolor=white:line_spacing=12:x=(w-text_w)/2:y=200:borderw=4:bordercolor=black@0.6:alpha='min(t/0.6,1)'`),
      dt(files.name, `fontsize=64:fontcolor=white:line_spacing=10:x=(w-text_w)/2:y=1370:borderw=4:bordercolor=black@0.6:enable='gte(t,1.5)'`),
      dt(files.price, `fontsize=110:fontcolor=white:x=(w-text_w)/2:y=1560:box=1:boxcolor=0xc67139:boxborderw=28:enable='gte(t,4)'`),
      dt(files.ship, `fontsize=52:fontcolor=white:x=(w-text_w)/2:y=1730:enable='gte(t,7)'`),
      dt(files.cta, `fontsize=44:fontcolor=0xffd9bf:x=(w-text_w)/2:y=1810:enable='gte(t,9)'`),
    ].join(',') + `,format=yuv420p[v]`,
  ].join(';');
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-loop', '1', '-t', '15', '-i', imagePath,
    '-f', 'lavfi', '-t', '15', '-i', 'anullsrc=r=44100:cl=stereo',
    '-filter_complex', filter,
    '-map', '[v]', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-r', '30',
    '-c:a', 'aac', '-shortest', '-movflags', '+faststart', outFile,
  ], { stdio: 'inherit' });
  return outFile;
}


// Каталогийн хэсгийн тайлбараас ангилал (видеоны HUD-д харагдана)
const SECTION_LABELS = [
  [/olive young/i, 'ГОО САЙХАН'], [/musinsa/i, 'ЗАГВАР'], [/gmarket|daiso/i, 'ГЭР АХУЙ'],
  [/kream/i, 'ПҮҮЗ'], [/ably|zigzag/i, 'ХУВЦАС'], [/danawa/i, 'ЭЛЕКТРОН'],
];
function categoryOf(name) {
  const src = fs.readFileSync(path.join(ROOT, 'api/_catalog.js'), 'utf8');
  let cat = 'ДРОН';
  for (const line of src.split('\n')) {
    const c = line.match(/^\s*\/\/\s*(.+)/);
    if (c) { const hit = SECTION_LABELS.find(([re]) => re.test(c[1])); if (hit) cat = hit[1]; continue; }
    if (line.includes("['" + name.replace(/'/g, "\\'") + "'")) return cat;
  }
  return 'СОЛОНГОС БАРАА';
}

// Remotion-оор мэргэжлийн хөдөлгөөнт видео (video/ хавтас). Алдаа гарвал ffmpeg загвар руу буцна.
function imageExt(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return '.png';
  if (buf.slice(8, 12).toString() === 'WEBP') return '.webp';
  if (buf.slice(0, 3).toString() === 'GIF') return '.gif';
  return '.jpg';
}
export function renderRemotion({ imagePath, name, mnt, priceText, hook, category, outFile }) {
  const VDIR = path.join(ROOT, 'video');
  const buf = fs.readFileSync(imagePath);
  const img = 'product' + imageExt(buf);
  fs.mkdirSync(path.join(VDIR, 'public'), { recursive: true });
  fs.writeFileSync(path.join(VDIR, 'public', img), buf);
  const props = { image: img, name, price: Number(mnt), priceText: priceText || null, hook, category, delivery: DELIVERY, site: 'arishopkorea.mn' };
  const propsFile = path.join(OUT, 'props.json');
  fs.writeFileSync(propsFile, JSON.stringify(props));
  const args = ['remotion', 'render', 'src/index.ts', 'Daily', outFile, '--props=' + propsFile, '--codec=h264', '--crf=20'];
  if (process.env.REMOTION_BROWSER) args.push('--browser-executable=' + process.env.REMOTION_BROWSER);
  execFileSync('npx', args, { cwd: VDIR, stdio: 'inherit' });
  return outFile;
}


// "Кино мэт" загвар: барааны арын дэвсгэрийг арилгаж (scripts/cutout.py, rembg) хөвүүлнэ.
// Сондгой өдөр Cinematic, тэгш өдөр Daily (неон) — VIDEO_STYLE=daily|cinematic-ээр хүчээр сонгоно.
export function pickStyle(day) {
  const forced = (process.env.VIDEO_STYLE || '').toLowerCase();
  if (forced === 'daily' || forced === 'cinematic') return forced;
  return day % 2 ? 'cinematic' : 'daily';
}
export function renderCinematic({ imagePath, name, mnt, priceText, outFile }) {
  const VDIR = path.join(ROOT, 'video');
  fs.mkdirSync(path.join(VDIR, 'public'), { recursive: true });
  const cut = path.join(VDIR, 'public', 'cutout.png');
  execFileSync('python3', [path.join(ROOT, 'scripts/cutout.py'), imagePath, cut], { stdio: 'inherit' });
  const props = { cutout: 'cutout.png', name, price: Number(mnt), priceText: priceText || null, tagline: 'Солонгосоос шууд', site: 'arishopkorea.mn' };
  const propsFile = path.join(OUT, 'props.json');
  fs.writeFileSync(propsFile, JSON.stringify(props));
  const args = ['remotion', 'render', 'src/index.ts', 'Cinematic', outFile, '--props=' + propsFile, '--codec=h264', '--crf=20'];
  if (process.env.REMOTION_BROWSER) args.push('--browser-executable=' + process.env.REMOTION_BROWSER);
  execFileSync('npx', args, { cwd: VDIR, stdio: 'inherit' });
  return outFile;
}

async function postVideo(file, description) {
  const PAGE = process.env.FB_PAGE_ID, TOKEN = process.env.FB_PAGE_TOKEN;
  if (!PAGE || !TOKEN) throw new Error('FB_PAGE_ID / FB_PAGE_TOKEN тохируулаагүй');
  const form = new FormData();
  form.append('access_token', TOKEN);
  form.append('description', description);
  form.append('source', new Blob([fs.readFileSync(file)], { type: 'video/mp4' }), 'video.mp4');
  const r = await fetch('https://graph-video.facebook.com/v21.0/' + PAGE + '/videos', { method: 'POST', body: form });
  const d = await r.json();
  if (!r.ok) throw new Error('facebook: ' + JSON.stringify(d));
  return d.id;
}

async function main() {
  if (!process.env.FIREBASE_API_KEY) throw new Error('FIREBASE_API_KEY тохируулаагүй');
  const CATALOG = await loadCatalog();
  fs.mkdirSync(OUT, { recursive: true });
  const day = Math.floor(Date.now() / 86400000);
  // Зураг, үнэтэй бараануудаас өдөр бүр ээлжлэн сонгоно (ижил бараа давтагдахгүй).
  const ready = [];
  for (let i = 0; i < CATALOG.length; i += 10) {
    const batch = CATALOG.slice(i, i + 10);
    const prices = await Promise.all(batch.map((it) => getPrice(it[0]).catch(() => null)));
    batch.forEach((it, j) => { const p = prices[j]; if (p && p.image && p.mnt) ready.push([it[0], p]); });
  }
  console.log('Зураг, үнэтэй бараа:', ready.length + '/' + CATALOG.length);
  // Зурагтай пост (api/fb-post.js) ready[day]-г авдаг — видео өөр бараа байхаар хагасаар зөрүүлнэ
  const offset = Math.floor(ready.length / 2);
  for (let attempt = 0; attempt < ready.length; attempt++) {
    const [name, p] = ready[(day + offset + attempt) % ready.length];
    const img = await fetch(p.image);
    if (!img.ok) continue;
    const imagePath = path.join(OUT, 'product');
    fs.writeFileSync(imagePath, Buffer.from(await img.arrayBuffer()));
    const hook = HOOKS[(day + 2) % HOOKS.length];
    const outFile = path.join(OUT, 'daily.mp4');
    let video;
    try {
      const pt = isFresh(p) ? null : 'Үнэ: DM-ээр';
      const style = pickStyle(day);
      if (style === 'cinematic') {
        try {
          video = renderCinematic({ imagePath, name, mnt: p.mnt, priceText: pt, outFile });
          console.log('Remotion видео бэлэн (cinematic)');
        } catch (e) {
          console.error('Cinematic алдаа, неон загвараар хийнэ:', e.message || e);
        }
      }
      if (!video) {
        video = renderRemotion({ imagePath, name, mnt: p.mnt, priceText: pt, hook, category: categoryOf(name), outFile });
        console.log('Remotion видео бэлэн (daily)');
      }
    } catch (e) {
      console.error('Remotion алдаа, энгийн загвараар хийнэ:', e.message || e);
      video = render({ imagePath, name, mnt: p.mnt, price: isFresh(p) ? fmt(p.mnt) + '₮' : 'Үнэ: DM-ээр', hook, outFile });
    }
    const caption =
      hook + ' 🇰🇷\n\n' +
      '📦 ' + name + '\n' +
      '💰 Үнэ: ' + priceText(p) + '\n' +
      '🚚 ' + DELIVERY + '\n' +
      '💳 QPay / Хаан банк\n\n' +
      'Захиалга өгөх: ' + SITE + '\n' +
      'Эсвэл DM бичээрэй 👇\n\n' +
      '#Arishop #АриШоп #Солонгос #СолонгосБараа #Захиалга';
    fs.writeFileSync(path.join(OUT, 'caption.txt'), caption);
    if (DRY) { console.log('DRY_RUN — видео үүссэн, тавиагүй:', name); return; }
    const id = await postVideo(video, caption);
    console.log('Тавьсан:', name, priceText(p), 'video id', id);
    return;
  }
  throw new Error('зураг/үнэтэй бараа олдсонгүй — эхлээд /api/sync-prices ажиллуулна уу');
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
