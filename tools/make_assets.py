"""Generates the Derx Tube launcher icon and header logo (black & white)."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..", "assets")
SS = 4  # supersampling factor

def d_mask(size):
    """White 'D' with a play-triangle in the counter on a transparent canvas. Grid: 108 units."""
    s = size * SS
    u = s / 108.0
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    dr = ImageDraw.Draw(img)
    white = (255, 255, 255, 255)
    clear = (0, 0, 0, 0)
    # outer D
    dr.rectangle([32 * u, 30 * u, 54 * u, 78 * u], fill=white)
    dr.pieslice([30 * u, 30 * u, 78 * u, 78 * u], -90, 90, fill=white)
    # counter (cut out)
    dr.rectangle([42 * u, 40 * u, 54 * u, 68 * u], fill=clear)
    dr.pieslice([40 * u, 40 * u, 68 * u, 68 * u], -90, 90, fill=clear)
    # play triangle inside counter
    dr.polygon([(49 * u, 46 * u), (49 * u, 62 * u), (62 * u, 54 * u)], fill=white)
    return img.resize((size, size), Image.LANCZOS)

def make_icons():
    for name, px in [("mdpi", 108), ("hdpi", 162), ("xhdpi", 216), ("xxhdpi", 324), ("xxxhdpi", 432)]:
        out = os.path.join(ROOT, "icon", f"mipmap-{name}")
        os.makedirs(out, exist_ok=True)
        Image.new("RGBA", (px, px), (0, 0, 0, 255)).save(os.path.join(out, "morphe_adaptive_background_custom.png"))
        d_mask(px).save(os.path.join(out, "morphe_adaptive_foreground_custom.png"))

def make_header():
    font_path = "/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf"
    sizes = {"hdpi": (121, 36), "xhdpi": (160, 48), "xxhdpi": (240, 72), "xxxhdpi": (320, 96)}
    for name, (w, h) in sizes.items():
        out = os.path.join(ROOT, "header", f"drawable-{name}")
        os.makedirs(out, exist_ok=True)
        big = Image.new("RGBA", (w * 24, h * 12), (0, 0, 0, 0))
        font = ImageFont.truetype(font_path, h * 6)
        ImageDraw.Draw(big).text((0, 0), "Derx Tube", font=font, fill=(255, 255, 255, 255))
        bbox = big.getbbox()
        text = big.crop(bbox)
        scale = min(w * 0.96 / text.width, h * 0.78 / text.height)
        text = text.resize((max(1, int(text.width * scale)), max(1, int(text.height * scale))), Image.LANCZOS)
        canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        canvas.paste(text, ((w - text.width) // 2, (h - text.height) // 2), text)
        canvas.save(os.path.join(out, "morphe_header_custom_dark.png"))

if __name__ == "__main__":
    make_icons()
    make_header()
    print("assets generated")
