// Барааны холбоосоос вон дээрх үнэ, нэрийг автоматаар олох (DM бот ашиглана).
// Олон Солонгос дэлгүүр гадаадаас хандахыг хаадаг (Coupang, Naver) тул олдохгүй бол null буцаана —
// тэр үед бот хэрэглэгчээс үнийг вон-оор бичихийг хүснэ (хуучин зан төлөв).

const MIN = 500, MAX = 20000000;
const ok = (n) => Number.isFinite(n) && n >= MIN && n <= MAX;
const num = (s) => Number(String(s).replace(/[,\s]/g, ''));

export function priceFromHtml(html) {
  // 1) JSON-LD (schema.org Product → offers.price)
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1].trim());
      const list = Array.isArray(data) ? data : data['@graph'] || [data];
      for (const d of list) {
        const offers = d && d.offers ? (Array.isArray(d.offers) ? d.offers : [d.offers]) : [];
        for (const o of offers) {
          const n = num(o.price ?? o.lowPrice ?? '');
          if (ok(n) && (!o.priceCurrency || /KRW/i.test(o.priceCurrency))) return n;
        }
      }
    } catch (e) {}
  }
  // 2) Meta tag-ууд (og / product)
  const meta = html.match(/<meta[^>]+(?:property|name)=["'](?:product:price:amount|og:price:amount|product:sale_price:amount)["'][^>]*content=["']([\d.,]+)["']/i)
    || html.match(/<meta[^>]+content=["']([\d.,]+)["'][^>]*(?:property|name)=["'](?:product:price:amount|og:price:amount)["']/i);
  if (meta && ok(num(meta[1]))) return num(meta[1]);
  // 3) Дэлгүүрүүдийн дотоод JSON (Musinsa, Olive Young, Gmarket …)
  const keys = /"(?:salePrice|finalPrice|sellPrice|discountPrice|normalPrice|price)"\s*:\s*"?([\d,]{3,11})"?/g;
  for (const m of html.matchAll(keys)) { const n = num(m[1]); if (ok(n)) return n; }
  return null;
}

export function titleFromHtml(html) {
  const m = html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']{2,200})["']/i) || html.match(/<title>([^<]{2,200})<\/title>/i);
  return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim().slice(0, 80) : '';
}

export function imageFromHtml(html) {
  const m = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]*content=["']([^"']{8,500})["']/i)
    || html.match(/<meta[^>]+content=["']([^"']{8,500})["'][^>]*property=["']og:image["']/i);
  if (!m) return '';
  const u = m[1].replace(/&amp;/g, '&').replace(/^\/\//, 'https://').replace(/^http:/, 'https:');
  return /^https:\/\//.test(u) ? u : '';
}

// Хуудсанд валют заасан бол (JSON-LD priceCurrency, og/product:price:currency) KRW биш үед үнийг хүлээн авахгүй
export function nonKrwCurrency(html) {
  const cur = [...html.matchAll(/"priceCurrency"\s*:\s*"([A-Za-z]{3})"/g)].map(m => m[1])
    .concat([...html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og|product):price:currency["'][^>]*content=["']([A-Za-z]{3})["']/gi)].map(m => m[1]));
  return cur.some(c => c.toUpperCase() !== 'KRW');
}

