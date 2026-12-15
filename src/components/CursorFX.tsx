"use client";
import { useEffect } from "react";

/**
 * Pointer feedback for the whole site:
 *  - a soft light follows the pointer anywhere on the page (multiply on light surfaces, screen on dark ones);
 *  - a single ring on click.
 * (Cards also lift their outline on :hover in plain CSS; there is deliberately no per-move style work on page sections.)
 * Only for fine pointers (mouse / trackpad) and never when the user prefers reduced motion. One listener, rAF-batched.
 */
export default function CursorFX() {
  useEffect(() => {
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!fine.matches || reduce.matches) return;

    const root = document.documentElement;
    root.dataset.fx = "on";
    const halo = document.createElement("div");
    halo.className = "ps-halo"; halo.setAttribute("aria-hidden", "true");
    document.body.appendChild(halo);

    let x = 0, y = 0, raf = 0;
    let target: Element | null = null;
    let tone = "light";

    const frame = () => {
      raf = 0;
      halo.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      const t = target?.closest(".exec") ? "dark" : "light";
      if (t !== tone) { tone = t; halo.dataset.tone = t; } // only touch the DOM when it changes
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      x = e.clientX; y = e.clientY; target = e.target as Element;
      if (halo.dataset.on !== "1") halo.dataset.on = "1";
      schedule();
    };
    // the page moves under a still pointer while scrolling: re-aim at whatever is under it now
    const scroll = () => { if (halo.dataset.on === "1") { target = document.elementFromPoint(x, y); schedule(); } };
    const leave = () => { halo.dataset.on = "0"; };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      const ring = document.createElement("span");
      ring.className = "ps-ripple"; ring.setAttribute("aria-hidden", "true");
      ring.dataset.tone = (e.target as Element)?.closest?.(".exec") ? "dark" : "light";
      ring.style.left = `${e.clientX}px`; ring.style.top = `${e.clientY}px`;
      document.body.appendChild(ring);
      ring.addEventListener("animationend", () => ring.remove(), { once: true });
    };

    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("scroll", scroll);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
      halo.remove();
      delete root.dataset.fx;
    };
  }, []);
  return null;
}
