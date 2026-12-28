import { PhotoUnavailableError, readPublicPhoto } from "@/lib/photo-files";

// A product photo as buyers see it (decision 0041). next/image asks for it once per size and
// Vercel keeps the resized copies, so nothing on the way may keep this one.
export async function GET(_request: Request, { params }: RouteContext<"/images/[...path]">) {
  try {
    const photo = await readPublicPhoto((await params).path.join("/"));
    if (!photo)
      return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(photo, {
      headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=0" },
    });
  } catch (error) {
    if (!(error instanceof PhotoUnavailableError)) throw error;
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
