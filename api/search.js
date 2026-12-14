// Солонгосын дэлгүүрүүдээс (Naver Shopping — Coupang, 11st, Gmarket, Olive Young, Musinsa … нэгтгэдэг) бараа хайх.
// GET /api/search?q=패딩   эсвэл   /api/search?q=өвлийн гутал
// Монгол үгийг жижиг толь бичгээр солонгос руу хөрвүүлнэ. Үнийг сайтын бусад хэсэгтэй ЯГ ижил томьёогоор ₮ болгоно (_pricing.js).
import crypto from 'crypto';
import { krwToMnt } from './_pricing.js';
import { priceFromLink, musinsaGoods } from './_linkprice.js';
import CATALOG from './_catalog.js';

const MARGIN = Number(process.env.MARGIN || 0.15);
const SHIP_MNT = Number(process.env.SHIP_MNT || 0);

// Түгээмэл монгол үг → солонгос хайлтын үг (урт хэллэгийг түрүүлж шалгана)
const DICT = [
  ['нарны тос', '선크림'], ['наранцаг', '선크림'], ['нүүрний маск', '마스크팩'], ['уруулын будаг', '립스틱'], ['уруулын тинт', '립틴트'],
  ['нүүр угаагч', '클렌징폼'], ['цэвэрлэгч тос', '클렌징오일'], ['үсний тос', '헤어오일'], ['үсний маск', '헤어팩'],
  ['дотуур хувцас', '내의'], ['дулаан дотуур', '발열내의'], ['хөнгөн пуховик', '경량패딩'], ['пуховик', '패딩'], ['куртик', '패딩'],
  ['гар утасны гэр', '폰케이스'], ['гар утас', '휴대폰'], ['утасны гэр', '폰케이스'], ['чихэвч', '이어폰'], ['цэнэглэгч', '충전기'], ['зөөврийн компьютер', '노트북'],
  ['хүүхдийн', '아동'], ['эмэгтэй', '여성'], ['эрэгтэй', '남성'], ['өвлийн', '겨울'], ['зуны', '여름'],
  ['крем', '크림'], ['тоник', '토너'], ['сарум', '세럼'], ['серум', '세럼'], ['ампул', '앰플'], ['маск', '마스크팩'], ['лосьон', '로션'],
  ['шампунь', '샴푸'], ['кушон', '쿠션'], ['пудр', '파우더'], ['сүрчиг', '향수'], ['үнэртэн', '향수'], ['тинт', '틴트'],
  ['пүүз', '운동화'], ['гутал', '신발'], ['шаахай', '슬리퍼'], ['ботинк', '부츠'], ['цүнх', '가방'], ['түрийвч', '지갑'],
  ['цамц', '티셔츠'], ['футболк', '티셔츠'], ['худади', '후드티'], ['свитер', '니트'], ['ноосон', '울'], ['хүрэм', '자켓'], ['пальто', '코트'], ['коат', '코트'],
  ['өмд', '바지'], ['жинс', '청바지'], ['даашинз', '원피스'], ['юбка', '스커트'], ['малгай', '모자'], ['ороолт', '목도리'], ['бээлий', '장갑'], ['оймс', '양말'],
  ['тоглоом', '장난감'], ['ном', '책'], ['витамин', '비타민'], ['рамен', '라면'], ['гоймон', '라면'], ['кофе', '커피'], ['цай', '차'],
  ['тогоо', '냄비'], ['будааны тогоо', '전기밥솥'], ['аяга', '컵'], ['хутга', '칼'], ['дэр', '베개'], ['хөнжил', '이불'],
  ['цагаан', '화이트'], ['хар', '블랙'], ['улаан', '레드'], ['ягаан', '핑크'], ['саарал', '그레이'], ['цэнхэр', '블루'], ['ногоон', '그린'], ['бор', '브라운'],
  ['гарын тос', '핸드크림'], ['гарын крем', '핸드크림'], ['уруулын бам', '립밤'], ['уруулын тос', '립밤'], ['хөлийн крем', '풋크림'], ['дулаан оймс', '수면양말'],
  ['дрон', '드론'], ['камер', '카메라'], ['цаг', '시계'], ['ухаалаг цаг', '스마트워치'], ['дэлгэц', '모니터'], ['гар', '키보드'], ['хулгана', '마우스'],
].sort((a, b) => b[0].length - a[0].length);

