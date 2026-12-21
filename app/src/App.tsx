import { raceUrl } from "./ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import {
  SpeakerHigh, SpeakerSlash, Wallet, Lightning, ArrowUpRight, Copy, Drop, CaretDown, SignOut, Trophy, Megaphone, EnvelopeSimple,
} from "@phosphor-icons/react";
import { LINEUP, TRACK, TRACKS, PROGRAM_ID, LAMPORTS, ER_RPC, BASE_RPC, fmtSol, oddsFor, feedToNumber, ticketOutcome, trackPda, readOnlyProgram, toNum } from "../../client/derby";
import { Connection } from "@solana/web3.js";
import { usePlayer } from "./Root";
import { usePrivyPlayer } from "./privy";
import { useDerby, fetchRace, type RaceView, type HistoryPoint, type TicketView } from "./useDerby";
import { sfx, setSound, soundOn } from "./sound";
import {
  A, Wordmark, Glyph, Odometer, Seismo, Spark, formWindow, fmtPrice, fmtClock, pctLabel, phaseOf, seriesPath, useNow, type Phase,
} from "./ui";
import { RaceCanvas, PHOTO_HOLD } from "./RaceCanvas";
import "./app.css";

const pct = (ppm: number, dp = 4) => `${ppm >= 0 ? "+" : ""}${(ppm / 1e4).toFixed(dp)}%`;
const baseTx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const acct = (a: string, er = false) =>
  er ? `https://explorer.solana.com/address/${a}?cluster=custom&customUrl=${encodeURIComponent(ER_RPC)}`
     : `https://explorer.solana.com/address/${a}?cluster=devnet`;
const SPRING = { type: "spring", stiffness: 260, damping: 26 } as const;
type Notify = (text: string, link?: string, bad?: boolean) => void;

