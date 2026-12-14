// DM-ийн дүрэмд суурилсан монгол хариулагч (AI-гүй — найдвартай, үнэгүй)
import { calcQuote, parseKrw, parseWeight, quoteText, fmt } from './_pricing.js';
import { lookupLink, FASHION } from './search.js';
import { getSession, setSession, clearSession, getOrder, newOrderId, saveOrder, pauseBot } from './_db.js';
import { tryonEnabled, allowTryon, firstTime, makeTryon } from './_tryon.js';
import { sendText, sendImage, sendQuick } from './_meta.js';

const SITE = process.env.SITE_URL || 'https://arishopkorea.vercel.app';
const DAYS = process.env.DELIVERY_DAYS || '7–14';
const PAYMENT =
  process.env.PAYMENT_INFO ||
  'QPay эсвэл Хаан банкаар төлнө. Дансны мэдээллийг ажилтан тань руу илгээнэ. Гүйлгээний утгад захиалгын дугаараа бичээрэй.';

const has = (t, words) => words.some((w) => t.includes(w));

const FAQ = [
  { keys: ['хэд хоног', 'хэзээ ирэх', 'хугацаа', 'удах уу', 'хүргэлт'], answer: `🚚 Солонгосоос Улаанбаатар хүртэл ${DAYS} хоног болдог.` },
  { keys: ['төлбөр', 'данс', 'qpay', 'хаан банк', 'яаж төлөх'], answer: '💳 ' + PAYMENT },
  {
    keys: ['яаж захиал', 'захиалга өгөх', 'захиалмаар'],
    answer:
      '🛒 Coupang, Naver, Olive Young, Musinsa зэргээс авах барааныхаа линк болон вон дээрх үнийг бичээд явуулаарай.\nЖишээ: https://coupang.com/... 35000вон',
  },
  { keys: ['сайт', 'вэб', 'хаана байдаг'], answer: '🌐 ' + SITE },
];

const HELP = [
  'Сайн байна уу! АриШоп 🇰🇷→🇲🇳',
  '• Үнэ бодуулах: барааны линк + вон дээрх үнэ (жишээ: 35000вон)',
  '• Захиалга шалгах: захиалгын дугаар (жишээ: ARI-1001)',
  '• Бусад: "хүргэлт", "төлбөр" гэж бичээрэй',
  'Хүнтэй ярих бол "оператор" гэж бичээрэй.',
].join('\n');

const QUICK = [
  { title: '✨ Өөр дээрээ үзэх', payload: 'TRYON' },
  { title: '🛒 Захиалах', payload: 'ORDER' },
];

// «Өөр дээрээ үзэх»-ийг зөвшөөрөөд зургаа хүлээж байгаа эсэх (зурагтай хамт тайлбар бичсэн ч зургийг боловсруулахад хэрэглэнэ)
export async function waitingForPhoto(psid) {
  const sess = await getSession(psid);
  return !!(sess && sess.tryonWait && sess.productImage && tryonEnabled());
}

// Хэрэглэгч зураг илгээхэд: зөвхөн «Өөр дээрээ үзэх»-ийг зөвшөөрсөн үед боловсруулна. Бусад үед false (ажилтан хариулна).
export async function handleImage(psid, imageUrl, mid) {
  const sess = await getSession(psid);
  if (!sess || !sess.tryonWait || !sess.productImage || !tryonEnabled()) return false;
  if (!(await firstTime(mid))) return true;
  const lim = await allowTryon(psid);
  if (!lim.ok) {
    await sendText(psid, lim.why === 'user' ? 'Өнөөдрийн 3 удаагийн боломж дууслаа 🙏 Маргааш дахин оролдоорой.' : 'Өнөөдөр хүсэлт их байна 🙏 Маргааш дахин оролдоорой.');
    return true;
  }
  await setSession(psid, { ...sess, tryonWait: false });
  await sendText(psid, '⏳ Зургийг бэлдэж байна… (20–40 секунд)');
  try {
    const img = await makeTryon(imageUrl, sess.productImage, sess.productName);
    await sendImage(psid, img);
    await sendQuick(psid,
      '✨ Ингэж харагдана! (AI-ийн бүтээсэн жишээ зураг — бодит бараа бага зэрэг ялгаатай байж болно)\n💰 ' + fmt(sess.totalMnt || 0) + '\nЗахиалах уу?',
      [{ title: '🛒 Захиалах', payload: 'ORDER' }, { title: '✨ Дахин оролдох', payload: 'TRYON' }]);
  } catch (e) {
    console.error('tryon:', e.message);
    await sendText(psid, 'Уучлаарай, зургийг бэлдэж чадсангүй 🙏 Өөр зураг илгээж дахин оролдоорой эсвэл «захиалах» гэж бичээрэй.');
    await setSession(psid, { ...sess, tryonWait: true });
  }
  return true;
}

