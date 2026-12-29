"use client";

import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { getImageProps } from "next/image";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { bannerUrl } from "@/lib/storage";
import type { StoreBanner } from "@/modules/accounts/settings";

const arrow =
  "absolute top-1/2 hidden size-touch -translate-y-1/2 items-center justify-center rounded-full bg-surface text-text shadow-overlay transition-opacity hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-0 sm:flex";

/**
 * Banner slides at the top of the store home, in the owner's order. On phones the
 * next slide peeks in and slides swipe; from 640 px wide, arrows move between them.
 * A slide with a link is one link: its button text stands under the picture on phones and
 * on the picture from 640 px wide.
 * Nothing renders when there are none.
 */
export function StoreBanners({ slides }: { slides: StoreBanner[] }) {
  const list = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const shown = slides.flatMap((slide) => {
    const url = bannerUrl(slide.path);
    return url ? [{ ...slide, url, phoneUrl: bannerUrl(slide.phonePath) }] : [];
  });
  const several = shown.length > 1;
  // Slides side by side have one shape on phones. Between phone pictures a wide one stands
  // whole in the middle of their taller frame.
  const tall = shown.some((slide) => slide.phoneUrl);

  useEffect(() => {
    const node = list.current;
    if (!node || !several) return;
    const update = () =>
      setEdges({
        start: node.scrollLeft <= 4,
        end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 4,
      });
    update();
    node.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      node.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [several]);

  if (shown.length === 0) return null;
  const page = (by: -1 | 1) =>
    list.current?.scrollBy({ left: by * list.current.clientWidth, behavior: "smooth" });

  return (
    <section aria-label="Store banners" className="relative">
      <ul
        ref={list}
        // Several slides scroll sideways; the list takes focus so keyboards can scroll it.
        tabIndex={several ? 0 : undefined}
        aria-label={several ? `${shown.length} banners` : undefined}
        className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {shown.map((slide, index) => {
          const phoneSizes = several ? "92vw" : "100vw";
          const { props: wide } = getImageProps({
            src: slide.url,
            alt: slide.alt,
            fill: true,
            // Preloading would fetch the wide picture on phones too, so with a phone
            // picture the first slide is only fetched early, not preloaded.
            ...(index === 0
              ? slide.phoneUrl
                ? { loading: "eager" as const, fetchPriority: "high" as const }
                : { priority: true }
              : {}),
            sizes: `(min-width: 1440px) 1392px, (min-width: 640px) ${several ? "calc(100vw - 3rem)" : "100vw"}, ${phoneSizes}`,
            className: cn("object-cover", tall && !slide.phoneUrl && "max-sm:object-contain"),
          });
          // A separate phone picture, when the owner added one, replaces the wide one below 640 px.
          const phone = slide.phoneUrl
            ? getImageProps({ src: slide.phoneUrl, alt: slide.alt, fill: true, sizes: phoneSizes })
                .props.srcSet
            : undefined;
          // Phones show a wide picture whole: a frame of another shape would cut off what
          // the owner put at its sides.
          const image = (
            <picture
              className={cn(
                "relative block w-full bg-accent-tint sm:absolute sm:inset-0 sm:aspect-auto",
                tall ? "aspect-banner-phone" : "aspect-banner",
              )}
            >
              {phone ? <source media="(max-width: 639px)" srcSet={phone} /> : null}
              {/* eslint-disable-next-line jsx-a11y/alt-text -- getImageProps supplies alt */}
              <img {...wide} />
            </picture>
          );
          return (
            <li
              key={slide.path}
              className={cn(
                // Clipped, not hidden: the frame can then grow when large text needs more height.
                "relative grid shrink-0 snap-start items-center overflow-clip rounded-xl bg-accent-tint sm:aspect-banner sm:items-stretch sm:bg-muted",
                // On phones the next slide peeks in, so it is clear there are more.
                several ? "w-11/12 sm:w-full" : "w-full",
              )}
            >
              {slide.link ? (
                <a
                  href={slide.link}
                  // Links to other sites are the owner's, not DEALER's endorsement.
                  rel={slide.link.startsWith("/") ? undefined : "nofollow noopener noreferrer"}
                  className="group flex h-full min-w-0 flex-col rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent sm:items-start sm:justify-end sm:p-6"
                >
                  {image}
                  {/* Under the picture on phones, where a button would cover most of it. */}
                  <span className="relative flex min-h-touch max-w-full min-w-0 flex-1 items-center justify-between gap-2 bg-accent-tint px-4 py-2 text-body-lg font-medium text-accent-strong group-focus-visible:ring-2 group-focus-visible:ring-accent group-focus-visible:ring-offset-2 max-sm:group-focus-visible:ring-offset-0 max-sm:group-focus-visible:ring-inset sm:flex-none sm:rounded-md sm:border sm:border-border-strong sm:bg-surface sm:text-body sm:text-text sm:shadow-overlay sm:group-hover:bg-muted">
                    <span className="min-w-0 wrap-anywhere">{slide.label}</span>
                    <ArrowRight
                      aria-hidden
                      className="size-5 shrink-0 sm:hidden"
                      strokeWidth={1.5}
                    />
                  </span>
                </a>
              ) : (
                image
              )}
            </li>
          );
        })}
      </ul>
      {several ? (
        <>
          <button
            type="button"
            aria-label="Previous banner"
            disabled={edges.start}
            onClick={() => page(-1)}
            className={cn(arrow, "left-4")}
          >
            <ChevronLeft aria-hidden strokeWidth={1.5} />
          </button>
          <button
            type="button"
            aria-label="Next banner"
            disabled={edges.end}
            onClick={() => page(1)}
            className={cn(arrow, "right-4")}
          >
            <ChevronRight aria-hidden strokeWidth={1.5} />
          </button>
        </>
      ) : null}
    </section>
  );
}
