import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  BASE_RPC, ER_RPC, LINEUP, TRACK, TRACKS, PROGRAM_ID, BN, type HorseInfo,
  configPda, racePda, vaultPda, ticketPda, trackPda, readOnlyProgram, makeProgram,
  decodeFeed, statusName, toNum, changePpm, type FeedPrice, type RaceStatusName,
} from "../../client/derby";
import type { Player } from "./Root";

export interface RaceView {
  id: number;
  trackId: number;
  numHorses: number;
  address: PublicKey;
  status: RaceStatusName;
  onEr: boolean;
  createdTs: number;
  betCloseTs: number;
  startTs: number;
  endTs: number;
  raceSecs: number;
  feeBps: number;
  startPrice: bigint[];
  changePpm: number[];
  pools: bigint[];
  totalPool: bigint;
  tickets: number;
  winnerMask: number;
  tickCount: number;
}

export interface TicketView { raceId: number; trackId: number; horse: number; runner: HorseInfo; amount: bigint; race: RaceView | null }
export interface HistoryPoint { t: number; ppm: number[] }
/** One oracle sample per second: unix seconds + a price per horse (null if the feed was missing). */
export interface PricePoint { t: number; p: (number | null)[] }

const priceKey = () => `tremor-prices-${TRACK.key}`;
/** The keeper records the last 30 minutes of every track's oracle prices, so the form guide is full on a first visit. */
const HISTORY_URL = (import.meta.env.VITE_HISTORY_URL as string | undefined) ?? "https://tremor-keeper.onrender.com/history";
const PRICE_WINDOW_S = 30 * 60; // keep the last 30 minutes of form
function loadPrices(): PricePoint[] {
  try {
    const raw = JSON.parse(localStorage.getItem(priceKey()) ?? "[]") as PricePoint[];
    const cutoff = Date.now() / 1000 - PRICE_WINDOW_S;
    return raw.filter((x) => x.t >= cutoff && Array.isArray(x.p) && x.p.length === LINEUP.length);
  } catch { return []; }
}

const base = new Connection(BASE_RPC, "confirmed");
const er = new Connection(ER_RPC, "confirmed");
const coder = readOnlyProgram(base).coder;
const big = (x: BN) => BigInt(x.toString());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toView(id: number, address: PublicKey, d: any, onEr: boolean): RaceView {
  const n: number = d.numHorses; // unused slots on a smaller track are dropped here
  return {
    id, address, onEr, trackId: d.trackId, numHorses: n,
    status: statusName(d.status),
    createdTs: toNum(d.createdTs),
    betCloseTs: toNum(d.betCloseTs),
    startTs: toNum(d.startTs),
    endTs: toNum(d.endTs),
    raceSecs: d.raceSecs,
    feeBps: d.feeBps,
    startPrice: d.startPrice.slice(0, n).map(big),
    changePpm: d.changePpm.slice(0, n).map(toNum),
    pools: d.pools.slice(0, n).map(big),
    totalPool: big(d.totalPool),
    tickets: d.tickets,
    winnerMask: d.winnerMask,
    tickCount: d.tickCount,
  };
}

/** Reads a race from wherever it currently lives: base when undelegated, the ER while racing. */
export async function fetchRace(id: number): Promise<RaceView | null> {
  const address = racePda(id);
  const info = await base.getAccountInfo(address);
  if (!info) return null;
  if (info.owner.equals(PROGRAM_ID)) {
    try { return toView(id, address, coder.accounts.decode("race", info.data), false); }
    catch { return null; } // races from before tracks existed use the old layout
  }
  const erInfo = await er.getAccountInfo(address).catch(() => null);
  if (erInfo?.owner.equals(PROGRAM_ID)) return toView(id, address, coder.accounts.decode("race", erInfo.data), true);
  return null; // in flight between layers
}

