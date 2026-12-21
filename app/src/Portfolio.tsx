// The player's record: every ticket they have bought, read from chain (bets and claims in their
// transaction history), with net P&L over time, claims for anything still owed, and a share link
// for each win. Also the page a shared win link opens.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { ArrowSquareOut, ArrowsClockwise, Trophy, XLogo } from "@phosphor-icons/react";
import { BASE_RPC, ER_RPC, TRACKS, fmtSol, makeProgram, racePda, vaultPda, ticketPda } from "../../client/derby";
import { playerHistory, summarize, ticketRecord, type Bet } from "../../client/history";
import { usePlayer } from "./Root";
import { WalletButton } from "./App";
import { A, Glyph, Wordmark, SITE_ORIGIN, raceUrl } from "./ui";
import { sfx } from "./sound";
import "./app.css";
import "./portfolio.css";

const txUrl = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const short = (a: string) => `${a.slice(0, 4)}...${a.slice(-4)}`;
const sol = (l: bigint) => fmtSol(l < 0n ? -l : l);
const signed = (l: bigint) => `${l > 0n ? "+" : l < 0n ? "-" : ""}${sol(l)}`;
const mult = (b: Bet) => (b.stake > 0n ? Number((b.payout * 100n) / b.stake) / 100 : 0);
const pct = (ppm: number) => `${ppm >= 0 ? "+" : ""}${(ppm / 10_000).toFixed(3)}%`;
const shareUrl = (b: Bet) => `${SITE_ORIGIN}/w/${b.raceId}/${b.player}/${b.horse}`;
export function shareOnX(b: Bet) {
  const who = b.runner?.symbol ?? "my runner";
  const text = `Backed ${who} in Tremor race #${b.raceId} and took ${fmtSol(b.payout)} SOL (${mult(b).toFixed(2)}x). The market is the racetrack.`;
  window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl(b))}`, "_blank", "noopener");
}

function ago(ts: number | null) {
  if (!ts) return "";
  const s = Date.now() / 1000 - ts;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Which track a closed race ran on never changes: keep the lookups between visits.
const TRACK_CACHE_KEY = "tremor-race-track";
function loadTrackCache(): Map<number, number> {
  try { return new Map(JSON.parse(localStorage.getItem(TRACK_CACHE_KEY) ?? "[]")); } catch { return new Map(); }
}
function saveTrackCache(m: Map<number, number>) {
  try { localStorage.setItem(TRACK_CACHE_KEY, JSON.stringify([...m].slice(-5000))); } catch { /* full */ }
}

function useHistory(address: string | null) {
  const [bets, setBets] = useState<Bet[] | null>(null);
  const [read, setRead] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [legacy, setLegacy] = useState(0);
  const run = useRef(0);
  const load = useCallback(async () => {
    if (!address) return;
    const id = ++run.current;
    setError(null); setRead(0);
    try {
      const cache = loadTrackCache();
      const out = await playerHistory(BASE_RPC, ER_RPC, address, { maxTx: 1000, trackCache: cache, onProgress: (n) => run.current === id && setRead(n) });
      saveTrackCache(cache);
      // Tickets from races run before tracks existed (an older account layout) have no readable
      // result or runner: leave them out rather than show them as still racing.
      if (run.current === id) { setBets(out.filter((b) => b.trackId !== null)); setLegacy(out.filter((b) => b.trackId === null).length); }
    } catch (e) { if (run.current === id) setError(String((e as Error).message ?? e)); }
  }, [address]);
  useEffect(() => { setBets(null); load(); }, [load]);
  return { bets, read, error, legacy, reload: load };
}

export function Portfolio({ address: given }: { address?: string }) {
  const { player } = usePlayer();
  const mineAddr = player?.publicKey.toBase58() ?? null;
  const valid = given ? (() => { try { return new PublicKey(given).toBase58(); } catch { return null; } })() : null;
  const address = given ? valid : mineAddr;
  const own = !!address && address === mineAddr;
  const { bets, read, error, legacy, reload } = useHistory(address);
  const [filter, setFilter] = useState<"all" | "won" | "lost" | "owed">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; link?: string; bad?: boolean } | null>(null);
  const s = useMemo(() => (bets ? summarize(bets) : null), [bets]);

  useEffect(() => { document.title = own || !given ? "Your record · Tremor" : `${short(address ?? "")} · Tremor`; }, [own, given, address]);

  const claim = async (b: Bet) => {
    if (!player) return;
    const key = `${b.raceId}-${b.horse}`;
    setBusy(key);
    try {
      const program = makeProgram(new Connection(BASE_RPC, "confirmed"), player.wallet);
      const r = racePda(b.raceId);
      const sig = await program.methods.claim().accountsPartial({
        player: player.publicKey, race: r, vault: vaultPda(r), ticket: ticketPda(r, player.publicKey, b.horse),
      }).rpc();
      if (b.payout > 0n) sfx.win();
      setNote({ text: b.payout > 0n ? `Collected ${fmtSol(b.payout)} SOL` : "Ticket closed", link: txUrl(sig) });
      setTimeout(reload, 1200);
    } catch (e) { setNote({ text: `Claim failed: ${String((e as Error).message ?? e).slice(0, 110)}`, bad: true }); }
    setBusy(null);
  };

  const shown = (bets ?? []).filter((b) =>
    filter === "all" ? true : filter === "won" ? b.result === "won" : filter === "lost" ? b.result === "lost" : !b.claimed && b.payout > 0n);
  const owed = (bets ?? []).filter((b) => !b.claimed && b.payout > 0n);

  return (
    <div className="app pf">
      <header className="topbar">
        <Wordmark />
        <nav className="pf-nav">
          <A to={raceUrl("/")}>Races</A>
          <A to={raceUrl("/portfolio")} aria-current={own || !given ? "page" : undefined}>Your record</A>
        </nav>
        <div className="topbar-r"><WalletButton /></div>
      </header>

      <section className="pf-head">
        <div>
          <p className="muted small">{own || !given ? "Your record" : "Player record"}</p>
          <h1 className="num">{address ? short(address) : "Your record"}</h1>
        </div>
        {address && (
          <div className="pf-head-r">
            <a className="btn sm ghost" href={`https://explorer.solana.com/address/${address}?cluster=devnet`} target="_blank" rel="noreferrer">
              Wallet on explorer <ArrowSquareOut size={14} />
            </a>
            <button className="btn sm" onClick={reload} disabled={!bets}><ArrowsClockwise size={14} /> Refresh</button>
          </div>
        )}
      </section>

      {!address && (
        <div className="card pf-empty">
          <h2>{given ? "That is not a Solana address" : "Connect a wallet to see your record"}</h2>
          <p className="muted">Every ticket you buy is on Solana, so your full record (wins, losses, refunds and net result) is read straight from chain.</p>
          {!given && <WalletButton />}
        </div>
      )}

      {address && error && <div className="card pf-empty"><h2>Could not read the chain</h2><p className="muted small">{error}</p><button className="btn sm" onClick={reload}>Try again</button></div>}

      {address && !error && !bets && (
        <div className="pf-loading" aria-busy="true">
          <div className="pf-tiles">{Array.from({ length: 4 }, (_, i) => <div key={i} className="card pf-tile skel" />)}</div>
          <div className="card pf-chart skel" />
          <p className="muted small num">Reading transactions from Solana{read ? `: ${read}` : ""}</p>
        </div>
      )}

      {bets && s && bets.length === 0 && (
        <div className="card pf-empty">
          <h2>No tickets yet</h2>
          <p className="muted">{own ? "Back a runner in the next race and it shows up here." : "This wallet has not backed a runner yet."}</p>
          <A to={raceUrl("/")} className="btn primary">Go to the races</A>
        </div>
      )}

      {bets && s && bets.length > 0 && (
        <>
          <section className="pf-tiles">
            <div className="card pf-tile pf-lead">
              <span className="muted small">Net result</span>
              <b className={`num ${s.net > 0n ? "up" : s.net < 0n ? "down" : ""}`}>{signed(s.net)} <small>SOL</small></b>
              <span className="dim small num">{fmtSol(s.returned)} back on {fmtSol(s.staked)} staked</span>
            </div>
            <div className="card pf-tile">
              <span className="muted small">Win rate</span>
              <b className="num">{s.decided ? Math.round((s.wins / s.decided) * 100) : 0}%</b>
              <span className="dim small num">{s.wins} of {s.decided} settled tickets</span>
            </div>
            <div className="card pf-tile">
              <span className="muted small">Races entered</span>
              <b className="num">{s.races}</b>
              <span className="dim small num">{s.bets} ticket{s.bets === 1 ? "" : "s"}</span>
            </div>
            <div className="card pf-tile">
              <span className="muted small">Best win</span>
              {s.best ? (
                <>
                  <b className="num up">+{fmtSol(s.best.payout - s.best.stake)} <small>SOL</small></b>
                  <span className="dim small num pf-best">{s.best.runner && <Glyph i={s.best.horse} h={s.best.runner} size={16} />}{s.best.runner?.symbol} at {mult(s.best).toFixed(2)}x, race #{s.best.raceId}</span>
                </>
              ) : <><b className="num dim pf-none-yet">None yet</b><span className="dim small">Wins show here</span></>}
            </div>
          </section>

          {owed.length > 0 && (
            <div className="card pf-owed">
              <Trophy size={20} weight="fill" />
              <span><b className="num">{fmtSol(s.unclaimed)} SOL</b> {own ? "is waiting for you to collect" : "is waiting to be collected"} from {owed.length} ticket{owed.length > 1 ? "s" : ""}.</span>
              {own && <button className="btn sm primary" onClick={() => setFilter("owed")}>Show them</button>}
            </div>
          )}

          <PnlChart bets={bets} />

          <section className="card pf-list">
            <div className="pf-list-head">
              <h2>Tickets</h2>
              <div className="pf-filters" role="tablist">
                {(["all", "won", "lost", "owed"] as const).map((f) => (
                  <button key={f} role="tab" aria-selected={filter === f} className={`chip ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
                    {{ all: "All", won: "Wins", lost: "Losses", owed: "To collect" }[f]}
                  </button>
                ))}
              </div>
            </div>
            <div className="pf-row pf-cols dim small" aria-hidden="true">
              <span>Race</span><span>Runner</span><span className="r">Stake</span><span>Result</span><span className="r">Return</span><span className="r">Net</span><span />
            </div>
            {shown.length === 0 && <p className="muted small pf-none">Nothing here yet.</p>}
            {shown.map((b) => {
              const key = `${b.raceId}-${b.horse}`;
              const net = b.result === "pending" ? null : b.payout - b.stake;
              const canClaim = own && !b.claimed && b.result !== "pending";
              return (
                <div key={key} className={`pf-row r-${b.result}`}>
                  <span className="pf-race"><b className="num">#{b.raceId}</b><span className="dim small">{TRACKS.find((t) => t.id === b.trackId)?.name ?? "Track"} · {ago(b.betTs)}</span></span>
                  <span className="pf-runner">
                    {b.runner ? <Glyph i={b.horse} h={b.runner} size={22} /> : <span className="glyph" style={{ width: 22, height: 22 }} />}
                    <b>{b.runner?.symbol ?? `Runner ${b.horse + 1}`}</b>
                    {b.move !== null && b.result !== "pending" && <span className={`num small ${b.move >= 0 ? "up" : "down"}`}>{pct(b.move)}</span>}
                  </span>
                  <span className="num r">{fmtSol(b.stake)}</span>
                  <span><span className={`res res-${b.result}`}>{{ won: "Won", lost: "Lost", refunded: "Refunded", pending: "Racing" }[b.result]}</span>
                    {b.result === "won" && <span className="dim small num"> {mult(b).toFixed(2)}x</span>}</span>
                  <span className="num r">{b.result === "pending" ? "-" : fmtSol(b.payout)}</span>
                  <span className={`num r ${net === null ? "dim" : net > 0n ? "up" : net < 0n ? "down" : "dim"}`}>{net === null ? "-" : signed(net)}</span>
                  <span className="pf-act">
                    {canClaim && (
                      <button className={`btn sm ${b.payout > 0n ? "primary" : "ghost"}`} disabled={busy !== null} onClick={() => claim(b)}>
                        {busy === key ? "..." : b.payout > 0n ? `Collect ${fmtSol(b.payout)}` : "Close"}
                      </button>
                    )}
                    {b.result === "won" && (
                      <button className="btn sm ghost" onClick={() => shareOnX(b)} aria-label={`Share the race #${b.raceId} win on X`}><XLogo size={14} /> Share</button>
                    )}
                    <a className="btn icon ghost sm" href={txUrl(b.claimSig ?? b.betSig)} target="_blank" rel="noreferrer" aria-label="Transaction on explorer"><ArrowSquareOut size={14} /></a>
                  </span>
                </div>
              );
            })}
          </section>
          <p className="dim small pf-foot">Read from the wallet's last 1,000 Solana transactions: BetPlaced and Claimed events from the Tremor program, joined with each race's on-chain result. Refunds are left out of the win rate and net result.{legacy > 0 && ` ${legacy} ticket${legacy > 1 ? "s" : ""} from races run before the current program version ${legacy > 1 ? "are" : "is"} not shown.`}</p>
        </>
      )}

      {note && (
        <div className={`toast ${note.bad ? "bad" : ""}`} role="status" onAnimationEnd={() => undefined}>
          <span>{note.text}</span>
          {note.link && <a href={note.link} target="_blank" rel="noreferrer">View <ArrowSquareOut size={13} /></a>}
          <button className="btn icon ghost sm" aria-label="Dismiss" onClick={() => setNote(null)}>✕</button>
        </div>
      )}
    </div>
  );
}

