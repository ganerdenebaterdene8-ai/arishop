"""Барааны зургийн арын дэвсгэрийг арилгаж, ил тод PNG болгон тайрна (rembg, нээлттэй эх).
Хэрэглээ: python3 scripts/cutout.py <оролт> <гаралт.png>"""
import sys
from PIL import Image
from rembg import remove, new_session

src, dst = sys.argv[1], sys.argv[2]
img = Image.open(src).convert('RGBA')
out = remove(img, session=new_session('isnet-general-use'))
bbox = out.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
if not bbox:
    sys.exit('бараа олдсонгүй')
out = out.crop(bbox)
w, h = out.size
# Бараа зургийн 8%-иас бага бол (буруу тайрсан) — алдаа
if w * h < 0.08 * img.size[0] * img.size[1]:
    sys.exit('тайралт хэт жижиг')
pad = int(max(w, h) * 0.06)
canvas = Image.new('RGBA', (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
canvas.paste(out, (pad, pad), out)
canvas.save(dst)
print('cutout', canvas.size)
