"""Хувцасны зурагнаас (загвар өмсөгч өмссөн, коллаж байж болно) зөвхөн ХУВЦСЫГ нь
салгаж, өлгүүрт өлгөх ил тод PNG болгоно. rembg-ийн u2net_cloth_seg загвар ашиглана.

Хэрэглээ: python3 scripts/garments.py <гаралтын хавтас> [--preview]  (GitHub Actions: garments.yml)
  Үр дүнг эзэн шалгаж, сайныг нь л garments/ хавтас ба garments/index.json-д PR-ээр нэмнэ.
  - index.html-ээс "Хувцас" ангиллын барааны нэрсийг уншина
  - Firestore prices/<нэр> -ээс зургийг нь авна (FIREBASE_API_KEY)
  - <хавтас>/<id>.png ба <хавтас>/index.json { нэр: "id.png" } бичнэ
  - --preview үед <хавтас>/../preview.jpg (өмнө/дараа харьцуулалт) хийнэ
"""
import hashlib, io, json, os, re, sys, urllib.parse, urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
from rembg import new_session

OUT = sys.argv[1]
PREVIEW = '--preview' in sys.argv
KEY = os.environ['FIREBASE_API_KEY']
FS = 'https://firestore.googleapis.com/v1/projects/arishop-2671a/databases/(default)/documents/prices/'
UA = {'User-Agent': 'Mozilla/5.0 (arishop garment bot)'}


def clothing_names():
    html = open('index.html', encoding='utf-8').read()
    a = html.find('<script type="__bundler/template">') + len('<script type="__bundler/template">')
    tpl = json.loads(html[a:html.find('</script>', a)])
    names = []
    m = re.search(r"'Хувцас': \[(.*?)\n\s*\],", tpl, re.S)
    if m:
        names += re.findall(r"\['([^']+)',\s*\d+\]", m.group(1))
    for blk in re.findall(r"cat: 'Хувцас', items: \[(.*?)\]\}", tpl, re.S):
        names += re.findall(r"\['([^']+)',\s*\d+\]", blk)
    return list(dict.fromkeys(names))


def kind(name):
    n = name.lower()
    if re.search(r'пүүз|шаахай|гутал|малгай|цүнх|оймс|бээлий|бра|dunk|jordan|samba|gel-|new balance', n):
        return None  # өлгүүрт өлгөхгүй
    if re.search(r'даашинз|сарафан|dress', n):
        return 'full'
    if re.search(r'өмд|жинс|jogger|слакс|карго|юбка|pants', n):
        return 'lower'
    return 'upper'


_ALL = None


def all_prices():
    # Баримтын id нь нэр биш байж болно — сайт шиг бүх баримтыг уншиж name талбараар тааруулна
    global _ALL
    if _ALL is None:
        _ALL, token = {}, ''
        for _ in range(30):
            u = FS.rstrip('/') + '?pageSize=300&key=' + KEY + ('&pageToken=' + urllib.parse.quote(token) if token else '')
            with urllib.request.urlopen(u, timeout=30) as r:
                j = json.load(r)
            for d in j.get('documents', []):
                f = d.get('fields', {})
                nm = (f.get('name') or {}).get('stringValue') or urllib.parse.unquote(d['name'].split('/')[-1])
                _ALL[nm] = f
            token = j.get('nextPageToken')
            if not token:
                break
        print('Firestore prices:', len(_ALL))
    return _ALL


def get_image(name):
    try:
        f = all_prices().get(name) or {}
        url = (f.get('image') or {}).get('stringValue')
        if not url:
            return None
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
            return Image.open(io.BytesIO(r.read())).convert('RGB')
    except Exception as e:
        print('  зураг авч чадсангүй:', e)
        return None


def cutout(img, cc, session):
    masks = session.predict(img, cc=cc)
    m = np.array(masks[0]) > 127
    if m.sum() < 0.01 * m.size and cc != 'full':
        return None, 'хувцас олдсонгүй'
    if m.sum() < 0.01 * m.size:  # даашинзыг "full" гэж танихгүй бол дээд+доод
        m = np.array(session.predict(img, cc='attire')[0]) > 127
    # Коллаж (олон загвар өмсөгч) байвал хамгийн том ганц хувцсыг авна
    lab, n = ndimage.label(m)
    if n == 0:
        return None, 'хувцас олдсонгүй'
    sizes = ndimage.sum(m, lab, range(1, n + 1))
    m = lab == (int(np.argmax(sizes)) + 1)
    m = ndimage.binary_fill_holes(ndimage.binary_closing(m, iterations=3))
    if m.sum() < 0.03 * m.size:
        return None, 'хэт жижиг'
    alpha = Image.fromarray((m * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1.2))
    rgba = img.convert('RGBA')
    rgba.putalpha(alpha)
    bbox = alpha.point(lambda a: 255 if a > 40 else 0).getbbox()
    rgba = rgba.crop(bbox)
    w, h = rgba.size
    pad = int(max(w, h) * 0.04)
    canvas = Image.new('RGBA', (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    canvas.paste(rgba, (pad, pad), rgba)
    canvas.thumbnail((600, 760))
    return canvas, None


def main():
    os.makedirs(OUT, exist_ok=True)
    session = new_session('u2net_cloth_seg')
    index, pairs = {}, []
    for name in clothing_names():
        cc = kind(name)
        if not cc:
            continue
        img = get_image(name)
        if img is None:
            print('-', name, ': зураггүй')
            continue
        cut, err = cutout(img, cc, session)
        if err:
            print('-', name, ':', err)
            continue
        fid = hashlib.sha1(name.encode()).hexdigest()[:12] + '.png'
        cut.save(os.path.join(OUT, fid), optimize=True)
        index[name] = fid
        pairs.append((name, img, cut))
        print('+', name, '->', fid, cut.size)
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('Нийт:', len(index))
    if PREVIEW and pairs:
        cw, ch = 260, 300
        sheet = Image.new('RGB', (cw * 2, ch * len(pairs)), 'white')
        for i, (name, img, cut) in enumerate(pairs):
            a = img.copy(); a.thumbnail((cw - 10, ch - 30)); sheet.paste(a, (5, i * ch + 5))
            b = Image.new('RGBA', (cw - 10, ch - 30), (255, 255, 255, 255)); c = cut.copy(); c.thumbnail((cw - 10, ch - 30))
            b.paste(c, ((b.width - c.width) // 2, 0), c); sheet.paste(b.convert('RGB'), (cw + 5, i * ch + 5))
            try:
                from PIL import ImageFont
                font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 14)
            except Exception:
                font = None
            ImageDraw.Draw(sheet).text((8, i * ch + ch - 22), name[:40], fill='black', font=font)
        sheet.save(os.path.join(os.path.dirname(OUT.rstrip('/')) or '.', 'preview.jpg'), quality=80)


main()