export function App() {
  const { player, useBurner } = usePlayer();
  const d = useDerby(player);
  const now = useNow(200);
  const phase = phaseOf(d.race, now);
  const [pick, setPick] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; link?: string; bad?: boolean; id: number } | null>(null);
  const notify: Notify = (text, link, bad = false) => {
    const id = Date.now();
    setToast({ text, link, bad, id });
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 6000);
  };

  // sound cues on phase changes; clear the pick when a new race opens
  const prevPhase = useRef<Phase>("loading");
  useEffect(() => {
    if (prevPhase.current !== phase) {
      if (phase === "running") { sfx.gate(); sfx.bell(); }
      if (phase === "finished") { sfx.roar(); sfx.win(); }
      prevPhase.current = phase;
    }
  }, [phase]);
  useEffect(() => { setPick(null); }, [d.race?.id]);

  // after the gun the race is frozen at its last recorded positions until Solana settles it
  const racePpm = useMemo(() => {
    if (!d.race) return d.livePpm;
    if (phase === "running" && now >= d.race.endTs && d.history.length) {
      const atEnd = [...d.history].reverse().find((p) => p.t <= d.race!.endTs);
      return atEnd?.ppm ?? d.livePpm;
    }
    return d.livePpm;
  }, [d.race, d.livePpm, d.history, phase, now]);

  const racing = phase === "running" || phase === "finished" || phase === "cancelled";
  // the track is on screen from the moment the field loads into the stalls
  const onTrack = racing || phase === "gates";
  // A market-hours track whose feeds have gone quiet, with no race in play
  const stalest = d.feeds.reduce((m, f) => Math.max(m, f ? now - f.publishTime : Infinity), 0);
  const marketClosed = !!TRACK.marketHours && d.feeds.some(Boolean) && stalest > 120 && phase !== "running" && phase !== "betting" && phase !== "gates";
  const lowFunds = (player?.kind === "burner" || player?.kind === "privy") && d.balance !== null && d.balance < 0.02 * LAMPORTS;

  return (
    <div className="app">
      <TopBar d={d} phase={phase} now={now} />

      {d.error && <div className="app-banner bad">{d.error}</div>}
      {lowFunds && player && (
        <div className="app-banner">
          <Drop size={18} weight="fill" />
          <span>{player.kind === "privy" ? "Your wallet" : "Your demo wallet"} needs devnet SOL to bet.</span>
          <code className="num">{player.publicKey.toBase58().slice(0, 6)}...{player.publicKey.toBase58().slice(-6)}</code>
          <button className="btn sm ghost" onClick={() => { navigator.clipboard.writeText(player.publicKey.toBase58()); notify("Address copied"); }}><Copy size={14} /> Copy address</button>
          <button className="btn sm" onClick={async () => {
            try { const sig = await d.base.requestAirdrop(player.publicKey, LAMPORTS); notify("Airdrop requested", baseTx(sig)); }
            catch (e) { notify(`Airdrop failed: ${String(e).slice(0, 80)}. Send devnet SOL to the address instead.`, undefined, true); }
          }}>Request airdrop</button>
        </div>
      )}

      <TrackTabs now={now} />
      {marketClosed && (
        <div className="app-banner">
          <span><b>{TRACK.name} is closed.</b> Stocks and metals only publish prices while their markets trade, so races here run on weekdays. The other tracks race around the clock.</span>
        </div>
      )}

      <main className="grid">
        <section className="stage">
          <StageHead race={d.race} phase={phase} now={now} />
          <AnimatePresence mode="wait">
            {onTrack && d.race ? (
              <motion.div key={`race-${d.race.id}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
                <RaceStage race={d.race} ppm={phase === "finished" ? d.race.changePpm : racePpm} history={d.history} phase={phase} now={now} />
              </motion.div>
            ) : (
              <motion.div key="paddock" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
                <Paddock d={d} phase={phase} pick={pick} setPick={setPick} focus={focus} setFocus={setFocus} />
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        <aside className="rail">
          {racing && d.race ? (
            <Standings race={d.race} ppm={phase === "finished" ? d.race.changePpm : racePpm} finished={phase === "finished"} tickets={d.tickets} />
          ) : (
            <BetSlip d={d} phase={phase} pick={pick} setPick={setPick} notify={notify} onDemo={useBurner} hasPlayer={!!player} />
          )}
          <Tickets tickets={d.tickets} claim={d.claim} notify={notify} hasPlayer={!!player} />
          {d.lastRace && <LastRace race={d.lastRace} />}
        </aside>
      </main>

      <footer className="app-foot">
        <span>Solana devnet with test SOL</span>
        <a href={acct(PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer">Program <span className="num">{PROGRAM_ID.toBase58().slice(0, 4)}...{PROGRAM_ID.toBase58().slice(-4)}</span> <ArrowUpRight size={12} /></a>
        {d.race && (
          <a href={acct(d.race.address.toBase58(), d.race.onEr)} target="_blank" rel="noreferrer">
            Race account on {d.race.onEr ? "MagicBlock rollup" : "Solana"} <ArrowUpRight size={12} />
          </a>
        )}
        <a href="https://sketchfab.com/3d-models/horse-6d0f9c1ce82f41048a282b6c47a50684" target="_blank" rel="noreferrer">
          Horse model by MAXDESIGN-3D, CC BY 4.0 <ArrowUpRight size={12} />
        </a>
      </footer>

      <AnimatePresence>
        {toast && (
          <motion.div key={toast.id} className={`toast ${toast.bad ? "bad" : ""}`} role="status"
            initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12 }} transition={SPRING}>
            <span>{toast.text}</span>
            {toast.link && <a href={toast.link} target="_blank" rel="noreferrer">View tx <ArrowUpRight size={12} /></a>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------- track switcher ----------

const tracksConn = new Connection(BASE_RPC, "confirmed");
const tracksCoder = readOnlyProgram(tracksConn).coder;
type TrackLive = { race: RaceView | null };

/** Every track's current race, polled together so the tabs show what's live where. */
function useAllTracks() {
  const [live, setLive] = useState<Record<number, TrackLive>>({});
  useEffect(() => {
    let on = true;
    const load = async () => {
      try {
        const infos = await tracksConn.getMultipleAccountsInfo(TRACKS.map((t) => trackPda(t.id)));
        const out: Record<number, TrackLive> = {};
        await Promise.all(TRACKS.map(async (t, k) => {
          const info = infos[k];
          if (!info) return;
          const tr = tracksCoder.accounts.decode("track", info.data);
          out[t.id] = { race: toNum(tr.raceCount) > 0 ? await fetchRace(toNum(tr.lastRaceId)).catch(() => null) : null };
        }));
        if (on) setLive(out);
      } catch (e) { console.warn(e); }
    };
    load();
    const t = setInterval(load, 5000);
    return () => { on = false; clearInterval(t); };
  }, []);
  return live;
}

function TrackTabs({ now }: { now: number }) {
  const live = useAllTracks();
  return (
    <nav className="tracks" aria-label="Tracks">
      {TRACKS.map((t) => {
        const r = live[t.id]?.race ?? null;
        const ph = phaseOf(r, now);
        const status = !r ? (t.marketHours ? "Market hours" : "Starting") : ph === "betting" ? `Betting ${fmtClock(r.betCloseTs - now)}`
          : ph === "running" ? (now < r.endTs ? `Racing ${fmtClock(r.endTs - now)}` : "Photo finish") : ph === "gates" ? "Loading gates"
          : t.marketHours ? "Closed" : "Next race soon";
        const on = t.id === TRACK.id;
        return (
          <A key={t.key} to={raceUrl(`/${t.key}`)} className={`track ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>
            {on && <motion.span layoutId="track-on" className="track-bg" transition={SPRING} />}
            <span className="track-glyphs">{t.runners.slice(0, 4).map((h, i) => <Glyph key={h.symbol} i={i} h={h} size={20} />)}</span>
            <span className="track-txt">
              <b>{t.name}</b>
              <small className={`num ${ph === "betting" ? "acc" : ph === "running" ? "hot" : ""}`}>{status}</small>
            </span>
          </A>
        );
      })}
    </nav>
  );
}

