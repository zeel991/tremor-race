import { useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import {
  LINEUP, NUM_HORSES, PROGRAM_ID, LAMPORTS, ER_RPC, fmtSol, oddsFor, feedToNumber, ticketOutcome,
} from "../../client/derby";
import { usePlayer } from "./Root";
import { useDerby, type RaceView, type HistoryPoint, type PricePoint, type TicketView } from "./useDerby";
import { sfx, setSound, soundOn } from "./sound";

const pct = (ppm: number, dp = 3) => `${ppm >= 0 ? "+" : ""}${(ppm / 1e4).toFixed(dp)}%`;
const baseTx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const acct = (a: string, er = false) =>
  er ? `https://explorer.solana.com/address/${a}?cluster=custom&customUrl=${encodeURIComponent(ER_RPC)}`
     : `https://explorer.solana.com/address/${a}?cluster=devnet`;

function useNow(ms = 200) {
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function fmtPrice(n: number) {
  if (n >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(4);
  return n.toPrecision(4);
}

type Phase = "loading" | "betting" | "gates" | "running" | "finished" | "cancelled";
function phaseOf(r: RaceView | null, now: number): Phase {
  if (!r) return "loading";
  if (r.status === "betting") return now < r.betCloseTs ? "betting" : "gates";
  return r.status;
}

export function App() {
  const { player, useBurner } = usePlayer();
  const d = useDerby(player);
  const now = useNow();
  const phase = phaseOf(d.race, now);
  const [toast, setToast] = useState<{ text: string; link?: string; bad?: boolean } | null>(null);
  const [sound, setSoundState] = useState(soundOn());
  const notify = (text: string, link?: string, bad = false) => {
    setToast({ text, link, bad });
    setTimeout(() => setToast(null), 6000);
  };

  // Sound cues on phase changes.
  const prevPhase = useRef<Phase>("loading");
  useEffect(() => {
    if (prevPhase.current !== phase) {
      if (phase === "running") sfx.bell();
      if (phase === "finished") { sfx.roar(); sfx.win(); }
      prevPhase.current = phase;
    }
  }, [phase]);

  return (
    <div className="page">
      <header>
        <div className="brand">
          <span className="logo">🏇</span>
          <div>
            <h1>Token Derby</h1>
            <p className="tag">Bet on a horse. The horse is BONK.</p>
          </div>
        </div>
        <div className="hdr-right">
          <button className="ghost" onClick={() => { setSound(!sound); setSoundState(!sound); }}>
            {sound ? "🔊 Sound on" : "🔈 Sound off"}
          </button>
          {player && <span className="bal">{d.balance === null ? "…" : `${fmtSol(d.balance)} SOL`}{player.kind === "burner" ? " · demo wallet" : ""}</span>}
          <ConnectButton />
          {!player && <button className="ghost" onClick={useBurner}>Use demo wallet</button>}
        </div>
      </header>

      {d.error && <div className="banner bad">{d.error}</div>}
      {player?.kind === "burner" && d.balance !== null && d.balance < 0.02 * LAMPORTS && (
        <BurnerFunding address={player.publicKey.toBase58()} onAirdrop={async () => {
          try {
            const sig = await d.base.requestAirdrop(player.publicKey, LAMPORTS);
            notify("Airdrop requested", baseTx(sig));
          } catch (e) { notify(`Airdrop failed: ${String(e).slice(0, 80)}. Send devnet SOL to the address instead.`, undefined, true); }
        }} />
      )}

      <RaceHeader race={d.race} phase={phase} now={now} />

      {phase === "betting" || phase === "loading" || phase === "gates" ? (
        <Paddock d={d} phase={phase} now={now} canBet={!!player && phase === "betting"} notify={notify} />
      ) : (
        <Track race={d.race!} livePpm={d.livePpm} now={now} history={d.history} phase={phase} />
      )}

      <div className="lower">
        <Tickets tickets={d.tickets} claim={d.claim} notify={notify} hasPlayer={!!player} />
        {d.lastRace && phase !== "finished" && <LastRace race={d.lastRace} />}
        <HowItWorks />
      </div>

      <footer>
        Program <a href={acct(PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer">{PROGRAM_ID.toBase58().slice(0, 8)}…</a> on Solana devnet ·
        Race runs on a MagicBlock Ephemeral Rollup ({new URL(ER_RPC).host}) · Prices: MagicBlock real-time oracle (Pyth Lazer)
        {d.race && <> · Race account <a href={acct(d.race.address.toBase58(), d.race.onEr)} target="_blank" rel="noreferrer">{d.race.address.toBase58().slice(0, 8)}…</a>{d.race.onEr ? " (on ER)" : " (on Solana)"}</>}
      </footer>

      {toast && (
        <div className={`toast ${toast.bad ? "bad" : ""}`}>
          {toast.text} {toast.link && <a href={toast.link} target="_blank" rel="noreferrer">view tx ↗</a>}
        </div>
      )}
    </div>
  );
}

function ConnectButton() {
  const { wallets, select, connected, connecting, publicKey, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const installed = wallets.filter((w) => w.readyState === WalletReadyState.Installed);
  if (connected && publicKey) {
    return <button onClick={() => disconnect()}>{publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)} · Disconnect</button>;
  }
  return (
    <div className="connect">
      <button onClick={() => setOpen(!open)} disabled={connecting}>{connecting ? "Connecting…" : "Connect wallet"}</button>
      {open && (
        <div className="menu">
          {installed.length === 0 && <p className="muted">No Solana wallet extension found. Use the demo wallet.</p>}
          {installed.map((w) => (
            <button key={w.adapter.name} className="ghost" onClick={() => { select(w.adapter.name); setOpen(false); }}>
              <img src={w.adapter.icon} alt="" width={18} height={18} /> {w.adapter.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BurnerFunding({ address, onAirdrop }: { address: string; onAirdrop: () => void }) {
  return (
    <div className="banner">
      Demo wallet <code>{address}</code> needs devnet SOL.{" "}
      <button className="ghost small" onClick={() => navigator.clipboard.writeText(address)}>Copy address</button>{" "}
      <button className="ghost small" onClick={onAirdrop}>Request airdrop</button>
    </div>
  );
}

function RaceHeader({ race, phase, now }: { race: RaceView | null; phase: Phase; now: number }) {
  if (!race) return <div className="race-hdr"><h2>Waiting for the first race…</h2></div>;
  const pot = fmtSol(race.totalPool);
  let label = "";
  let clock = "";
  if (phase === "betting") { label = "Betting open"; clock = `${Math.max(0, Math.ceil(race.betCloseTs - now))}s to the gates`; }
  if (phase === "gates") { label = "Loading the gates"; clock = "moving the race onto the rollup…"; }
  if (phase === "running") { label = "And they're off!"; clock = `${Math.max(0, Math.ceil(race.endTs - now))}s left`; }
  if (phase === "finished") label = "Photo finish";
  if (phase === "cancelled") label = "Race cancelled — tickets refund in full";
  return (
    <div className="race-hdr">
      <h2>Race #{race.id} · <span className={`phase ${phase}`}>{label}</span></h2>
      <div className="race-meta">
        <span>Pot <b>{pot} SOL</b></span>
        <span>{race.tickets} tickets</span>
        {clock && <span className="clock">{clock}</span>}
        {phase === "running" && <span className="er-badge">⚡ {race.tickCount} onchain ticks on the ER</span>}
      </div>
      {phase === "betting" && (
        <div className="bar"><div style={{ width: `${Math.min(100, ((now - race.createdTs) / Math.max(1, race.betCloseTs - race.createdTs)) * 100)}%` }} /></div>
      )}
      {phase === "running" && (
        <div className="bar run"><div style={{ width: `${Math.min(100, ((now - race.startTs) / race.raceSecs) * 100)}%` }} /></div>
      )}
    </div>
  );
}

function Paddock({ d, phase, now, canBet, notify }: {
  d: ReturnType<typeof useDerby>; phase: Phase; now: number; canBet: boolean;
  notify: (t: string, l?: string, bad?: boolean) => void;
}) {
  const [amount, setAmount] = useState(0.05);
  const [busy, setBusy] = useState<number | null>(null);
  const [windowS, setWindowS] = useState(300);
  const [focus, setFocus] = useState<number | null>(null);
  const race = d.race;
  const form = useMemo(() => formWindow(d.prices, windowS), [d.prices, windowS]);
  const maxOdds = useMemo(() => {
    if (!race) return null;
    let best = -1, idx = -1;
    race.pools.forEach((_, i) => { const o = oddsFor(race.pools, i, race.feeBps); if (o && o > best) { best = o; idx = i; } });
    return idx;
  }, [race]);
  void now;
  return (
    <section className="paddock">
      <div className="paddock-top">
        <h3>The paddock</h3>
        <div className="amounts">
          Stake:
          {[0.01, 0.05, 0.1, 0.25].map((a) => (
            <button key={a} className={`chip ${amount === a ? "on" : ""}`} onClick={() => setAmount(a)}>{a} SOL</button>
          ))}
        </div>
      </div>
      <FormChart form={form} windowS={windowS} setWindowS={setWindowS} focus={focus} setFocus={setFocus} />
      <div className="cards">
        {LINEUP.map((h, i) => {
          const f = d.feeds[i];
          const pool = race?.pools[i] ?? 0n;
          const odds = race ? oddsFor(race.pools, i, race.feeBps) : null;
          const share = race && race.totalPool > 0n ? Number((pool * 1000n) / race.totalPool) / 10 : 0;
          return (
            <div key={h.symbol} className={`card ${focus === i ? "focus" : ""}`} style={{ ["--c" as string]: h.color }}
              onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(null)}>
              <div className="silks">{h.silks}</div>
              <div className="name">{h.symbol}</div>
              <div className="price">{f ? `$${fmtPrice(feedToNumber(f, h.decimals))}` : "…"}</div>
              <Spark form={form} i={i} color={h.color} />
              <div className="pool">{fmtSol(pool)} SOL · {share.toFixed(0)}%</div>
              <div className="odds">{odds ? `${odds.toFixed(2)}×` : "no bets yet"}</div>
              {i === maxOdds && odds && <div className="badge">longshot</div>}
              <button
                className="back"
                disabled={!canBet || busy !== null}
                onClick={async () => {
                  setBusy(i);
                  try {
                    const sig = await d.placeBet(i, Math.round(amount * LAMPORTS));
                    sfx.bet();
                    notify(`Backed ${h.symbol} for ${amount} SOL`, baseTx(sig));
                  } catch (e) { notify(`Bet failed: ${String((e as Error).message ?? e).slice(0, 120)}`, undefined, true); }
                  setBusy(null);
                }}
              >
                {busy === i ? "Signing…" : phase === "betting" ? `Back ${h.symbol}` : "Closed"}
              </button>
            </div>
          );
        })}
      </div>
      {!canBet && phase === "betting" && <p className="hint">Connect a wallet (or use the demo wallet) to place a bet.</p>}
      {phase === "gates" && <p className="hint">Betting closed. The race account is being delegated to the MagicBlock Ephemeral Rollup…</p>}
    </section>
  );
}

function useCommentary(ppm: number[], phase: Phase, race: RaceView | null, now: number) {
  const [lines, setLines] = useState<string[]>([]);
  const leader = useRef<number | null>(null);
  const said10 = useRef(false);
  useEffect(() => {
    if (!race) return;
    if (phase !== "running") {
      if (phase === "finished") {
        const winners = LINEUP.filter((_, i) => race.winnerMask & (1 << i)).map((h) => h.symbol);
        const sorted = [...race.changePpm].sort((a, b) => b - a);
        const margin = winners.length > 1 ? "a dead heat!" : `by ${((sorted[0] - sorted[1]) / 100).toFixed(2)} basis points`;
        setLines((l) => (l[0]?.startsWith("🏆") ? l : [`🏆 ${winners.join(" & ")} wins it, ${margin}`, ...l].slice(0, 6)));
      }
      return;
    }
    const best = ppm.indexOf(Math.max(...ppm));
    if (leader.current === null) {
      leader.current = best;
      setLines([`🔔 And they're off! ${LINEUP[best].symbol} breaks first.`]);
    } else if (best !== leader.current && ppm[best] > ppm[leader.current]) {
      const prev = LINEUP[leader.current].symbol;
      leader.current = best;
      sfx.leadChange();
      const verbs = ["surges past", "storms by", "overtakes", "edges ahead of", "flies past"];
      setLines((l) => [`${LINEUP[best].symbol} ${verbs[Math.floor(Math.random() * verbs.length)]} ${prev}!`, ...l].slice(0, 6));
    }
    if (!said10.current && race.endTs - now <= 10) {
      said10.current = true;
      setLines((l) => [`Down the stretch they come — ${LINEUP[best].symbol} in front!`, ...l].slice(0, 6));
    }
  }, [ppm, phase, race, now]);
  useEffect(() => { leader.current = null; said10.current = false; setLines([]); }, [race?.id]);
  return lines;
}

function Track({ race, livePpm, now, history, phase }: {
  race: RaceView; livePpm: number[]; now: number; history: HistoryPoint[]; phase: Phase;
}) {
  const finished = phase === "finished" || phase === "cancelled";
  const ppm = finished ? race.changePpm : livePpm;
  const lines = useCommentary(ppm, phase, race, now);
  const t = finished ? 1 : Math.max(0, Math.min(1, (now - race.startTs) / race.raceSecs));
  const min = Math.min(...ppm), max = Math.max(...ppm);
  const spread = Math.max(max - min, 50);
  const ranked = ppm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  const rankOf = (i: number) => ranked.findIndex((r) => r.i === i) + 1;

  useEffect(() => { if (phase === "running") sfx.hoof(); }, [Math.floor(now * 3), phase]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="track-wrap">
      <div className="track">
        <div className="finish" />
        {LINEUP.map((h, i) => {
          const rel = (ppm[i] - min) / spread;
          const x = 2 + 74 * t + 18 * rel;
          const won = finished && race.winnerMask & (1 << i);
          return (
            <div key={h.symbol} className="lane">
              <div className="lane-label" style={{ color: h.color }}>{h.symbol}</div>
              <div className={`horse ${phase === "running" ? "gallop" : ""} ${won ? "winner" : ""}`} style={{ left: `${x}%` }}>
                <span className="silk" style={{ background: h.color }}>{h.silks}</span>
                <span className="emoji">🏇</span>
                {rankOf(i) === 1 && !finished && <span className="crown">👑</span>}
                {won ? <span className="crown">🏆</span> : null}
              </div>
              <div className={`lane-pct ${ppm[i] >= 0 ? "up" : "down"}`}>{pct(ppm[i])}</div>
            </div>
          );
        })}
      </div>
      <div className="track-side">
        <div className="commentary">
          <h4>Commentary</h4>
          {lines.map((l, k) => <p key={k} className={k === 0 ? "fresh" : ""}>{l}</p>)}
        </div>
        <Standings race={race} ppm={ppm} finished={finished} />
      </div>
      {finished && history.length > 4 && <Replay history={history} />}
    </section>
  );
}

function Standings({ race, ppm, finished }: { race: RaceView; ppm: number[]; finished: boolean }) {
  const order = ppm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
  return (
    <div className="standings">
      <h4>{finished ? "Result (settled on Solana)" : "Live standings"}</h4>
      {order.map(({ p, i }, k) => (
        <div key={i} className="row">
          <span className="pos">{k + 1}</span>
          <span style={{ color: LINEUP[i].color }}>{LINEUP[i].silks} {LINEUP[i].symbol}</span>
          <span className={p >= 0 ? "up" : "down"}>{pct(p, 4)}</span>
          <span className="muted">{oddsFor(race.pools, i, race.feeBps)?.toFixed(2) ?? "—"}×</span>
        </div>
      ))}
    </div>
  );
}

// ---------- form charts (price history recorded from the onchain oracle) ----------

interface Form { t0: number; t1: number; series: { t: number; pct: number }[][]; change: (number | null)[]; span: number }

/** % change of each horse from its first sample inside the window. */
function formWindow(prices: PricePoint[], windowS: number): Form {
  const t1 = Math.floor(Date.now() / 1000), t0 = t1 - windowS;
  const pts = prices.filter((x) => x.t >= t0);
  const series = LINEUP.map((_, i) => {
    const first = pts.find((x) => x.p[i] != null)?.p[i];
    if (!first) return [];
    return pts.filter((x) => x.p[i] != null).map((x) => ({ t: x.t, pct: ((x.p[i]! - first) / first) * 100 }));
  });
  const change = series.map((s) => (s.length > 1 ? s[s.length - 1].pct : null));
  const span = pts.length ? pts[pts.length - 1].t - pts[0].t : 0;
  return { t0, t1, series, change, span };
}

/** SVG path that breaks the line across gaps (e.g. while the page was closed). */
function formPath(s: { t: number; pct: number }[], t0: number, t1: number, lo: number, hi: number, W: number, H: number) {
  let d = "", prev = -Infinity;
  for (const p of s) {
    const x = ((p.t - t0) / Math.max(1, t1 - t0)) * W, y = H - ((p.pct - lo) / (hi - lo)) * H;
    d += `${p.t - prev > 10 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)} `;
    prev = p.t;
  }
  return d;
}

const pctLabel = (x: number | null) => (x == null ? "—" : `${x >= 0 ? "+" : ""}${x.toFixed(3)}%`);
const WINDOWS: [number, string][] = [[60, "1m"], [300, "5m"], [900, "15m"], [1800, "30m"]];

function FormChart({ form, windowS, setWindowS, focus, setFocus }: {
  form: Form; windowS: number; setWindowS: (n: number) => void; focus: number | null; setFocus: (n: number | null) => void;
}) {
  const W = 800, H = 160;
  const all = form.series.flat().map((p) => p.pct);
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all, lo + 0.001);
  const pad = (hi - lo) * 0.08;
  const a = lo - pad, b = hi + pad;
  const zeroY = H - ((0 - a) / (b - a)) * H;
  const order = LINEUP.map((_, i) => i).sort((x, y) => (form.change[y] ?? -1e9) - (form.change[x] ?? -1e9));
  const empty = all.length < 2;
  return (
    <div className="form">
      <div className="form-top">
        <h4>Form guide · % move over the last {WINDOWS.find(([w]) => w === windowS)?.[1]}</h4>
        <div className="amounts">
          {WINDOWS.map(([w, l]) => (
            <button key={w} className={`chip ${windowS === w ? "on" : ""}`} onClick={() => setWindowS(w)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="form-body">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <line x1="0" x2={W} y1={zeroY} y2={zeroY} className="zero" />
          {LINEUP.map((h, i) => (
            <path key={h.symbol} d={formPath(form.series[i], form.t0, form.t1, a, b, W, H)} fill="none" stroke={h.color}
              strokeWidth={focus === i ? 3 : 1.6} opacity={focus === null || focus === i ? 1 : 0.18} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <ol className="form-legend">
          {order.map((i) => (
            <li key={i} onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(null)} className={focus === i ? "on" : ""}>
              <span style={{ color: LINEUP[i].color }}>{LINEUP[i].silks} {LINEUP[i].symbol}</span>
              <span className={(form.change[i] ?? 0) >= 0 ? "up" : "down"}>{pctLabel(form.change[i])}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="muted small">
        {empty ? "Recording prices from the oracle… " : ""}
        Sampled once a second from the same MagicBlock oracle feeds the race reads
        {form.span < windowS - 5 ? ` · ${Math.floor(form.span / 60)}m ${form.span % 60}s of history so far, kept in this browser` : ""}.
        Past form doesn't predict the next 60 seconds.
      </p>
    </div>
  );
}

function Spark({ form, i, color }: { form: Form; i: number; color: string }) {
  const W = 120, H = 34;
  const s = form.series[i];
  const vals = s.map((p) => p.pct);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals, lo + 0.0005);
  const zy = H - ((0 - lo) / (hi - lo)) * H;
  const ch = form.change[i];
  return (
    <div className="spark">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <line x1="0" x2={W} y1={zy} y2={zy} className="zero" />
        <path d={formPath(s, form.t0, form.t1, lo, hi, W, H)} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className={(ch ?? 0) >= 0 ? "up" : "down"}>{pctLabel(ch)}</span>
    </div>
  );
}

function Replay({ history }: { history: HistoryPoint[] }) {
  const W = 600, H = 140;
  const t0 = history[0].t, t1 = history[history.length - 1].t;
  const all = history.flatMap((h) => h.ppm);
  const lo = Math.min(...all), hi = Math.max(...all, lo + 1);
  return (
    <div className="replay">
      <h4>Race replay (% change, recorded live)</h4>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <line x1="0" x2={W} y1={H - ((0 - lo) / (hi - lo)) * H} y2={H - ((0 - lo) / (hi - lo)) * H} className="zero" />
        {LINEUP.map((h, i) => (
          <polyline key={h.symbol} fill="none" stroke={h.color} strokeWidth="2"
            points={history.map((p) => `${((p.t - t0) / Math.max(1, t1 - t0)) * W},${H - ((p.ppm[i] - lo) / (hi - lo)) * H}`).join(" ")} />
        ))}
      </svg>
    </div>
  );
}

function Tickets({ tickets, claim, notify, hasPlayer }: {
  tickets: TicketView[]; claim: (raceId: number, horse: number) => Promise<string>;
  notify: (t: string, l?: string, bad?: boolean) => void; hasPlayer: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="panel">
      <h4>My tickets</h4>
      {!hasPlayer && <p className="muted">Connect a wallet to see your tickets.</p>}
      {hasPlayer && tickets.length === 0 && <p className="muted">No tickets in the last three races.</p>}
      {tickets.map((t) => {
        const key = `${t.raceId}-${t.horse}`;
        const r = t.race;
        let state = "racing…", payout = 0n, action: string | null = null;
        if (r && r.status === "betting" && !r.onEr) state = "waiting for the gates";
        if (r && r.status === "cancelled") { state = "refund"; payout = t.amount; action = "Claim refund"; }
        if (r && r.status === "finished" && !r.onEr) {
          const o = ticketOutcome(r.pools, r.totalPool, r.feeBps, r.winnerMask, t.horse, t.amount);
          if (o.kind === "win") { state = "WINNER"; payout = o.amount; action = `Claim ${fmtSol(o.amount)} SOL`; }
          else if (o.kind === "refund") { state = "refund (no contest)"; payout = o.amount; action = "Claim refund"; }
          else { state = "lost"; action = "Close ticket"; }
        }
        return (
          <div key={key} className="ticket">
            <span>#{t.raceId}</span>
            <span style={{ color: LINEUP[t.horse].color }}>{LINEUP[t.horse].symbol}</span>
            <span>{fmtSol(t.amount)} SOL</span>
            <span className={state === "WINNER" ? "up" : "muted"}>{state}{payout > 0n && state !== "WINNER" ? ` ${fmtSol(payout)}` : ""}</span>
            {action && (
              <button className="small" disabled={busy !== null} onClick={async () => {
                setBusy(key);
                try { const sig = await claim(t.raceId, t.horse); if (payout > 0n) sfx.win(); notify(`${action} — done`, baseTx(sig)); }
                catch (e) { notify(`Claim failed: ${String((e as Error).message ?? e).slice(0, 120)}`, undefined, true); }
                setBusy(null);
              }}>{busy === key ? "…" : action}</button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function LastRace({ race }: { race: RaceView }) {
  const winners = LINEUP.filter((_, i) => race.winnerMask & (1 << i)).map((h) => h.symbol);
  return (
    <div className="panel">
      <h4>Last race · #{race.id}</h4>
      {race.status === "finished" ? (
        <>
          <p><b>🏆 {winners.join(" & ")}</b> won. Pot {fmtSol(race.totalPool)} SOL.</p>
          <div className="mini">
            {race.changePpm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p).map(({ p, i }) => (
              <span key={i} style={{ color: LINEUP[i].color }}>{LINEUP[i].symbol} {pct(p)}</span>
            ))}
          </div>
        </>
      ) : <p className="muted">{race.status}</p>}
    </div>
  );
}

function HowItWorks() {
  return (
    <div className="panel how">
      <h4>How it works</h4>
      <ol>
        <li><b>Bet</b> on Solana: back a token while betting is open. Odds are pari-mutuel.</li>
        <li><b>Race</b> on a MagicBlock Ephemeral Rollup: the race account is delegated, and every second a free onchain tick reads live Pyth Lazer prices.</li>
        <li><b>Win</b>: biggest % move since the gun wins. The result commits back to Solana; winners split the pot minus 2%.</li>
      </ol>
      <p className="muted">{NUM_HORSES} horses · devnet only · ties split the pot · nobody on the winner = full refunds</p>
    </div>
  );
}
