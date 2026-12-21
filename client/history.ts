// A player's race record, read from chain: every bet (BetPlaced event) and every claim (Claimed
// event) in the player's transaction history, joined with the race where it is still open.
// Claimed tickets and their races are closed accounts, so the logs are the durable record.
// Raw JSON-RPC and hand-written decoding, no Anchor, so this runs in the browser and in a
// serverless function alike.
import { PublicKey } from "@solana/web3.js";
import { TRACKS, type HorseInfo } from "./tracks.js";

export const PROGRAM = "AFeW6ooUCCx2Gqc8w7rUdK9NhdFWzy1fbDbyXPxDXJy9";
const PROGRAM_PK = new PublicKey(PROGRAM);
const DISC = {
  betPlaced: [88, 88, 145, 226, 126, 206, 32, 0],
  claimed: [217, 192, 123, 72, 108, 150, 248, 33],
  race: [114, 93, 186, 119, 99, 123, 162, 192],
  raceFinished: [39, 45, 229, 137, 128, 191, 40, 31],
};

export type Result = "won" | "lost" | "refunded" | "pending";
export interface Bet {
  raceId: number;
  horse: number;
  player: string;
  trackId: number | null;
  runner: HorseInfo | null;
  stake: bigint;
  /** What the ticket pays (or paid): 0 for a loss or a race still running. */
  payout: bigint;
  result: Result;
  /** The payout has been collected (the ticket is closed). */
  claimed: boolean;
  betTs: number | null;
  betSig: string;
  claimSig: string | null;
  /** The runner's move over the race in ppm, while the race account is still readable. */
  move: number | null;
}

// ───────── PDAs ─────────
const enc = new TextEncoder();
const u64le = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; };
export const racePda = (id: number) => PublicKey.findProgramAddressSync([enc.encode("race"), u64le(id)], PROGRAM_PK)[0];
export const ticketPda = (race: PublicKey, player: PublicKey, horse: number) =>
  PublicKey.findProgramAddressSync([enc.encode("ticket"), race.toBytes(), player.toBytes(), Uint8Array.of(horse)], PROGRAM_PK)[0];
const TRACK_PDAS = TRACKS.map((t) => PublicKey.findProgramAddressSync([enc.encode("track"), Uint8Array.of(t.id)], PROGRAM_PK)[0].toBase58());

// ───────── JSON-RPC, batched, with backoff on rate limits ─────────
type Req = { method: string; params: unknown[] };
export async function rpcBatch<T = unknown>(url: string, reqs: Req[], chunk = 20, parallel = 6): Promise<(T | null)[]> {
  const out: (T | null)[] = new Array(reqs.length).fill(null);
  const starts = Array.from({ length: Math.ceil(reqs.length / chunk) }, (_, k) => k * chunk);
  let next = 0;
  const worker = async () => {
    while (next < starts.length) {
      const i = starts[next++];
      const body = reqs.slice(i, i + chunk).map((r, k) => ({ jsonrpc: "2.0", id: i + k, ...r }));
      let res: { id: number; result?: T }[] | null = null;
      for (let attempt = 0; attempt < 6 && !res; attempt++) {
        const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
        if (!r || r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 300 * 2 ** attempt)); continue; }
        const j = await r.json();
        res = Array.isArray(j) ? j : [j];
      }
      if (!res) throw new Error("RPC unavailable");
      for (const x of res) if (typeof x.id === "number") out[x.id] = x.result ?? null;
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, starts.length) }, worker));
  return out;
}

// ───────── decoding ─────────
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b58 = (bytes: Uint8Array) => new PublicKey(bytes).toBase58();
const same = (a: Uint8Array, d: number[]) => d.every((x, i) => a[i] === x);

type Ev = { kind: "bet" | "claim"; raceId: number; player: string; horse: number; lamports: bigint };
/** Events our program emitted in a transaction, read from its "Program data:" log lines. */
export function eventsOf(logs: string[]): Ev[] {
  const out: Ev[] = [];
  const stack: string[] = [];
  for (const l of logs) {
    const inv = /^Program (\w+) invoke/.exec(l);
    if (inv) { stack.push(inv[1]); continue; }
    if (/^Program \w+ (success|failed)/.test(l)) { stack.pop(); continue; }
    if (!l.startsWith("Program data: ") || stack[stack.length - 1] !== PROGRAM) continue;
    const d = b64(l.slice(14));
    const kind = same(d, DISC.betPlaced) ? "bet" : same(d, DISC.claimed) ? "claim" : null;
    if (!kind || d.length < 57) continue;
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    out.push({ kind, raceId: Number(v.getBigUint64(8, true)), player: b58(d.subarray(16, 48)), horse: d[48], lamports: v.getBigUint64(49, true) });
  }
  return out;
}