// ---------- top bar ----------

function TopBar({ d, phase, now }: { d: ReturnType<typeof useDerby>; phase: Phase; now: number }) {
  const { player } = usePlayer();
  const [sound, setSoundState] = useState(soundOn());
  const r = d.race;
  const progress = !r ? 0 : phase === "betting" ? (now - r.createdTs) / Math.max(1, r.betCloseTs - r.createdTs)
    : phase === "running" ? (now - r.startTs) / r.raceSecs : phase === "gates" ? 1 : 1;
  return (
    <header className="topbar">
      <Wordmark />
      <div className="pill-race">
        <span className="num">{r ? `#${r.id}` : "..."}</span>
        <span className={`phase-tag ph-${phase}`}>{PHASE_NAME[phase]}</span>
        <span className="num clock">{r && phase === "betting" ? fmtClock(r.betCloseTs - now) : r && phase === "running" ? fmtClock(r.endTs - now) : ""}</span>
        <span className="pill-bar" style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress))})` }} />
      </div>
      <div className="topbar-r">
        {player && <A to={raceUrl("/portfolio")} className="btn sm ghost rec-link">Your record</A>}
        <button className="btn icon ghost" aria-label={sound ? "Mute sound" : "Turn sound on"} onClick={() => { setSound(!sound); setSoundState(!sound); }}>
          {sound ? <SpeakerHigh size={18} /> : <SpeakerSlash size={18} />}
        </button>
        {player && (
          <span className="balance num">
            {d.balance === null ? "..." : <Odometer text={fmtSol(d.balance)} />} SOL
            {player.kind === "burner" && <span className="demo">demo</span>}
            {player.kind === "privy" && <span className="demo">devnet</span>}
          </span>
        )}
        <WalletButton />
      </div>
    </header>
  );
}

const PHASE_NAME: Record<Phase, string> = {
  loading: "Connecting", betting: "Betting open", gates: "Loading gates", running: "Racing", finished: "Finished", cancelled: "Cancelled",
};

export function WalletButton() {
  const { wallets, select, connected, connecting, publicKey, disconnect } = useWallet();
  const { player, useBurner, dropBurner } = usePlayer();
  const privy = usePrivyPlayer();
  const [open, setOpen] = useState(false);
  const installed = wallets.filter((w) => w.readyState === WalletReadyState.Installed);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, []);
  const addr = player?.publicKey.toBase58();
  return (
    <div className="wallet" ref={ref}>
      <button className={`btn sm ${player ? "" : "primary"}`} onClick={() => setOpen(!open)} disabled={connecting}>
        <Wallet size={16} weight={player ? "regular" : "bold"} />
        {connecting ? "Connecting..." : addr ? <span className="num">{addr.slice(0, 4)}...{addr.slice(-4)}</span> : "Connect"}
        <CaretDown size={12} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="menu" initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
            {player ? (
              <>
                <button onClick={() => { navigator.clipboard.writeText(addr!); setOpen(false); }}><Copy size={16} /> Copy address</button>
                {player.kind === "privy" && privy.email && <p className="who">Signed in as {privy.email}</p>}
                <button onClick={() => {
                  if (player.kind === "privy") privy.logout(); else if (connected) disconnect(); else dropBurner();
                  setOpen(false);
                }}><SignOut size={16} /> {player.kind === "privy" ? "Sign out" : "Disconnect"}</button>
                {connected && publicKey && null}
              </>
            ) : (
              <>
                {privy.enabled && (
                  <button onClick={() => { privy.login(); setOpen(false); }} disabled={!privy.ready}>
                    <EnvelopeSimple size={16} weight="bold" className="acc" />
                    <span><b>Email, Google or X</b><small>We make you a Solana wallet, no extension needed</small></span>
                  </button>
                )}
                <button onClick={() => { useBurner(); setOpen(false); }}>
                  <Lightning size={16} weight="fill" className="acc" />
                  <span><b>Demo wallet</b><small>Instant, lives in this browser</small></span>
                </button>
                {installed.map((w) => (
                  <button key={w.adapter.name} onClick={() => { select(w.adapter.name); setOpen(false); }}>
                    <img src={w.adapter.icon} alt="" width={16} height={16} /> {w.adapter.name}
                  </button>
                ))}
                {installed.length === 0 && <p>No Solana wallet extension found. Phantom or Backpack set to devnet will show here.</p>}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------- stage ----------

function StageHead({ race, phase, now }: { race: RaceView | null; phase: Phase; now: number }) {
  let title = "Connecting to the track", sub = "Reading the latest race from Solana";
  if (!race && TRACK.marketHours) { title = "Waiting for the opening bell"; sub = "These are the last traded prices. Races start once the markets reopen."; }
  if (race) {
    const winners = LINEUP.filter((_, i) => race.winnerMask & (1 << i)).map((h) => h.symbol).join(" & ");
    if (phase === "betting") { title = "Pick your runner"; sub = `Betting closes in ${fmtClock(race.betCloseTs - now)}. Pot ${fmtSol(race.totalPool)} SOL across ${race.tickets} tickets.`; }
    if (phase === "gates") { title = "Loading the gates"; sub = "Betting is closed. The race is moving onto the MagicBlock rollup."; }
    if (phase === "running") {
      title = now >= race.endTs ? "Photo finish" : "And they're off";
      sub = now >= race.endTs ? "Settling the result back on Solana..." : `${fmtClock(race.endTs - now)} to the line. ${race.tickCount} onchain ticks so far.`;
    }
    if (phase === "finished" && now - race.endTs < PHOTO_HOLD) { title = "Photo finish"; sub = "Reading the print..."; }
    else if (phase === "finished") { title = `${winners} wins`; sub = `Settled on Solana after ${race.tickCount} onchain ticks. Pot ${fmtSol(race.totalPool)} SOL.`; }
    if (phase === "cancelled") { title = "Race cancelled"; sub = "Every ticket refunds in full."; }
  }
  return (
    <div className="stage-head">
      <div>
        <p className="num stage-k">{race ? `Race #${race.id}` : "Race"}</p>
        <h1>{title}</h1>
        <p className="muted">{sub}</p>
      </div>
      {race && phase === "running" && now < race.endTs && (
        <div className="big-clock num"><Odometer text={fmtClock(race.endTs - now)} /></div>
      )}
      {race && phase === "betting" && <div className="big-clock num"><Odometer text={fmtClock(race.betCloseTs - now)} /></div>}
    </div>
  );
}

