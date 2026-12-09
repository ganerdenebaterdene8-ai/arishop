// «Ари туслах» — монгол асуулт эсвэл барааны зургаар бараа олох AI (Olive Young-ийн AI туслахаас санаа авсан, 2026-12).
// POST /api/assistant  { message: "хуурай арьсанд өвлийн крем", image?: "data:image/jpeg;base64,...", history?: [{who,text}] }
// → { reply, ko, picks: [каталогийн нэр], ai: true }
// AI нь Vercel AI Gateway-аар (OpenAI-тэй нийцтэй endpoint) ажиллана. Түлхүүргүй бол { ai:false } буцааж,
// сайт хуучин дүрэмд суурилсан хариулагч + толь бичгийн хайлт руу шилжинэ (сайт эвдрэхгүй).
// Үнэ, ханшийг AI ХЭЗЭЭ Ч бичихгүй — үнийг сайт өөрийн томьёогоор (/api/search, каталог) харуулна.
import CATALOG from './_catalog.js';
import { toKorean } from './search.js';

const GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const MODEL = process.env.ASSISTANT_MODEL || 'google/gemini-2.5-flash';
const DAYS = process.env.DELIVERY_DAYS || '7–14';
const MAX_IMAGE = 1_500_000; // data URL-ийн урт (~1.1MB зураг). Сайт илгээхээсээ өмнө 768px болгож багасгана.
const NAMES = CATALOG.map((c) => c[0]);

// Энгийн хязгаар: нэг IP-ээс 10 минутад 20 асуулт (нэг instance дотор). Зардлаас хамгаална.
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 600_000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 20;
}

const SYSTEM = `Чи бол АриШоп-ын «Ари туслах». АриШоп нь Монголчуудад Солонгосын онлайн дэлгүүрээс (Coupang, Olive Young, Musinsa, Gmarket, Naver…) бараа захиалж Монгол руу хүргэдэг зуучлагч.
Үргэлж энгийн, найрсаг МОНГОЛ КИРИЛЛЭЭР, богино (2–4 өгүүлбэр) хариул.

Баримт (зөвхөн эдгээрийг ашигла):
- Хүргэлт: агаарын карго ${DAYS} хоног, замын карго 14–30 хоног. Батарейтай бараа (дрон г.м.) зөвхөн замын каргоор.
- Каргоны төлбөрийг бараа Монголд ирсний дараа жингээр тусад нь төлнө.
- Төлбөр: Хаан банкны QR эсвэл дансаар. Дансны дугаарыг бичихгүй — «төлбөр» гэж асуувал сайт өөрөө харуулна.
- Захиалга худалдаж авсны дараа буцаах боломжгүй. Бүх бараа Солонгосын албан ёсны онлайн дэлгүүрээс.
- АриШоп Солонгосын АЛЬ Ч онлайн дэлгүүрийн барааг захиалж өгдөг. Доорх жагсаалт зөвхөн онцлох бараа — жагсаалтад байхгүй бол «олж өгөх боломжгүй» гэж ХЭЗЭЭ Ч бүү хэл; оронд нь "ko"-д солонгос хайлтын үг өгч, «доорх товчоор Солонгосын дэлгүүрээс хайгаарай, эсвэл барааны холбоосыг илгээгээрэй» гэж хэл.
- Захиалах: бараагаа сонгож сагсална → утасны дугаараар бүртгүүлж/нэвтэрнэ → хаяг, карго сонгоно → төлбөрөө шилжүүлнэ. Сайтад байхгүй барааг холбоосоор нь («📋 Хуулсан холбоосоо буулгах») захиалж болно.
- Захиалгын явц: нэвтэрч «Миний захиалга» хэсгээс, эсвэл /track хуудсанд захиалгын дугаараар (жишээ: ARI-1001) харна.
- Гутал, хувцасны хэмжээ Солонгос стандартаар (гутал мм-ээр, жишээ: 230 = 23 см). Хэрэглэгч хэмжээ бичвэл түүнийг ойлгож, захиалахдаа хэмжээгээ бичихийг сануул.
- Ажилтан ажлын өдөр 10:00–19:00 хариулна. Ойлгомжгүй асуулт ирвэл юу хайж байгааг нь тодруулж асуу.

Хатуу дүрэм:
- Үнэ, ханш, хямдрал, хувь ХЭЗЭЭ Ч бүү бич, бүү таамагла — «үнэ нь доорх картан дээр ₮-өөр харагдана» гэж хэл.
- «Хамгийн хямд», «сүүлийн ширхэг» мэт баталгаагүй зүйл бүү бич.
- Эмчилгээ, оношийн зөвлөгөө бүү өг. Арьсны асуудал хүнд бол арьсны эмчид хандахыг зөвлө.
- Зураг ирвэл: зураг дээрх бараа юу болохыг (брэнд, төрөл, шошгон дээрх солонгос/англи бичиг) тодорхойл. Таньж чадахгүй бол шударгаар хэл.
- Хэрэглэгч бараа хайж байвал Солонгосын дэлгүүрт хайх хамгийн тохирох СОЛОНГОС хайлтын үгийг "ko"-д бич (брэнд + барааны төрөл, жишээ: "토리든 다이브인 세럼", "남성 경량패딩"). Бараа хайгаагүй (хүргэлт, төлбөр г.м. асуулт) бол "ko" хоосон.
- "picks"-д доорх АриШоп-ын жагсаалтаас тохирох 0–4 нэрийг ЯГ ижил бичиж сонго. Тохирохгүй бол хоосон.

АриШоп-ын жагсаалт:
${NAMES.join('\n')}

Зөвхөн JSON буцаа: {"reply": "...", "ko": "...", "picks": ["..."]}`;

