"use client";
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AlertTriangle, Check, CheckCircle2, Copy, Info, XCircle } from "lucide-react";
import { buttonClass, cx, type BtnVariant } from "./styles";
export { buttonClass, cx };


/* ---------- brand ---------- */
export function LogoMark({ className = "h-6 w-6", dark = false }: { className?: string; dark?: boolean }) {
  // two offset bars: the displayed price and the executable price
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="6" fill={dark ? "var(--exec-ink)" : "var(--exec)"} />
      <rect x="6" y="7.5" width="8" height="2.6" rx="1.3" fill={dark ? "var(--exec)" : "var(--exec-ink)"} />
      <rect x="10" y="13.9" width="8" height="2.6" rx="1.3" fill="var(--accent-bright)" />
    </svg>
  );
}
export function Logo({ dark = false, href = "/" }: { dark?: boolean; href?: string }) {
  return (
    <Link href={href} transitionTypes={["ps-page"]} className={cx("inline-flex items-center gap-2 font-semibold tracking-tight", dark ? "text-exec-ink" : "text-ink")} aria-label="PoolSpread home">
      <LogoMark dark={dark} />
      <span className="text-[15px]">PoolSpread</span>
    </Link>
  );
}

export function Button({ variant = "primary", size = "md", className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md" | "lg" }) {
  return <button type="button" {...p} className={cx(buttonClass(variant, size), className)} />;
}

/* ---------- tags ---------- */
/** pos/warn/neg are status roles (ok / caution / failure). gain/loss are financial results: a loss is not an error. */
export type Tone = "pos" | "neg" | "warn" | "gain" | "loss" | "accent" | "muted" | "info" | "exec";
const TAG: Record<Tone, string> = {
  pos: "bg-pos-soft text-pos border-pos/20",
  neg: "bg-neg-soft text-neg border-neg/20",
  warn: "bg-warn-soft text-warn border-warn/20",
  gain: "bg-gain-soft text-gain border-gain/20",
  loss: "bg-loss-soft text-loss border-loss/20",
  accent: "bg-accent-soft text-accent-ink border-accent/20",
  muted: "bg-ink/[.04] text-muted border-line",
  info: "bg-info-soft text-info border-info/20",
  exec: "bg-exec-3 text-exec-ink border-exec-line",
};
export function Tag({ tone = "muted", children, title, className }: { tone?: Tone; children: React.ReactNode; title?: string; className?: string }) {
  return <span title={title} className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11.5px] font-medium leading-4", TAG[tone], className)}>{children}</span>;
}
export const Dot = ({ tone }: { tone: "pos" | "warn" | "neg" | "muted" }) => (
  <span aria-hidden className={cx("inline-block h-1.5 w-1.5 shrink-0 rounded-full", tone === "pos" ? "bg-pos" : tone === "warn" ? "bg-warn" : tone === "neg" ? "bg-neg" : "bg-muted/60")} />
);

/* ---------- notices ---------- */
export function Notice({ tone = "info", title, children, action, className, live }: { tone?: "info" | "warn" | "neg" | "pos"; title?: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode; className?: string; live?: boolean }) {
  const c = { info: "border-info/25 bg-info-soft/60", warn: "border-warn/25 bg-warn-soft/70", neg: "border-neg/25 bg-neg-soft/70", pos: "border-pos/25 bg-pos-soft/70" }[tone];
  const t = { info: "text-info", warn: "text-warn", neg: "text-neg", pos: "text-pos" }[tone];
  const Icon = { info: Info, warn: AlertTriangle, neg: XCircle, pos: CheckCircle2 }[tone];
  return (
    <div role={live ? "status" : undefined} aria-live={live ? "polite" : undefined} className={cx("ps-enter flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-sm", c, className)}>
      <Icon className={cx("mt-0.5 h-4 w-4 shrink-0", t)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className={cx("font-semibold", t)}>{title}</p>}
        {children && <div className="mt-0.5 text-[13px] leading-relaxed text-ink/80">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <span aria-hidden className={cx("ps-skeleton block", className)} />;

/* ---------- info tooltip (hover + keyboard focus) ---------- */
export function InfoTip({ text, dark = false, label = "More information" }: { text: string; dark?: boolean; label?: string }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" aria-label={label} className={cx("rounded-full p-0.5", dark ? "text-exec-muted hover:text-exec-ink" : "text-muted hover:text-ink")}>
        <Info className="h-3.5 w-3.5" aria-hidden />
      </button>
      <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 w-64 -translate-x-1/2 rounded-lg bg-ink px-3 py-2 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
        {text}
      </span>
    </span>
  );
}

/* ---------- address with copy ---------- */
export function Address({ value, chars = 4, dark = false, className }: { value: string; chars?: number; dark?: boolean; className?: string }) {
  const [done, setDone] = useState(false);
  const shown = value.length > chars * 2 + 1 ? `${value.slice(0, chars)}…${value.slice(-chars)}` : value;
  return (
    <span className={cx("inline-flex items-center gap-1 font-mono text-[12px]", className)}>
      <span title={value}>{shown}</span>
      <button type="button" aria-label={done ? "Copied" : `Copy address ${value}`}
        onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {}); }}
        className={cx("rounded p-0.5 transition-colors", dark ? "text-exec-muted hover:text-exec-ink" : "text-muted hover:text-ink")}>
        {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      </button>
    </span>
  );
}

