"use client";

import { useEffect, useRef } from "react";

/**
 * Plays a demonstration once, when its section arrives (site-motion.tsx), and gives way for
 * good as soon as the visitor chooses. Nothing plays for people who prefer less motion.
 */
export function useArrival<T extends HTMLElement>(
  play: (step: number) => void,
  { steps, every }: { steps: number; every: number },
) {
  const root = useRef<T>(null);
  const chosen = useRef(false);
  const latest = useRef(play);
  useEffect(() => {
    latest.current = play;
  });

  useEffect(() => {
    const node = root.current;
    let timer = 0;
    const arrived = () => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      let step = 0;
      timer = window.setInterval(() => {
        step += 1;
        if (chosen.current || step > steps) return window.clearInterval(timer);
        latest.current(step);
      }, every);
    };
    node?.addEventListener("arrived", arrived, { once: true });
    return () => {
      window.clearInterval(timer);
      node?.removeEventListener("arrived", arrived);
    };
  }, [steps, every]);

  return { root, choose: () => void (chosen.current = true) };
}
