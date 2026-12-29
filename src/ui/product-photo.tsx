"use client";

import Image, { type ImageProps } from "next/image";
import { createContext, useContext } from "react";
import { isDemoFile } from "@/lib/demo";
import { ownPhotoUrl } from "@/lib/photo-path";
import { productImageUrl } from "@/lib/storage";

const Own = createContext(false);

/**
 * Around pages whose viewer may see photos that buyers can't: the workspace, and a preview
 * of a store that is not open. Photos inside are checked for the signed-in person.
 */
export function OwnPhotos({ on = true, children }: { on?: boolean; children: React.ReactNode }) {
  return <Own value={on}>{children}</Own>;
}

type ProductPhotoProps = Omit<ImageProps, "src" | "loader"> & {
  /** The stored path of a product or category photo. */
  path: string;
};

/** Every product and category photo: resized, and only for those who may see it. */
export function ProductPhoto({ path, alt, ...props }: ProductPhotoProps) {
  const own = useContext(Own);
  // A demo's pictures are the app's own files, which everyone may see.
  if (own && !isDemoFile(path)) {
    return (
      <Image {...props} alt={alt} src={path} loader={({ src, width }) => ownPhotoUrl(src, width)} />
    );
  }
  return <Image {...props} alt={alt} src={productImageUrl(path)} />;
}
