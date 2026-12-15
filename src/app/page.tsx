import Link from "next/link";
import { ArrowRight, Check, Clock3, Droplets, FileSearch, KeyRound, Route, Scale, ShieldAlert, ShieldCheck, Snowflake, UserRound, Wallet } from "lucide-react";
import LivePreview from "@/components/landing/LivePreview";
import ProductTour from "@/components/landing/ProductTour";
import { LiveScanProvider } from "@/components/landing/LiveScan";
import { HeroStatus, PageTransition, RevealObserver, SiteNav } from "@/components/landing/Chrome";
import { Dot, LogoMark, Tag } from "@/components/ui";
import { arrowNudge, buttonClass, cx } from "@/components/styles";
import { OUTCOMES } from "@/components/outcomes";

/*
 * Layout system for this page
 *  - one content width: max-w-6xl, px-5
 *  - section rhythm: py-16 / sm:py-20; header-to-content 40px; hairline rules instead of boxed cards where possible
 *  - type: Instrument Serif for display headlines (italic for the emphasised phrase), Geist for UI and body,
 *    Geist Mono for labels and figures
 *  - each section uses a different composition (split editorial, sticky walkthrough, verdict ledger, spec table,
 *    dark band) so the page reads as one edited story rather than a stack of identical card grids
 */
export default function Landing() {
  return (
    <PageTransition>
      <LiveScanProvider>
        <div className="min-h-screen bg-canvas">
          <SiteNav />
          <main id="main">
            <Hero />
            <Problem />
            <HowItWorks />
            <Outcomes />
            <PoolIntelligence />
            <RiskContext />
            <Trust />
            <Faq />
            <FinalCta />
          </main>
          <SiteFooter />
          <RevealObserver />
        </div>
      </LiveScanProvider>
    </PageTransition>
  );
}

/* ---------------------------------------------------------------- shared type */
function Eyebrow({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <div className="flex items-center gap-4">
      <p className={cx("shrink-0 font-mono text-[11px] uppercase tracking-[.18em]", dark ? "text-accent-bright" : "text-accent")}>{children}</p>
      <span aria-hidden className={cx("h-px flex-1", dark ? "bg-exec-line" : "bg-line")} />
    </div>
  );
}
/** Display headline: serif, with the emphasised phrase in italic. */
function Display({ id, children, className, as: El = "h2" }: { id?: string; children: React.ReactNode; className?: string; as?: "h1" | "h2" }) {
  return <El id={id} className={cx("font-display font-normal tracking-[-0.01em] [&_em]:italic", className ?? "mt-4 text-[38px] leading-[1.04] sm:text-[50px]")}>{children}</El>;
}
const WRAP = "mx-auto max-w-6xl px-5";
const BAND = "py-16 sm:py-20";

