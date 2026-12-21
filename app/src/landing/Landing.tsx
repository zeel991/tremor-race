import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight, ArrowUpRight, Lightning, Vault, Scales, Waveform, Plus, Minus, Timer, Coins, FlagCheckered,
} from "@phosphor-icons/react";
import { LINEUP, PROGRAM_ID, fmtSol, feedToNumber } from "../../../client/derby";
import { useDerby } from "../useDerby";
import {
  A, Wordmark, Glyph, CountUp, formWindow, fmtPrice, fmtClock, pctLabel, phaseOf, useNow, type Phase,
  raceUrl,
} from "../ui";
import { HeroCanvas } from "./HeroCanvas";
import "./landing.css";

const EASE = [0.16, 1, 0.3, 1] as const;
const programUrl = `https://explorer.solana.com/address/${PROGRAM_ID.toBase58()}?cluster=devnet`;

function phaseLine(phase: Phase, now: number, d: ReturnType<typeof useDerby>) {
  const r = d.race;
  if (!r) return { label: "Connecting to the track", clock: "" };
  switch (phase) {
    case "betting": return { label: "Betting open", clock: `closes in ${fmtClock(r.betCloseTs - now)}` };
    case "gates": return { label: "Loading the gates", clock: "moving to the rollup" };
    case "running": return { label: "Racing", clock: `${fmtClock(r.endTs - now)} left` };
    case "finished": {
      const w = LINEUP.filter((_, i) => r.winnerMask & (1 << i)).map((h) => h.symbol).join(" & ");
      return { label: `${w} won`, clock: "next race soon" };
    }
    case "cancelled": return { label: "Cancelled, refunds open", clock: "next race soon" };
    default: return { label: "Connecting to the track", clock: "" };
  }
}

