import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  BASE_RPC, ER_RPC, LINEUP, NUM_HORSES, PROGRAM_ID, BN,
  configPda, racePda, vaultPda, ticketPda, readOnlyProgram, makeProgram,
  decodeFeed, statusName, toNum, changePpm, type FeedPrice, type RaceStatusName,
} from "../../client/derby";
import type { Player } from "./Root";

export interface RaceView {
  id: number;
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

export interface TicketView { raceId: number; horse: number; amount: bigint; race: RaceView | null }
export interface HistoryPoint { t: number; ppm: number[] }
/** One oracle sample per second: unix seconds + a price per horse (null if the feed was missing). */
export interface PricePoint { t: number; p: (number | null)[] }

const PRICE_KEY = "token-derby-prices";
const PRICE_WINDOW_S = 30 * 60; // keep the last 30 minutes of form
function loadPrices(): PricePoint[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRICE_KEY) ?? "[]") as PricePoint[];
    const cutoff = Date.now() / 1000 - PRICE_WINDOW_S;
    return raw.filter((x) => x.t >= cutoff && Array.isArray(x.p) && x.p.length === NUM_HORSES);
  } catch { return []; }
}

const base = new Connection(BASE_RPC, "confirmed");
const er = new Connection(ER_RPC, "confirmed");
const coder = readOnlyProgram(base).coder;
const big = (x: BN) => BigInt(x.toString());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toView(id: number, address: PublicKey, d: any, onEr: boolean): RaceView {
  return {
    id, address, onEr,
    status: statusName(d.status),
    createdTs: toNum(d.createdTs),
    betCloseTs: toNum(d.betCloseTs),
    startTs: toNum(d.startTs),
    endTs: toNum(d.endTs),
    raceSecs: d.raceSecs,
    feeBps: d.feeBps,
    startPrice: d.startPrice.map(big),
    changePpm: d.changePpm.map(toNum),
    pools: d.pools.map(big),
    totalPool: big(d.totalPool),
    tickets: d.tickets,
    winnerMask: d.winnerMask,
    tickCount: d.tickCount,
  };
}

/** Reads a race from wherever it currently lives: base when undelegated, the ER while racing. */
async function fetchRace(id: number): Promise<RaceView | null> {
  const address = racePda(id);
  const info = await base.getAccountInfo(address);
  if (!info) return null;
  if (info.owner.equals(PROGRAM_ID)) return toView(id, address, coder.accounts.decode("race", info.data), false);
  const erInfo = await er.getAccountInfo(address).catch(() => null);
  if (erInfo?.owner.equals(PROGRAM_ID)) return toView(id, address, coder.accounts.decode("race", erInfo.data), true);
  return null; // in flight between layers
}

export function useDerby(player: Player | null) {
  const [latestId, setLatestId] = useState<number | null>(null);
  const [race, setRace] = useState<RaceView | null>(null);
  const [lastRace, setLastRace] = useState<RaceView | null>(null);
  const [feeds, setFeeds] = useState<(FeedPrice | null)[]>(Array(NUM_HORSES).fill(null));
  const [tickets, setTickets] = useState<TicketView[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [prices, setPrices] = useState<PricePoint[]>(loadPrices);
  const lastSample = useRef(0);
  const historyRace = useRef<number | null>(null);
  const raceRef = useRef<RaceView | null>(null);
  raceRef.current = race;

  // Latest race id from config (new races appear here).
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const info = await base.getAccountInfo(configPda());
        if (!info) { setError("Program config not found on devnet. Start the keeper."); return; }
        const cfg = coder.accounts.decode("config", info.data);
        const next = toNum(cfg.nextRaceId);
        if (live) setLatestId(next > 0 ? next - 1 : null);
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
    if (latestId > 0) fetchRace(latestId - 1).then((r) => live && setLastRace(r)).catch(() => {});
    return () => { live = false; clearTimeout(timer); };
  }, [latestId]);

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
          const point = { t, p: decoded.map((f, k) => (f ? Number(f.price) / 10 ** LINEUP[k].decimals : null)) };
          setPrices((prev) => {
            const next = [...prev, point].filter((x) => x.t >= t - PRICE_WINDOW_S);
            if (t % 5 === 0) try { localStorage.setItem(PRICE_KEY, JSON.stringify(next)); } catch { /* storage full */ }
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
    if (!race || race.status !== "running") return race?.changePpm ?? Array(NUM_HORSES).fill(0);
    return race.startPrice.map((s, i) => (feeds[i] ? changePpm(s, feeds[i]!.price) : race.changePpm[i]));
  }, [race, feeds]);

  useEffect(() => {
    if (!race) return;
    if (historyRace.current !== race.id) { historyRace.current = race.id; setHistory([]); }
    if (race.status === "running") {
      setHistory((h) => [...h, { t: Date.now() / 1000, ppm: livePpm }].slice(-1200));
    }
  }, [livePpm, race]);

  // Player balance + tickets in the last three races.
  const refreshPlayer = useCallback(async () => {
    if (!player || latestId === null) { setTickets([]); setBalance(null); return; }
    try {
      setBalance(await base.getBalance(player.publicKey));
      const ids = [latestId, latestId - 1, latestId - 2].filter((i) => i >= 0);
      const keys = ids.flatMap((id) => LINEUP.map((_, h) => ticketPda(racePda(id), player.publicKey, h)));
      const infos = await base.getMultipleAccountsInfo(keys);
      const races = new Map<number, RaceView | null>();
      const out: TicketView[] = [];
      for (let k = 0; k < keys.length; k++) {
        const info = infos[k];
        if (!info) continue;
        const id = ids[Math.floor(k / NUM_HORSES)];
        if (!races.has(id)) races.set(id, await fetchRace(id).catch(() => null));
        const t = coder.accounts.decode("ticket", info.data);
        out.push({ raceId: id, horse: t.horse, amount: big(t.amount), race: races.get(id) ?? null });
      }
      setTickets(out);
    } catch (e) { console.warn(e); }
  }, [player, latestId]);

  useEffect(() => {
    refreshPlayer();
    const t = setInterval(refreshPlayer, 4000);
    return () => clearInterval(t);
  }, [refreshPlayer]);

  const placeBet = useCallback(async (horse: number, lamports: number) => {
    if (!player || !race) throw new Error("connect a wallet first");
    const program = makeProgram(base, player.wallet);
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
