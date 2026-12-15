/** Shared class helpers. Plain module (no "use client"), so server components can call them too. */
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* ---------- buttons: hover lifts the surface, focus shows a ring, press settles it ---------- */
export type BtnVariant = "primary" | "secondary" | "ghost" | "exec" | "exec-ghost";
const BTN: Record<BtnVariant, string> = {
  primary: "bg-accent text-white shadow-[0_1px_0_rgba(0,0,0,.08)] hover:bg-accent-ink hover:shadow-[0_8px_20px_-10px_rgba(22,122,107,.7)]",
  secondary: "bg-surface text-ink border border-line-strong hover:border-ink/40 hover:shadow-[0_6px_16px_-10px_rgba(24,33,31,.35)]",
  ghost: "text-muted hover:text-ink hover:bg-ink/5",
  exec: "bg-accent-bright text-exec hover:bg-accent-bright-hover hover:shadow-[0_8px_24px_-10px_rgba(95,211,184,.65)]",
  "exec-ghost": "text-exec-ink border border-exec-line hover:border-exec-muted hover:bg-white/[.04]",
};
export function buttonClass(v: BtnVariant = "primary", size: "sm" | "md" | "lg" = "md") {
  return cx(
    "group/btn inline-flex select-none items-center justify-center gap-2 rounded-lg font-semibold",
    "transition-[background-color,border-color,color,box-shadow,translate,scale] duration-150 ease-out",
    "hover:-translate-y-px active:translate-y-0 active:scale-[.98] active:shadow-none",
    "focus-visible:outline-2 focus-visible:outline-offset-2",
    "disabled:opacity-45 disabled:translate-y-0 disabled:scale-100 disabled:shadow-none",
    size === "sm" ? "h-8 px-3 text-[13px]" : size === "lg" ? "h-12 px-5 text-[15px]" : "h-10 px-4 text-sm", BTN[v]);
}
/** Arrow icon that nudges right when its button is hovered. */
export const arrowNudge = "transition-transform duration-150 group-hover/btn:translate-x-0.5";
