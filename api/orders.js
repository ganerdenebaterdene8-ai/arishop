// Захиалга:
//   GET  /api/orders?id=ARI-1001           → нийтэд (зөвхөн явц, утас/хаяг харуулахгүй)
//   GET  /api/orders?all=1   + x-admin-key → бүх захиалга (админ)
//   GET   /api/orders?mine=1   (Bearer)          → { ids } — нэвтэрсэн хэрэглэгчийн өөрийн захиалгууд
//   GET   /api/orders?pii=1  + x-admin-key эсвэл x-staff-key → { role, pii:{ id:{customer,phone,address} } }
//         Хувийн мэдээлэл зөвхөн энд (серверт) хадгалагдана, Firestore-д бичигдэхгүй.
//   PATCH /api/orders        + x-admin-key { id, status } → явц шинэчилж, Messenger-ээр мэдэгдэнэ
//                                          { id, cancel:true } → цуцалж, хассан оноог буцаана
//   POST  /api/orders  (сайтаас; Bearer токентой бол оноо ашиглаж болно)
//         { id, items:[{name,price,qty,coupang}], phone, address, cargo, usePoints } → { id, subtotalMnt, pointsUsed, totalMnt, points }
// Оноо: хэрэглэгч "Хүлээлгэн өгсөн" болоход төлсөн дүнгийн POINTS_RATE (1%)-ийг авна.
import crypto from 'node:crypto';
import { cmd, getOrder, saveOrder, listOrders, lastUserMsg, dbReady } from './_db.js';
import { phoneFromReq, normPhone, spendPoints, addPoints, balance, grantOnce, tooMany, POINTS_RATE } from './_points.js';
import { sendText } from './_meta.js';
import { fmt } from './_pricing.js';

const SITE = process.env.SITE_URL || 'https://arishopkorea.vercel.app';
export const STATUSES = [
  'Захиалга авсан',
  'Төлбөр баталгаажсан',
  'Солонгост худалдаж авсан',
  'Монгол руу илгээсэн',
  'Улаанбаатарт ирсэн',
  'Хүлээлгэн өгсөн',
];

export const CANCELLED = 'Цуцалсан';
const num = (v) => parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10) || 0;
const clip = (v, n) => String(v ?? '').slice(0, n);
const ip = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';

