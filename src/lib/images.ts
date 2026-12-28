import sharp from "sharp";

// Server-side image conversion with sharp. Every stored product image passes
// through here: the bytes are decoded and re-encoded, so what reaches storage is
// always a plain WebP with no metadata (camera EXIF and GPS are dropped).

/** Longest side, in pixels, of a stored product image. */
export const productImageMaxSide = 1600;
// The browser shrinks photos to 1,600 px before upload, so 2,048 x 2,048 leaves
// headroom while bounding the memory one decode can take.
const maxInputPixels = 2048 * 2048;
// Linked images (imports) come straight from supplier sites, unshrunk, so they may be
// larger: up to 25 megapixels. One conversion of that size used 30 to 100 MB
// for ordinary files and at most about 300 MB for the most demanding ones (16-bit PNG).
const maxLinkedInputPixels = 25_000_000;
const acceptedFormats = new Set(["jpeg", "png", "webp"]);
const acceptedLinkedFormats = new Set([...acceptedFormats, "gif"]);

/** Where the bytes came from: a browser upload or an image link in an import. */
export type ImageSource = "upload" | "link";

sharp.cache(false);
sharp.concurrency(1);

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length &&
  signature.every((byte, index) => bytes[offset + index] === byte);

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

/** Whether the bytes start like a JPEG, PNG or WebP file (or GIF, for links). Checked before sharp sees them. */
export function looksLikeAcceptedImage(bytes: Uint8Array, source: ImageSource = "upload"): boolean {
  if (
    source === "link" &&
    (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a")))
  ) {
    return true;
  }
  return (
    startsWith(bytes, [0xff, 0xd8, 0xff]) ||
    startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
    (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8))
  );
}

/** The bytes are not a JPEG, PNG or WebP image sharp can decode. */
export class UnreadableImageError extends Error {
  constructor() {
    super("Unreadable image");
    this.name = "UnreadableImageError";
  }
}

/** A linked photo has more pixels than one conversion may take. */
export class TooManyPixelsError extends UnreadableImageError {
  constructor() {
    super();
    this.name = "TooManyPixelsError";
  }
}

/**
 * Decodes a JPEG, PNG or WebP image of at most 2,048 x 2,048 pixels (links: also
 * single-frame GIF, up to 25 megapixels, or TooManyPixelsError), turns it upright, fits it within
 * 1,600 x 1,600 px (never enlarging) and encodes it as WebP.
 */
export async function toProductWebp(
  bytes: Uint8Array,
  source: ImageSource = "upload",
): Promise<Buffer> {
  if (!looksLikeAcceptedImage(bytes, source)) throw new UnreadableImageError();
  const formats = source === "link" ? acceptedLinkedFormats : acceptedFormats;
  try {
    if (source === "link") {
      // Reads the file's header only.
      const { width, height } = await sharp(bytes, { limitInputPixels: false }).metadata();
      if (width * height > maxLinkedInputPixels) throw new TooManyPixelsError();
    }
    const image = sharp(bytes, {
      limitInputPixels: source === "link" ? maxLinkedInputPixels : maxInputPixels,
      failOn: "error",
    }).timeout({ seconds: 15 });
    const { format, pages } = await image.metadata();
    if (!format || !formats.has(format) || (pages ?? 1) > 1) {
      throw new UnreadableImageError();
    }
    return await image
      .rotate()
      .resize(productImageMaxSide, productImageMaxSide, { fit: "inside", withoutEnlargement: true })
      // An import converts thousands of links, so they get the quickest setting. The stored
      // files are up to a third larger than with 2; stores show resized copies, not these.
      .webp({ quality: 82, effort: source === "link" ? 0 : 4 })
      .toBuffer();
  } catch (error) {
    if (error instanceof UnreadableImageError) throw error;
    throw new UnreadableImageError();
  }
}

/** Longest side, in pixels, of a stored logo. */
export const logoMaxSide = 512;

/**
 * Decodes a JPEG, PNG or WebP logo of at most 2,048 x 2,048 pixels, turns it upright, fits
 * the whole of it within 512 px (never enlarging, never cropping) and encodes it as WebP,
 * keeping transparency.
 */
export async function toLogoWebp(bytes: Uint8Array): Promise<Buffer> {
  if (!looksLikeAcceptedImage(bytes)) throw new UnreadableImageError();
  try {
    const image = sharp(bytes, { limitInputPixels: maxInputPixels, failOn: "error" });
    const { format, pages } = await image.metadata();
    if (!format || !acceptedFormats.has(format) || (pages ?? 1) > 1) {
      throw new UnreadableImageError();
    }
    return await image
      .rotate()
      .resize(logoMaxSide, logoMaxSide, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .toBuffer();
  } catch (error) {
    if (error instanceof UnreadableImageError) throw error;
    throw new UnreadableImageError();
  }
}

/** A stored photo at a smaller width, as WebP. It is never enlarged. */
export async function resizeStoredPhoto(bytes: Uint8Array, width: number): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: maxInputPixels })
    .resize(width, undefined, { withoutEnlargement: true })
    .webp({ quality: 75, effort: 2 })
    .toBuffer();
}

/** Size of link preview images (Open Graph), the size WhatsApp and others crop to. */
export const linkPreviewSize = { width: 1200, height: 630 };

/**
 * A JPEG link preview of a stored product photo: the whole photo, centred on
 * white at 1,200 x 630. JPEG because not every chat app shows WebP previews.
 */
export async function toLinkPreviewJpeg(bytes: Uint8Array): Promise<Buffer> {
  if (!looksLikeAcceptedImage(bytes)) throw new UnreadableImageError();
  try {
    return await sharp(bytes, { limitInputPixels: maxInputPixels, failOn: "error" })
      .resize(linkPreviewSize.width, linkPreviewSize.height, {
        fit: "contain",
        background: { r: 255, g: 255, b: 255 },
      })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new UnreadableImageError();
  }
}

/** Widest stored store banner, in pixels. */
export const bannerMaxWidth = 2400;
// The browser shrinks banners to 2,400 px first; 4,096 x 4,096 bounds one decode.
const maxBannerInputPixels = 4096 * 4096;

/**
 * Decodes a JPEG, PNG or WebP banner of at most 4,096 x 4,096 pixels, turns it
 * upright, fits it within 2,400 px wide (never enlarging) and encodes it as WebP.
 */
export async function toBannerWebp(
  bytes: Uint8Array,
  maxWidth: number = bannerMaxWidth,
): Promise<Buffer> {
  if (!looksLikeAcceptedImage(bytes)) throw new UnreadableImageError();
  try {
    const image = sharp(bytes, { limitInputPixels: maxBannerInputPixels, failOn: "error" });
    const { format, pages } = await image.metadata();
    if (!format || !acceptedFormats.has(format) || (pages ?? 1) > 1) {
      throw new UnreadableImageError();
    }
    return await image
      .rotate()
      .resize(maxWidth, maxWidth, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch (error) {
    if (error instanceof UnreadableImageError) throw error;
    throw new UnreadableImageError();
  }
}
