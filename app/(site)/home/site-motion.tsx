"use client";

import { useEffect } from "react";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Movement shared by the whole page. Nothing depends on it: without JavaScript the
 * sections simply follow each other. Scrolling is always the browser's own.
 */
export function SiteMotion() {
  useEffect(() => {
    // Each main section stays when its end is on screen, so the next slides over it.
    const slabs = [...document.querySelectorAll<HTMLElement>("[data-slab]")];
    const bar = () => document.querySelector("header")?.offsetHeight ?? 0;
    const fit = () =>
      slabs.forEach((slab) => {
        slab.style.top = `${Math.min(bar(), window.innerHeight - slab.offsetHeight)}px`;
        slab.style.position = "sticky";
      });
    fit();
    const resized = new ResizeObserver(fit);
    slabs.forEach((slab) => resized.observe(slab));
    window.addEventListener("resize", fit);

    // Things below the first screen come forward from behind when they are reached.
    const seen = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          target.removeAttribute("data-waiting");
          target.dispatchEvent(new Event("arrived"));
          seen.unobserve(target);
        }
      },
      { threshold: 0.2 },
    );
    for (const target of document.querySelectorAll("[data-arrive]")) {
      if (!calm() && target.getBoundingClientRect().top > window.innerHeight) {
        target.setAttribute("data-waiting", "");
      }
      seen.observe(target);
    }

    // A section that is already stuck has no fixed place to scroll to, so measure without it.
    const follow = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href*="#"]');
      if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const url = new URL(link.href);
      const section = document.getElementById(url.hash.slice(1));
      if (url.pathname !== window.location.pathname || !section) return;
      event.preventDefault();
      event.stopPropagation();
      slabs.forEach((slab) => (slab.style.position = "relative"));
      slabs.forEach((slab) => (slab.style.top = "0px"));
      const top = section.getBoundingClientRect().top + window.scrollY - bar();
      fit();
      history.replaceState(history.state, "", url.hash);
      section.closest("dialog")?.close();
      document.querySelector<HTMLDialogElement>("dialog[open]")?.close();
      window.scrollTo({ top, behavior: calm() ? "instant" : "smooth" });
      section.focus({ preventScroll: true });
    };
    document.addEventListener("click", follow, true);

    return () => {
      resized.disconnect();
      seen.disconnect();
      window.removeEventListener("resize", fit);
      document.removeEventListener("click", follow, true);
    };
  }, []);
  return null;
}