const WINDOWS: [number, string][] = [[60, "1m"], [300, "5m"], [900, "15m"], [1800, "30m"]];

function Paddock({ d, phase, pick, setPick, focus, setFocus }: {
  d: ReturnType<typeof useDerby>; phase: Phase; pick: number | null; setPick: (i: number | null) => void;
  focus: number | null; setFocus: (i: number | null) => void;
}) {
  const [windowS, setWindowS] = useState(300);
  const sec = Math.floor(Date.now() / 1000);
  const form = useMemo(() => formWindow(d.prices, windowS, sec), [d.prices, windowS, sec]);
  const race = d.race;
  const longshot = useMemo(() => {
    if (!race) return -1;
    let best = -1, idx = -1;
    race.pools.forEach((_, i) => { const o = oddsFor(race.pools, i, race.feeBps); if (o && o > best) { best = o; idx = i; } });
    return idx;
  }, [race]);
  const hasForm = form.series.some((s) => s.length > 1);
  const shown = focus ?? pick;

  return (
    <div className={`paddock ${phase === "gates" ? "locked" : ""}`}>
      <div className="form-card">
        <div className="form-head">
          <h2>Form guide</h2>
          <div className="chips">
            {WINDOWS.map(([w, l]) => <button key={w} className={`chip ${windowS === w ? "on" : ""}`} onClick={() => setWindowS(w)}>{l}</button>)}
          </div>
        </div>
        {hasForm ? <Seismo form={form} height={220} focus={shown} /> : (
          <div className="form-empty"><div className="skel" /><p className="muted">Loading recent prices from the oracle.</p></div>
        )}
        {hasForm && form.span < windowS - 5 && (
          <p className="dim small">{Math.floor(form.span / 60)}m {form.span % 60}s of oracle history so far. Past moves don't predict the next minute.</p>
        )}
      </div>

      <div className="runners" role="listbox" aria-label="Runners">
        <div className="runner-row head" aria-hidden="true">
          <span>Runner</span><span>Price</span><span className="hide-sm">Form</span><span className="hide-sm">Move</span><span>Pool</span><span>Odds</span>
        </div>
        {LINEUP.map((h, i) => {
          const f = d.feeds[i];
          const pool = race?.pools[i] ?? 0n;
          const odds = race ? oddsFor(race.pools, i, race.feeBps) : null;
          const share = race && race.totalPool > 0n ? Number((pool * 1000n) / race.totalPool) / 10 : 0;
          const ch = form.change[i];
          return (
            <motion.button key={h.symbol} role="option" aria-selected={pick === i}
              className={`runner-row ${pick === i ? "picked" : ""}`} style={{ ["--c" as string]: h.color }}
              onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(null)}
              onClick={() => setPick(pick === i ? null : i)} disabled={phase !== "betting"}
              whileTap={{ scale: 0.99 }}>
              <span className="r-name"><Glyph i={i} size={30} /><b>{h.symbol}</b>{i === longshot && odds ? <em className="tag">longshot</em> : null}</span>
              <span className="r-price">{f ? <>$<Odometer text={fmtPrice(feedToNumber(f, h.decimals))} /></> : <span className="skel line" />}</span>
              <span className="r-spark hide-sm"><Spark form={form} i={i} /></span>
              <span className={`r-move num hide-sm ${(ch ?? 0) >= 0 ? "up" : "down"}`}>{pctLabel(ch)}</span>
              <span className="r-pool num">{fmtSol(pool)}<small>{share.toFixed(0)}%</small></span>
              <span className="r-odds num">{odds ? `${odds.toFixed(2)}x` : <small className="dim">open</small>}</span>
            </motion.button>
          );
        })}
      </div>

      {phase === "gates" && (
        <div className="gates">
          <div className="gates-in">
            <Lightning size={26} weight="fill" />
            <h3>Moving the race to MagicBlock</h3>
            <p className="muted">The race account is delegated to an Ephemeral Rollup. The gun fires in a few seconds.</p>
            <div className="gates-bar"><i /></div>
          </div>
        </div>
      )}
    </div>
  );
}