export interface RaceAcct {
  id: number; status: "betting" | "running" | "finished" | "cancelled"; feeBps: number;
  symbols: string[]; changePpm: number[]; pools: bigint[]; totalPool: bigint; winnerMask: number; trackId: number; numHorses: number; endTs: number;
}
/** Race account layout (Anchor, 8-byte discriminator first); offsets follow programs/.../state.rs. */
export function decodeRace(d: Uint8Array): RaceAcct | null {
  if (d.length < 532 || !same(d, DISC.race)) return null;
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const i64s = (o: number) => Array.from({ length: 6 }, (_, k) => v.getBigInt64(o + k * 8, true));
  const sym = (k: number) => new TextDecoder().decode(d.subarray(60 + k * 40 + 32, 60 + k * 40 + 40)).replace(/\0+$/, "");
  return {
    id: Number(v.getBigUint64(8, true)),
    status: (["betting", "running", "finished", "cancelled"] as const)[d[17]],
    endTs: Number(v.getBigInt64(42, true)),
    feeBps: v.getUint16(58, true),
    symbols: Array.from({ length: 6 }, (_, k) => sym(k)),
    changePpm: i64s(396).map(Number),
    pools: i64s(444).map((x) => BigInt.asUintN(64, x)),
    totalPool: v.getBigUint64(492, true),
    winnerMask: d[504],
    trackId: d[526],
    numHorses: d[527],
  };
}

/** Mirrors scoring::ticket_outcome. */
export function outcome(r: RaceAcct, horse: number, amount: bigint): { result: Result; payout: bigint } {
  if (r.status === "cancelled") return { result: "refunded", payout: amount };
  if (r.status !== "finished") return { result: "pending", payout: 0n };
  const withBets = r.pools.filter((p) => p > 0n).length;
  const wp = r.pools.reduce((s, p, i) => (r.winnerMask & (1 << i) ? s + p : s), 0n);
  if (wp === 0n || withBets < 2) return { result: "refunded", payout: amount };
  if (!(r.winnerMask & (1 << horse))) return { result: "lost", payout: 0n };
  const net = r.totalPool - (r.totalPool * BigInt(r.feeBps)) / 10_000n;
  return { result: "won", payout: (amount * net) / wp };
}

type Tx = { blockTime: number | null; meta: { err: unknown; logMessages: string[] | null } | null;
  transaction: { message: { accountKeys: (string | { pubkey: string })[] } } };
const TX_OPTS = { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" };

/** Races whose accounts are gone: the track is whichever track account the race's creating
 *  transaction (its oldest signature) touched. */
async function tracksOfClosedRaces(rpc: string, ids: number[], cache: Map<number, number>): Promise<void> {
  const todo = ids.filter((id) => !cache.has(id));
  if (!todo.length) return;
  const sigLists = await rpcBatch<{ signature: string }[]>(rpc, todo.map((id) => ({ method: "getSignaturesForAddress", params: [racePda(id).toBase58(), { limit: 1000 }] })), 10, 8);
  const first = sigLists.map((l) => (l && l.length ? l[l.length - 1].signature : null));
  const txs = await rpcBatch<Tx>(rpc, first.map((s) => ({ method: "getTransaction", params: [s ?? "1", TX_OPTS] })), 10, 8);
  todo.forEach((id, k) => {
    const keys = (txs[k]?.transaction.message.accountKeys ?? []).map((x) => (typeof x === "string" ? x : x.pubkey));
    const t = TRACK_PDAS.findIndex((p) => keys.includes(p));
    if (t >= 0) cache.set(id, TRACKS[t].id);
  });
}

async function readRaces(rpc: string, erRpc: string, ids: number[]): Promise<Map<number, RaceAcct>> {
  const out = new Map<number, RaceAcct>();
  if (!ids.length) return out;
  type Acc = { value: ({ owner: string; data: [string, string] } | null)[] };
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const [res] = await rpcBatch<Acc>(rpc, [{ method: "getMultipleAccounts", params: [part.map((id) => racePda(id).toBase58()), { encoding: "base64" }] }]);
    const onEr: number[] = [];
    res?.value.forEach((a, k) => {
      if (!a) return;
      if (a.owner === PROGRAM) { const r = decodeRace(b64(a.data[0])); if (r) out.set(part[k], r); }
      else onEr.push(part[k]); // delegated: the live copy is on the rollup
    });
    if (onEr.length) {
      const [er] = await rpcBatch<Acc>(erRpc, [{ method: "getMultipleAccounts", params: [onEr.map((id) => racePda(id).toBase58()), { encoding: "base64" }] }]);
      er?.value.forEach((a, k) => { const r = a && decodeRace(b64(a.data[0])); if (r) out.set(onEr[k], r); });
    }
  }
  return out;
}

