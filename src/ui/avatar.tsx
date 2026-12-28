import Image from "next/image";
import { cn } from "@/lib/cn";

type AvatarProps = {
  name: string;
  src?: string | null;
  /** `store` is a store's logo beside its name on its own pages. */
  size?: "sm" | "md" | "lg" | "store" | "xl";
  /** Round for people, square for business logos. */
  shape?: "round" | "square";
  className?: string;
};

const sizes = {
  sm: "size-8 text-caption",
  md: "size-10 text-body",
  lg: "size-12 text-title-sm",
  store: "size-14 text-title-sm",
  xl: "size-16 text-value",
};
const pixels = { sm: 32, md: 40, lg: 48, store: 56, xl: 64 };

/** First letters of the first two words, for names without a picture. */
export function initials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return letters || "?";
}

export function Avatar({ name, src, size = "md", shape = "round", className }: AvatarProps) {
  const classes = cn(
    "inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold text-accent-strong",
    shape === "round" ? "rounded-full" : "rounded-md",
    // A logo can be any colour, so give it an edge against dark backgrounds.
    shape === "square" && src ? "bg-surface ring-1 ring-accent-strong" : "bg-accent-tint",
    sizes[size],
    className,
  );
  if (src) {
    // Half as large again for logos, so the picture for 2x screens is also sharp on 3x phones.
    const side = shape === "square" ? pixels[size] * 1.5 : pixels[size];
    return (
      <span className={classes}>
        <Image
          src={src}
          alt={name}
          width={side}
          height={side}
          // A logo shows whole; a person's picture fills the circle.
          className={cn("size-full", shape === "square" ? "object-contain" : "object-cover")}
        />
      </span>
    );
  }
  return (
    <span className={classes} role="img" aria-label={name}>
      {initials(name)}
    </span>
  );
}