export function toKorean(q) {
  let s = ' ' + q.toLowerCase().replace(/\s+/g, ' ') + ' ';
  let hits = 0;
  for (const [mn, ko] of DICT) {
    // Богино үгэнд (цаг, гар…) нөхцөл залгахгүй — "цагаан" → "цаг" гэж андуурахаас сэргийлнэ
    const suffix = mn.length >= 4 ? '([а-яөүё]{0,4})' : '()';
    const re = new RegExp('(^|[\\s,])' + mn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + suffix + '(?=[\\s,]|$)', 'gi');
    s = s.replace(re, (m, pre) => { hits++; return pre + ko; });
  }
  s = s.trim();
  return { query: s, translated: hits > 0, leftoverCyrillic: /[а-яөүё]/i.test(s) };
}

const clean = (t) => String(t || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

// Coupang ("Access Denied") болон Naver Shopping ("접속 제한") нь гаднаас орж ирсэн холбоосыг хаадаг тул жагсаалтад оруулаагүй.
// Хайлтын эх сурвалж бүтэлгүйтвэл хэрэглэгчид Солонгосын дэлгүүрүүдийн хайлтын холбоосыг өгнө (үргэлж ажиллана)
const PAGE_ID = process.env.FB_PAGE_ID || '100068325606493';
const shopLinks = (ko, raw) => {
  const q = encodeURIComponent(ko);
  const msg = encodeURIComponent('Сайн байна уу! "' + raw + '" (' + ko + ') бараа захиалмаар байна. Үнийг нь хэлж өгнө үү.');
  return [
    // Хамгийн найдвартай: Messenger-ээр хүсэлт — манай DM бот/ажилтан Солонгосоос хайж өгнө
    { label: '💬 Messenger-ээр хүсэлт илгээх', url: 'https://m.me/' + PAGE_ID + '?text=' + msg, primary: true },
    // Olive Young, Musinsa — Монголоос нээгддэг (2026-11-28 эзэн шалгасан)
    { label: 'Olive Young', url: 'https://www.oliveyoung.co.kr/store/search/getSearchMain.do?query=' + q },
    { label: 'Musinsa', url: 'https://www.musinsa.com/search/goods?keyword=' + q },
    // Gmarket гаднаас орж ирэхэд "봇 확인" шалгалт гаргадаг (2026-11-28 эзэн шалгасан)
    { label: 'Gmarket', url: 'https://www.gmarket.co.kr/n/search?keyword=' + q },
  ];
};

// 1) Naver Shopping (хуучин openapi.naver.com — 2026 онд хязгаарлагдаж эхэлсэн)
async function naver(query) {
  if (!process.env.NAVER_ID || !process.env.NAVER_SECRET) throw new Error('naver: түлхүүргүй');
  const r = await fetch('https://openapi.naver.com/v1/search/shop.json?display=24&sort=sim&query=' + encodeURIComponent(query), {
    headers: { 'X-Naver-Client-Id': process.env.NAVER_ID, 'X-Naver-Client-Secret': process.env.NAVER_SECRET },
  });
  if (!r.ok) {
    let code = '';
    try { const e = await r.json(); code = e.errorCode || ''; } catch (e) {}
    throw new Error('naver ' + r.status + (code ? ' ' + code : ''));
  }
  const d = await r.json();
  return (d.items || []).map((i) => ({
    title: clean(i.title).slice(0, 90), krw: Number(i.lprice) || 0,
    image: String(i.image || '').replace(/^http:/, 'https:'), link: String(i.link || ''), mall: clean(i.mallName) || 'Naver',
  }));
}

// 2) Coupang Partners (COUPANG_ACCESS_KEY / COUPANG_SECRET_KEY тохируулсан бол)
async function coupang(query) {
  const AK = process.env.COUPANG_ACCESS_KEY, SK = process.env.COUPANG_SECRET_KEY;
  if (!AK || !SK) throw new Error('coupang: түлхүүргүй');
  const PATH = '/v2/providers/affiliate_open_api/apis/openapi/products/search';
  const qs = 'keyword=' + encodeURIComponent(query) + '&limit=20';
  const dt = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').slice(2);
  const sig = crypto.createHmac('sha256', SK).update(dt + 'GET' + PATH + qs).digest('hex');
  const r = await fetch('https://api-gateway.coupang.com' + PATH + '?' + qs, {
    headers: { Authorization: `CEA algorithm=HmacSHA256, access-key=${AK}, signed-date=${dt}, signature=${sig}` },
  });
  if (!r.ok) throw new Error('coupang ' + r.status);
  const d = await r.json();
  return (((d.data || {}).productData) || []).map((i) => ({
    title: clean(i.productName).slice(0, 90), krw: Number(i.productPrice) || 0,
    image: String(i.productImage || ''), link: String(i.productUrl || ''), mall: 'Coupang',
  }));
}

// Брэндийн албан ёсны дэлгүүр + түгээмэл дэлгүүрүүд: холбоосоор захиалах (хост бүрийг нэрээр нь зөвшөөрнө — SSRF хамгаалалт)
const LINK_SHOPS = [
  [/(^|\.)nike\.com$/, 'Nike'],
  [/(^|\.)adidas\.co\.kr$/, 'Adidas'],
  [/(^|\.)newbalance\.co\.kr$/, 'New Balance'],
  [/(^|\.)musinsa\.com$/, 'Musinsa'],
  [/(^|\.)29cm\.co\.kr$/, '29CM'],
  [/(^|\.)oliveyoung\.co\.kr$/, 'Olive Young'],
  [/(^|\.)gmarket\.co\.kr$/, 'Gmarket'],
  [/(^|\.)11st\.co\.kr$/, '11st'],
  [/(^|\.)coupang\.com$/, 'Coupang'],
  [/(^|\.)naver\.com$/, 'Naver'],
  // Апп-ын "Хуваалцах"-аас гардаг богино холбоосууд (redirect бүрийг тухайн дэлгүүрийн хост эсэхийг шалгана)
  [/^naver\.me$/, 'Naver'],
  [/^coupa\.ng$/, 'Coupang'],
  [/^musinsa\.onelink\.me$/, 'Musinsa'],
  [/^oy\.run$/, 'Olive Young'], // Olive Young апп-ын «공유» холбоос (2026-12 эзэн туршсан)
  [/(^|\.)a-bly\.com$/, 'Ably'],
  [/(^|\.)kurly\.com$/, 'Kurly'],
];
// Хувцас/гутлын дэлгүүр — размер, өнгө заавал асууна
export const FASHION = new Set(['Musinsa', '29CM', 'Nike', 'Adidas', 'New Balance', 'Ably']);
export const shopOf = (host) => { const h = String(host || '').toLowerCase(); const f = LINK_SHOPS.find(([re]) => re.test(h)); return f ? f[1] : ''; };

// Холбоосоос үнэ/нэр/зургийг унших — сайтын хайлт ба Messenger бот ХОЁУЛАА үүнийг ашиглана (нэг логик).
// → { url, mall, krPage, got } ; got = { krw, title, image } эсвэл null
export async function lookupLink(raw) {
  let u;
  try { u = new URL(String(raw).replace(/[),.。」』]+$/, '')); } catch (e) { return { url: null, mall: '', krPage: false, got: null }; }
  const mall = u.protocol === 'https:' ? shopOf(u.hostname) : '';
  // Nike нь олон улсын домэйн — зөвхөн Солонгосын (/kr/) хуудсыг вон гэж үзнэ
  const krPage = mall !== 'Nike' || /^\/kr(\/|$)/i.test(u.pathname);
  if (!mall || !krPage) return { url: u, mall, krPage, got: null };
  const got = (mall === 'Musinsa' && (await musinsaGoods(u.href))) || (await priceFromLink(u.href, 6000, (h) => shopOf(h) === mall, true));
  // Зураггүй ч үнэ уншигдсан бол буцаана — Messenger-ийн үнийн тооцоонд зураг заавал биш (сайт өөрөө зурагтайг шүүнэ)
  return { url: u, mall, krPage, got: got && got.krw ? got : null };
}

