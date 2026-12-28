import { resizeStoredPhoto } from "@/lib/images";
import { PhotoUnavailableError, readOwnPhoto } from "@/lib/photo-files";
import { ownPhotoWidths } from "@/lib/photo-path";

const none = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

// A photo for the seller's team, or for someone who may preview the store (decision 0041).
// next/image can't fetch these, because it asks without the person's session, so the photo is
// resized here and kept by their browser only.
export async function GET(request: Request, { params }: RouteContext<"/images/own/[...path]">) {
  const width = Number(new URL(request.url).searchParams.get("w"));
  if (!ownPhotoWidths.includes(width)) return none(400);
  try {
    const photo = await readOwnPhoto((await params).path.join("/"));
    if (!photo) return none(404);
    return new Response(new Uint8Array(await resizeStoredPhoto(photo, width)), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600" },
    });
  } catch (error) {
    if (!(error instanceof PhotoUnavailableError)) throw error;
    return none(503);
  }
}