/* ---------------------------------------------------------------- hero */
function Hero() {
  const trust = [
    { icon: FileSearch, t: "Quotes only" },
    { icon: ShieldCheck, t: "Nothing is signed" },
    { icon: Wallet, t: "No custody, no sign-up" },
    { icon: Scale, t: "Never promises profit" },
  ];
  return (
    <section data-spot="section" className="exec relative overflow-hidden bg-exec text-exec-ink" aria-labelledby="hero-h">
      <div aria-hidden className="ps-grid-dark pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_80%_70%_at_70%_40%,black_20%,transparent_80%)]" />
      <div aria-hidden className="pointer-events-none absolute -right-40 top-10 h-[480px] w-[480px] rounded-full bg-accent/20 blur-[120px]" />
      <div className={cx(WRAP, "relative grid items-center gap-10 pb-12 pt-12 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,540px)] lg:gap-12 lg:pb-14")}>
        <div>
          <p className="ps-enter font-mono text-[11px] uppercase tracking-[.18em] text-accent-bright">Solana pool execution desk</p>
          <Display as="h1" id="hero-h" className="ps-enter mt-4 text-[52px] leading-[0.98] [animation-delay:40ms] sm:text-[76px]">
            A price gap <em className="text-accent-bright">isn&apos;t a trade.</em>
          </Display>
          <p className="ps-enter mt-5 max-w-xl text-[17px] leading-relaxed text-exec-muted [animation-delay:80ms]">
            Compare Solana liquidity pools and see what you could actually receive when buying and selling at your chosen trade size, checked with live quotes before you risk a cent.
          </p>
          <div className="ps-enter mt-7 flex flex-wrap gap-3 [animation-delay:120ms]">
            <Link href="/app" transitionTypes={["ps-page"]} className={buttonClass("exec", "lg")}>Explore the scanner <ArrowRight className={cx("h-4 w-4", arrowNudge)} aria-hidden /></Link>
            <a href="#how" className={buttonClass("exec-ghost", "lg")}>See how it works</a>
          </div>
          <ul className="ps-enter mt-8 grid max-w-md grid-cols-2 gap-x-6 gap-y-2.5 text-[13px] text-exec-muted [animation-delay:160ms]">
            {trust.map(({ icon: I, t }) => <li key={t} className="flex items-center gap-2"><I className="h-4 w-4 text-accent-bright" aria-hidden />{t}</li>)}
          </ul>
        </div>
        <div className="ps-enter [animation-delay:120ms]"><LivePreview /></div>
      </div>
      <div className={cx("relative mx-auto max-w-6xl")}><HeroStatus /></div>
    </section>
  );
}

