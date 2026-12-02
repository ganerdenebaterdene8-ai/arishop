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

async function log(phone, delta, reason, orderId) {
  const e = JSON.stringify({ delta, reason, orderId: orderId || null, at: Date.now() });
  await cmd('LPUSH', 'ptslog:' + phone, e);
  await cmd('LTRIM', 'ptslog:' + phone, 0, 99);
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

// Нэг захиалгад нэг л удаа (олгох/буцаах) — давхар дарахаас хамгаална
export async function once(key) {
  return (await cmd('SET', 'once:' + key, 1, 'NX')) === 'OK';
}
