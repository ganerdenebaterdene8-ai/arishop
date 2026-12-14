// «✨ Өөр дээрээ үзэх» — хэрэглэгч ӨӨРӨӨ зөвшөөрч илгээсэн зураг дээр барааг AI-аар байрлуулж Messenger-ээр буцаана.
// Зарчим:
//  • Зөвхөн хэрэглэгч товч дарж зөвшөөрсний ДАРАА илгээсэн зургийг ашиглана. Профайл зургийг ХЭЗЭЭ Ч авахгүй.
//  • Зургийг хадгалахгүй, лог-д URL бичихгүй — зөвхөн нэг удаа боловсруулаад буцаана.
//  • Бүх төрлийн бараа: хувцас/гутал → өмссөн, гоо сайхан/бусад → гартаа барьсан эсвэл хажууд нь.
//  • Зардлын хязгаар: нэг хүн өдөрт TRYON_PER_USER (3), нийт өдөрт TRYON_DAILY_MAX (100).
// AI: Vercel AI Gateway /v1/images/edits (assistant.js-тэй ижил нэвтрэлт: AI_GATEWAY_API_KEY эсвэл Vercel OIDC).
import { cmd } from './_db.js';

const EDITS = 'https://ai-gateway.vercel.sh/v1/images/edits';
const MODEL = process.env.TRYON_MODEL || 'google/gemini-3.1-flash-image';
const PER_USER = Number(process.env.TRYON_PER_USER || 3);
const DAILY_MAX = Number(process.env.TRYON_DAILY_MAX || 100);
const MAX_BYTES = 4_000_000;

export const tryonEnabled = () => process.env.TRYON_ENABLED !== '0';

// Vercel дээр OIDC токен хүсэлтийн header-ээр ирдэг (assistant.js-тэй ижил) — webhook үүнийг дамжуулна
let reqToken = '';
export const setGatewayToken = (t) => { if (t) reqToken = String(t); };
const token = () => process.env.AI_GATEWAY_API_KEY || reqToken || process.env.VERCEL_OIDC_TOKEN || '';

// Өдрийн хязгаар (Улаанбаатарын огноогоор). true = зөвшөөрнө.
export async function allowTryon(psid) {
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const u = await cmd('INCR', `tryon:${day}:${psid}`);
  if (u === 1) await cmd('EXPIRE', `tryon:${day}:${psid}`, 90000);
  if (u > PER_USER) return { ok: false, why: 'user' };
  const all = await cmd('INCR', `tryon:${day}:all`);
  if (all === 1) await cmd('EXPIRE', `tryon:${day}:all`, 90000);
  if (all > DAILY_MAX) return { ok: false, why: 'daily' };
  return { ok: true };
}

// Meta-ийн давтан илгээлтээс хамгаалах (нэг мессежийг нэг л удаа боловсруулна)
export async function firstTime(mid) {
  if (!mid) return true;
  return (await cmd('SET', 'tryon:mid:' + mid, 1, 'NX', 'EX', 3600)) === 'OK';
}

// Зургийг data URL болгоно (Messenger-ийн хавсралтын URL богино хугацаатай тул өөрсдөө татна)
async function toDataUrl(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Arishop' } });
  if (!r.ok) throw new Error('image ' + r.status);
  const type = (r.headers.get('content-type') || 'image/jpeg').split(';')[0];
  if (!/^image\//.test(type)) throw new Error('not image');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('too big');
  return `data:${type};base64,${buf.toString('base64')}`;
}

export function tryonPrompt(productName) {
  const name = String(productName || 'the product').slice(0, 120);
  return [
    `Image 1 is a photo of a customer. Image 2 is a product: "${name}".`,
    'Create one photorealistic image of the SAME person from image 1 naturally using this exact product from image 2:',
    'if it is clothing, shoes, a hat or a bag, show them wearing or carrying it with a natural fit;',
    'if it is cosmetics, food, electronics or any other item, show them holding it near their face or chest so the product label is clearly visible.',
    "Keep the person's face, identity, skin tone, hair, body shape and age exactly the same. Keep the product's shape, colors and label faithful to image 2.",
    'Clean bright background, friendly natural pose, modest and respectful. Do not add any text, logos, watermarks or prices.',
  ].join(' ');
}

// → Buffer (png/jpeg)
export async function makeTryon(personUrl, productImageUrl, productName) {
  const t = token();
  if (!t) throw new Error('AI Gateway token алга');
  const [person, product] = await Promise.all([toDataUrl(personUrl), toDataUrl(productImageUrl)]);
  const r = await fetch(EDITS, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      prompt: tryonPrompt(productName),
      images: [{ image_url: person }, { image_url: product }],
      n: 1,
    }),
  });
  if (!r.ok) throw new Error('gateway ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  const b64 = j && j.data && j.data[0] && j.data[0].b64_json;
  if (!b64) throw new Error('зураг ирсэнгүй');
  return Buffer.from(b64, 'base64');
}
