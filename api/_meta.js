// Facebook Graph API туслах функцууд (Messenger + сэтгэгдэл)
import crypto from 'crypto';

const G = 'https://graph.facebook.com/v21.0/';

async function post(path, body) {
  const r = await fetch(G + path + '?access_token=' + process.env.FB_PAGE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (j.error) throw new Error('Graph ' + path + ': ' + j.error.message);
  return j;
}

// Webhook-ийн гарын үсэг шалгах (хуурамч хүсэлтээс хамгаална)
export function verifySignature(raw, header) {
  const secret = process.env.FB_APP_SECRET;
  if (!secret || !header) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(String(header));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const PAGE = () => process.env.FB_PAGE_ID;

// 24 цагийн цонх дотор Messenger мессеж
export const sendText = (psid, text) =>
  post(PAGE() + '/messages', { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text } });

// Сэтгэгдэлд нийтэд харагдах хариу
export const replyComment = (commentId, message) => post(commentId + '/comments', { message });

// Сэтгэгдэл бичсэн хүнд нэг удаагийн хувийн мессеж (Private Reply)
export const privateReply = (commentId, text) =>
  post(PAGE() + '/messages', { recipient: { comment_id: commentId }, message: { text } });

export const isPageId = (id) => !!id && id === PAGE();

// Түргэн хариултын товчтой мессеж (quick replies). replies: [{ title, payload }]
export const sendQuick = (psid, text, replies) =>
  post(PAGE() + '/messages', {
    recipient: { id: psid },
    messaging_type: 'RESPONSE',
    message: { text, quick_replies: replies.map((r) => ({ content_type: 'text', title: r.title.slice(0, 20), payload: r.payload })) },
  });

// Зураг (Buffer)-ыг шууд хавсралт болгож илгээнэ — гадны хостинг шаардлагагүй
export async function sendImage(psid, buf, type = 'image/png') {
  const fd = new FormData();
  fd.append('recipient', JSON.stringify({ id: psid }));
  fd.append('messaging_type', 'RESPONSE');
  fd.append('message', JSON.stringify({ attachment: { type: 'image', payload: { is_reusable: false } } }));
  fd.append('filedata', new Blob([buf], { type }), type === 'image/png' ? 'tryon.png' : 'tryon.jpg');
  const r = await fetch(G + PAGE() + '/messages?access_token=' + process.env.FB_PAGE_TOKEN, { method: 'POST', body: fd });
  const j = await r.json();
  if (j.error) throw new Error('Graph sendImage: ' + j.error.message);
  return j;
}
