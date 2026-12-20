// Shared Token Derby client: addresses, PDAs, oracle decoding and payout math.
// Used by both the keeper (Node) and the web app (browser).
import { AnchorProvider, Program, BN, type Wallet } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import idl from "./idl.json";
import type { TokenDerby } from "./idl-types";

export const PROGRAM_ID = new PublicKey((idl as { address: string }).address);
export const ORACLE_PROGRAM_ID = new PublicKey("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd");

export const BASE_RPC = "https://rpc.magicblock.app/devnet";
export const BASE_WS = "wss://rpc.magicblock.app/devnet";
export const ER_RPC = "https://devnet-as.magicblock.app";
export const ER_WS = "wss://devnet-as.magicblock.app";
export const ROUTER_RPC = "https://devnet-router.magicblock.app";
/** devnet-as validator identity: the race is pinned here so it runs next to the feeds we read. */
export const ER_VALIDATOR = new PublicKey("MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57");

export interface HorseInfo {
  symbol: string;
  feed: PublicKey;
  /** |exponent| from pyth_lazer_list.json (display only; % change ignores it). */
  decimals: number;
  color: string;
  silks: string;
}

const pk = (s: string) => new PublicKey(s);
const H = (symbol: string, feed: string, decimals: number, color: string, silks: string): HorseInfo =>
  ({ symbol, feed: pk(feed), decimals, color, silks });

export interface TrackInfo {
  id: number;
  key: string;
  name: string;
  blurb: string;
  /** Feeds only publish while their market is open (US stocks, metals). */
  marketHours?: boolean;
  runners: HorseInfo[];
}

/** Baskets. Feed PDAs = ["price_feed","pyth-lazer",<lazer id>] under the oracle program;
 *  every crypto feed here was polled live on devnet-as on 2026-12-20. */
export const TRACKS: TrackInfo[] = [
  { id: 0, key: "majors", name: "Majors", blurb: "The big six of crypto", runners: [
    H("BTC", "71wtTRDY8Gxgw56bXFt2oc6qeAbTxzStdNiC425Z51sr", 8, "#F7931A", "●"),
    H("ETH", "5vaYr1hpv8yrSpu8w3K95x22byYxUJCCNCSYJtqVWPvG", 8, "#627EEA", "▲"),
    H("SOL", "ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu", 8, "#9945FF", "◆"),
    H("XRP", "6ghNHfjf5YP1aKtpAfdHK1KrtKEm5Ww6SaDffDTxf5xX", 8, "#4E9BFF", "✕"),
    H("SUI", "5WLZBMYdJ9PyNLEVxUumz9XZ11446L6dEPHGkPGehJ2j", 8, "#6FBCF0", "◗"),
    H("HYPE", "CxEkVoCUwSAprvAhdWRPH63JeioQVNDtyZYEMRXuLu6x", 8, "#50D2C1", "≈"),
  ] },
  { id: 1, key: "memes", name: "Memes", blurb: "Pure chaos, biggest swings", runners: [
    H("BONK", "4WWpu2fva3uZjmZS95fezYFfoydmYi3PU7ApnqG9cYss", 10, "#FF5C00", "★"),
    H("WIF", "Cy6KSY9DCcJ5HiKL3H4ir6XiSC1PczCCJj7LEe9Y8A7x", 8, "#C49A6C", "■"),
    H("PEPE", "4vNPKfsD743Qixa993s4woso36m69H3uuqcnj6GMdH7x", 10, "#4C9A2A", "◉"),
    H("DOGE", "Gi5NTTpv9bzBQTgjKyqczJPtSbH1ojebLFgRrP3JKZYZ", 8, "#C2A633", "Ð"),
    H("FART", "CVFcoSKcJZGMDv9xJWNERXxHjs7KcT3RYBPLCHdG2Jok", 8, "#E8618C", "~"),
    H("PENGU", "4guYu7di8tSfFgt7hWntxr2v4ZJLf6yp4X8Dq7ECEbqW", 8, "#7AB8FF", "▼"),
  ] },
  { id: 2, key: "solana", name: "Solana", blurb: "Ecosystem tokens head to head", runners: [
    H("SOL", "ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu", 8, "#9945FF", "◆"),
    H("JUP", "G2kZYbT2e2qig54RH8FY6G5ihq1QsxTZsNVuAZMV7AW2", 8, "#19C37D", "✚"),
    H("JTO", "G27CrnbG37qfRH15eaXbPtNQ48VagMttoJQBarpRK5nc", 8, "#8FD3C4", "▣"),
    H("RAY", "uXugBZDXUvFnBYF5Yizrf8TqfxsgnKBXWEEDZRC3ZtY", 8, "#C200FB", "✦"),
    H("PYTH", "8s2NFDX4KSoFPndkajFmWAjGhG7hhH1qnkLu4EMZqzHF", 8, "#B58CFF", "ψ"),
    H("DRIFT", "C2kx6UftgvUYF3ZsTTGnMCvT8GmbK79ZpDtoGr9yCWWz", 8, "#E5C07B", "⌁"),
  ] },
  { id: 3, key: "wallst", name: "Wall St", blurb: "Stocks and metals, market hours only", marketHours: true, runners: [
    H("AAPL", "B3P5AnSryJKeMk3FZcXsmpKVqoNmGYQE1rfE5KaoZNt1", 5, "#D9D9D9", "A"),
    H("NVDA", "3AD13yFytFWiLQbcGsnEXDeWZ9GZezSx6Y3NqZRoJMaC", 5, "#76B900", "N"),
    H("TSLA", "8L7ccCxTBZaLsMMdhAod5fFnpdEWGSDPW4y1td7y3y8N", 5, "#E82127", "T"),
    H("GOLD", "9Eko45pM9kMQpz9N5d6Rcki8FMKUeyFb1tWhvixhBHBn", 5, "#E3B341", "Au"),
    H("SILVER", "EB7efVhxL25Jthxf6jJyzFdbJnRvsvJ2CurdRxyGucmS", 5, "#B8C2CC", "Ag"),
  ] },
];

