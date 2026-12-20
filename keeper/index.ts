// Token Derby keeper: runs races back to back.
//   create_race (base) → wait for betting to close → delegate_race (base)
//   → start_race / tick every second / finish_race (ER) → wait for settlement → sweep_fee (base)
// Usage: npm run keeper -- [--races N] [--bots N] [--bet-secs S] [--race-secs S] [--once]
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, VersionedTransaction, sendAndConfirmTransaction,
} from "@solana/web3.js";
import type { Wallet } from "@coral-xyz/anchor";
import {
  BASE_RPC, ER_RPC, ER_VALIDATOR, LINEUP, NUM_HORSES, PROGRAM_ID, BN, LAMPORTS,
  configPda, racePda, vaultPda, ticketPda, makeProgram, statusName, toNum, fmtSol, delegationStatus,
} from "../client/derby";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name: string, dflt?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? "true") : dflt;
};
const RACES = Number(arg("races", "0")); // 0 = forever
const BOTS = Number(arg("bots", "0"));
const BET_SECS = Number(arg("bet-secs", "60"));
const RACE_SECS = Number(arg("race-secs", "60"));
const FEE_BPS = 200;
const ABORT_GRACE_SECS = 180; // mirrors programs/token-derby/src/constants.rs
const MIN_BET = 0.01 * LAMPORTS;
const KEYPAIR = arg("keypair", join(homedir(), ".config/solana/id.json"))!;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const baseTx = (s: string) => `https://explorer.solana.com/tx/${s}?cluster=devnet`;
const erTx = (s: string) =>
  `https://explorer.solana.com/tx/${s}?cluster=custom&customUrl=${encodeURIComponent(ER_RPC)}`;

function walletFrom(kp: Keypair): Wallet {
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => {
      if (tx instanceof VersionedTransaction) tx.sign([kp]); else tx.partialSign(kp);
      return tx;
    },
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => {
      for (const tx of txs) { if (tx instanceof VersionedTransaction) tx.sign([kp]); else tx.partialSign(kp); }
      return txs;
    },
  } as Wallet;
}

const keeper = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(KEYPAIR, "utf8"))));
const baseConn = new Connection(BASE_RPC, "confirmed");
const erConn = new Connection(ER_RPC, "confirmed");
const base = makeProgram(baseConn, walletFrom(keeper));
const er = makeProgram(erConn, walletFrom(keeper));
const feeds = LINEUP.map((h) => ({ pubkey: h.feed, isSigner: false, isWritable: false }));

async function retry<T>(label: string, fn: () => Promise<T>, tries = 8, waitMs = 1500): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) {
      last = e;
      const msg = String((e as Error)?.message ?? e).split("\n")[0];
      log(`  ${label} failed (${i + 1}/${tries}): ${msg.slice(0, 160)}`);
      await sleep(waitMs);
    }
  }
  throw last;
}

async function ensureConfig() {
  const cfg = configPda();
  const params = {
    treasury: keeper.publicKey,
    feeBps: FEE_BPS,
    betSecs: BET_SECS,
    raceSecs: RACE_SECS,
    maxAgeS: 5,
    minBet: new BN(MIN_BET),
    horses: LINEUP.map((h) => ({
      feed: h.feed,
      symbol: Array.from(new TextEncoder().encode(h.symbol.padEnd(8, "\0"))).slice(0, 8),
    })),
  };
  const existing = await base.account.config.fetchNullable(cfg);
  if (!existing) {
    const sig = await base.methods.initConfig(params).accountsPartial({ admin: keeper.publicKey, config: cfg }).rpc();
    log("config initialised", baseTx(sig));
  } else if (existing.betSecs !== BET_SECS || existing.raceSecs !== RACE_SECS ||
             existing.horses.some((h, i) => !h.feed.equals(LINEUP[i].feed))) {
    const sig = await base.methods.updateConfig(params).accountsPartial({ admin: keeper.publicKey, config: cfg }).rpc();
    log("config updated", baseTx(sig));
  }
  return base.account.config.fetch(cfg);
}

