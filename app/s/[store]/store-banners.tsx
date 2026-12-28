"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { getImageProps } from "next/image";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { bannerUrl } from "@/lib/storage";
import { buttonClasses } from "@/ui/button";
import type { PhoneSide, StoreBanner } from "@/modules/accounts/settings";

const arrow =
  "absolute top-1/2 hidden size-touch -translate-y-1/2 items-center justify-center rounded-full bg-surface text-text shadow-overlay transition-opacity hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-0 sm:flex";

/** The side of a wide picture that stays in the narrower phone frame. */
export const phoneSideClass: Record<PhoneSide, string> = {
  left: "max-sm:object-left",
  middle: "",
  right: "max-sm:object-right",
};

/**
 * Banner slides at the top of the store home, in the owner's order. On phones the
 * next slide peeks in and slides swipe; from 640 px wide, arrows move between them.
 * A slide with a link is one link, with its button text shown on the picture.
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
          // A phone shows part of a wide picture (3:1) in a 2:1 frame, so the picture has
          // to be half as wide again as the frame to stay sharp.
          const sizes = several
            ? "(min-width: 1440px) 1392px, (min-width: 640px) calc(100vw - 3rem), 138vw"
            : "(min-width: 1440px) 1392px, (min-width: 640px) 100vw, 150vw";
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
            sizes,
            className: cn("object-cover", slide.phoneUrl ? null : phoneSideClass[slide.phoneSide]),
          });
          // A separate phone picture, when the owner added one, replaces the wide
          // one below 640 px; otherwise phones show the side the owner chose.
          const phone = slide.phoneUrl
            ? getImageProps({
                src: slide.phoneUrl,
                alt: slide.alt,
                fill: true,
                sizes: several ? "92vw" : "100vw",
              }).props.srcSet
            : undefined;
          const image = (
            <picture>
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
                "relative grid aspect-banner-phone shrink-0 snap-start overflow-clip rounded-xl bg-muted sm:aspect-banner",
                // On phones the next slide peeks in, so it is clear there are more.
                several ? "w-11/12 sm:w-full" : "w-full",
              )}
            >
              {slide.link ? (
                <a
                  href={slide.link}
                  // Links to other sites are the owner's, not DEALER's endorsement.
                  rel={slide.link.startsWith("/") ? undefined : "nofollow noopener noreferrer"}
                  className="group flex min-w-0 items-end rounded-xl p-3 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent sm:p-6"
                >
                  {image}
                  <span className="relative flex max-w-full min-w-0">
                    <span
                      className={buttonClasses({
                        variant: "secondary",
                        // The ring keeps focus visible on any picture, light or dark.
                        className:
                          "h-auto! min-h-touch max-w-full whitespace-normal! shadow-overlay group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-accent group-focus-visible:ring-offset-2",
                      })}
                    >
                      <span className="min-w-0 py-2 wrap-anywhere">{slide.label}</span>
                    </span>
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