export async function handleMessage(psid, raw) {
  const text = String(raw).trim();
  const t = text.toLowerCase();

  // 0. Хүн рүү шилжүүлэх
  if (has(t, ['оператор', 'хүнтэй'])) {
    await clearSession(psid);
    await pauseBot(psid);
    return 'Ойлголоо, удахгүй ажилтан хариулна 🙏';
  }

  // 1. Захиалгын дугаар → явц
  const idMatch = text.match(/ARI-\d{4,}/i);
  if (idMatch) {
    const o = await getOrder(idMatch[0]);
    if (!o) return idMatch[0].toUpperCase() + ' дугаартай захиалга олдсонгүй. Дугаараа шалгаад дахин бичээрэй.';
    return `📦 ${o.id}: ${o.status}\nДүн: ${fmt(o.totalMnt)}\nХянах: ${SITE}/track?id=${o.id}`;
  }

  const sess = await getSession(psid);

  // 2. Холбоо барих мэдээлэл хүлээж байгаа
  if (sess && sess.step === 'need_contact' && sess.orderId) {
    const phone = (text.match(/\d{8}/) || [])[0];
    if (!phone) return 'Нэр, 8 оронтой утасны дугаар, хүргүүлэх хаягаа нэг мессежээр бичээрэй.';
    const now = Date.now();
    const order = {
      id: sess.orderId,
      psid,
      name: text.split(/[\n,]/)[0].replace(phone, '').trim().slice(0, 60),
      phone,
      address: text.slice(0, 300),
      link: sess.link || '',
      krw: sess.krw,
      totalMnt: sess.totalMnt,
      status: 'Захиалга авсан',
      createdAt: now,
      updatedAt: now,
      history: [{ status: 'Захиалга авсан', at: now }],
    };
    await saveOrder(order);
    await clearSession(psid);
    return [
      '✅ Захиалга бүртгэгдлээ: ' + order.id,
      'Барааны дүн: ' + fmt(order.totalMnt),
      '',
      '💳 ' + PAYMENT,
      `Төлбөр шалгагдмагц худалдаж авна. Явцаа энд эсвэл ${SITE}/track?id=${order.id} хаягаар хараарай.`,
    ].join('\n');
  }

  // 2б. «✨ Өөр дээрээ үзэх» — хэрэглэгч өөрөө товч дарж зөвшөөрнө
  if (has(t, ['өөр дээрээ үзэх', 'өөр дээрээ үзье', 'дахин оролдох'])) {
    if (!tryonEnabled()) return 'Энэ үйлчилгээ түр ажиллахгүй байна 🙏';
    if (!sess || !sess.productImage) return 'Эхлээд сонирхсон барааныхаа холбоосыг илгээгээрэй — дараа нь өөр дээрээ үзэж болно ✨';
    await setSession(psid, { ...sess, tryonWait: true });
    return [
      '✨ Өөрийн зургаа илгээгээрэй (нүүр эсвэл бүтэн биеэр, гэрэлтэй газар).',
      'Бид таны зураг дээр «' + (sess.productName || 'энэ бараа') + '»-г байрлуулж буцааж илгээнэ.',
      '🔒 Зургийг зөвхөн үүнд ашиглана, хадгалахгүй. Болих бол «болих» гэж бичээрэй.',
    ].join('\n');
  }
  if (sess && sess.tryonWait && has(t, ['болих', 'үгүй', 'хэрэггүй'])) {
    await setSession(psid, { ...sess, tryonWait: false });
    return 'Ойлголоо 👍 Захиалах бол «захиалах» гэж бичээрэй.';
  }

  // 3. "захиалах" — үнэ бодсоны дараа
  if (sess && sess.step === 'quoted' && has(t, ['захиалах', 'захиална', 'авъя', 'авна'])) {
    if (!sess.krw) return 'Эхлээд барааны үнийг вон-оор бичээрэй (жишээ: 35000вон), тэгээд үнийг бодоод өгье.';
    const orderId = await newOrderId();
    await setSession(psid, { ...sess, step: 'need_contact', orderId });
    return 'Сайн байна! Нэр, утасны дугаар, хүргүүлэх хаягаа нэг мессежээр бичээрэй.';
  }

  // 4. Үнэ бодох
  const krw = parseKrw(text);
  const link = (text.match(/https?:\/\/\S+/) || [])[0];
  if (krw) {
    const q = await calcQuote(krw, parseWeight(text));
    // Ижил барааны өөр сонголтын үнийг гараар бичвэл барааны зураг, нэрийг хадгална («Өөр дээрээ үзэх» ажилласаар байна)
    const same = sess && sess.productImage && (!link || link === sess.link);
    const keep = same ? { productImage: sess.productImage, productName: sess.productName || '' } : {};
    await setSession(psid, { step: 'quoted', krw, totalMnt: q.totalMnt, link: link || (sess && sess.link) || '', ...keep });
    const msg = quoteText(q, DAYS);
    return same && tryonEnabled() ? { text: msg, quick: QUICK } : msg;
  }
  if (link) {
    // Холбоосоос үнийг автоматаар олохыг оролдоно (зарим дэлгүүр гаднаас хаадаг тул олдохгүй байж болно)
    // Сайтын хайлттай ИЖИЛ логик: зөвшөөрөгдсөн дэлгүүр, апп-ын богино холбоос, Musinsa API, SSRF хамгаалалт
    const { mall, got: found } = await lookupLink(link);
    const sizeNote = FASHION.has(mall) ? '\n📏 Размер, өнгөө бичээрэй — нөөцийг ажилтан шалгаж баталгаажуулна.' : '';
    if (found) {
      const q = await calcQuote(found.krw, parseWeight(text));
      await setSession(psid, { step: 'quoted', krw: found.krw, totalMnt: q.totalMnt, link, productImage: found.image || '', productName: found.title || '' });
      const msg = (found.title ? '🛍 ' + found.title + '\n' : '') + quoteText(q, DAYS) +
        sizeNote + '\n\n(Үнийг холбоосоос автоматаар уншсан. Өөр сонголт/хэмжээ бол вон дээрх үнийг бичээрэй.)';
      return found.image && tryonEnabled() ? { text: msg, quick: QUICK } : msg;
    }
    await setSession(psid, { step: 'quoted', krw: 0, totalMnt: 0, link });
    return 'Линк хүлээж авлаа 👍' + (mall ? ' (' + mall + ')' : '') + ' Сайт дээр харагдаж байгаа үнийг вон-оор бичээрэй (жишээ: 35000вон).' + sizeNote;
  }

  // 4б. Сайтын "Солонгосоос хайх" → "Messenger-ээр хүсэлт илгээх" товчоор ирсэн мессеж
  if (has(t, ['үнийг нь хэлж өгнө үү']) && has(t, ['захиалмаар'])) {
    return [
      'Хүсэлтийг хүлээж авлаа 🙏 Ажилтан Солонгосоос хайгаад үнийг удахгүй хэлнэ.',
      'Хурдан бол: барааны линкийг илгээгээрэй (Olive Young, Musinsa, Gmarket…) — үнийг шууд бодоод өгье.',
    ].join('\n');
  }

  // 5. Түгээмэл асуулт
  for (const f of FAQ) if (has(t, f.keys)) return f.answer;

  return HELP;
}

// Пост дээрх сэтгэгдэлд өгөх хариу (зөвхөн худалдан авах сонирхолтой үед)
export function commentReplies(message) {
  const t = String(message || '').toLowerCase();
  if (!has(t, ['үнэ', 'хэд', 'price', 'захиал', 'авъя', 'байгаа юу', 'мэдээлэл', 'dm'])) return null;
  return {
    publicReply: 'Сайн байна уу! Мессежээр дэлгэрэнгүй мэдээлэл илгээлээ 📩',
    dm: 'Сайн байна уу! Сэтгэгдэл бичсэнд баярлалаа 😊 Сонирхсон барааныхаа линк эсвэл вон дээрх үнийг бичвэл төгрөгөөр бодоод өгье.',
  };
}