/** Running net result, one step per settled ticket, oldest first. */
function PnlChart({ bets }: { bets: Bet[] }) {
  const pts = useMemo(() => {
    const done = bets.filter((b) => b.result === "won" || b.result === "lost").slice().reverse();
    let run = 0n;
    return done.map((b) => { run += b.payout - b.stake; return { b, v: Number(run) / 1e9 }; });
  }, [bets]);
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  if (pts.length < 2) return null;
  const W = 1000, H = 220, P = 10;
  const vs = [0, ...pts.map((p) => p.v)];
  const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => P + (1 - (v - lo) / span) * (H - 2 * P);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const area = `${line}L${W},${y(0)}L0,${y(0)}Z`;
  const last = pts[pts.length - 1];
  const h = hover !== null ? pts[hover] : null;
  return (
    <section className="card pf-chart">
      <div className="pf-chart-head">
        <h2>Net result over time</h2>
        <span className={`num small ${last.v >= 0 ? "up" : "down"}`}>{last.v >= 0 ? "+" : ""}{last.v.toFixed(3)} SOL after {pts.length} settled tickets</span>
      </div>
      <div className="pf-plot" onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = ref.current?.getBoundingClientRect();
          if (!r) return;
          setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))));
        }}>
        <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Net result ${last.v.toFixed(3)} SOL after ${pts.length} settled tickets`}>
          <defs>
            <clipPath id="pf-above"><rect x="0" y="0" width={W} height={y(0)} /></clipPath>
            <clipPath id="pf-below"><rect x="0" y={y(0)} width={W} height={H - y(0)} /></clipPath>
          </defs>
          <path d={area} fill="var(--up)" opacity="0.12" clipPath="url(#pf-above)" />
          <path d={area} fill="var(--down)" opacity="0.12" clipPath="url(#pf-below)" />
          <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgb(255 255 255 / .18)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke="var(--up)" strokeWidth="2" clipPath="url(#pf-above)" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          <path d={line} fill="none" stroke="var(--down)" strokeWidth="2" clipPath="url(#pf-below)" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="rgb(255 255 255 / .3)" vectorEffect="non-scaling-stroke" />}
        </svg>
        {h && hover !== null && (
          <>
            <span className="pf-dot" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(h.v) / H) * 100}%`, background: h.v >= 0 ? "var(--up)" : "var(--down)" }} />
            <div className="pf-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
              <b className="num">{h.v >= 0 ? "+" : ""}{h.v.toFixed(3)} SOL</b>
              <span className="small">Race #{h.b.raceId}: {h.b.runner?.symbol ?? "runner"} {h.b.result === "won" ? `won ${fmtSol(h.b.payout)}` : `lost ${fmtSol(h.b.stake)}`}</span>
            </div>
          </>
        )}
        <span className="pf-zero dim small num" style={{ top: `${(y(0) / H) * 100}%` }}>0</span>
      </div>
    </section>
  );
}

