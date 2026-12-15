import { BadgeCheck, CircleDashed, TrendingDown, type LucideIcon } from "lucide-react";
import { OUTCOME } from "@/lib/copy";

/**
 * The three verdicts, presented the same way on every screen. Colour roles: gain (green) for a verified positive
 * result, loss (red) for a negative financial result, caution (amber) for unverified. "Not profitable" is a result,
 * not an error, so it uses a trend icon rather than an error cross.
 */
export type OutcomeKey = keyof typeof OUTCOME;
export interface OutcomeView {
  key: OutcomeKey; label: string; icon: LucideIcon;
  /** text colour on light surfaces / on the dark execution desk */
  text: string; textDark: string;
  /** one line for compact lists */
  short: string;
  /** when the app shows it, in plain words */
  when: string;
  /** the caveat that always travels with it */
  note: string;
}
export const OUTCOMES: OutcomeView[] = [
  { key: "verified_positive", label: OUTCOME.verified_positive.label, icon: BadgeCheck, text: "text-gain", textDark: "text-gain-d",
    short: "Both legs pool-exact, and the round trip stays positive after network cost. Still a quote, not a fill.",
    when: "Both legs are valid quotes through the pools you chose, and USDC back exceeds USDC in plus the estimated network cost.",
    note: "Still a quote: two separate transactions can fill differently." },
  { key: "not_profitable", label: OUTCOME.not_profitable.label, icon: TrendingDown, text: "text-loss", textDark: "text-loss-d",
    short: "Valid quotes through the right pools, but you get back less than you put in. In our validation, the usual result.",
    when: "Both quotes are valid and pool-exact, but the round trip returns less than it costs, or nothing more.",
    note: "The most common result, and useful to know before trading." },
  { key: "unverified", label: OUTCOME.unverified.label, icon: CircleDashed, text: "text-caution", textDark: "text-caution-d",
    short: "A route, pool identity or freshness check could not be established. No result is calculated.",
    when: "A route, a pool identity or a freshness check could not be established, so no result is calculated.",
    note: "An unverified quote is never shown as profitable." },
];
export const outcomeView = (k: string) => OUTCOMES.find((o) => o.key === k) ?? OUTCOMES[2];