/* ---------------------------------------------------------------- problem: split editorial, numbered rows */
function Problem() {
  const items = [
    { icon: Clock3, t: "Prices are last trades", d: "A pool's displayed price is where its most recent trade happened. A quiet pool can show a price that is minutes or hours old." },
    { icon: Droplets, t: "Your trade moves the price", d: "In a thin pool, even a modest order pushes the price against you. The displayed price only holds for an infinitely small trade." },
    { icon: Route, t: "Routes are not always what they seem", d: "A quote restricted to a DEX can still route through a different pool of that DEX, so it proves nothing about the pool you were looking at." },
  ];
  return (
    <section data-spot="section" id="problem" aria-labelledby="problem-h" className="relative scroll-mt-14">
      <div className={cx(WRAP, BAND, "ps-focus grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16")}>
        <div className="ps-reveal lg:sticky lg:top-24 lg:self-start">
          <Eyebrow>The problem</Eyebrow>
          <Display id="problem-h">The price on the screen <em>isn&apos;t the price you get.</em></Display>
          <p className="mt-4 max-w-md text-[16px] leading-relaxed text-muted">Two pools for the same token often show different prices. That gap looks like an opportunity. Most of the time it disappears the moment you ask for a real quote.</p>
        </div>
        <ol className="ps-reveal border-t border-line">
          {items.map(({ icon: I, t, d }, i) => (
            <li key={t} style={{ ["--i" as string]: i }} className="ps-reveal-step group grid grid-cols-[3rem_minmax(0,1fr)] border-b border-line py-7">
              <span className="pt-2 font-mono text-[12px] text-muted transition-colors group-hover:text-accent">0{i + 1}</span>
              <div>
                <h3 className="flex items-center gap-3 font-display text-[26px] leading-tight">{t}<I className="h-4 w-4 text-accent opacity-0 transition-[opacity,translate] duration-200 group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden /></h3>
                <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-muted">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- how it works: sticky interactive walkthrough */
function HowItWorks() {
  return (
    <section data-spot="section" id="how" aria-labelledby="how-h" className="relative scroll-mt-14 border-y border-line bg-surface">
      <div className={cx(WRAP, BAND, "ps-focus")}>
        <div className="ps-reveal grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-end">
          <div>
            <Eyebrow>How it works</Eyebrow>
            <Display id="how-h">Four questions, <em>answered in order.</em></Display>
          </div>
          <p className="max-w-lg text-[16px] leading-relaxed text-muted">Follow a real token from the live scan: find it, line up its pools, put a trade through quotes, and read the outcome. Point at a token in the scanner above and the walkthrough follows it.</p>
        </div>
        <div className="mt-10"><ProductTour /></div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- outcomes: verdict ledger */
function Outcomes() {
  return (
    <section data-spot="section" id="outcomes" aria-labelledby="outcomes-h" className="relative scroll-mt-14">
      <div className={cx(WRAP, BAND, "ps-focus")}>
        <div className="ps-reveal grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-end">
          <div>
            <Eyebrow>Three possible outcomes</Eyebrow>
            <Display id="outcomes-h">Every check ends in <em>one clear answer.</em></Display>
          </div>
          <p className="max-w-lg text-[16px] leading-relaxed text-muted">No scores and no hype. Each verdict comes with the reason behind it, and the same three words appear everywhere in the app.</p>
        </div>
        <ol className="ps-reveal mt-10 grid border-y border-line md:grid-cols-3 md:divide-x md:divide-line">
          {OUTCOMES.map((o, i) => (
            <li key={o.key} style={{ ["--i" as string]: i }} className="ps-reveal-step group flex flex-col border-b border-line py-7 last:border-b-0 md:border-b-0 md:px-7 md:first:pl-0 md:last:pr-0">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[12px] text-muted">0{i + 1}</span>
                <o.icon className={cx("h-5 w-5 transition-transform duration-200 group-hover:scale-110", o.text)} aria-hidden />
              </div>
              <h3 className={cx("mt-6 font-display text-[32px] leading-none", o.text)}>{o.label}</h3>
              <p className="mt-3 text-[15px] leading-relaxed text-ink/80">{o.when}</p>
              <p className="mt-auto pt-6 font-mono text-[11px] uppercase tracking-[.12em] text-muted">Always attached</p>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{o.note}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- pool intelligence: spec table with the app's real labels */
function PoolIntelligence() {
  const rows: { t: string; d: string; ui: React.ReactNode }[] = [
    { t: "Liquidity", d: "How much value sits in the pool. Below $20k, small trades move the price noticeably and the pool is flagged.", ui: <Tag tone="warn">Low liquidity</Tag> },
    { t: "Freshness", d: "When the pool last traded: fresh, stale (older than 30 minutes) or unavailable when the data provider fails. An outage is never reported as a quiet market.",
      ui: <span className="flex flex-wrap gap-x-3 gap-y-1 text-[13px]"><span className="inline-flex items-center gap-1.5"><Dot tone="pos" />Fresh</span><span className="inline-flex items-center gap-1.5 text-warn"><Dot tone="warn" />Stale</span><span className="inline-flex items-center gap-1.5 text-muted"><Dot tone="muted" />Unavailable</span></span> },
    { t: "Pool identity", d: "Whether a quote provably went through this exact pool. Anything else is rejected rather than silently substituted.",
      ui: <span className="inline-flex items-center gap-1.5 text-[13px]"><Check className="h-3.5 w-3.5 text-accent" aria-hidden />100% through the selected pool</span> },
    { t: "Quote availability", d: "Only USDC-paired pools on DEXes Jupiter can target can be verified. Others are shown, but marked.", ui: <span className="flex flex-wrap gap-1"><Tag tone="accent">Quotable</Tag><Tag tone="muted">Not USDC-paired</Tag></span> },
  ];
  return (
    <section data-spot="section" id="pools" aria-labelledby="pools-h" className="relative scroll-mt-14 border-t border-line bg-surface">
      <div className={cx(WRAP, BAND, "ps-focus")}>
        <div className="ps-reveal grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-end">
          <div>
            <Eyebrow>Pool intelligence</Eyebrow>
            <Display id="pools-h">Read a pool <em>the way the trade will.</em></Display>
          </div>
          <p className="max-w-lg text-[16px] leading-relaxed text-muted">Every pool row answers the same four questions, with the same labels you will see in the app.</p>
        </div>
        <div className="ps-reveal mt-10 border-t border-line">
          <div className="hidden grid-cols-[minmax(0,.7fr)_minmax(0,1.6fr)_minmax(0,1fr)] gap-8 border-b border-line py-2.5 font-mono text-[10.5px] uppercase tracking-[.12em] text-muted md:grid">
            <span>Signal</span><span>What it tells you</span><span>How the app shows it</span>
          </div>
          {rows.map((r, i) => (
            <div key={r.t} style={{ ["--i" as string]: i }} className="ps-reveal-step grid gap-2 border-b border-line py-5 transition-colors duration-150 hover:bg-surface-2 md:grid-cols-[minmax(0,.7fr)_minmax(0,1.6fr)_minmax(0,1fr)] md:gap-8">
              <h3 className="font-semibold">{r.t}</h3>
              <p className="text-[14.5px] leading-relaxed text-muted">{r.d}</p>
              <div className="md:pt-0.5">{r.ui}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- risk context: dark band, hairline grid */
function RiskContext() {
  const items = [
    { icon: KeyRound, t: "Mint authority", d: "Someone can still create new supply. Normal for many issued assets; it means supply depends on the issuer." },
    { icon: Snowflake, t: "Freeze authority", d: "Someone can freeze individual token accounts, for example for compliance." },
    { icon: UserRound, t: "Permanent delegate", d: "A Token-2022 permission to move or burn tokens from any holder account." },
    { icon: ShieldAlert, t: "Transfer fees, hooks and pausing", d: "Token-2022 can charge a fee on every transfer, run custom checks, or pause transfers entirely." },
  ];
  return (
    <section data-spot="section" id="risk" aria-labelledby="risk-h" className="relative exec scroll-mt-14 bg-exec text-exec-ink">
      <div className={cx(WRAP, BAND, "ps-focus grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16")}>
        <div className="ps-reveal">
          <Eyebrow dark>Token risk context</Eyebrow>
          <Display id="risk-h">Know what the issuer <em className="text-accent-bright">can still do.</em></Display>
          <p className="mt-4 max-w-md text-[16px] leading-relaxed text-exec-muted">PoolSpread reads the token&apos;s mint account directly from Solana and explains each permission in plain language. An active permission is a capability, not proof of wrongdoing.</p>
          <p className="mt-6 max-w-md text-[13px] leading-relaxed text-exec-muted">Holder concentration is shown when the connected Solana RPC provides it, and clearly marked unavailable when it does not.</p>
        </div>
        <div className="ps-reveal grid gap-px self-start overflow-hidden rounded-xl border border-exec-line bg-exec-line sm:grid-cols-2">
          {items.map(({ icon: I, t, d }, i) => (
            <div key={t} style={{ ["--i" as string]: i }} className="ps-reveal-step group bg-exec p-6 transition-colors duration-200 hover:bg-exec-2">
              <I className="h-5 w-5 text-accent-bright transition-transform duration-200 group-hover:-translate-y-0.5" aria-hidden />
              <h3 className="mt-4 font-semibold">{t}</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-exec-muted">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- trust: spec sheet */
function Trust() {
  const sources = [
    ["CoinGecko and GeckoTerminal", "Pools, last-trade prices, liquidity, volume, recent trades, token names and logos"],
    ["Jupiter Swap API", "Live buy and sell quotes, route plans and suggested priority fees"],
    ["Solana mainnet RPC", "Mint account: token program, supply, authorities, extensions, largest holders"],
  ];
  const limits = [
    "Quotes are snapshots. They expire in about 30 seconds and are not executions.",
    "The two legs are separate transactions. Slippage, MEV and failed transactions can change the outcome.",
    "Network cost is an estimate based on stated assumptions and excludes tips and refundable rent.",
    "Quotes are queued to respect Jupiter's free rate limit, so a check can take several seconds.",
    "In our December 2026 validation, none of about 45 tested pool pairings produced a positive quoted round trip.",
  ];
  return (
    <section data-spot="section" id="trust" aria-labelledby="trust-h" className="relative scroll-mt-14">
      <div className={cx(WRAP, BAND, "ps-focus")}>
        <div className="ps-reveal grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-end">
          <div>
            <Eyebrow>Trust and transparency</Eyebrow>
            <Display id="trust-h">Clear about its numbers, <em>and their limits.</em></Display>
          </div>
          <p className="max-w-lg text-[16px] leading-relaxed text-muted">If a value can&apos;t be fetched you see a dash, never a guess. PoolSpread never asks for a signature, never holds funds and contains no code that sends transactions.</p>
        </div>
        <div className="ps-reveal mt-10 grid gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="ps-reveal-step">
            <p className="font-mono text-[10.5px] uppercase tracking-[.12em] text-muted">Where every number comes from</p>
            <dl className="mt-3 border-t border-line">
              {sources.map(([k, v]) => <div key={k} className="grid gap-1 border-b border-line py-4 sm:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)] sm:gap-6"><dt className="font-medium">{k}</dt><dd className="text-[14px] leading-relaxed text-muted">{v}</dd></div>)}
            </dl>
            <p className="mt-4 text-sm text-muted">Powered by <a className="font-medium text-ink underline decoration-line-strong underline-offset-2 transition-colors hover:decoration-accent" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a></p>
          </div>
          <div style={{ ["--i" as string]: 1 }} className="ps-reveal-step">
            <p className="font-mono text-[10.5px] uppercase tracking-[.12em] text-muted">What it cannot tell you</p>
            <ol className="mt-3 border-t border-line">
              {limits.map((l, i) => <li key={l} className="grid grid-cols-[2.25rem_minmax(0,1fr)] border-b border-line py-4 text-[14px] leading-relaxed text-muted"><span className="font-mono text-[12px]">0{i + 1}</span>{l}</li>)}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- faq */
function Faq() {
  const qa = [
    ["What is a quote, exactly?", "A quote is Jupiter's answer to \"how much would I receive if I traded this amount right now through this route?\" It includes pool fees and price impact. It is not a trade, and it expires within seconds."],
    ["How does PoolSpread prove a quote used my pool?", "Jupiter returns the route it would take. PoolSpread accepts a quote only if that route is a single hop that sends 100% of the trade through the exact pool address you selected. Otherwise the quote is marked as not proven and rejected."],
    ["Do I need a wallet?", "No funds and no signature are ever needed. Jupiter needs a public address to build a quote, so you can connect a wallet or paste any public Solana address. Browsing the scanner needs nothing at all."],
    ["If a check says verified positive, can I make that profit?", "Not necessarily. The buy and the sell are two separate transactions. Prices can move between them, slippage can apply and transactions can fail. A verified positive result means the quotes looked positive at that moment, not that execution is guaranteed."],
    ["Why are most results not profitable?", "Displayed price gaps are usually explained by stale last trades, thin liquidity and pool fees. Once a real quote prices those in, the gap tends to vanish. Seeing that clearly is the point."],
    ["What does unverified mean?", "One of the conditions could not be established: no route, not enough liquidity, a route that did not prove the pool, a pool with no recent trades, or a data provider that did not respond. PoolSpread then calculates no result."],
    ["Why does the scanner sometimes show partial data or Most Traded instead?", "Every number comes from CoinGecko at the moment you look. When part of a scan does not answer in time, PoolSpread says which part is missing and keeps what did load. If the tokenized-asset list itself can't be refreshed, the landing page shows the Most Traded scan instead and says so."],
    ["Is this financial advice or an arbitrage bot?", "Neither. PoolSpread is an information tool. It does not trade, does not automate anything and does not promise returns."],
  ];
  return (
    <section data-spot="section" id="faq" aria-labelledby="faq-h" className="relative scroll-mt-14 border-t border-line bg-surface">
      <div className={cx(WRAP, BAND, "ps-focus grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16")}>
        <div className="ps-reveal lg:sticky lg:top-24 lg:self-start">
          <Eyebrow>FAQ</Eyebrow>
          <Display id="faq-h">Questions traders <em>ask first.</em></Display>
          <p className="mt-4 text-[15px] leading-relaxed text-muted">Still unsure? The fastest answer is a real check.</p>
          <Link href="/app" transitionTypes={["ps-page"]} className={cx(buttonClass("secondary", "md"), "mt-5")}>Open the scanner <ArrowRight className={cx("h-4 w-4", arrowNudge)} aria-hidden /></Link>
        </div>
        <div className="ps-reveal border-t border-line">
          {qa.map(([q, a], i) => (
            <details key={q} name="faq" className="ps-acc group border-b border-line" open={i === 0}>
              <summary className="flex items-center gap-4 py-5 text-[16px] font-medium transition-colors duration-150 hover:text-accent-ink group-open:text-accent-ink">
                <span className="w-7 shrink-0 font-mono text-[11px] text-muted">0{i + 1}</span>
                <span className="flex-1">{q}</span>
                <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line-strong text-muted transition-[transform,background-color,color,border-color] duration-200 group-hover:border-accent group-open:rotate-45 group-open:border-accent group-open:bg-accent group-open:text-white">+</span>
              </summary>
              <p className="max-w-2xl pb-6 pl-11 pr-10 text-[15px] leading-relaxed text-muted">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- final cta: full-bleed dark band */
function FinalCta() {
  return (
    <section data-spot="section" className="exec relative overflow-hidden bg-exec text-exec-ink">
      <div aria-hidden className="ps-grid-dark pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_left,black,transparent_75%)]" />
      <div className={cx(WRAP, "ps-focus ps-reveal relative flex flex-col items-start gap-8 py-16 sm:py-20 md:flex-row md:items-end md:justify-between")}>
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[.18em] text-accent-bright">Try it on a live token</p>
          <Display className="mt-4 text-[40px] leading-[1.02] sm:text-[56px]">See which price differences <em className="text-accent-bright">are real.</em></Display>
          <p className="mt-4 max-w-xl text-exec-muted">Open the scanner, pick a token and put its pools through a live quote check. No sign-up, nothing to sign.</p>
        </div>
        <Link href="/app" transitionTypes={["ps-page"]} className={cx(buttonClass("exec", "lg"), "shrink-0")}>Explore the scanner <ArrowRight className={cx("h-4 w-4", arrowNudge)} aria-hidden /></Link>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- footer */
function SiteFooter() {
  const link = "transition-colors hover:text-ink";
  return (
    <footer className="border-t border-line bg-surface">
      <div className={cx(WRAP, "grid gap-8 py-10 sm:grid-cols-[1.4fr_1fr_1fr]")}>
        <div>
          <Link href="/" className="inline-flex items-center gap-2 font-semibold"><LogoMark /> PoolSpread</Link>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted">Solana pool execution intelligence. Informational only; not investment advice. Quotes are not executions.</p>
        </div>
        <nav aria-label="Product" className="text-sm">
          <p className="font-mono text-[10.5px] uppercase tracking-[.12em] text-muted">Product</p>
          <ul className="mt-3 space-y-2 text-muted">
            <li><Link className={link} href="/app" transitionTypes={["ps-page"]}>Market scanner</Link></li>
            <li><a className={link} href="#how">How it works</a></li>
            <li><a className={link} href="#outcomes">Outcomes</a></li>
            <li><a className={link} href="#risk">Token risk</a></li>
            <li><a className={link} href="#faq">FAQ</a></li>
          </ul>
        </nav>
        <div className="text-sm">
          <p className="font-mono text-[10.5px] uppercase tracking-[.12em] text-muted">Data</p>
          <ul className="mt-3 space-y-2 text-muted">
            <li>Market data by <a className={cx("underline", link)} href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a></li>
            <li>On-chain pool data by <a className={cx("underline", link)} href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a></li>
            <li>Quotes by <a className={cx("underline", link)} href="https://jup.ag" target="_blank" rel="noreferrer">Jupiter</a></li>
            <li>Token data from Solana mainnet RPC</li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