/** /w/<race>/<player>/<horse>: one shared result, the same card the link preview shows. */
export function WinPage({ raceId, player, horse }: { raceId: number; player: string; horse: number }) {
  const [b, setB] = useState<Bet | null | undefined>(undefined);
  useEffect(() => {
    ticketRecord(BASE_RPC, ER_RPC, raceId, player, horse).then(setB).catch(() => setB(null));
  }, [raceId, player, horse]);
  const track = TRACKS.find((t) => t.id === b?.trackId);
  useEffect(() => {
    document.title = b && b.result === "won" ? `Won ${fmtSol(b.payout - b.stake)} SOL backing ${b.runner?.symbol} · Tremor` : `Race #${raceId} · Tremor`;
  }, [b, raceId]);
  return (
    <div className="app pf">
      <header className="topbar">
        <Wordmark />
        <nav className="pf-nav"><A to={raceUrl("/")}>Races</A><A to={raceUrl("/portfolio")}>Your record</A></nav>
        <div className="topbar-r"><WalletButton /></div>
      </header>
      <section className="win-wrap">
        {b === undefined && <div className="win-card skel" aria-busy="true" />}
        {b === null && <div className="card pf-empty"><h2>Ticket not found</h2><p className="muted">This link does not match a Tremor ticket on Solana devnet.</p><A to={raceUrl("/")} className="btn primary">Go to the races</A></div>}
        {b && (
          <div className={`win-card r-${b.result}`} style={{ ["--c" as string]: b.runner?.color ?? "var(--accent)" }}>
            <div className="win-top"><span className="muted small">{track?.name ?? "Tremor"} · Race #{b.raceId}</span><span className="dim small num">{short(b.player)}</span></div>
            <div className="win-main">
              {b.runner && <Glyph i={b.horse} h={b.runner} size={84} />}
              <div>
                <p className="muted">{b.result === "won" ? `Backed ${b.runner?.symbol} and won` : b.result === "lost" ? `Backed ${b.runner?.symbol}, not this time` : b.result === "refunded" ? "No contest, stake refunded" : `Backed ${b.runner?.symbol}, race in progress`}</p>
                <h1 className="num">{b.result === "won" ? `+${fmtSol(b.payout - b.stake)} SOL` : b.result === "lost" ? `-${fmtSol(b.stake)} SOL` : `${fmtSol(b.stake)} SOL`}</h1>
                <p className="num muted">{fmtSol(b.stake)} SOL stake{b.result === "won" ? ` · paid ${fmtSol(b.payout)} · ${mult(b).toFixed(2)}x` : ""}{b.move !== null && b.result !== "pending" ? ` · ${b.runner?.symbol} ${pct(b.move)} in 60 s` : ""}</p>
              </div>
            </div>
            <div className="win-foot">
              <span className="dim small">Settled on Solana devnet{b.claimSig ? "" : ", not collected yet"}</span>
              <a className="small" href={txUrl(b.claimSig ?? b.betSig)} target="_blank" rel="noreferrer">Transaction <ArrowSquareOut size={12} /></a>
            </div>
          </div>
        )}
        <div className="win-cta">
          <A to={raceUrl(`/${track?.key ?? ""}`)} className="btn primary">Back a runner in the next race</A>
          <A to={raceUrl(`/portfolio/${player}`)} className="btn ghost">See {short(player)}'s record</A>
          {b?.result === "won" && <button className="btn ghost" onClick={() => shareOnX(b)}><XLogo size={15} /> Share</button>}
        </div>
      </section>
    </div>
  );
}
