"""Generate Starlight Penlight (Scheme A) app icons: icon.png and vocaltake.ico."""
from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent


def render_icon(size: int = 1024) -> Image.Image:
    S = size
    # 1. Rounded diagonal-gradient dark stage background
    grad = Image.new("RGBA", (128, 128))
    px = grad.load()
    c1, c2 = (37, 19, 72), (14, 10, 30)
    for y in range(128):
        for x in range(128):
            t = (x + y) / 254.0
            px[x, y] = (
                int(c1[0] + (c2[0] - c1[0]) * t),
                int(c1[1] + (c2[1] - c1[1]) * t),
                int(c1[2] + (c2[2] - c1[2]) * t),
                255,
            )
    bg = grad.resize((S, S), Image.BILINEAR)

    pad = int(S * 6 / 128)
    rad = int(S * 28 / 128)
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([pad, pad, S - pad, S - pad], radius=rad, fill=255)
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    img.paste(bg, (0, 0), mask)

    # Border
    border = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(border).rounded_rectangle(
        [pad, pad, S - pad, S - pad], radius=rad, outline=(255, 95, 162, 110), width=max(2, int(S * 3 / 128))
    )
    img = Image.alpha_composite(img, border)

    # Soft pink glow behind star
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gx, gy, gr = S * 72 / 128, S * 54 / 128, S * 34 / 128
    ImageDraw.Draw(glow).ellipse([gx - gr, gy - gr, gx + gr, gy + gr], fill=(255, 95, 162, 85))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=S * 0.055))
    img = Image.alpha_composite(img, glow)

    # 2. Penlight layer (drawn upright then rotated 35 deg)
    pen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    pd = ImageDraw.Draw(pen)
    sc = S / 128.0
    # Handle
    pd.rounded_rectangle([57 * sc, 68 * sc, 71 * sc, 104 * sc], radius=6 * sc, fill=(233, 224, 255, 255))
    # Collar
    pd.rounded_rectangle([55 * sc, 64 * sc, 73 * sc, 72 * sc], radius=3 * sc, fill=(255, 95, 162, 255))

    # 4-point star with white -> pink -> cyan gradient
    star_pts = [
        (64 * sc, 16 * sc), (73 * sc, 42 * sc), (99 * sc, 51 * sc), (73 * sc, 60 * sc),
        (64 * sc, 86 * sc), (55 * sc, 60 * sc), (29 * sc, 51 * sc), (55 * sc, 42 * sc),
    ]
    star_mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(star_mask).polygon(star_pts, fill=255)
    sg = Image.new("RGBA", (128, 128))
    spx = sg.load()
    for y in range(128):
        for x in range(128):
            t = max(0.0, min(1.0, ((x - 29) + (y - 16)) / 140.0))
            if t < 0.45:
                u = t / 0.45
                r = int(255 + (255 - 255) * u)
                g = int(255 + (122 - 255) * u)
                b = int(255 + (184 - 255) * u)
            else:
                u = (t - 0.45) / 0.55
                r = int(255 + (63 - 255) * u)
                g = int(122 + (215 - 122) * u)
                b = int(184 + (255 - 184) * u)
            spx[x, y] = (r, g, b, 255)
    star_grad = sg.resize((S, S), Image.BILINEAR)
    pen.paste(star_grad, (0, 0), star_mask)

    pen = pen.rotate(-35, resample=Image.BICUBIC, center=(S / 2, S / 2))
    img = Image.alpha_composite(img, pen)

    # 3. Small yellow sparkle + cyan dot
    d = ImageDraw.Draw(img)
    sx, sy, sr, ir = 32 * sc, 39.5 * sc, 9.5 * sc, 2.5 * sc
    d.polygon([
        (sx, sy - sr), (sx + ir, sy - ir), (sx + sr, sy), (sx + ir, sy + ir),
        (sx, sy + sr), (sx - ir, sy + ir), (sx - sr, sy), (sx - ir, sy - ir),
    ], fill=(255, 210, 63, 255))
    cx, cy, cr = 96 * sc, 92 * sc, 4 * sc
    d.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=(63, 215, 255, 255))
    return img


def main() -> None:
    master = render_icon(1024)
    png_out = ROOT / "vocaltake" / "static" / "icon.png"
    asset_png = ROOT / "assets" / "vocaltake.png"
    ico_out = ROOT / "assets" / "vocaltake.ico"
    master.resize((256, 256), Image.LANCZOS).save(png_out, "PNG", optimize=True)
    master.resize((512, 512), Image.LANCZOS).save(asset_png, "PNG", optimize=True)
    master.save(ico_out, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("OK:", png_out, asset_png, ico_out)


if __name__ == "__main__":
    main()