async function linkMode(raw, res) {
  const { url: u, mall, krPage, got } = await lookupLink(raw);
  if (!u) return res.json({ query: raw, mode: 'link', count: 0, items: [], links: [], hint: 'Холбоос буруу байна. Барааны хуудасны хаягийг бүтнээр нь хуулж оруулна уу.' });
  const PAGE = process.env.FB_PAGE_ID || '100068325606493';
  const ask = (txt) => [{ label: '💬 Messenger-ээр энэ холбоосоор захиалах', url: 'https://m.me/' + PAGE + '?text=' + encodeURIComponent(txt), primary: true }];
  if (!mall || !krPage) {
    return res.json({ query: raw, mode: 'link', count: 0, items: [], links: ask('Сайн байна уу! Энэ барааг захиалмаар байна: ' + u.href), hint: 'Энэ дэлгүүрийн үнийг автоматаар уншдаггүй. Messenger-ээр холбоосоо илгээвэл бид үнийг нь хэлж өгнө.' });
  }
  const links = ask('Сайн байна уу! ' + mall + '-ээс энэ барааг захиалмаар байна (хэмжээ/өнгө: ...): ' + u.href);
  if (!got || !got.image) {
    return res.json({ query: raw, mode: 'link', mall, count: 0, items: [], links, hint: mall + '-ийн үнийг автоматаар уншиж чадсангүй (дэлгүүр гаднаас уншихыг хаадаг). Messenger-ээр холбоос, хэмжээ, өнгөө илгээгээрэй — үнийг нь баталгаажуулж хэлнэ.' });
  }
  const rate = await krwToMnt();
  const item = { title: got.title || (mall + ' бараа'), krw: got.krw, image: got.image, link: u.href, mall, mnt: Math.round((got.krw * rate * (1 + MARGIN) + SHIP_MNT) / 1000) * 1000 };
  res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
  return res.json({ query: raw, mode: 'link', mall, count: 1, items: [item], links, hint: mall + '-ийн албан ёсны хуудсаас уншсан үнэ. Хэмжээ, өнгөө захиалахдаа бичээрэй; хямдрал дууссан бол үнэ өөрчлөгдөж болно.' });
}

