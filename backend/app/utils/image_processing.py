"""Server-side image processing: WebP conversion and responsive thumbnail generation.

When a product image is uploaded it is:
1. Converted to WebP (25-50% smaller than JPEG/PNG at equivalent quality).
2. Downscaled to a maximum width for the "base" image (1600px; 2400px for
   product photos so zoom stays sharp on high-density phone screens).
3. Thumbnail variants generated at 400, 800, and 1200px widths.

Variant files are named by convention so the frontend can derive them from the
base URL without extra API calls:

  base:     store/products/42/{uuid}.webp
  variants: store/products/42/{uuid}_400w.webp, _800w.webp, _1200w.webp

The frontend builds a responsive ``srcset`` from these, letting the browser pick
the smallest image that still looks crisp for the viewport — a product card
thumbnail downloads a 50 KB 400w file instead of a 2 MB original.
"""

import io
from dataclasses import dataclass

from loguru import logger
from PIL import Image, ImageOps

# Maximum width for the base (full-size) image. Larger originals are downscaled.
MAX_BASE_WIDTH = 1600

# Product photos keep more detail for the zoom and fullscreen viewer.
PRODUCT_MAX_BASE_WIDTH = 2400
PRODUCT_BASE_QUALITY = 85

# Responsive thumbnail widths in pixels. These match the srcset descriptors
# the frontend uses. Variants are only downscaled, never upscaled.
VARIANT_WIDTHS: list[int] = [400, 800, 1200]

# WebP quality (0-100). 82 is a good balance for product photography.
WEBP_QUALITY = 82

# WebP encoding effort (0-6). Higher = better compression, slower encode.
WEBP_METHOD = 4


@dataclass
class ProcessedImage:
    """Result of processing an uploaded image."""

    base_bytes: bytes
    base_width: int
    variants: dict[int, bytes]  # target width -> webp bytes


def _save_webp(img: Image.Image, quality: int = WEBP_QUALITY) -> bytes:
    """Encode a PIL Image to WebP bytes."""
    output = io.BytesIO()
    img.save(output, format="WEBP", quality=quality, method=WEBP_METHOD)
    return output.getvalue()


def _resize_to_width(img: Image.Image, target_width: int) -> Image.Image:
    """Resize image to *target_width*, keeping aspect ratio. Never upscales."""
    if img.width <= target_width:
        return img
    new_height = round(img.height * target_width / img.width)
    return img.resize((target_width, new_height), Image.LANCZOS)


def process_image_upload(
    image_bytes: bytes,
    max_base_width: int = MAX_BASE_WIDTH,
    base_quality: int = WEBP_QUALITY,
) -> ProcessedImage | None:
    """Convert an uploaded image to WebP and generate responsive variants.

    Returns ``ProcessedImage`` with base + variant bytes, or ``None`` if the
    image could not be opened (caller should store the original bytes as-is).
    """
    try:
        img = Image.open(io.BytesIO(image_bytes))
        # JPEGs far larger than needed decode at 1/2, 1/4 or 1/8 scale, never below max_base_width
        img.draft("RGB", (max_base_width, max_base_width))
        img.load()
    except Exception as exc:
        logger.warning("Could not open image with Pillow, will store as-is: {}", exc)
        return None

    # Auto-rotate based on EXIF data (important for mobile photos). In place so
    # a full-size photo is never held twice in memory.
    ImageOps.exif_transpose(img, in_place=True)

    # Normalize color mode — preserve alpha for PNGs with transparency
    has_alpha = img.mode in ("RGBA", "LA") or (
        img.mode == "P" and "transparency" in img.info
    )
    mode = "RGBA" if has_alpha else "RGB"
    if img.mode != mode:
        img = img.convert(mode)

    # Base image (capped at max_base_width)
    base_img = _resize_to_width(img, max_base_width)
    del img
    base_bytes = _save_webp(base_img, base_quality)

    # Responsive variants, scaled down from the base instead of the original
    variants: dict[int, bytes] = {}
    for width in VARIANT_WIDTHS:
        variant_img = _resize_to_width(base_img, width)
        variants[width] = _save_webp(variant_img)

    logger.info(
        "Processed image: base {}px, {} variants",
        base_img.width,
        len(variants),
    )
    return ProcessedImage(
        base_bytes=base_bytes,
        base_width=base_img.width,
        variants=variants,
    )


def is_readable_image(image_bytes: bytes) -> bool:
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img.load()
    except Exception:
        return False
    return True
