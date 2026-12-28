// Browser only: shrinks a chosen photo before upload so it stays under the
// server's 2 MB limit. The server decodes and re-encodes it again with sharp.

/**
 * Scales the image so its longest side is at most `maxSide` and encodes it: photos as WebP,
 * or JPEG where WebP is unsupported; logos as PNG, which keeps transparency everywhere.
 */
export async function shrinkImage(
  file: Blob,
  maxSide: number,
  kind: "photo" | "logo" = "photo",
): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  if (kind === "logo") {
    const png = await encode("image/png");
    if (!png) throw new Error("The image could not be encoded");
    return png;
  }
  const webp = await encode("image/webp");
  if (webp?.type === "image/webp") return webp;
  const jpeg = await encode("image/jpeg");
  if (!jpeg) throw new Error("The image could not be encoded");
  return jpeg;
}