export function useDerby(player: Player | null) {
  const [latestId, setLatestId] = useState<number | null>(null);
  const [race, setRace] = useState<RaceView | null>(null);
  const [lastRace, setLastRace] = useState<RaceView | null>(null);
  const [lastId, setLastId] = useState<number | null>(null);
  const [feeds, setFeeds] = useState<(FeedPrice | null)[]>(Array(LINEUP.length).fill(null));
  const [tickets, setTickets] = useState<TicketView[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [prices, setPrices] = useState<PricePoint[]>(loadPrices);
  const lastSample = useRef(0);

  // Backfill the form guide from the keeper's recorded history, merged with what this browser has.
  // Refetched every minute and whenever the tab comes back into view, so samples this browser
  // missed (a throttled background tab, a failed read) are filled with the keeper's real ones.
  useEffect(() => {
    const ctl = new AbortController();
    const backfill = () => fetch(`${HISTORY_URL}?track=${TRACK.key}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((pts: PricePoint[]) => {
        if (!Array.isArray(pts) || !pts.length) return;
        const cutoff = Date.now() / 1000 - PRICE_WINDOW_S;
        const ok = pts.filter((x) => x && typeof x.t === "number" && x.t >= cutoff && Array.isArray(x.p) && x.p.length === LINEUP.length);
        setPrices((prev) => {
          const byT = new Map<number, PricePoint>();
          for (const x of ok) byT.set(x.t, x);
          for (const x of prev) byT.set(x.t, x); // this browser's own samples win where both exist
          return [...byT.values()].sort((a, b) => a.t - b.t);
        });
      })
      .catch(() => { /* keeper unreachable: the chart fills in live as before */ });
    backfill();
    const every = setInterval(backfill, 60_000);
    const onShow = () => { if (document.visibilityState === "visible") backfill(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { ctl.abort(); clearInterval(every); document.removeEventListener("visibilitychange", onShow); };
  }, []);
  const historyRace = useRef<number | null>(null);
  const raceRef = useRef<RaceView | null>(null);
  raceRef.current = race;

  // Latest race on this track (the track account points at its newest and previous race).
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const info = await base.getAccountInfo(trackPda(TRACK.id));
        if (!info) { setError("This track isn't set up on devnet yet. Start the keeper."); return; }
        const tr = coder.accounts.decode("track", info.data);
        const count = toNum(tr.raceCount);
        if (!live) return;
        setLatestId(count > 0 ? toNum(tr.lastRaceId) : null);
        setLastId(count > 1 ? toNum(tr.prevRaceId) : null);
      } catch (e) { console.warn(e); }
    };
    load();
    const t = setInterval(load, 3000);
    return () => { live = false; clearInterval(t); };
  }, []);

  // Current race: poll fast while running, slower otherwise.
  useEffect(() => {
    if (latestId === null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      try {
        const r = await fetchRace(latestId);
        if (live && r) setRace(r);
      } catch (e) { console.warn(e); }
      const fast = raceRef.current?.status === "running" || raceRef.current?.onEr;
      if (live) timer = setTimeout(loop, fast ? 400 : 1500);
    };
    loop();
    if (lastId !== null) fetchRace(lastId).then((r) => live && setLastRace(r)).catch(() => {});
    return () => { live = false; clearTimeout(timer); };
  }, [latestId, lastId]);

  // Live oracle prices, read on the ER (base copies are stale).
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      try {
        const infos = await er.getMultipleAccountsInfo(LINEUP.map((h) => h.feed));
        if (!live) return;
        const decoded = infos.map((i) => (i ? decodeFeed(i.data) : null));
        setFeeds(decoded);
        const t = Math.floor(Date.now() / 1000);
        if (t > lastSample.current && decoded.some(Boolean)) {
          lastSample.current = t;
          const point = { t, p: decoded.map((f) => (f ? Number(f.price) / 10 ** f.decimals : null)) };
          setPrices((prev) => {
            const next = [...prev, point].filter((x) => x.t >= t - PRICE_WINDOW_S);
            if (t % 5 === 0) try { localStorage.setItem(priceKey(), JSON.stringify(next)); } catch { /* storage full */ }
            return next;
          });
        }
      } catch (e) { console.warn(e); }
      if (live) timer = setTimeout(loop, raceRef.current?.status === "running" ? 250 : 1000);
    };
    loop();
    return () => { live = false; clearTimeout(timer); };
  }, []);

  // Client-side replay history while running (the chain stores the start, final and current tick).
  const livePpm = useMemo(() => {
    if (!race || race.status !== "running") return race?.changePpm ?? Array(LINEUP.length).fill(0);
    return race.startPrice.map((s, i) => (feeds[i] ? changePpm(s, feeds[i]!.price) : race.changePpm[i]));
  }, [race, feeds]);

  useEffect(() => {
    if (!race) return;
    if (historyRace.current !== race.id) { historyRace.current = race.id; setHistory([]); }
    if (race.status === "running") {
      setHistory((h) => [...h, { t: Date.now() / 1000, ppm: livePpm }].slice(-1200));
    }
  }, [livePpm, race]);

  // Player balance + every open ticket, on any track (tickets close when claimed).
  const refreshPlayer = useCallback(async () => {
    if (!player) { setTickets([]); setBalance(null); return; }
    try {
      setBalance(await base.getBalance(player.publicKey));
      // Ticket = 8 discriminator + race(32) + player(32) + horse + amount + bump
      const accts = await base.getProgramAccounts(PROGRAM_ID, {
        filters: [{ dataSize: 82 }, { memcmp: { offset: 40, bytes: player.publicKey.toBase58() } }],
      });
      const out: TicketView[] = [];
      const byRace = new Map<string, RaceView | null>();
      for (const a of accts) {
        const t = coder.accounts.decode("ticket", a.account.data);
        const key = (t.race as PublicKey).toBase58();
        if (!byRace.has(key)) {
          const info = await base.getAccountInfo(t.race);
          let id: number | null = null;
          if (info?.owner.equals(PROGRAM_ID)) { try { id = toNum(coder.accounts.decode("race", info.data).raceId); } catch { /* old layout */ } }
          else if (info) { const e = await er.getAccountInfo(t.race).catch(() => null); if (e) try { id = toNum(coder.accounts.decode("race", e.data).raceId); } catch { /* */ } }
          byRace.set(key, id === null ? null : await fetchRace(id).catch(() => null));
        }
        const r = byRace.get(key);
        if (!r) continue; // race from before tracks, or mid-flight between layers
        const runner = TRACKS.find((x) => x.id === r.trackId)?.runners[t.horse];
        if (!runner) continue;
        out.push({ raceId: r.id, trackId: r.trackId, horse: t.horse, runner, amount: big(t.amount), race: r });
      }
      out.sort((a, b) => b.raceId - a.raceId || a.horse - b.horse);
      setTickets(out);
    } catch (e) { console.warn(e); }
  }, [player]);

  useEffect(() => {
    refreshPlayer();
    const t = setInterval(refreshPlayer, 4000);
    return () => clearInterval(t);
  }, [refreshPlayer]);

  const placeBet = useCallback(async (horse: number, lamports: number) => {
    if (!player || !race) throw new Error("connect a wallet first");
    const program = makeProgram(base, player.wallet);
    if (race.trackId !== TRACK.id) throw new Error("race belongs to another track");
    const sig = await program.methods.placeBet(horse, new BN(lamports)).accountsPartial({
      player: player.publicKey, config: configPda(), race: race.address, vault: vaultPda(race.address),
      ticket: ticketPda(race.address, player.publicKey, horse),
    }).rpc();
    setTimeout(refreshPlayer, 800);
    return sig;
  }, [player, race, refreshPlayer]);

  const claim = useCallback(async (raceId: number, horse: number) => {
    if (!player) throw new Error("connect a wallet first");
    const program = makeProgram(base, player.wallet);
    const r = racePda(raceId);
    const sig = await program.methods.claim().accountsPartial({
      player: player.publicKey, race: r, vault: vaultPda(r), ticket: ticketPda(r, player.publicKey, horse),
    }).rpc();
    setTimeout(refreshPlayer, 800);
    return sig;
  }, [player, refreshPlayer]);

  return { latestId, race, lastRace, feeds, prices, livePpm, history, tickets, balance, error, placeBet, claim, refreshPlayer, base };
}
