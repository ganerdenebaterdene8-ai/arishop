// Бэлэн киног (bot-data салбарын films/<нэр>.mp4 + films/<нэр>.txt тайлбар) Facebook пэйжид тавина.
// Зөвхөн гараар (workflow_dispatch) ажиллана; POST=1 биш бол зөвхөн шалгаад юу тавихаа хэвлэнэ.
import fs from 'node:fs';
import path from 'node:path';

const NAME = String(process.env.FILM_NAME || '').trim();
if (!/^[A-Za-z0-9_-]{1,60}$/.test(NAME)) throw new Error('FILM_NAME буруу: зөвхөн латин үсэг, тоо, _ -');
const DIR = process.env.FILMS_DIR || 'data/films';
const video = path.join(DIR, NAME + '.mp4');
const capFile = path.join(DIR, NAME + '.txt');
if (!fs.existsSync(video)) throw new Error('Видео олдсонгүй: ' + video);
if (!fs.existsSync(capFile)) throw new Error('Тайлбар олдсонгүй: ' + capFile);
const caption = fs.readFileSync(capFile, 'utf8').trim();
const size = fs.statSync(video).size;
if (size > 1024 * 1024 * 900) throw new Error('Видео хэт том');
console.log('Видео:', video, Math.round(size / 1e6) + 'MB');
console.log('Тайлбар:\n' + caption);

if (process.env.POST !== '1') { console.log('\nШалгалт (POST биш) — Facebook-т тавиагүй.'); process.exit(0); }

const PAGE = process.env.FB_PAGE_ID, TOKEN = process.env.FB_PAGE_TOKEN;
if (!PAGE || !TOKEN) throw new Error('FB_PAGE_ID / FB_PAGE_TOKEN тохируулаагүй');
const form = new FormData();
form.append('access_token', TOKEN);
form.append('description', caption);
form.append('source', new Blob([fs.readFileSync(video)], { type: 'video/mp4' }), NAME + '.mp4');
const r = await fetch('https://graph-video.facebook.com/v21.0/' + PAGE + '/videos', { method: 'POST', body: form });
const d = await r.json().catch(() => ({}));
if (!r.ok || !d.id) throw new Error('facebook: ' + JSON.stringify(d.error ? { message: d.error.message, code: d.error.code } : d));
console.log('Тавигдлаа: видеоны id', d.id);