const WRAP_PARAMS = ['link', 'ofl', 'afl', 'ifl', 'url', 'u', 'target', 'redirect', 'deep_link_value', 'af_web_dp', '$fallback_url'];
// Зөвшөөрөгдсөн дэлгүүрийн хаяг болгох: http→https, эсвэл дамжуулагч холбоосын параметрээс жинхэнэ хаягийг гаргах.
// Буцаах хаяг заавал allowHost-д тэнцэнэ — тэгэхгүй бол null (SSRF хамгаалалт хэвээр).
export function unwrapLink(u, allowHost, depth = 0) {
  let x;
  try { x = new URL(u); } catch (e) { return null; }
  if (!allowHost) return x.href;
  if (allowHost(x.hostname)) {
    if (x.protocol === 'http:') x.protocol = 'https:';
    return x.protocol === 'https:' ? x.href : null;
  }
  if (depth > 2) return null;
  for (const k of WRAP_PARAMS) {
    const v = x.searchParams.get(k);
    if (v && /^https?:\/\//i.test(v)) { const r = unwrapLink(v, allowHost, depth + 1); if (r) return r; }
  }
  return null;
}

// allowHost(hostname) өгвөл зөвхөн тэр хостууд руу хандана: redirect-ийг гараар дагаж, очих хаяг бүрийг
// ХАНДАХААС ӨМНӨ шалгана (SSRF). requireKrw үед KRW биш валюттай хуудсыг хүлээн авахгүй.
export async function priceFromLink(url, timeoutMs = 6000, allowHost = null, requireKrw = false) {
  if (!/^https?:\/\//i.test(url)) return null;
  const okHost = (u) => { try { const x = new URL(u); return (!allowHost || (x.protocol === 'https:' && allowHost(x.hostname))); } catch (e) { return false; } };
  if (!okHost(url)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let cur = url, r = null;
    for (let hop = 0; hop < 5; hop++) {
      r = await fetch(cur, {
        redirect: allowHost ? 'manual' : 'follow',
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
          'Accept-Language': 'ko-KR,ko;q=0.9',
        },
      });
      if (!allowHost || r.status < 300 || r.status >= 400) break;
      const loc = r.headers && r.headers.get && r.headers.get('location');
      if (!loc) return null;
      // Апп-ын хуваалцах холбоос: дэлгүүр → gmkt.page.link / onelink → http://mitem… гэх мэт дамждаг.
      // Зөвшөөрөгдөөгүй дамжуулагчийн доторх (link=, ofl= …) дэлгүүрийн хаягийг гаргаж, http-г https болгоно.
      const next = unwrapLink(new URL(loc, cur).href, allowHost);
      if (!next || !okHost(next)) { console.warn('linkprice: redirect blocked', String(loc).slice(0, 120)); return null; }
      cur = next; r = null;
    }
    if (!r || !r.ok) { console.warn('linkprice:', new URL(cur).hostname, r ? r.status : 'no-response'); return null; }
    const html = (await r.text()).slice(0, 2000000);
    if (requireKrw && nonKrwCurrency(html)) return null;
    const krw = priceFromHtml(html);
    return krw ? { krw, title: titleFromHtml(html), image: imageFromHtml(html) } : null;
  } catch (e) {
    console.warn('linkprice:', url.slice(0, 80), e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Musinsa: барааны хуудас JS-ээр зурагддаг тул HTML-ээс үнэ олдохгүй байх нь элбэг —
// дэлгүүрийн өөрийн барааны JSON (goods-detail.musinsa.com) -оос уншина.
export async function musinsaGoods(url, timeoutMs = 6000) {
  let id;
  try { id = (new URL(url).pathname.match(/\/(?:products|goods|app\/goods)\/(\d{3,12})/) || [])[1]; } catch (e) { return null; }
  if (!id) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch('https://goods-detail.musinsa.com/api2/goods/' + id, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json', 'Accept-Language': 'ko-KR,ko;q=0.9', Referer: 'https://www.musinsa.com/products/' + id,
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    });
    if (!r.ok) { console.warn('musinsa api:', id, r.status); return null; }
    const d = (await r.json()).data || {};
    const p = d.goodsPrice || {};
    const krw = [p.salePrice, p.couponPrice, p.normalPrice, d.salePrice, d.normalPrice].map(num).find(ok);
    let img = String(d.thumbnailImageUrl || d.goodsImageUrl || '');
    if (img.startsWith('//')) img = 'https:' + img;
    else if (img.startsWith('/')) img = 'https://image.msscdn.net' + img;
    if (!krw || !/^https:\/\//.test(img)) return null;
    return { krw, title: String(d.goodsNm || '').slice(0, 80), image: img };
  } catch (e) {
    console.warn('musinsa api:', id, e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