/** The lineup of the track being shown. A live ES binding: reassigned by setTrack, and the app
 *  remounts on track change, so every reader sees one consistent lineup. */
export let LINEUP: HorseInfo[] = TRACKS[0].runners;
export let TRACK: TrackInfo = TRACKS[0];
export function setTrack(id: number) {
  TRACK = TRACKS.find((t) => t.id === id) ?? TRACKS[0];
  LINEUP = TRACK.runners;
}
export const NUM_HORSES = 6;

const enc = new TextEncoder();
const u64le = (n: number | bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
};

export const configPda = () => PublicKey.findProgramAddressSync([enc.encode("config")], PROGRAM_ID)[0];
export const trackPda = (id: number) =>
  PublicKey.findProgramAddressSync([enc.encode("track"), Uint8Array.of(id)], PROGRAM_ID)[0];
export const racePda = (id: number | bigint) =>
  PublicKey.findProgramAddressSync([enc.encode("race"), u64le(id)], PROGRAM_ID)[0];
export const vaultPda = (race: PublicKey) =>
  PublicKey.findProgramAddressSync([enc.encode("vault"), race.toBytes()], PROGRAM_ID)[0];
export const ticketPda = (race: PublicKey, player: PublicKey, horse: number) =>
  PublicKey.findProgramAddressSync(
    [enc.encode("ticket"), race.toBytes(), player.toBytes(), Uint8Array.of(horse)],
    PROGRAM_ID,
  )[0];

export function makeProgram(connection: Connection, wallet: Wallet): Program<TokenDerby> {
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed", skipPreflight: false });
  return new Program<TokenDerby>(idl as TokenDerby, provider);
}

/** Read-only program (no signing) for decoding accounts. */
export function readOnlyProgram(connection: Connection): Program<TokenDerby> {
  const dummy = {
    publicKey: PublicKey.default,
    signTransaction: async () => { throw new Error("read-only"); },
    signAllTransactions: async () => { throw new Error("read-only"); },
  } as unknown as Wallet;
  return makeProgram(connection, dummy);
}

// ───────── oracle feed decoding (layout verified on chain 2026-12-20) ─────────
export interface FeedPrice { price: bigint; decimals: number; publishTime: number; postedSlot: bigint }
export function decodeFeed(data: Uint8Array): FeedPrice | null {
  if (data.length < 141) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    price: v.getBigInt64(73, true),
    decimals: Math.abs(v.getInt32(89, true)),
    publishTime: Number(v.getBigInt64(93, true)),
    postedSlot: v.getBigUint64(125, true),
  };
}
/** Uses the feed account's own decimals (verified sane for crypto, stock and metal feeds). */
export const feedToNumber = (p: FeedPrice, _decimals?: number) => Number(p.price) / 10 ** p.decimals;

// ───────── race state helpers ─────────
export type RaceStatusName = "betting" | "running" | "finished" | "cancelled";
export function statusName(s: Record<string, unknown>): RaceStatusName {
  return Object.keys(s)[0] as RaceStatusName;
}
export const toNum = (x: BN | number | bigint) => (typeof x === "number" ? x : Number(x.toString()));

/** ppm change, mirroring scoring::change_ppm (truncates toward zero). */
export function changePpm(start: bigint, now: bigint): number {
  if (start <= 0n || now <= 0n) return 0;
  return Number(((now - start) * 1_000_000n) / start);
}

export function winnerMask(ppm: number[]): number {
  const best = Math.max(...ppm);
  return ppm.reduce((m, p, i) => (p === best ? m | (1 << i) : m), 0);
}

export function feeOf(total: bigint, feeBps: number) { return (total * BigInt(feeBps)) / 10_000n; }

/** Decimal odds shown during betting: net pot / pool on that horse. */
export function oddsFor(pools: bigint[], horse: number, feeBps: number): number | null {
  const total = pools.reduce((a, b) => a + b, 0n);
  if (pools[horse] === 0n || total === 0n) return null;
  const net = total - feeOf(total, feeBps);
  return Number((net * 1000n) / pools[horse]) / 1000;
}

export type TicketOutcome = { kind: "refund" | "win"; amount: bigint } | { kind: "lose" };
export function ticketOutcome(pools: bigint[], total: bigint, feeBps: number, mask: number, horse: number, amount: bigint): TicketOutcome {
  const withBets = pools.filter((p) => p > 0n).length;
  const wp = pools.reduce((s, p, i) => (mask & (1 << i) ? s + p : s), 0n);
  if (wp === 0n || withBets < 2) return { kind: "refund", amount };
  if (!(mask & (1 << horse))) return { kind: "lose" };
  return { kind: "win", amount: (amount * (total - feeOf(total, feeBps))) / wp };
}

/** MagicBlock router: where (if anywhere) an account is delegated. */
export async function delegationStatus(account: PublicKey): Promise<{ isDelegated: boolean; fqdn?: string }> {
  const res = await fetch(ROUTER_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getDelegationStatus", params: [account.toBase58()] }),
  });
  const j = await res.json();
  return j.result ?? { isDelegated: false };
}

export const LAMPORTS = 1_000_000_000;
export const fmtSol = (l: bigint | number) => (Number(l) / LAMPORTS).toFixed(Number(l) % 1e7 === 0 ? 2 : 3);
export { BN };
