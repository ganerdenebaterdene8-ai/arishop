// Хэрэглэгчийн бүртгэл ба оноо:
//   POST   /api/account { action:'signup', name, phone, pass } → { token, name, phone, points }
//   POST   /api/account { action:'login', phone, pass }        → { token, name, phone, points }
//   GET    /api/account  (Authorization: Bearer <token>)       → { name, phone, points, history }
//   DELETE /api/account  (Bearer)                              → гарах
import { dbReady } from './_db.js';
import {
  normPhone, validPhone, getAccount, createAccount, checkPass, newToken,
  phoneFromReq, dropToken, tooMany, loginLocked, loginFailed, loginOk, balance, history, WELCOME_POINTS, POINTS_RATE,
} from './_points.js';

const ip = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!dbReady()) return res.status(503).json({ error: 'Өгөгдлийн сан тохируулаагүй' });

  if (req.method === 'GET') {
    const phone = await phoneFromReq(req);
    const acct = phone && (await getAccount(phone));
    if (!acct) return res.status(401).json({ error: 'Дахин нэвтэрнэ үү' });
    return res.json({
      name: acct.name, phone, points: await balance(phone), history: await history(phone),
      rules: { rate: POINTS_RATE, welcome: WELCOME_POINTS },
    });
  }

  if (req.method === 'DELETE') {
    await dropToken(req);
    return res.json({ ok: true });
  }

  if (req.method !== 'POST') return res.status(405).end();
  const b = req.body || {};
  const phone = normPhone(b.phone);
  const pass = String(b.pass || '');
  if (!validPhone(phone)) return res.status(400).json({ error: 'Утасны дугаараа зөв оруулна уу' });
  if (pass.length > 100) return res.status(400).json({ error: 'Нууц үг хэт урт' });

  if (b.action === 'signup') {
    const name = String(b.name || '').trim().slice(0, 60);
    if (name.length < 2) return res.status(400).json({ error: 'Нэрээ оруулна уу' });
    // Оноо мөнгөтэй адил тул хэт энгийн нууц үгийг хүлээж авахгүй
    if (pass.length < 6) return res.status(400).json({ error: 'Нууц үг дор хаяж 6 тэмдэгт' });
    if (/^(\d)\1+$/.test(pass) || /^(?:012345|123456|1234567|12345678|654321|password|qwerty)/i.test(pass) || pass.replace(/\D/g, '') === phone)
      return res.status(400).json({ error: 'Нууц үг хэт энгийн байна. Өөр нууц үг сонгоно уу' });
    if (await tooMany('su:' + ip(req), 5, 86400)) return res.status(429).json({ error: 'Хэт олон бүртгэл. Маргааш дахин оролдоно уу' });
    const acct = await createAccount({ name, phone, pass });
    if (!acct) return res.status(409).json({ error: 'Энэ дугаар бүртгэлтэй байна. Нэвтэрнэ үү' });
    return res.json({ token: await newToken(phone), name, phone, points: await balance(phone) });
  }

  if (b.action === 'login') {
    // Бүтэлгүй оролдлого: 15 минутад 10, өдөрт 30 хүрвэл түгжинэ
    if (await loginLocked(phone)) return res.status(429).json({ error: 'Хэт олон буруу оролдлого. Дараа дахин оролдох эсвэл пэйжээр бичээрэй' });
    const acct = await getAccount(phone);
    if (!checkPass(acct, pass)) {
      await loginFailed(phone);
      return res.status(401).json({ error: 'Утас эсвэл нууц үг буруу' });
    }
    await loginOk(phone);
    return res.json({ token: await newToken(phone), name: acct.name, phone, points: await balance(phone) });
  }

  return res.status(400).json({ error: 'Буруу хүсэлт' });
}
