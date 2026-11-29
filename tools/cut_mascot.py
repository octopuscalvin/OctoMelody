"""Cut the headphone octopus into transparent frames for the floating mascot.

python tools/cut_mascot.py <picture> <out folder>   (needs pillow, numpy, scipy)
- White background -> transparent with a soft edge.
- Only the biggest shape (the octopus) is kept, so the music notes, sparkles and comic motion
  lines around it are dropped.
- The bow tie is painted out (filled from the surrounding body colour).
- Writes octo_open / octo_closed (.webp 300 px wide + .png) and check_*.png on a dark background.
The boxes below are measured on the user's 1024x1024 headphone octopus picture."""
import pathlib, sys
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
from scipy import ndimage as nd

EYES = [(307, 496, 341, 568), (475, 503, 510, 576)]   # x0, y0, x1, y1
BOW = (420, 660, 606, 775)                            # area searched for the black bow tie
BODY = (228, 50, 51)
LID = (105, 21, 36)

src, d = sys.argv[1], sys.argv[2]
pathlib.Path(d).mkdir(parents=True, exist_ok=True)
a = np.asarray(Image.open(src).convert("RGB")).astype(float)
H, W = a.shape[:2]
mn = a.min(2)

# 1) background: big white areas
white = (mn > 228) & (a.max(2) - mn < 20)
lab, n = nd.label(white)
sizes = nd.sum(white, lab, range(1, n + 1))
bg = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 400])

# 2) keep only the octopus (largest non-background shape)
fl, fn = nd.label(~bg)
fs = nd.sum(~bg, fl, range(1, fn + 1))
octo = fl == (int(np.argmax(fs)) + 1)
octo = octo | (nd.binary_fill_holes(octo) & ~white)   # small non-white specks inside, not the white gap under the headband
bg = ~octo

band = nd.binary_dilation(bg, iterations=3) & ~bg
alpha = np.ones(mn.shape)
alpha[bg] = 0
alpha[band] = np.clip((250 - mn[band]) / 190, 0, 1)
rgb = a.copy()
k = band & (alpha > 0.02)
for c in range(3):
    rgb[..., c][k] = np.clip((a[..., c][k] - (1 - alpha[k]) * 255) / alpha[k], 0, 255)

# 3) paint out the bow tie: black pixels in the bow area (+ antialiased rim), filled by diffusion
x0, y0, x1, y1 = BOW
box = np.zeros(mn.shape, bool); box[y0:y1, x0:x1] = True
bow = box & (a.max(2) < 110)
bl, bn = nd.label(bow)
if bn:
    bs = nd.sum(bow, bl, range(1, bn + 1))
    bow = bl == (int(np.argmax(bs)) + 1)
    bow = nd.binary_fill_holes(bow)
    hole = nd.binary_dilation(bow, iterations=5)
    # start from body red, then let the surrounding colours diffuse in (harmonic fill)
    fill = rgb.copy()
    fill[hole] = BODY
    for _ in range(400):
        avg = (np.roll(fill, 1, 0) + np.roll(fill, -1, 0) + np.roll(fill, 1, 1) + np.roll(fill, -1, 1)) / 4
        fill[hole] = avg[hole]
    # keep it mostly body red so dark outlines nearby don't smear into a grey blob
    t = 0.55
    rgb[hole] = fill[hole] * (1 - t) + np.array(BODY) * t
    alpha[hole] = 1


def frame(closed):
    img = Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), "RGBA")
    if closed:
        dr = ImageDraw.Draw(img)
        for ex0, ey0, ex1, ey1 in EYES:
            dr.ellipse((ex0 - 5, ey0 - 5, ex1 + 5, ey1 + 5), fill=BODY + (255,))
            cy = (ey0 + ey1) / 2 + 10
            dr.arc((ex0 - 7, cy - 24, ex1 + 7, cy + 10), 20, 160, fill=LID + (255,), width=7)
    return img


bb = Image.fromarray((alpha * 255).astype(np.uint8)).getbbox()
for name, closed in (("open", False), ("closed", True)):
    f = frame(closed).crop(bb)
    f.save(f"{d}/full_{name}.png")
    w = 300
    f = f.resize((w, round(f.height * w / f.width)), Image.LANCZOS)
    f.save(f"{d}/octo_{name}.webp", lossless=False, quality=88, alpha_quality=90)
    f.save(f"{d}/octo_{name}.png")
    bgc = Image.new("RGBA", f.size, (30, 30, 36, 255)); bgc.alpha_composite(f); bgc.save(f"{d}/check_{name}.png")
print("bbox", bb)