function gatewayToken(req) {
  return process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || '';
}

function parseJson(txt) {
  const s = String(txt || '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  try { return JSON.parse(s); } catch (e) {}
  const m = s.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
  return null;
}

// AI-ийн хариунд үнэ (₮, вон, %) орсон бол тэр өгүүлбэрийг хасна — үнийг зөвхөн сайтын томьёо харуулна
function scrubPrices(text) {
  return String(text || '')
    .split(/(?<=[.!?。\n])\s*/)
    .filter((s) => !/(\d[\d,.\s]*\s*(₮|төг|вон|won|원|₩|%))|((₮|₩)\s*\d)/i.test(s))
    .join(' ')
    .trim();
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST хэрэгтэй' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const message = String(body.message || '').trim().slice(0, 500);
  const image = typeof body.image === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(body.image) ? body.image : '';
  if (body.image && !image) return res.status(400).json({ error: 'Зураг JPG/PNG/WEBP байх ёстой' });
  if (image.length > MAX_IMAGE) return res.status(413).json({ error: 'Зураг хэт том байна' });
  if (!message && !image) return res.status(400).json({ error: 'Асуулт эсвэл зураг хэрэгтэй' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  if (limited(ip)) return res.status(429).json({ error: 'Хэт олон асуулт ирлээ. Хэдэн минутын дараа дахин оролдоорой.' });

  const token = gatewayToken(req);
  if (!token) {
    // AI тохируулаагүй — толь бичгээр солонгос үг гаргаж өгнө (сайт өөрөө хайлт хийнэ)
    const tr = message ? toKorean(message) : { query: '', translated: false };
    const ko = tr.translated ? tr.query.replace(/[а-яөүё]+/gi, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
    return res.json({ ai: false, reply: '', ko, picks: [] });
  }

  const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
  const messages = [{ role: 'system', content: SYSTEM }];
  for (const h of history) {
    const t = String((h && h.text) || '').slice(0, 400);
    if (t) messages.push({ role: h.who === 'me' ? 'user' : 'assistant', content: t });
  }
  const content = [{ type: 'text', text: message || 'Энэ зураг дээрх барааг Солонгосоос олж өгөөч.' }];
  if (image) content.push({ type: 'image_url', image_url: { url: image } });
  messages.push({ role: 'user', content });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const r = await fetch(GATEWAY, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      // Gemini 2.5 Flash «бодох» токеноо max_tokens-оос зарцуулдаг тул хязгаарыг өндөр, бодолтыг бага байлгана
      body: JSON.stringify({ model: MODEL, messages, temperature: 0.3, max_tokens: 2000, reasoning_effort: 'low', response_format: { type: 'json_object' } }),
    });
    if (!r.ok) {
      console.error('assistant: gateway', r.status, (await r.text()).slice(0, 300));
      return res.status(502).json({ ai: false, error: 'AI туслах түр ажиллахгүй байна' });
    }
    const d = await r.json();
    const choice = (d && d.choices && d.choices[0]) || {};
    const out = parseJson(choice.message && choice.message.content) || {};
    const ko = String(out.ko || '').replace(/[<>"]/g, '').trim().slice(0, 60);
    if (!out.reply) console.error('assistant: хоосон хариу', choice.finish_reason, String((choice.message && choice.message.content) || '').slice(0, 200));
    const reply = scrubPrices(out.reply).slice(0, 700) ||
      (ko ? 'Солонгосын дэлгүүрүүдээс хайж үзье 👇' : 'Уучлаарай, ойлгосонгүй. Ямар бараа хайж байгаагаа арай дэлгэрэнгүй бичих эсвэл зургийг нь илгээгээрэй.');
    const picks = (Array.isArray(out.picks) ? out.picks : []).map(String).filter((n) => NAMES.includes(n)).slice(0, 4);
    return res.json({ ai: true, reply, ko, picks });
  } catch (e) {
    console.error('assistant:', e && e.message);
    return res.status(502).json({ ai: false, error: 'AI туслах түр ажиллахгүй байна' });
  } finally {
    clearTimeout(timer);
  }
}
