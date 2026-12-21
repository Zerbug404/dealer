import Image from "next/image";
import { cn } from "@/lib/cn";

type AvatarProps = {
  name: string;
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  /** Round for people, square for business logos. */
  shape?: "round" | "square";
  className?: string;
};

const sizes = {
  sm: "size-8 text-caption",
  md: "size-10 text-body",
  lg: "size-12 text-title-sm",
  xl: "size-16 text-value",
};
const pixels = { sm: 32, md: 40, lg: 48, xl: 64 };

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
    "inline-flex shrink-0 items-center justify-center overflow-hidden bg-accent-tint font-semibold text-accent-strong",
    shape === "round" ? "rounded-full" : "rounded-md",
    // A logo can be any colour, so give it an edge against dark backgrounds.
    shape === "square" && src ? "ring-1 ring-accent-strong" : null,
    sizes[size],
    className,
  );
  if (src) {
    return (
      <span className={classes}>
        <Image
          src={src}
          alt={name}
          width={pixels[size]}
          height={pixels[size]}
          className="size-full object-cover"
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