/* ---------- token avatar: verified logo when CoinGecko provides one, otherwise a monogram ---------- */
/** Logos are only loaded from CoinGecko's own image hosts, as returned in token metadata keyed by mint address. */
const LOGO_HOSTS = new Set(["coin-images.coingecko.com", "assets.coingecko.com", "assets.geckoterminal.com"]);
export function trustedLogo(src: string | null | undefined): string | null {
  if (!src) return null;
  try {
    const u = new URL(src);
    if (u.protocol !== "https:" || !LOGO_HOSTS.has(u.hostname) || /missing/i.test(u.pathname)) return null;
    return u.toString();
  } catch { return null; }
}
/** CoinGecko serves each coin image as thumb (25px), small (50px) and large. Small avatars use the 50px file, which is
 *  several times lighter; if that variant is missing, the original URL is tried before falling back to the monogram. */
export function logoCandidates(url: string | null, size: number): string[] {
  if (!url) return [];
  const small = size <= 32 && /^https:\/\/(coin-images|assets)\.coingecko\.com\/coins\/images\/\d+\/large\//.test(url) ? url.replace("/large/", "/small/") : null;
  return small ? [small, url] : [url];
}
export function TokenAvatar({ symbol, src, size = 32, dark = false, eager = false }: { symbol: string; src?: string | null; size?: number; dark?: boolean; eager?: boolean }) {
  const url = trustedLogo(src);
  const [state, setState] = useState<{ url: string | null; attempt: number; loaded: boolean }>({ url, attempt: 0, loaded: false });
  // reset when the logo changes (render-time update, no effect needed)
  if (state.url !== url) setState({ url, attempt: 0, loaded: false });
  const current = logoCandidates(url, size)[state.attempt] ?? null;
  const s = { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.32)) };
  // Fixed box: the monogram stays visible until the image has actually loaded, so a slow or broken logo never shows
  // an empty circle and never shifts the layout.
  return (
    <span aria-hidden style={s} className={cx("relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-mono font-semibold ring-1",
      dark ? "bg-exec-3 text-accent-bright ring-exec-line" : "bg-accent-soft text-accent-ink ring-line")}>
      {symbol.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?"}
      {current && (
        // eslint-disable-next-line @next/next/no-img-element -- remote CoinGecko image; plain img avoids optimizer config
        <img key={current} src={current} alt="" width={size} height={size} loading={eager ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer"
          className={cx("absolute inset-0 h-full w-full bg-white object-cover transition-opacity duration-200", state.loaded ? "opacity-100" : "opacity-0")}
          ref={(el) => { if (el?.complete && el.naturalWidth > 0 && !state.loaded) setState((p) => ({ ...p, loaded: true })); }}
          onLoad={() => setState((p) => ({ ...p, loaded: true }))} onError={() => setState((p) => ({ ...p, attempt: p.attempt + 1, loaded: false }))} />
      )}
    </span>
  );
}

/* ---------- segmented control: the selection indicator slides between options ---------- */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = wrap.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
      if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [value]);
  const move = (dir: 1 | -1) => { const i = options.findIndex((o) => o.value === value); const n = options[(i + dir + options.length) % options.length]; onChange(n.value); };
  return (
    <div ref={wrap} role="radiogroup" aria-label={label} className="relative inline-flex rounded-lg border border-line bg-surface p-0.5"
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); move(e.key === "ArrowRight" ? 1 : -1); requestAnimationFrame(() => wrap.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()); } }}>
      {pill && <span aria-hidden className="absolute bottom-0.5 top-0.5 rounded-md bg-exec transition-[left,width] duration-200 ease-out" style={{ left: pill.left, width: pill.width }} />}
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)}
            className={cx("relative h-8 rounded-md px-3 text-[13px] font-medium transition-colors duration-200", on ? (pill ? "text-exec-ink" : "bg-exec text-exec-ink") : "text-muted hover:text-ink")}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SectionTitle({ eyebrow, title, children, id, dark = false }: { eyebrow?: string; title: React.ReactNode; children?: React.ReactNode; id?: string; dark?: boolean }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <p className={cx("text-[11px] font-semibold uppercase tracking-[.12em]", dark ? "text-accent-bright" : "text-accent")}>{eyebrow}</p>}
        <h2 id={id} className={cx("mt-1 text-lg font-semibold tracking-tight", dark ? "text-exec-ink" : "text-ink")}>{title}</h2>
      </div>
      {children}
    </div>
  );
}

/**
 * Current time, refreshed every `intervalMs` (age labels, countdowns). The server/prerender snapshot is 0, so no
 * wall-clock value is baked into prerendered HTML (Cache Components); callers treat 0 as "not yet known".
 */
export function useNow(intervalMs = 1000) {
  return useSyncExternalStore(
    useCallback((cb: () => void) => { const t = setInterval(cb, intervalMs); return () => clearInterval(t); }, [intervalMs]),
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => 0,
  );
}
export const ageText = (ms: number | null | undefined, now: number) => {
  if (ms == null || now === 0) return "–";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};