// ───────── demo bots ─────────
const BOTS_FILE = join(here, ".bots.json");
function loadBots(n: number): Keypair[] {
  const saved: number[][] = existsSync(BOTS_FILE) ? JSON.parse(readFileSync(BOTS_FILE, "utf8")) : [];
  while (saved.length < n) saved.push(Array.from(Keypair.generate().secretKey));
  writeFileSync(BOTS_FILE, JSON.stringify(saved));
  return saved.slice(0, n).map((s) => Keypair.fromSecretKey(Uint8Array.from(s)));
}
async function fundBots(bots: Keypair[]) {
  for (const b of bots) {
    const bal = await baseConn.getBalance(b.publicKey);
    if (bal < 0.1 * LAMPORTS) {
      const tx = new Transaction().add(SystemProgram.transfer({
        fromPubkey: keeper.publicKey, toPubkey: b.publicKey, lamports: 0.3 * LAMPORTS - bal,
      }));
      await sendAndConfirmTransaction(baseConn, tx, [keeper]);
      log(`  funded bot ${b.publicKey.toBase58().slice(0, 6)}…`);
    }
  }
}
async function botBets(bots: Keypair[], raceId: number, closeTs: number) {
  const race = racePda(raceId);
  for (const b of bots) {
    if (now() >= closeTs - 3) break;
    const horse = Math.floor(Math.random() * NUM_HORSES);
    const amount = new BN((1 + Math.floor(Math.random() * 5)) * MIN_BET);
    const p = makeProgram(baseConn, walletFrom(b));
    try {
      await p.methods.placeBet(horse, amount).accountsPartial({
        player: b.publicKey, config: configPda(), race, vault: vaultPda(race),
        ticket: ticketPda(race, b.publicKey, horse),
      }).rpc();
      log(`  bot ${b.publicKey.toBase58().slice(0, 4)} backs ${LINEUP[horse].symbol} for ${fmtSol(toNum(amount))} SOL`);
    } catch (e) { log("  bot bet failed:", String(e).slice(0, 120)); }
    await sleep(1500 + Math.random() * 3000);
  }
}
async function botClaims(bots: Keypair[], raceId: number) {
  const race = racePda(raceId);
  for (const b of bots) {
    const p = makeProgram(baseConn, walletFrom(b));
    for (let h = 0; h < NUM_HORSES; h++) {
      const t = ticketPda(race, b.publicKey, h);
      if (!(await baseConn.getAccountInfo(t))) continue;
      try {
        await p.methods.claim().accountsPartial({ player: b.publicKey, race, vault: vaultPda(race), ticket: t }).rpc();
      } catch (e) { log("  bot claim failed:", String(e).slice(0, 120)); }
    }
  }
}

// ───────── one race ─────────
async function runRace(bots: Keypair[]) {
  const cfg = await base.account.config.fetch(configPda());
  const raceId = toNum(cfg.nextRaceId);
  const race = racePda(raceId);
  const sigCreate = await retry("create_race", () =>
    base.methods.createRace().accountsPartial({
      payer: keeper.publicKey, config: configPda(), race, vault: vaultPda(race),
    }).rpc());
  let r = await base.account.race.fetch(race);
  const closeTs = toNum(r.betCloseTs);
  log(`🏇 race #${raceId} open for betting until ${new Date(closeTs * 1000).toISOString().slice(11, 19)}`, baseTx(sigCreate));

  if (bots.length) await botBets(bots, raceId, closeTs);
  while (now() < closeTs + 1) await sleep(500);

  r = await base.account.race.fetch(race);
  log(`  betting closed: ${r.tickets} tickets, pot ${fmtSol(toNum(r.totalPool))} SOL`);

  const sigDel = await retry("delegate_race", () =>
    base.methods.delegateRace(new BN(raceId))
      .accountsPartial({ payer: keeper.publicKey, race })
      .remainingAccounts([{ pubkey: ER_VALIDATOR, isSigner: false, isWritable: false }])
      .rpc());
  log("  race delegated to the ER", baseTx(sigDel));

  // Wait until the ER sees the account (owned by our program there).
  for (let i = 0; i < 40; i++) {
    const info = await erConn.getAccountInfo(race).catch(() => null);
    if (info?.owner.equals(PROGRAM_ID)) break;
    await sleep(500);
  }
  const ds = await delegationStatus(race).catch(() => ({ isDelegated: false }));
  log("  router delegation status:", JSON.stringify(ds));

  const sigStart = await retry("start_race", () =>
    er.methods.startRace().accountsPartial({ caller: keeper.publicKey, race }).remainingAccounts(feeds).rpc());
  r = await er.account.race.fetch(race);
  const endTs = toNum(r.endTs);
  log("  🔔 and they're off!", erTx(sigStart));

  let ticks = 0;
  while (now() < endTs) {
    const t0 = Date.now();
    try {
      await er.methods.tick().accountsPartial({ caller: keeper.publicKey, race }).remainingAccounts(feeds).rpc();
      ticks++;
      if (ticks % 10 === 0) {
        const s = await er.account.race.fetch(race);
        const board = s.changePpm.map((p, i) => [LINEUP[i].symbol, toNum(p)] as const).sort((a, b) => b[1] - a[1]);
        log("  " + board.map(([sym, p]) => `${sym} ${(p / 1e4).toFixed(4)}%`).join(" | "));
      }
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (!msg.includes("RaceOver")) log("  tick failed:", msg.split("\n")[0].slice(0, 140));
    }
    await sleep(Math.max(0, 1000 - (Date.now() - t0)));
  }

  const sigFinish = await retry("finish_race", () =>
    er.methods.finishRace().accountsPartial({ payer: keeper.publicKey, race }).remainingAccounts(feeds).rpc(), 30, 1000);
  log(`  📸 photo finish after ${ticks} ticks`, erTx(sigFinish));

  // Wait for the commit+undelegate to land on base.
  let settled = null as Awaited<ReturnType<typeof base.account.race.fetch>> | null;
  for (let i = 0; i < 120 && !settled; i++) {
    const info = await baseConn.getAccountInfo(race);
    if (info?.owner.equals(PROGRAM_ID)) {
      const s = await base.account.race.fetch(race);
      if (statusName(s.status) === "finished" || statusName(s.status) === "cancelled") settled = s;
    }
    if (!settled) await sleep(1000);
  }
  if (!settled) throw new Error(`race #${raceId} did not settle on base within 120 s`);

  const winners = LINEUP.filter((_, i) => settled!.winnerMask & (1 << i)).map((h) => h.symbol);
  const result = {
    raceId, race: race.toBase58(), winners,
    changePpm: Object.fromEntries(settled.changePpm.map((p, i) => [LINEUP[i].symbol, toNum(p)])),
    pools: Object.fromEntries(settled.pools.map((p, i) => [LINEUP[i].symbol, toNum(p)])),
    totalPool: toNum(settled.totalPool), tickets: settled.tickets, ticks,
    sigs: { create: sigCreate, delegate: sigDel, start: sigStart, finish: sigFinish },
  };
  appendFileSync(join(here, "races.jsonl"), JSON.stringify(result) + "\n");
  log(`  🏆 ${winners.join(" & ")} wins race #${raceId} — settled on Solana`);

  try {
    const sig = await base.methods.sweepFee().accountsPartial({
      admin: keeper.publicKey, config: configPda(), treasury: keeper.publicKey, race, vault: vaultPda(race),
    }).rpc();
    log("  fee swept", baseTx(sig));
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (!msg.includes("NoFee")) log("  sweep_fee:", msg.split("\n")[0].slice(0, 140));
  }
  // Claim this race, and retry any bot tickets left over from earlier races (e.g. a devnet timeout).
  if (bots.length) for (const id of [raceId, raceId - 1, raceId - 2]) if (id >= 0) await botClaims(bots, id);
}