const safeEq = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};
const isAdmin = (req) => !!process.env.ADMIN_KEY && safeEq(req.headers['x-admin-key'], process.env.ADMIN_KEY);
const isStaff = (req) => !!process.env.STAFF_KEY && safeEq(req.headers['x-staff-key'], process.env.STAFF_KEY);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!dbReady()) return res.status(503).json({ error: 'Өгөгдлийн сан тохируулаагүй' });
  const q = req.query || {};

  if (req.method === 'GET') {
    if (q.mine) {
      const account = await phoneFromReq(req);
      if (!account) return res.status(401).json({ error: 'Дахин нэвтэрнэ үү' });
      return res.json({ ids: (await cmd('LRANGE', 'myord:' + account, 0, 199)) || [] });
    }
    if (q.pii) {
      if (Number(await cmd('GET', 'rl:pii:' + ip(req))) >= 20) return res.status(429).json({ error: 'Хэт олон оролдлого. 15 минутын дараа' });
      const role = isAdmin(req) ? 'admin' : isStaff(req) ? 'staff' : null;
      if (!role) {
        // Нууц үг таах оролдлогыг 15 минутад 20-оор хязгаарлана
        await tooMany('pii:' + ip(req), 1e9, 900);
        return res.status(401).json({ error: 'Нууц үг буруу' });
      }
      const pii = {};
      // Хуучин (Firestore-оос шилжүүлсэн) захиалгууд
      const legacy = (await cmd('SMEMBERS', 'pii:ids')) || [];
      if (legacy.length) {
        const vals = (await cmd('MGET', ...legacy.map((id) => 'pii:' + id))) || [];
        legacy.forEach((id, i) => { if (vals[i]) pii[id] = JSON.parse(vals[i]); });
      }
      for (const o of await listOrders(500)) pii[o.id] = { customer: o.customer || '', phone: o.phone || '', address: o.address || '' };
      return res.json({ role, pii });
    }
    if (q.all) {
      if (!isAdmin(req)) return res.status(401).json({ error: 'unauthorized' });
      return res.json(await listOrders());
    }
    const o = q.id ? await getOrder(q.id) : null;
    if (!o) return res.status(404).json({ error: 'Олдсонгүй' });
    return res.json({ id: o.id, status: o.status, totalMnt: o.totalMnt, history: o.history });
  }

  if (req.method === 'POST') {
    const b = req.body || {};
    const id = String(b.id || '').toUpperCase();
    if (!/^ARI-[A-Z0-9]{4,10}$/.test(id)) return res.status(400).json({ error: 'Буруу дугаар' });
    if (await tooMany('ord:' + ip(req), 30, 3600)) return res.status(429).json({ error: 'Хэт олон захиалга' });
    if (await getOrder(id)) return res.status(409).json({ error: 'Давхардсан захиалга' });
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((it) => ({
      name: clip(it.name, 200), price: clip(it.price, 30), qty: Math.min(99, Math.max(1, num(it.qty) || 1)), coupang: clip(it.coupang, 500),
    }));
    if (!items.length) return res.status(400).json({ error: 'Бараа алга' });
    const subtotalMnt = items.reduce((a, it) => a + num(it.price) * it.qty, 0);

    const account = await phoneFromReq(req);
    let pointsUsed = 0;
    if (account && subtotalMnt > 0) {
      const want = Math.min(Math.floor(Number(b.usePoints) || 0), subtotalMnt);
      if (want > 0) {
        if ((await spendPoints(account, want, 'Захиалгад ашигласан', id)) < 0) {
          return res.status(409).json({ error: 'Онооны үлдэгдэл хүрэлцэхгүй', points: await balance(account) });
        }
        pointsUsed = want;
      }
    }
    const now = Date.now();
    const o = {
      id, source: 'site', account: account || null, customer: clip(b.customer, 60),
      name: items.length === 1 ? items[0].name : `Сагс (${items.length} бараа)`,
      items, phone: clip(normPhone(b.phone) || b.phone, 20), address: clip(b.address, 300), cargo: clip(b.cargo, 40),
      subtotalMnt, pointsUsed, totalMnt: subtotalMnt - pointsUsed,
      status: STATUSES[0], createdAt: now, updatedAt: now, history: [{ status: STATUSES[0], at: now }],
    };
    try {
      await saveOrder(o);
    } catch (err) {
      // Захиалга хадгалагдаагүй бол хассан оноог буцаана
      if (pointsUsed > 0) await addPoints(account, pointsUsed, 'Захиалга бүртгэгдээгүй тул буцаав', id).catch((e) => console.error('refund', e));
      throw err;
    }
    // Захиалга хадгалагдсан тул энэ жагсаалт бүтэлгүйтсэн ч оноог буцаахгүй
    if (account) await cmd('LPUSH', 'myord:' + account, id).catch((e) => console.error('myord', e));
    return res.json({ id, subtotalMnt, pointsUsed, totalMnt: o.totalMnt, points: account ? await balance(account) : null });
  }

  if (req.method === 'PATCH') {
    if (!isAdmin(req)) return res.status(401).json({ error: 'unauthorized' });
    const { id, status, cancel } = req.body || {};
    if (!cancel && !STATUSES.includes(status)) return res.status(400).json({ error: 'Буруу төлөв' });
    const o = await getOrder(id);
    if (!o) return res.status(404).json({ error: 'Олдсонгүй' });
    const delivered = STATUSES[STATUSES.length - 1];
    if (o.status === CANCELLED) return res.status(409).json({ error: 'Цуцлагдсан захиалга' });
    if (cancel && o.status === delivered) return res.status(409).json({ error: 'Хүлээлгэн өгсөн захиалгыг цуцлахгүй' });
    const next = cancel ? CANCELLED : status;
    if (o.status === next) return res.json({ ok: true, notified: false, pointsNote: null });
    o.status = next;
    o.updatedAt = Date.now();
    o.history.push({ status: next, at: o.updatedAt });

    // Оноо: цуцалбал хассан оноог буцаана, хүлээлгэн өгвөл төлсөн дүнгийн 1%-ийг олгоно
    let pointsNote = null;
    if (o.account && cancel && o.pointsUsed > 0 &&
        (await grantOnce('refund:' + o.id, o.account, o.pointsUsed, 'Цуцалсан захиалгын оноо буцаав', o.id))) {
      pointsNote = '+' + o.pointsUsed + ' оноо буцаав';
    }
    if (o.account && next === delivered) {
      const earn = Math.floor((o.totalMnt || 0) * POINTS_RATE);
      if (await grantOnce('award:' + o.id, o.account, earn, 'Захиалгын урамшуулал', o.id)) {
        o.pointsEarned = earn;
        pointsNote = '+' + earn + ' оноо олгов';
      }
    }
    await saveOrder(o);

    // Meta-гийн дүрэм: хэрэглэгч сүүлийн 24 цагт бичсэн бол л Messenger-ээр илгээж болно
    let notified = false;
    if (o.psid && Date.now() - (await lastUserMsg(o.psid)) < 24 * 3600 * 1000) {
      try {
        await sendText(o.psid, `📦 ${o.id}: ${next}\nДүн: ${fmt(o.totalMnt)}\n${SITE}/track?id=${o.id}`);
        notified = true;
      } catch (e) {
        console.error(e);
      }
    }
    return res.json({ ok: true, notified, pointsNote });
  }

  res.status(405).end();
}
