// Хуучин захиалгын хувийн мэдээллийг (нэр, утас, хаяг) Firestore-оос серверийн
// хаалттай сан (Redis) руу шилжүүлж, Firestore-оос устгана.
//   POST /api/migrate-orders?dry=1  + x-admin-key → хэдэн захиалга хамаарахыг л тоолно
//   POST /api/migrate-orders        + x-admin-key → шилжүүлнэ
// Эхлээд Redis-д бичиж, амжилттай бол л Firestore-оос арилгана — мэдээлэл алдагдахгүй.
// Firestore-ийн дүрмийг чангатгахаас ӨМНӨ ажиллуулна (дараа нь бичих эрхгүй болно).
import crypto from 'node:crypto';
import { cmd, dbReady } from './_db.js';

const BASE = 'https://firestore.googleapis.com/v1/projects/arishop-2671a/databases/(default)/documents';
const PII = ['customer', 'phone', 'address'];

const safeEq = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Firestore REST-ийн утгыг энгийн JS утга болгох
function val(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val);
  if ('mapValue' in v) return obj(v.mapValue.fields || {});
  if ('timestampValue' in v) return v.timestampValue;
  return null;
}
const obj = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, val(v)]));

async function listAll(key) {
  const docs = [];
  let token = '';
  for (let page = 0; page < 50; page++) {
    const u = `${BASE}/orders?pageSize=300&key=${key}` + (token ? '&pageToken=' + encodeURIComponent(token) : '');
    const r = await fetch(u);
    if (!r.ok) throw new Error('Firestore унших: ' + r.status);
    const j = await r.json();
    docs.push(...(j.documents || []));
    token = j.nextPageToken;
    if (!token) break;
  }
  return docs;
}

async function stripPii(docName, key) {
  const mask = PII.map((f) => 'updateMask.fieldPaths=' + f).join('&');
  const r = await fetch(`https://firestore.googleapis.com/v1/${docName}?${mask}&currentDocument.exists=true&key=${key}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: {} }),
  });
  if (!r.ok) throw new Error('Firestore бичих: ' + r.status);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!(process.env.ADMIN_KEY && safeEq(req.headers['x-admin-key'], process.env.ADMIN_KEY))) return res.status(401).json({ error: 'unauthorized' });
  if (!dbReady()) return res.status(503).json({ error: 'Redis тохируулаагүй' });
  const key = process.env.FIREBASE_API_KEY;
  if (!key) return res.status(503).json({ error: 'FIREBASE_API_KEY алга' });
  const dry = !!(req.query && req.query.dry);

  const docs = await listAll(key);
  const withPii = docs.filter((d) => PII.some((f) => d.fields && f in d.fields));
  if (dry) return res.json({ total: docs.length, withPii: withPii.length, dry: true });

  let moved = 0;
  const failed = [];
  for (const d of withPii) {
    const o = obj(d.fields);
    const id = String(o.id || d.name.split('/').pop());
    try {
      const prev = JSON.parse((await cmd('GET', 'pii:' + id)) || 'null') || {};
      const rec = { customer: o.customer || prev.customer || '', phone: o.phone || prev.phone || '', address: o.address || prev.address || '' };
      await cmd('SET', 'pii:' + id, JSON.stringify(rec));
      await cmd('SADD', 'pii:ids', id);
      // Тэр утсаар бүртгүүлсэн хэрэглэгч хуучин захиалгаа "Миний захиалга"-д харна
      const ph = String(rec.phone).replace(/\D/g, '').slice(-12);
      if (ph.length >= 8 && (await cmd('SADD', 'myordset:' + ph, id))) await cmd('LPUSH', 'myord:' + ph, id);
      // Redis-д бичигдсэнийг баталгаажуулаад л Firestore-оос арилгана
      if (!(await cmd('GET', 'pii:' + id))) throw new Error('Redis баталгаажсангүй');
      await stripPii(d.name, key);
      moved++;
    } catch (e) {
      failed.push(id);
      console.error('migrate', id, e.message);
    }
  }
  return res.json({ total: docs.length, moved, failed });
}