/** A race that failed mid-way: return it to Solana as Cancelled so every ticket refunds. */
async function recover(raceId: number) {
  const race = racePda(raceId);
  const baseInfo = await baseConn.getAccountInfo(race);
  if (!baseInfo) return;
  if (baseInfo.owner.equals(PROGRAM_ID)) {
    const r = await base.account.race.fetch(race);
    if (statusName(r.status) !== "betting") return;
    const sig = await retry("cancel_race", () =>
      base.methods.cancelRace().accountsPartial({ caller: keeper.publicKey, config: configPda(), race }).rpc());
    log(`  race #${raceId} cancelled on Solana (refunds open)`, baseTx(sig));
    return;
  }
  // Still delegated: abort on the ER once the timeout has passed.
  const r = await er.account.race.fetch(race);
  const deadline = toNum(r.betCloseTs) + r.raceSecs + ABORT_GRACE_SECS;
  log(`  race #${raceId} stuck on the ER; aborting after ${new Date(deadline * 1000).toISOString().slice(11, 19)}`);
  while (now() < deadline + 2) await sleep(1000);
  const sig = await retry("abort_race", () =>
    er.methods.abortRace().accountsPartial({ payer: keeper.publicKey, race }).rpc(), 10, 2000);
  log(`  race #${raceId} aborted and returned to Solana (refunds open)`, erTx(sig));
}

async function main() {
  log(`keeper ${keeper.publicKey.toBase58()} · program ${PROGRAM_ID.toBase58()}`);
  log(`balance ${fmtSol(await baseConn.getBalance(keeper.publicKey))} SOL`);
  await ensureConfig();
  const bots = loadBots(BOTS);
  if (bots.length) await fundBots(bots);
  for (let n = 0; RACES === 0 || n < RACES; n++) {
    let id = -1;
    try { id = toNum((await base.account.config.fetch(configPda())).nextRaceId); } catch (e) { log("rpc error, retrying in 10 s:", String((e as Error)?.message ?? e).split("\n")[0]); await sleep(10000); n--; continue; }
    try { await runRace(bots); } catch (e) {
      log("race failed:", String((e as Error)?.message ?? e).split("\n")[0]);
      try {
        const latest = toNum((await base.account.config.fetch(configPda())).nextRaceId) - 1;
        if (latest >= id) await recover(latest);
      } catch (e2) { log("recovery failed:", e2); }
    }
    if (arg("once")) break;
    await sleep(5000);
  }
}

process.on("unhandledRejection", (e) => log("unhandled (ignored):", String((e as Error)?.message ?? e).split("\n")[0]));
main().catch((e) => { console.error(e); process.exit(1); });