/** Fold bet and claim events into one record per ticket (race, player, horse). */
async function assemble(rpc: string, erRpc: string, txs: { sig: string; tx: Tx | null }[], player: string | null,
  trackCache: Map<number, number>): Promise<Bet[]> {
  const bets = new Map<string, Bet>();
  const claims = new Map<string, { payout: bigint; sig: string }>();
  for (const { sig, tx } of txs) {
    if (!tx?.meta || tx.meta.err) continue;
    for (const e of eventsOf(tx.meta.logMessages ?? [])) {
      if (player && e.player !== player) continue;
      const key = `${e.raceId}:${e.player}:${e.horse}`;
      if (e.kind === "claim") { claims.set(key, { payout: e.lamports, sig }); continue; }
      const b = bets.get(key);
      if (b) { b.stake += e.lamports; if (tx.blockTime && (!b.betTs || tx.blockTime < b.betTs)) { b.betTs = tx.blockTime; b.betSig = sig; } continue; }
      bets.set(key, { raceId: e.raceId, horse: e.horse, player: e.player, trackId: null, runner: null, stake: e.lamports, payout: 0n,
        result: "pending", claimed: false, betTs: tx.blockTime, betSig: sig, claimSig: null, move: null });
    }
  }
  const list = [...bets.values()];
  const races = await readRaces(rpc, erRpc, [...new Set(list.map((b) => b.raceId))]);
  await tracksOfClosedRaces(rpc, [...new Set(list.filter((b) => !races.has(b.raceId)).map((b) => b.raceId))], trackCache);
  for (const b of list) {
    const r = races.get(b.raceId);
    const c = claims.get(`${b.raceId}:${b.player}:${b.horse}`);
    b.trackId = r ? r.trackId : trackCache.get(b.raceId) ?? null;
    b.runner = TRACKS.find((t) => t.id === b.trackId)?.runners[b.horse] ?? null;
    if (r) b.move = r.changePpm[b.horse] ?? null;
    if (c) {
      b.claimed = true; b.claimSig = c.sig; b.payout = c.payout;
      b.result = c.payout === 0n ? "lost" : c.payout === b.stake ? "refunded" : c.payout > b.stake ? "won" : "won";
    } else if (r) {
      const o = outcome(r, b.horse, b.stake);
      b.result = o.result; b.payout = o.payout;
    }
  }
  return list.sort((a, b) => (b.betTs ?? 0) - (a.betTs ?? 0) || b.raceId - a.raceId || a.horse - b.horse);
}

/** Every bet the player has placed, newest first. Reads up to `maxTx` of their transactions. */
export async function playerHistory(rpc: string, erRpc: string, player: string,
  opts: { maxTx?: number; trackCache?: Map<number, number>; onProgress?: (read: number) => void } = {}): Promise<Bet[]> {
  const maxTx = opts.maxTx ?? 1000;
  const sigs: string[] = [];
  let before: string | undefined;
  while (sigs.length < maxTx) {
    const [page] = await rpcBatch<{ signature: string; err: unknown }[]>(rpc, [{ method: "getSignaturesForAddress",
      params: [player, { limit: Math.min(1000, maxTx - sigs.length), ...(before ? { before } : {}) }] }]);
    if (!page?.length) break;
    page.forEach((s) => { if (!s.err) sigs.push(s.signature); });
    before = page[page.length - 1].signature;
    if (page.length < 1000) break;
  }
  const txs: { sig: string; tx: Tx | null }[] = [];
  for (let i = 0; i < sigs.length; i += 240) { // groups of 240 so the page can show progress
    const part = sigs.slice(i, i + 240);
    const res = await rpcBatch<Tx>(rpc, part.map((s) => ({ method: "getTransaction", params: [s, TX_OPTS] })), 20);
    part.forEach((sig, k) => txs.push({ sig, tx: res[k] }));
    opts.onProgress?.(txs.length);
  }
  return assemble(rpc, erRpc, txs, player, opts.trackCache ?? new Map());
}

