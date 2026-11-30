"""Build small display copies; the photo viewer keeps the untouched originals."""
from pathlib import Path
from PIL import Image, ImageOps, ImageFilter

root = Path(__file__).resolve().parents[2] / 'public' / 'uploads' / 'seed'
output = root / 'previews'
output.mkdir(exist_ok=True)
original = preview = 0
for source in root.iterdir():
    if source.suffix.lower() not in ('.png', '.jpg', '.jpeg', '.webp'):
        continue
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image)
        image.thumbnail((960, 960), Image.Resampling.LANCZOS)
        target = output / (source.name + '.webp')
        image.convert('RGB').save(target, 'WEBP', quality=80, method=6)
        original += source.stat().st_size
        preview += target.stat().st_size
print(f'Originals: {original:,} bytes; previews: {preview:,} bytes')

# Bake the login's existing soft background once, avoiding a live full-screen blur.
art = root.parents[1] / 'images' / 'welcome'
with Image.open(art / 'qwen-flow.webp') as image:
    image.thumbnail((1440, 1440), Image.Resampling.LANCZOS)
    image.filter(ImageFilter.GaussianBlur(8)).save(art / 'qwen-flow-admin.webp', 'WEBP', quality=85)
