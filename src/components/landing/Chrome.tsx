"use client";
import { useEffect, useRef, useState, ViewTransition } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { arrowNudge, buttonClass, cx } from "../styles";
import { LogoMark, ageText, useNow } from "../ui";
import { useLiveScan } from "./LiveScan";

export const NAV = [["How it works", "how"], ["Outcomes", "outcomes"], ["Token risk", "risk"], ["FAQ", "faq"]] as const;

/** Fades a page in and out when moving between the landing page and the app (links tagged "ps-page"). */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return <ViewTransition enter={{ "ps-page": "ps-page", default: "none" }} exit={{ "ps-page": "ps-page", default: "none" }} default="none">{children}</ViewTransition>;
}

/** Sticky header. The link for the section in view is marked active (aria-current) as the page scrolls. */
export function SiteNav() {
  const [active, setActive] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const els = NAV.map(([, id]) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) setActive(e.target.id);
    }, { rootMargin: "-40% 0px -55% 0px" });
    els.forEach((e) => io.observe(e));
    const onScroll = () => { setScrolled(window.scrollY > 8); if (window.scrollY < 200) setActive(null); };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { io.disconnect(); window.removeEventListener("scroll", onScroll); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); menuBtn.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className={cx("exec sticky top-0 z-40 border-b text-exec-ink backdrop-blur transition-[background-color,border-color,box-shadow] duration-200",
      scrolled ? "border-exec-line bg-exec/90 shadow-[0_10px_30px_-20px_rgba(0,0,0,.6)]" : "border-transparent bg-exec")}>
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5">
        <Link href="/" className="inline-flex items-center gap-2 font-semibold tracking-tight" aria-label="PoolSpread home"><LogoMark dark /><span>PoolSpread</span></Link>
        <nav aria-label="Primary" className="hidden items-center text-[13px] md:flex">
          {NAV.map(([l, id]) => (
            <a key={id} href={`#${id}`} aria-current={active === id ? "true" : undefined}
              className={cx("ps-navlink rounded-md px-3 py-1.5 transition-colors duration-150", active === id ? "text-exec-ink" : "text-exec-muted hover:text-exec-ink")}>{l}</a>
          ))}
          <Link href="/app" transitionTypes={["ps-page"]} className="ps-navlink rounded-md px-3 py-1.5 text-exec-muted transition-colors duration-150 hover:text-exec-ink">Market scanner</Link>
        </nav>
        <Link href="/app" transitionTypes={["ps-page"]} className={cx(buttonClass("exec", "sm"), "ml-auto max-md:hidden")}>Open app <ArrowRight className={cx("h-3.5 w-3.5", arrowNudge)} aria-hidden /></Link>
        <button ref={menuBtn} type="button" aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((o) => !o)}
          className="ml-auto rounded-md p-2 transition-colors hover:bg-white/5 md:hidden">
          {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
        </button>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="ps-enter border-t border-exec-line px-5 pb-4 pt-2 md:hidden">
          {NAV.map(([l, id]) => <a key={id} href={`#${id}`} onClick={() => setOpen(false)} className="block rounded-md px-2 py-2.5 text-sm text-exec-muted transition-colors hover:bg-white/5 hover:text-exec-ink">{l}</a>)}
          <Link href="/app" transitionTypes={["ps-page"]} onClick={() => setOpen(false)} className={cx(buttonClass("exec", "md"), "mt-2 w-full")}>Open app</Link>
        </nav>
      )}
    </header>
  );
}

/**
 * Reveals `.ps-reveal` blocks as they scroll into view. Blocks already on screen are revealed before motion is armed,
 * so nothing visible ever disappears, and without JavaScript every block is simply shown.
 */
export function RevealObserver() {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".ps-reveal")];
    for (const el of els) if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add("is-in");
    document.documentElement.dataset.motion = "on";
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
    }, { rootMargin: "0px 0px -8% 0px" });
    els.filter((e) => !e.classList.contains("is-in")).forEach((e) => io.observe(e));
    // an in-page jump (#faq) reveals its target at once
    const onHash = () => { const t = location.hash && document.querySelector(location.hash); if (t) t.querySelectorAll(".ps-reveal").forEach((e) => e.classList.add("is-in")); };
    window.addEventListener("hashchange", onHash); onHash();
    return () => { io.disconnect(); window.removeEventListener("hashchange", onHash); delete document.documentElement.dataset.motion; };
  }, []);
  return null;
}

/** Bottom strip of the hero: the scan's real status, nothing else. */
export function HeroStatus() {
  const s = useLiveScan();
  const now = useNow(1000);
  const d = s.data;
  const cell = "flex items-center gap-2 px-5 py-2.5";
  return (
    <div className="grid border-t border-exec-line font-mono text-[10.5px] uppercase tracking-[.1em] text-exec-muted sm:grid-cols-3" aria-label="Live scan status">
      <p className={cell}>
        <span aria-hidden className={cx("h-1.5 w-1.5 rounded-full", s.phase === "ready" ? (d?.status === "complete" ? "bg-accent-bright" : "bg-caution-d") : s.phase === "loading" ? "ps-pulse bg-exec-muted" : "bg-error-d")} />
        {s.phase === "ready" && d ? `Scan ${d.status} · ${d.succeededTokens}/${d.scannedTokens} tokens · ${ageText(d.fetchedAt, now)}` : s.phase === "loading" ? "Scan running" : "Scan unavailable"}
      </p>
      <p className={cx(cell, "hidden sm:flex sm:justify-center sm:border-x sm:border-exec-line")}>Sources: CoinGecko · GeckoTerminal · Jupiter</p>
      <p className={cx(cell, "hidden sm:flex sm:justify-end")}>Quotes only · no execution</p>
    </div>
  );
}