function RaceStage({ race, ppm, history, phase, now }: { race: RaceView; ppm: number[]; history: HistoryPoint[]; phase: Phase; now: number }) {
  const lines = useCommentary(ppm, phase, race, now);
  const reduce = useReducedMotion();
  // the stand finds its voice as the field reaches the final furlong
  const tenOut = phase === "running" && race.endTs - now <= 10 && race.endTs - now > 0;
  useEffect(() => { if (tenOut) sfx.roar(); }, [tenOut, race.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (phase === "running" && now < race.endTs) sfx.hoof(); }, [Math.floor(now * 3), phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const winners = LINEUP.map((_, i) => i).filter((i) => race.winnerMask & (1 << i));
  // the winner card holds the moment, then steps aside so the whole field is visible
  const [showCard, setShowCard] = useState(true);
  useEffect(() => {
    if (phase !== "finished") { setShowCard(true); return; }
    const t = setTimeout(() => setShowCard(false), 5000 + Math.max(0, race.endTs + PHOTO_HOLD - Date.now() / 1000) * 1000);
    return () => clearTimeout(t);
  }, [phase, race.id]);
  const sorted = [...race.changePpm].sort((a, b) => b - a);
  const margin = winners.length > 1 ? "Dead heat" : `by ${((sorted[0] - sorted[1]) / 100).toFixed(2)} basis points`;
  return (
    <div className="race">
      <div className="track-frame">
        <RaceCanvas frame={{ race, ppm, history, phase }} />
        <AnimatePresence>
          {phase === "finished" && showCard && now - race.endTs >= PHOTO_HOLD && (
            <motion.div className="winner-card" key="win"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.7, y: 30 }} animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: "spring", stiffness: 220, damping: 18, delay: 0.35 }}>
              <Trophy size={22} weight="fill" />
              <div className="wc-glyphs">{winners.map((i) => <Glyph key={i} i={i} size={44} />)}</div>
              <div>
                <b>{winners.map((i) => LINEUP[i].symbol).join(" & ")} wins</b>
                <span className="num">{margin}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="ticker">
        <Megaphone size={16} />
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={lines[0] ?? "none"} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3 }}>
            {lines[0] ?? (phase === "gates" ? "They're loading into the stalls" : "Waiting for the gun")}
          </motion.span>
        </AnimatePresence>
      </div>
      {phase === "finished" && history.length > 4 && <Replay history={history} />}
    </div>
  );
}

