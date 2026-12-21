import Image from "next/image";
import { cn } from "@/lib/cn";
import { bannerUrl } from "@/lib/storage";
import type { StoreBanner } from "@/modules/accounts/settings";

/**
 * Banner slides at the top of the store home, in the owner's order. Swipe or
 * scroll sideways between them; nothing renders when there are none.
 */
export function StoreBanners({ slides }: { slides: StoreBanner[] }) {
  const shown = slides.flatMap((slide) => {
    const url = bannerUrl(slide.path);
    return url ? [{ ...slide, url }] : [];
  });
  if (shown.length === 0) return null;
  const several = shown.length > 1;
  return (
    <section aria-label="Store banners">
      <ul
        // Several slides scroll sideways; the list takes focus so keyboards can scroll it.
        tabIndex={several ? 0 : undefined}
        aria-label={several ? `${shown.length} banners, scroll sideways for more` : undefined}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {shown.map((slide, index) => (
          <li
            key={slide.path}
            // With several slides the next one peeks in, so it is clear there are more.
            className={cn(
              "relative aspect-banner-phone shrink-0 snap-start overflow-hidden rounded-xl bg-muted sm:aspect-banner",
              several ? "w-11/12" : "w-full",
            )}
          >
            <Image
              src={slide.url}
              alt={slide.alt}
              fill
              priority={index === 0}
              sizes="(min-width: 1440px) 1392px, 100vw"
              className="object-cover"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
