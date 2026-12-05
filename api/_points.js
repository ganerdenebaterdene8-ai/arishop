// Хэрэглэгчийн бүртгэл ба онооны данс — Upstash Redis (хаалттай).
// Нууц үгийг scrypt-ээр шифрлэж хадгална, хэзээ ч ил хадгалахгүй.
//
// Түлхүүрүүд:
//   acct:<утас>      { name, phone, salt, hash, createdAt }
//   tok:<token>      <утас>                        (60 хоног)
//   pts:<утас>       онооны үлдэгдэл (бүхэл тоо)
//   ptslog:<утас>    сүүлийн 100 гүйлгээ (JSON жагсаалт)
import crypto from 'node:crypto';
import { cmd } from './_db.js';

export const WELCOME_POINTS = Number(process.env.WELCOME_POINTS ?? 3000);
export const POINTS_RATE = Number(process.env.POINTS_RATE ?? 0.01); // хүргэсэн дүнгийн 1%
const TOKEN_TTL = 60 * 24 * 3600;

export const normPhone = (p) => String(p || '').replace(/\D/g, '').slice(-12);
export const validPhone = (p) => p.length >= 8 && p.length <= 12;

function hashPass(pass, salt) {
  return crypto.scryptSync(String(pass), salt, 32).toString('hex');
}

export async function getAccount(phone) {
  const s = await cmd('GET', 'acct:' + phone);
  return s ? JSON.parse(s) : null;
}

// Шинэ бүртгэл. Утас давхардвал null буцаана.
export async function createAccount({ name, phone, pass }) {
  const salt = crypto.randomBytes(16).toString('hex');
  const acct = { name, phone, salt, hash: hashPass(pass, salt), createdAt: Date.now() };
  // NX — зөвхөн байхгүй үед бичнэ (зэрэг бүртгэлээс хамгаална)
  const ok = await cmd('SET', 'acct:' + phone, JSON.stringify(acct), 'NX');
  if (ok !== 'OK') return null;
  if (WELCOME_POINTS > 0) await addPoints(phone, WELCOME_POINTS, 'Бүртгүүлсний бэлэг');
  return acct;
}

export function checkPass(acct, pass) {
  if (!acct) return false;
  const a = Buffer.from(hashPass(pass, acct.salt), 'hex');
  const b = Buffer.from(acct.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function newToken(phone) {
  const t = crypto.randomBytes(24).toString('hex');
  await cmd('SET', 'tok:' + t, phone, 'EX', TOKEN_TTL);
  return t;
}

export async function phoneFromReq(req) {
  const h = String(req.headers.authorization || '');
  const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!/^[a-f0-9]{48}$/.test(t)) return null;
  return (await cmd('GET', 'tok:' + t)) || null;
}

export async function dropToken(req) {
  const h = String(req.headers.authorization || '');
  if (h.startsWith('Bearer ')) await cmd('DEL', 'tok:' + h.slice(7).trim());
}

// Хэт олон оролдлогоос хамгаалах: key-ээр window секундэд max удаа
export async function tooMany(key, max, windowSec) {
  const n = Number(await cmd('INCR', 'rl:' + key));
  if (n === 1) await cmd('EXPIRE', 'rl:' + key, windowSec);
  return n > max;
}

export const balance = async (phone) => Number((await cmd('GET', 'pts:' + phone)) || 0);

// Түүх зөвхөн харуулахад зориулагдсан тул бичиж чадаагүй ч үлдэгдэлд нөлөөлөхгүй
async function log(phone, delta, reason, orderId) {
  try {
    const e = JSON.stringify({ delta, reason, orderId: orderId || null, at: Date.now() });
    await cmd('LPUSH', 'ptslog:' + phone, e);
    await cmd('LTRIM', 'ptslog:' + phone, 0, 99);
  } catch (err) {
    console.error('ptslog', err);
  }
}

export async function history(phone, n = 20) {
  const xs = (await cmd('LRANGE', 'ptslog:' + phone, 0, n - 1)) || [];
  return xs.map((x) => JSON.parse(x));
}

export async function addPoints(phone, n, reason, orderId) {
  n = Math.floor(n);
  if (!(n > 0)) return balance(phone);
  const b = Number(await cmd('INCRBY', 'pts:' + phone, n));
  await log(phone, n, reason, orderId);
  return b;
}

// Атомаар хасна: үлдэгдэл хүрэлцэхгүй бол -1 буцааж юу ч хасахгүй.
const SPEND_LUA =
  "local b=tonumber(redis.call('GET',KEYS[1]) or '0') local n=tonumber(ARGV[1]) " +
  "if n>b then return -1 end redis.call('DECRBY',KEYS[1],n) return b-n";

export async function spendPoints(phone, n, reason, orderId) {
  n = Math.floor(n);
  if (!(n > 0)) return balance(phone);
  const left = Number(await cmd('EVAL', SPEND_LUA, 1, 'pts:' + phone, n));
  if (left < 0) return -1;
  await log(phone, -n, reason, orderId);
  return left;
}

// Нэг захиалгад нэг л удаа олгох/буцаах. Тэмдэг ба үлдэгдлийг нэг атом үйлдлээр
// бичдэг тул нэг нь амжиж нөгөө нь бүтэлгүйтэх боломжгүй (дахин оролдоход аюулгүй).
const GRANT_ONCE_LUA =
  "if redis.call('SET',KEYS[1],1,'NX') then return redis.call('INCRBY',KEYS[2],ARGV[1]) end return -1";

export async function grantOnce(key, phone, n, reason, orderId) {
  n = Math.floor(n);
  if (!(n > 0)) return false;
  const r = Number(await cmd('EVAL', GRANT_ONCE_LUA, 2, 'once:' + key, 'pts:' + phone, n));
  if (r < 0) return false;
  await log(phone, n, reason, orderId);
  return true;
}

// Нэвтрэх оролдлого: зөвхөн бүтэлгүйтлийг тоолно
export async function loginLocked(phone) {
  const [a, b] = await Promise.all([cmd('GET', 'rl:lf:' + phone), cmd('GET', 'rl:lfd:' + phone)]);
  return Number(a || 0) >= 10 || Number(b || 0) >= 30;
}
export async function loginFailed(phone) {
  await tooMany('lf:' + phone, 1e9, 900);
  await tooMany('lfd:' + phone, 1e9, 86400);
}
export const loginOk = (phone) => cmd('DEL', 'rl:lf:' + phone);
