// Devnet test of the two exits that refund a stuck race:
//   1. cancel_race on Solana (admin, race never delegated)
//   2. abort_race on the ER (race delegated but never started; permissionless after the timeout)
// Each case: a bot bets, the race is cancelled, the bot claims a full refund. Takes ~4 minutes.
// Run with: npx tsx keeper/test-recovery.ts   (do not run while the keeper is running)
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, Keypair, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { Wallet } from "@coral-xyz/anchor";
import {
  BASE_RPC, ER_RPC, ER_VALIDATOR, LINEUP, PROGRAM_ID, BN, configPda, racePda, vaultPda, ticketPda,
  makeProgram, statusName, toNum,
} from "../client/derby";

const ABORT_GRACE_SECS = 180;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wallet = (kp: Keypair): Wallet => ({
  publicKey: kp.publicKey, payer: kp,
  signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]); else tx.partialSign(kp); return tx;
  },
  signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => {
    for (const tx of txs) { if (tx instanceof VersionedTransaction) tx.sign([kp]); else tx.partialSign(kp); } return txs;
  },
}) as Wallet;

const here = dirname(fileURLToPath(import.meta.url));
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(homedir(), ".config/solana/id.json"), "utf8"))));
const bot = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(here, ".bots.json"), "utf8"))[0]));
const baseConn = new Connection(BASE_RPC, "confirmed");
const erConn = new Connection(ER_RPC, "confirmed");
const base = makeProgram(baseConn, wallet(admin));
const er = makeProgram(erConn, wallet(admin));
const botP = makeProgram(baseConn, wallet(bot));
let failures = 0;
const check = (ok: boolean, what: string) => { log(ok ? "  PASS" : "  FAIL", what); if (!ok) failures++; };

async function setShortConfig(betSecs: number, raceSecs: number) {
  const cfg = await base.account.config.fetch(configPda());
  await base.methods.updateConfig({
    treasury: cfg.treasury, feeBps: cfg.feeBps, betSecs, raceSecs, maxAgeS: cfg.maxAgeS, minBet: cfg.minBet, horses: cfg.horses,
  }).accountsPartial({ admin: admin.publicKey, config: configPda() }).rpc();
}

async function newRaceWithBet(horse: number) {
  const id = toNum((await base.account.config.fetch(configPda())).nextRaceId);
  const race = racePda(id);
  await base.methods.createRace().accountsPartial({ payer: admin.publicKey, config: configPda(), race, vault: vaultPda(race) }).rpc();
  await botP.methods.placeBet(horse, new BN(20_000_000)).accountsPartial({
    player: bot.publicKey, config: configPda(), race, vault: vaultPda(race), ticket: ticketPda(race, bot.publicKey, horse),
  }).rpc();
  return { id, race };
}

async function claimRefund(id: number, horse: number) {
  const race = racePda(id);
  const before = await baseConn.getBalance(bot.publicKey);
  await botP.methods.claim().accountsPartial({ player: bot.publicKey, race, vault: vaultPda(race), ticket: ticketPda(race, bot.publicKey, horse) }).rpc();
  const after = await baseConn.getBalance(bot.publicKey);
  check(after - before >= 20_000_000, `refund of 0.02 SOL received (delta ${(after - before) / 1e9} SOL incl. ticket rent, minus tx fee)`);
}

async function main() {
  const original = await base.account.config.fetch(configPda());
  await setShortConfig(5, 5);

  log("case 1: admin cancel_race on Solana");
  const c1 = await newRaceWithBet(2);
  await base.methods.cancelRace().accountsPartial({ caller: admin.publicKey, config: configPda(), race: c1.race }).rpc();
  check(statusName((await base.account.race.fetch(c1.race)).status) === "cancelled", `race #${c1.id} is Cancelled`);
  await claimRefund(c1.id, 2);

  log("case 2: delegated but never started → abort_race on the ER after the timeout");
  const c2 = await newRaceWithBet(4);
  const r2 = await base.account.race.fetch(c2.race);
  while (now() < toNum(r2.betCloseTs) + 1) await sleep(500);
  await base.methods.delegateRace(new BN(c2.id)).accountsPartial({ payer: admin.publicKey, race: c2.race })
    .remainingAccounts([{ pubkey: ER_VALIDATOR, isSigner: false, isWritable: false }]).rpc();
  for (let i = 0; i < 40; i++) { const info = await erConn.getAccountInfo(c2.race).catch(() => null); if (info?.owner.equals(PROGRAM_ID)) break; await sleep(500); }
  let earlyErr = "";
  try {
    await er.methods.abortRace().accountsPartial({ payer: admin.publicKey, race: c2.race }).rpc();
  } catch (e) {
    earlyErr = `${(e as Error)?.constructor?.name}: ${String((e as Error)?.message ?? e)} ${JSON.stringify((e as { logs?: string[] })?.logs ?? [])}`;
  }
  // The property that matters: an early abort must not change the race.
  const afterEarly = await er.account.race.fetch(c2.race);
  check(statusName(afterEarly.status) === "betting", `early abort left the race untouched on the ER (status ${statusName(afterEarly.status)})`);
  log("  early abort error:", earlyErr.slice(0, 300) || "(none thrown)");
  const deadline = toNum(r2.betCloseTs) + r2.raceSecs + ABORT_GRACE_SECS;
  log(`  waiting ${deadline - now()} s for the abort window…`);
  while (now() < deadline + 3) await sleep(1000);
  await er.methods.abortRace().accountsPartial({ payer: admin.publicKey, race: c2.race }).rpc();
  let settled = false;
  for (let i = 0; i < 90 && !settled; i++) {
    const info = await baseConn.getAccountInfo(c2.race);
    if (info?.owner.equals(PROGRAM_ID) && statusName((await base.account.race.fetch(c2.race)).status) === "cancelled") settled = true;
    else await sleep(1000);
  }
  check(settled, `race #${c2.id} settled back on Solana as Cancelled`);
  if (settled) await claimRefund(c2.id, 4);

  await setShortConfig(original.betSecs, original.raceSecs);
  log(failures ? `${failures} check(s) failed` : "all recovery checks passed");
  void LINEUP;
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