/** One ticket's record, for a share link: from the ticket address's own history, so it still
 *  resolves after the ticket is claimed and closed. */
export async function ticketRecord(rpc: string, erRpc: string, raceId: number, player: string, horse: number): Promise<Bet | null> {
  const t = ticketPda(racePda(raceId), new PublicKey(player), horse).toBase58();
  const [list] = await rpcBatch<{ signature: string; err: unknown }[]>(rpc, [{ method: "getSignaturesForAddress", params: [t, { limit: 100 }] }]);
  const sigs = (list ?? []).filter((s) => !s.err).map((s) => s.signature);
  const res = await rpcBatch<Tx>(rpc, sigs.map((s) => ({ method: "getTransaction", params: [s, TX_OPTS] })));
  const bets = await assemble(rpc, erRpc, sigs.map((sig, k) => ({ sig, tx: res[k] })), player, new Map());
  return bets.find((b) => b.raceId === raceId && b.horse === horse) ?? null;
}

export interface Summary {
  bets: number; races: number; decided: number; wins: number; staked: bigint; returned: bigint; net: bigint;
  unclaimed: bigint; best: Bet | null;
}
export function summarize(bets: Bet[]): Summary {
  const done = bets.filter((b) => b.result !== "pending");
  const counted = done.filter((b) => b.result !== "refunded");
  const wins = counted.filter((b) => b.result === "won");
  const staked = counted.reduce((s, b) => s + b.stake, 0n);
  const returned = counted.reduce((s, b) => s + b.payout, 0n);
  const best = wins.reduce<Bet | null>((m, b) => (!m || b.payout - b.stake > m.payout - m.stake ? b : m), null);
  return {
    bets: bets.length, races: new Set(bets.map((b) => b.raceId)).size, decided: counted.length, wins: wins.length,
    staked, returned, net: returned - staked,
    unclaimed: done.filter((b) => !b.claimed).reduce((s, b) => s + b.payout, 0n), best,
  };
}

export interface RaceResult { changePpm: number[]; winnerMask: number; }
/**
 * Every runner's move and the winner(s) of a settled race. Read from the race account while it
 * exists, otherwise from the RaceFinished event of finish_race, which runs on the rollup and stays
 * in its history after the account on Solana is closed. Null for a race that never finished.
 */
export async function raceResult(rpc: string, erRpc: string, raceId: number): Promise<RaceResult | null> {
  const acct = (await readRaces(rpc, erRpc, [raceId])).get(raceId);
  if (acct?.status === "finished") return { changePpm: acct.changePpm, winnerMask: acct.winnerMask };
  if (acct && acct.status !== "running") return null;
  const [sigs] = await rpcBatch<{ signature: string; err: unknown }[]>(erRpc, [{ method: "getSignaturesForAddress", params: [racePda(raceId).toBase58(), { limit: 8 }] }]);
  const ok = (sigs ?? []).filter((s) => !s.err).map((s) => s.signature);
  const txs = await rpcBatch<Tx>(erRpc, ok.map((sig) => ({ method: "getTransaction", params: [sig, TX_OPTS] })));
  for (const tx of txs) {
    for (const l of tx?.meta?.logMessages ?? []) {
      if (!l.startsWith("Program data: ")) continue;
      const d = b64(l.slice(14));
      if (d.length < 65 || !same(d, DISC.raceFinished)) continue;
      const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
      if (Number(v.getBigUint64(8, true)) !== raceId) continue;
      return { winnerMask: d[16], changePpm: Array.from({ length: 6 }, (_, k) => Number(v.getBigInt64(17 + k * 8, true))) };
    }
  }
  return null;
}
