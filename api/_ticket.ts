// Shared by the share page and its preview image: one ticket's result, read from chain.
import { PublicKey } from "@solana/web3.js";
import { ticketRecord, raceResult, type Bet, type RaceResult } from "../client/history.js";
import { TRACKS } from "../client/tracks.js";

const BASE_RPC = "https://rpc.magicblock.app/devnet";
const ER_RPC = "https://devnet-as.magicblock.app";

export function parse(url: URL): { raceId: number; player: string; horse: number } | null {
  const raceId = Number(url.searchParams.get("r")), horse = Number(url.searchParams.get("h"));
  const p = url.searchParams.get("p") ?? "";
  if (!Number.isSafeInteger(raceId) || raceId < 0 || !Number.isInteger(horse) || horse < 0 || horse > 5) return null;
  try { return { raceId, player: new PublicKey(p).toBase58(), horse }; } catch { return null; }
}

export const lookup = (q: { raceId: number; player: string; horse: number }) => ticketRecord(BASE_RPC, ER_RPC, q.raceId, q.player, q.horse);
/** The ticket plus the whole field's result, fetched together. */
export const lookupWithRace = async (q: { raceId: number; player: string; horse: number }): Promise<{ bet: Bet | null; race: RaceResult | null }> => {
  const [bet, race] = await Promise.all([lookup(q).catch(() => null), raceResult(BASE_RPC, ER_RPC, q.raceId).catch(() => null)]);
  return { bet, race };
};

const LAMPORTS = 1e9;
export const sol = (l: bigint) => {
  const n = Number(l < 0n ? -l : l) / LAMPORTS;
  return n >= 100 ? n.toFixed(1) : n >= 1 ? n.toFixed(2) : n.toFixed(3).replace(/0$/, "");
};
export const mult = (b: Bet) => (b.stake > 0n ? Number((b.payout * 100n) / b.stake) / 100 : 0);
export const movePct = (ppm: number) => `${ppm >= 0 ? "+" : ""}${(ppm / 10_000).toFixed(3)}%`;
export const trackName = (b: Bet) => TRACKS.find((t) => t.id === b.trackId)?.name ?? "Tremor";

/** Headline and one-line description, worded per result. */
export function words(b: Bet) {
  const sym = b.runner?.symbol ?? "a runner";
  const move = b.move !== null && b.result !== "pending" ? ` ${sym} moved ${movePct(b.move)} in 60 seconds.` : "";
  if (b.result === "won") return {
    title: `Won ${sol(b.payout - b.stake)} SOL backing ${sym} · Tremor`,
    desc: `Race #${b.raceId} on the ${trackName(b)} track paid ${mult(b).toFixed(2)}x.${move} Settled on Solana.`,
  };
  if (b.result === "lost") return { title: `Backed ${sym} in race #${b.raceId} · Tremor`, desc: `Not this time.${move} Six tokens race for sixty seconds on live prices.` };
  if (b.result === "refunded") return { title: `Race #${b.raceId}: stake refunded · Tremor`, desc: "No contest, every ticket refunded in full." };
  return { title: `Backing ${sym} in race #${b.raceId} · Tremor`, desc: "Six tokens race for sixty seconds on live prices. The biggest move takes the pot." };
}