export function Landing() {
  const d = useDerby(null);
  const now = useNow(500);
  const phase = phaseOf(d.race, now);
  const reduce = useReducedMotion();
  const five = useMemo(() => formWindow(d.prices, 300, Math.floor(now)), [d.prices, Math.floor(now / 5)]); // eslint-disable-line react-hooks/exhaustive-deps
  const status = phaseLine(phase, now, d);
  const r = d.race;
  const betSecs = r ? r.betCloseTs - r.createdTs : 60;
  const raceSecs = r?.raceSecs ?? 60;
  const feePct = r ? r.feeBps / 100 : 2;
  const racesRun = d.latestId !== null ? d.latestId + 1 : 0;
  const rise = (delay = 0) => (reduce ? {} : {
    initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.8, delay, ease: EASE },
  });
  const reveal = (delay = 0) => (reduce ? {} : {
    initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, amount: 0.25 },
    transition: { duration: 0.7, delay, ease: EASE },
  });

  return (
    <div className="landing">
      <nav className="nav">
        <div className="wrap nav-in">
          <Wordmark />
          <div className="nav-links">
            <a href="#how">How it works</a>
            <a href="#why">Why onchain</a>
            <a href="#rules">Rules</a>
          </div>
          <A to={raceUrl("/")} className="btn primary sm">Play now <ArrowRight size={15} weight="bold" /></A>
        </div>
      </nav>

      {/* hero: full-bleed live seismograph, message on the left */}
      <header className="hero">
        <HeroCanvas prices={d.prices} />
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-scrim" aria-hidden="true" />
        <div className="wrap hero-in">
          <motion.p className="eyebrow live" {...rise(0)}>Live on Solana devnet</motion.p>
          <SplitHeadline text="The market is the racetrack." reduce={!!reduce} />
          <motion.p className="lede" {...rise(0.55)}>
            Six tokens race for sixty seconds on live prices. Back one with SOL. The biggest move takes the pot.
          </motion.p>
          <motion.div className="hero-ctas" {...rise(0.65)}>
            <A to={raceUrl("/")} className="btn primary lg">Play now <ArrowRight size={17} weight="bold" /></A>
            <a href="#how" className="btn ghost lg">How it works</a>
          </motion.div>
          <motion.div className="race-strip" {...rise(0.8)}>
            <span className="num strong">{r ? `Race #${r.id}` : "Race"}</span>
            <span className={`board-phase ph-${phase}`}>{status.label}</span>
            {status.clock && <span className="num muted">{status.clock}</span>}
            {r && <span className="num muted">Pot {fmtSol(r.totalPool)} SOL</span>}
          </motion.div>
        </div>
      </header>

      {/* real numbers from the deployed program */}
      <section className="stats wrap" aria-label="Tremor in numbers">
        <motion.div {...reveal(0)}><b><CountUp value={racesRun} /></b><span>races run on devnet</span></motion.div>
        <motion.div {...reveal(0.05)}><b><CountUp value={betSecs} suffix="s" /></b><span>to place your bet</span></motion.div>
        <motion.div {...reveal(0.1)}><b><CountUp value={raceSecs} suffix="s" /></b><span>from gun to finish</span></motion.div>
        <motion.div {...reveal(0.15)}><b><CountUp value={feePct} suffix="%" /></b><span>house fee, nothing else</span></motion.div>
      </section>

      {/* how: one race cycle on a time axis */}
      <section id="how" className="how wrap">
        <motion.h2 {...reveal()}>Two minutes, start to payout.</motion.h2>
        <div className="cycle">
          <div className="cycle-rail" aria-hidden="true">
            <div className="seg bet" style={{ flex: betSecs }} />
            <div className="seg run" style={{ flex: raceSecs }} />
            <div className="seg pay" style={{ flex: 40 }} />
            {!reduce && <span className="cycle-pen" />}
          </div>
          <div className="cycle-steps">
            <motion.div style={{ flex: betSecs }} {...reveal(0)}>
              <span className="t num">0:00</span>
              <h3><Coins size={20} /> Back a token</h3>
              <p>Pick one of six runners and stake SOL on Solana. Odds move as the pot fills.</p>
            </motion.div>
            <motion.div style={{ flex: raceSecs }} {...reveal(0.08)}>
              <span className="t num">{fmtClock(betSecs)}</span>
              <h3><Waveform size={20} /> Watch it run</h3>
              <p>The race moves to a MagicBlock rollup and checkpoints every price, every second, on chain.</p>
            </motion.div>
            <motion.div style={{ flex: 40 }} {...reveal(0.16)}>
              <span className="t num">{fmtClock(betSecs + raceSecs)}</span>
              <h3><FlagCheckered size={20} /> Collect</h3>
              <p>The result lands back on Solana. Winners claim in one click.</p>
            </motion.div>
          </div>
        </div>
      </section>

      {/* why: bento with four real reasons */}
      <section id="why" className="why wrap">
        <motion.h2 {...reveal()}>Built so nobody can fix the race.</motion.h2>
        <div className="bento">
          <motion.article className="cell prices" {...reveal(0)}>
            <h3>Prices nobody can fake</h3>
            <p>Every runner's speed comes from MagicBlock's real-time price oracle, read inside the race program itself.</p>
            <ul className="tick-list">
              {LINEUP.map((h, i) => {
                const f = d.feeds[i];
                return (
                  <li key={h.symbol}>
                    <Glyph i={i} size={22} />
                    <span className="sym">{h.symbol}</span>
                    <span className="num">{f ? `$${fmtPrice(feedToNumber(f, h.decimals))}` : <span className="skel inline" />}</span>
                  </li>
                );
              })}
            </ul>
          </motion.article>
          <motion.article className="cell ticks" {...reveal(0.06)}>
            <Lightning size={22} weight="fill" className="cell-icon" />
            <h3>A free tick every second</h3>
            <p>The race runs on an Ephemeral Rollup, so a checkpoint per second costs players nothing.</p>
            <div className="tickbar" aria-hidden="true">
              {Array.from({ length: 60 }, (_, k) => (
                <i key={k} className={d.lastRace && k < d.lastRace.tickCount ? "on" : ""} />
              ))}
            </div>
            {d.lastRace && <span className="num muted small">Race #{d.lastRace.id}: {d.lastRace.tickCount} ticks recorded</span>}
          </motion.article>
          <motion.article className="cell vault" {...reveal(0.12)}>
            <Vault size={22} className="cell-icon" />
            <h3>Your stake stays on Solana</h3>
            <p>Bets sit in a vault that never leaves Solana. Only the race moves, and it commits back once.</p>
          </motion.article>
          <motion.article className="cell fair" {...reveal(0.18)}>
            <Scales size={22} className="cell-icon" />
            <h3>Fair when it's close</h3>
            <p>Ties split the pot. If nobody backed the winner, every ticket refunds in full.</p>
          </motion.article>
        </div>
      </section>

      {/* the field: one marquee on the page */}
      <section className="field" aria-label="The field">
        <div className="marquee">
          <div className="marquee-track">
            {[0, 1].map((rep) => (
              <div className="marquee-set" key={rep} aria-hidden={rep === 1}>
                {LINEUP.map((h, i) => {
                  const f = d.feeds[i];
                  return (
                    <div className="runner" key={h.symbol}>
                      <Glyph i={i} size={34} />
                      <b>{h.symbol}</b>
                      <span className="num">{f ? `$${fmtPrice(feedToNumber(f, h.decimals))}` : "..."}</span>
                      <span className={`num ${(five.change[i] ?? 0) >= 0 ? "up" : "down"}`}>{pctLabel(five.change[i])}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="rules" className="rules wrap">
        <motion.h2 {...reveal()}>The rules, plainly.</motion.h2>
        <div className="faq">
          {FAQ(feePct).map(([q, a], k) => <Faq key={k} q={q} a={a} />)}
        </div>
      </section>

      <section className="final wrap">
        <p className="final-k">{phase === "betting" ? "Betting closes in" : phase === "running" ? "Race finishes in" : "Next race opens shortly"}</p>
        <div className="final-clock num">
          {phase === "betting" && r ? fmtClock(r.betCloseTs - now) : phase === "running" && r ? fmtClock(r.endTs - now) : <Timer size={72} weight="thin" />}
        </div>
        <A to={raceUrl("/")} className="btn primary">Play now <ArrowRight size={16} weight="bold" /></A>
      </section>

      <footer className="foot wrap">
        <Wordmark />
        <p className="muted">Runs on Solana devnet with test SOL. Prices from MagicBlock's real-time oracle.</p>
        <a href={programUrl} target="_blank" rel="noreferrer" className="muted">
          Program <span className="num">{PROGRAM_ID.toBase58().slice(0, 4)}...{PROGRAM_ID.toBase58().slice(-4)}</span> <ArrowUpRight size={13} />
        </a>
      </footer>
    </div>
  );
}

const FAQ = (fee: number): [string, string][] => [
  ["Who wins?", "The token whose price rises the most from the starting gun to the finish, measured in parts per million. On a falling day, the one that falls least wins."],
  ["How are payouts worked out?", `All stakes go into one pot. Backers of the winner share it in proportion to their stake, after a ${fee}% fee. The odds on each runner update as bets come in.`],
  ["What if nobody backed the winner?", "Everyone gets a full refund and no fee is taken. The same happens if fewer than two runners have bets."],
  ["What happens in a tie?", "Every tied runner counts as a winner, and their backers split the pot."],
  ["What if a race gets stuck?", "Anyone can cancel a race that hasn't finished three minutes after its scheduled end. Every ticket then refunds in full."],
  ["Is this real money?", "Not yet. Tremor runs on Solana devnet with test SOL. You can try it in one click with a demo wallet."],
];

function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`qa ${open ? "open" : ""}`}>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{q}</span>{open ? <Minus size={18} /> : <Plus size={18} />}
      </button>
      <div className="qa-body"><p>{a}</p></div>
    </div>
  );
}

/** Headline that sets letter by letter, like a pen settling. Words never break mid-word. */
function SplitHeadline({ text, reduce }: { text: string; reduce: boolean }) {
  if (reduce) return <h1>{text}</h1>;
  let k = 0;
  return (
    <h1 aria-label={text}>
      {text.split(" ").map((word, w) => (
        <span className="word" key={w} aria-hidden="true">
          {[...word].map((ch) => {
            const delay = 0.08 + k++ * 0.022;
            return (
              <motion.span key={k} className="ch"
                initial={{ opacity: 0, y: "0.55em", filter: "blur(8px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.7, delay, ease: EASE }}>
                {ch}
              </motion.span>
            );
          })}
          {" "}
        </span>
      ))}
    </h1>
  );
}