// Солонгос хайлт хоосон үед: манай каталогоос монгол нэр + СОЛОНГОС хайлтын үг + брэндээр төстэй барааг олно.
// (Сайт зөвхөн монгол нэрээр тааруулдаг байсан тул «보습 크림» гэх мэт солонгос хайлтад юу ч гардаггүй байсан)
export function localMatches(...texts) {
  const words = [...new Set(texts.join(' ').toLowerCase().replace(/[.,!?()\[\]"']/g, ' ').split(/\s+/)
    .filter((w) => (/[\uac00-\ud7a3]/.test(w) ? w.length >= 2 : w.length >= 3))
    .map((w) => (/[а-яөүё]/.test(w) ? w.slice(0, 5) : w)))];
  if (!words.length) return [];
  return CATALOG
    .map(([mn, ko, brand], i) => {
      const hay = (mn + ' ' + ko + ' ' + brand).toLowerCase();
      return { mn, i, score: words.filter((w) => hay.includes(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 8)
    .map((x) => x.mn);
}

export default async function handler(req, res) {
  const full = String((req.query && req.query.q) || '').trim();
  // Апп-аас хуваалцахад "[쿠팡] барааны нэр https://..." гэх мэт текст ирдэг — холбоосыг хаана ч байсан олно
  const um = full.match(/https?:\/\/[^\s"'<>]+/i);
  if (um) return linkMode(um[0].replace(/[),.。」』]+$/, '').slice(0, 600), res);
  const raw = full.slice(0, 80);
  if (!raw) return res.status(400).json({ error: 'Хайх үгээ бичнэ үү' });
  const tr = toKorean(raw);
  // Орчуулагдаагүй кирилл үг хайлтад юу ч олдуулахгүй тул хасна
  const query = tr.query.replace(/[а-яөүё]+/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!query) {
    return res.json({ query: raw, searched: '', local: localMatches(raw), count: 0, items: [], links: shopLinks(raw, raw), hint: 'Солонгос эсвэл англиар бичвэл илүү сайн олдоно (жишээ: 패딩, Nike, sunscreen).' });
  }
  const errors = [];
  let items = [], source = '';
  for (const [name, fn] of [['naver', naver], ['coupang', coupang]]) {
    try { items = await fn(query); source = name; if (items.length) break; } catch (e) { errors.push(e.message); }
  }
  if (errors.length) console.error('search:', errors.join(' | '));
  const rate = await krwToMnt();
  items = items
    .map((i) => ({ ...i, mnt: Math.round((i.krw * rate * (1 + MARGIN) + SHIP_MNT) / 1000) * 1000 }))
    .filter((i) => i.krw >= 1000 && /^https:\/\//.test(i.image) && /^https:\/\//.test(i.link));
  const links = shopLinks(query, raw);
  let hint = tr.leftoverCyrillic ? 'Зарим үгийг орчуулж чадсангүй — солонгос эсвэл англиар бичвэл илүү олдоно.' : '';
  if (!items.length && errors.length) {
    hint = 'Шууд хайлт одоохондоо ажиллахгүй байна. Messenger-ээр хүсэлтээ илгээгээрэй — бид Солонгосоос хайж, үнийг нь хэлж өгнө. Эсвэл Olive Young, Musinsa-аас өөрөө олоод холбоосыг нь илгээж болно.';
  }
  res.setHeader('Cache-Control', items.length ? 's-maxage=3600, stale-while-revalidate=86400' : 'no-store');
  res.json({ query: raw, searched: query, source, count: items.length, items, local: items.length ? [] : localMatches(raw, query), links, hint, errors });
}