function useCommentary(ppm: number[], phase: Phase, race: RaceView | null, now: number) {
  const [lines, setLines] = useState<string[]>([]);
  const leader = useRef<number | null>(null);
  const said10 = useRef(false);
  useEffect(() => {
    if (!race) return;
    if (phase === "finished") {
      const winners = LINEUP.filter((_, i) => race.winnerMask & (1 << i)).map((h) => h.symbol);
      setLines((l) => (l[0]?.includes("takes it") ? l : [`${winners.join(" & ")} takes it at the line`, ...l].slice(0, 6)));
      return;
    }
    if (phase !== "running" || now >= race.endTs) return;
    const best = ppm.indexOf(Math.max(...ppm));
    if (leader.current === null) {
      leader.current = best;
      setLines([`And they're off. ${LINEUP[best].symbol} breaks first.`]);
    } else if (best !== leader.current && ppm[best] > ppm[leader.current]) {
      const prev = LINEUP[leader.current].symbol;
      leader.current = best;
      sfx.leadChange();
      const verbs = ["surges past", "storms by", "overtakes", "edges ahead of", "flies past"];
      setLines((l) => [`${LINEUP[best].symbol} ${verbs[Math.floor(Math.random() * verbs.length)]} ${prev}`, ...l].slice(0, 6));
    }
    if (!said10.current && race.endTs - now <= 10) {
      said10.current = true;
      setLines((l) => [`Ten seconds left. ${LINEUP[best].symbol} in front.`, ...l].slice(0, 6));
    }
  }, [ppm, phase, race, now]);
  useEffect(() => { leader.current = null; said10.current = false; setLines([]); }, [race?.id]);
  return lines;
}

function Replay({ history }: { history: HistoryPoint[] }) {
  const W = 1000, H = 160;
  const t0 = history[0].t, t1 = history[history.length - 1].t;
  const all = history.flatMap((h) => h.ppm);
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all, lo + 1);
  const y = (v: number) => H - 6 - ((v - lo) / (hi - lo)) * (H - 12);
  return (
    <div className="replay">
      <h3>Replay</h3>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Each runner's move over the race">
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgb(255 255 255 / .12)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
        {LINEUP.map((h, i) => (
          <path key={h.symbol} d={seriesPath(history.map((p) => ({ t: p.t, v: p.ppm[i] })), t0, t1, y, W)} fill="none" stroke={h.color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  );
}

// ---------- rail ----------

function BetSlip({ d, phase, pick, setPick, notify, onDemo, hasPlayer }: {
  d: ReturnType<typeof useDerby>; phase: Phase; pick: number | null; setPick: (i: number | null) => void;
  notify: Notify; onDemo: () => void; hasPlayer: boolean;
}) {
  const [stake, setStake] = useState(0.05);
  const [busy, setBusy] = useState(false);
  const race = d.race;
  const lamports = BigInt(Math.round(stake * LAMPORTS));
  const quote = useMemo(() => {
    if (!race || pick === null || lamports <= 0n) return null;
    const total = race.totalPool + lamports, pool = race.pools[pick] + lamports;
    const net = total - (total * BigInt(race.feeBps)) / 10000n;
    return (lamports * net) / pool;
  }, [race, pick, lamports]);
  const reduce = useReducedMotion();
  const open = phase === "betting";

  return (
    <div className="card slip">
      <h2>Bet slip</h2>
      <AnimatePresence mode="wait" initial={false}>
        {pick === null ? (
          <motion.div key="empty" className="slip-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="slip-glyphs">{LINEUP.map((_, i) => <Glyph key={i} i={i} size={26} />)}</div>
            <p className="muted">{open ? "Pick a runner from the board to see your odds and payout." : "Betting is closed for this race. The next one opens right after it settles."}</p>
          </motion.div>
        ) : (
          <motion.div key={pick} className="slip-body"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={SPRING}>
            <div className="slip-pick" style={{ ["--c" as string]: LINEUP[pick].color }}>
              <Glyph i={pick} size={40} />
              <div>
                <b>{LINEUP[pick].symbol}</b>
                <span className="muted num">{d.feeds[pick] ? `$${fmtPrice(feedToNumber(d.feeds[pick]!, LINEUP[pick].decimals))}` : "..."}</span>
              </div>
              <button className="btn sm ghost" onClick={() => setPick(null)}>Change</button>
            </div>
            <label className="field-label" htmlFor="stake">Stake</label>
            <div className="stake">
              <input id="stake" className="num" type="number" min={0.01} step={0.01} value={stake}
                onChange={(e) => setStake(Math.max(0, Number(e.target.value)))} />
              <span>SOL</span>
            </div>
            <div className="chips">
              {[0.01, 0.05, 0.1, 0.25].map((a) => <button key={a} className={`chip ${stake === a ? "on" : ""}`} onClick={() => setStake(a)}>{a}</button>)}
            </div>
            <dl className="quote">
              <div><dt>Payout if {LINEUP[pick].symbol} wins</dt><dd className="num up">{quote !== null ? <Odometer text={fmtSol(quote)} /> : "-"} SOL</dd></div>
              <div><dt>Odds now</dt><dd className="num">{quote !== null && lamports > 0n ? `${(Number(quote) / Number(lamports)).toFixed(2)}x` : "-"}</dd></div>
            </dl>
            <p className="dim small">Pari-mutuel: your payout moves as other bets land, until betting closes.</p>
            {hasPlayer ? (
              <button className="btn primary block" disabled={!open || busy || stake < 0.01} onClick={async () => {
                setBusy(true);
                try {
                  const sig = await d.placeBet(pick, Math.round(stake * LAMPORTS));
                  sfx.bet();
                  notify(`Backed ${LINEUP[pick].symbol} for ${stake} SOL`, baseTx(sig));
                } catch (e) { notify(`Bet failed: ${String((e as Error).message ?? e).slice(0, 120)}`, undefined, true); }
                setBusy(false);
              }}>
                {busy ? "Signing..." : !open ? "Betting closed" : `Back ${LINEUP[pick].symbol} for ${stake} SOL`}
              </button>
            ) : (
              <button className="btn primary block" onClick={onDemo}><Lightning size={16} weight="fill" /> Use a demo wallet</button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Standings({ race, ppm, finished, tickets }: { race: RaceView; ppm: number[]; finished: boolean; tickets: TicketView[] }) {
  const order = ppm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  const mine = new Set(tickets.filter((t) => t.raceId === race.id).map((t) => t.horse));
  return (
    <div className="card">
      <h2>{finished ? "Result" : "Live standings"}</h2>
      <motion.ol className="standings" layout>
        {order.map(({ p, i }, k) => (
          <motion.li key={i} layout transition={SPRING} className={mine.has(i) ? "mine" : ""}>
            <span className="pos num">{k + 1}</span>
            <Glyph i={i} size={22} />
            <span className="sym">{LINEUP[i].symbol}{mine.has(i) && <em className="tag">yours</em>}</span>
            <span className={`num ${p >= 0 ? "up" : "down"}`}>{pct(p)}</span>
            <span className="num dim">{(() => { const o = oddsFor(race.pools, i, race.feeBps); return o ? `${o.toFixed(2)}x` : "-"; })()}</span>
          </motion.li>
        ))}
      </motion.ol>
    </div>
  );
}

function Tickets({ tickets, claim, notify, hasPlayer }: {
  tickets: TicketView[]; claim: (raceId: number, horse: number) => Promise<string>; notify: Notify; hasPlayer: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!hasPlayer) return null;
  return (
    <div className="card">
      <h2>Your tickets</h2>
      {tickets.length === 0 && <p className="muted small">No open tickets. Winnings and refunds show here until you claim them.</p>}
      <AnimatePresence initial={false}>
        {tickets.map((t) => {
          const key = `${t.raceId}-${t.horse}`;
          const r = t.race;
          let state = "Racing", payout = 0n, action: string | null = null, tone = "";
          if (r && r.status === "betting" && !r.onEr) state = "Waiting for the gun";
          if (r && r.status === "cancelled") { state = "Refund"; payout = t.amount; action = "Claim refund"; }
          if (r && r.status === "finished" && !r.onEr) {
            const o = ticketOutcome(r.pools, r.totalPool, r.feeBps, r.winnerMask, t.horse, t.amount);
            if (o.kind === "win") { state = "Winner"; payout = o.amount; action = `Claim ${fmtSol(o.amount)}`; tone = "win"; }
            else if (o.kind === "refund") { state = "No contest, refund"; payout = o.amount; action = "Claim refund"; }
            else { state = "Lost"; action = "Close"; tone = "lost"; }
          }
          return (
            <motion.div key={key} className={`ticket ${tone}`} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }}>
              <Glyph i={t.horse} h={t.runner} size={24} />
              <div className="t-main">
                <b>{t.runner.symbol} <span className="num dim">{TRACKS[t.trackId]?.name} #{t.raceId}</span></b>
                <span className="num muted">{fmtSol(t.amount)} SOL · {state}</span>
              </div>
              {action && (
                <button className={`btn sm ${tone === "win" ? "primary" : ""}`} disabled={busy !== null} onClick={async () => {
                  setBusy(key);
                  try { const sig = await claim(t.raceId, t.horse); if (payout > 0n) sfx.win(); notify(`${action}: done`, baseTx(sig)); }
                  catch (e) { notify(`Claim failed: ${String((e as Error).message ?? e).slice(0, 120)}`, undefined, true); }
                  setBusy(null);
                }}>{busy === key ? "..." : action}</button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

function LastRace({ race }: { race: RaceView }) {
  const order = race.changePpm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  return (
    <div className="card last">
      <h2>Race #{race.id}</h2>
      {race.status === "finished" ? (
        <div className="last-grid">
          {order.map(({ p, i }, k) => (
            <div key={i} className={k === 0 ? "first" : ""}>
              <Glyph i={i} size={18} /><span>{LINEUP[i].symbol}</span><span className={`num ${p >= 0 ? "up" : "down"}`}>{pct(p, 3)}</span>
            </div>
          ))}
        </div>
      ) : <p className="muted small">{race.status === "cancelled" ? "Cancelled, all tickets refunded." : "In progress"}</p>}
    </div>
  );
}
