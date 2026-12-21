// Tremor keeper: runs races back to back on every track (basket) at once.
//   create_race (base) → wait for betting to close → delegate_race (base)
//   → start_race / tick every second / finish_race (ER) → wait for settlement → sweep_fee (base)
// Usage: npm run keeper -- [--races N] [--bots N] [--bet-secs S] [--race-secs S] [--once]
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { startHistory, handleHistory } from "./history";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, VersionedTransaction, sendAndConfirmTransaction,
} from "@solana/web3.js";
import type { Wallet } from "@coral-xyz/anchor";
import {
  BASE_RPC, ER_RPC, ER_VALIDATOR, NUM_HORSES, PROGRAM_ID, BN, LAMPORTS, TRACKS, type TrackInfo,
  configPda, racePda, vaultPda, ticketPda, trackPda, makeProgram, statusName, toNum, fmtSol, delegationStatus, decodeFeed,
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

// On a host, KEEPER_KEY holds the keypair JSON (a secret env var) instead of a file.
const keeper = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(process.env.KEEPER_KEY ?? readFileSync(KEYPAIR, "utf8"))));
const baseConn = new Connection(BASE_RPC, "confirmed");
const erConn = new Connection(ER_RPC, "confirmed");
const base = makeProgram(baseConn, walletFrom(keeper));
const er = makeProgram(erConn, walletFrom(keeper));
const feedsOf = (t: TrackInfo) => t.runners.map((h) => ({ pubkey: h.feed, isSigner: false, isWritable: false }));
const ONLY = arg("tracks")?.split(",").map(Number); // e.g. --tracks 0,1
const ACTIVE = TRACKS.filter((t) => !ONLY || ONLY.includes(t.id));
const sym8 = (s: string) => Array.from(new TextEncoder().encode(s.padEnd(8, "\0"))).slice(0, 8);
const name16 = (s: string) => Array.from(new TextEncoder().encode(s.padEnd(16, "\0"))).slice(0, 16);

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
    // Config's own lineup is unused since tracks exist; it keeps the first track's runners.
    horses: TRACKS[0].runners.map((h) => ({ feed: h.feed, symbol: sym8(h.symbol) })),
  };
  const existing = await base.account.config.fetchNullable(cfg);
  if (!existing) {
    const sig = await base.methods.initConfig(params).accountsPartial({ admin: keeper.publicKey, config: cfg }).rpc();
    log("config initialised", baseTx(sig));
  } else if (existing.betSecs !== BET_SECS || existing.raceSecs !== RACE_SECS) {
    const sig = await base.methods.updateConfig(params).accountsPartial({ admin: keeper.publicKey, config: cfg }).rpc();
    log("config updated", baseTx(sig));
  }
  return base.account.config.fetch(cfg);
}

async function ensureTracks() {
  for (const t of TRACKS) {
    const horses = Array.from({ length: NUM_HORSES }, (_, i) => t.runners[i]
      ? { feed: t.runners[i].feed, symbol: sym8(t.runners[i].symbol) }
      : { feed: PublicKey.default, symbol: sym8("") });
    const params = { name: name16(t.name), numHorses: t.runners.length, horses, paused: false };
    const pda = trackPda(t.id);
    const existing = await base.account.track.fetchNullable(pda);
    if (!existing) {
      const sig = await base.methods.initTrack(t.id, params).accountsPartial({ admin: keeper.publicKey, config: configPda(), track: pda }).rpc();
      log(`track ${t.id} ${t.name} created`, baseTx(sig));
    } else if (existing.numHorses !== t.runners.length || t.runners.some((h, i) => !existing.horses[i].feed.equals(h.feed))) {
      const sig = await base.methods.updateTrack(params).accountsPartial({ admin: keeper.publicKey, config: configPda(), track: pda }).rpc();
      log(`track ${t.id} ${t.name} updated`, baseTx(sig));
    }
  }
}

/** Seconds since the stalest of a track's feeds last published on the ER (Infinity if unreadable). */
async function feedAge(t: TrackInfo): Promise<number> {
  const infos = await erConn.getMultipleAccountsInfo(t.runners.map((h) => h.feed));
  let worst = 0;
  for (const a of infos) {
    const f = a ? decodeFeed(a.data) : null;
    if (!f || f.postedSlot === 0n) return Infinity;
    worst = Math.max(worst, Date.now() / 1000 - f.publishTime);
  }
  return worst;
}

// ───────── demo bots ─────────
const BOTS_FILE = join(here, ".bots.json");
function loadBots(n: number): Keypair[] {
  // BOT_KEYS (env) keeps the same bots across restarts on a host with no persistent disk.
  const saved: number[][] = process.env.BOT_KEYS ? JSON.parse(process.env.BOT_KEYS)
    : existsSync(BOTS_FILE) ? JSON.parse(readFileSync(BOTS_FILE, "utf8")) : [];
  while (saved.length < n) saved.push(Array.from(Keypair.generate().secretKey));
  writeFileSync(BOTS_FILE, JSON.stringify(saved));
  return saved.slice(0, n).map((s) => Keypair.fromSecretKey(Uint8Array.from(s)));
}
// Devnet SOL only comes from faucets, so the bots live on what the keeper can spare: it always keeps
// KEEPER_RESERVE for race fees and rent, and tops a bot up to a small float only out of the surplus.
const KEEPER_RESERVE = 0.25 * LAMPORTS;
const BOT_FLOOR = 0.03 * LAMPORTS;
const BOT_FLOAT = 0.08 * LAMPORTS;
async function fundBots(bots: Keypair[]) {
  for (const b of bots) {
    const bal = await baseConn.getBalance(b.publicKey);
    if (bal < BOT_FLOOR) {
      const spare = (await baseConn.getBalance(keeper.publicKey)) - KEEPER_RESERVE;
      const lamports = Math.min(BOT_FLOAT - bal, spare);
      if (lamports < MIN_BET) { log(`  keeper below its reserve: bot ${b.publicKey.toBase58().slice(0, 6)}… not funded`); continue; }
      const tx = new Transaction().add(SystemProgram.transfer({
        fromPubkey: keeper.publicKey, toPubkey: b.publicKey, lamports,
      }));
      await sendAndConfirmTransaction(baseConn, tx, [keeper]);
      log(`  funded bot ${b.publicKey.toBase58().slice(0, 6)}…`);
    }
  }
}
async function botBets(t: TrackInfo, bots: Keypair[], raceId: number, closeTs: number) {
  const race = racePda(raceId);
  for (const b of bots) {
    if (now() >= closeTs - 3) break;
    const horse = Math.floor(Math.random() * t.runners.length);
    if ((await baseConn.getBalance(b.publicKey)) < 2 * MIN_BET) continue; // the bet plus ticket rent and fees
    const amount = new BN(MIN_BET); // smallest bet, so the bots' float lasts
    const p = makeProgram(baseConn, walletFrom(b));
    try {
      await p.methods.placeBet(horse, amount).accountsPartial({
        player: b.publicKey, config: configPda(), race, vault: vaultPda(race),
        ticket: ticketPda(race, b.publicKey, horse),
      }).rpc();
      log(`  [${t.name}] bot ${b.publicKey.toBase58().slice(0, 4)} backs ${t.runners[horse].symbol} for ${fmtSol(toNum(amount))} SOL`);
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
async function runRace(t: TrackInfo, bots: Keypair[]) {
  const feeds = feedsOf(t);
  const LINEUP = t.runners;
  const tag = `[${t.name}]`;
  // Race ids are global and four loops share the counter: read it fresh on every attempt.
  let raceId = -1;
  const sigCreate = await retry(`${tag} create_race`, async () => {
    raceId = toNum((await base.account.config.fetch(configPda())).nextRaceId);
    const race = racePda(raceId);
    return base.methods.createRace().accountsPartial({
      payer: keeper.publicKey, config: configPda(), track: trackPda(t.id), race, vault: vaultPda(race),
    }).rpc();
  });
  const race = racePda(raceId);
  const r = await base.account.race.fetch(race);
  const closeTs = toNum(r.betCloseTs);
  log(`🏇 ${tag} race #${raceId} open for betting until ${new Date(closeTs * 1000).toISOString().slice(11, 19)}`, baseTx(sigCreate));

  if (bots.length) await botBets(t, bots, raceId, closeTs);
  return drive(t, raceId, sigCreate, bots);
}

/** Run a race from whatever state it is in to settled. Used for new races and for adopting one after a restart. */
async function drive(t: TrackInfo, raceId: number, sigCreate = "", bots: Keypair[] = []) {
  const feeds = feedsOf(t);
  const LINEUP = t.runners;
  const tag = `[${t.name}]`;
  const race = racePda(raceId);
  const onBase = (await baseConn.getAccountInfo(race))?.owner.equals(PROGRAM_ID) ?? false;
  let r = onBase ? await base.account.race.fetch(race) : await er.account.race.fetch(race);
  const closeTs = toNum(r.betCloseTs);
  let sigDel = "", sigStart = "";

  if (onBase) {
  while (now() < closeTs + 1) await sleep(500);
  r = await base.account.race.fetch(race);
  log(`  ${tag} betting closed: ${r.tickets} tickets, pot ${fmtSol(toNum(r.totalPool))} SOL`);

  sigDel = await retry("delegate_race", () =>
    base.methods.delegateRace(new BN(raceId))
      .accountsPartial({ payer: keeper.publicKey, race })
      .remainingAccounts([{ pubkey: ER_VALIDATOR, isSigner: false, isWritable: false }])
      .rpc());
  log(`  ${tag} race delegated to the ER`, baseTx(sigDel));

  // Wait until the ER sees the account (owned by our program there).
  for (let i = 0; i < 40; i++) {
    const info = await erConn.getAccountInfo(race).catch(() => null);
    if (info?.owner.equals(PROGRAM_ID)) break;
    await sleep(500);
  }
  const ds = await delegationStatus(race).catch(() => ({ isDelegated: false }));
  log(`  ${tag} router delegation status:`, JSON.stringify(ds));
  }

  r = await er.account.race.fetch(race);
  if (statusName(r.status) === "betting") {
    sigStart = await retry("start_race", () =>
      er.methods.startRace().accountsPartial({ caller: keeper.publicKey, race }).remainingAccounts(feeds).rpc());
    r = await er.account.race.fetch(race);
  }
  const endTs = toNum(r.endTs);
  log(`  ${tag} 🔔 and they're off!`, erTx(sigStart));

  let ticks = 0;
  while (now() < endTs) {
    const t0 = Date.now();
    try {
      await er.methods.tick().accountsPartial({ caller: keeper.publicKey, race }).remainingAccounts(feeds).rpc();
      ticks++;
      if (ticks % 10 === 0) {
        const s = await er.account.race.fetch(race);
        const board = s.changePpm.map((p, i) => [LINEUP[i].symbol, toNum(p)] as const).sort((a, b) => b[1] - a[1]);
        log(`  ${tag} ` + board.map(([sym, p]) => `${sym} ${(p / 1e4).toFixed(4)}%`).join(" | "));
      }
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (!msg.includes("RaceOver")) log("  tick failed:", msg.split("\n")[0].slice(0, 140));
    }
    await sleep(Math.max(0, 1000 - (Date.now() - t0)));
  }

  // another keeper instance (during a redeploy overlap) may already have finished it
  const sigFinish = await retry("finish_race", async () => {
    const st = await er.account.race.fetch(race).then((x) => statusName(x.status)).catch(() => "gone");
    if (st !== "running") return "already-finished";
    return er.methods.finishRace().accountsPartial({ payer: keeper.publicKey, race }).remainingAccounts(feeds).rpc();
  }, 30, 1000);
  log(`  ${tag} 📸 photo finish after ${ticks} ticks`, erTx(sigFinish));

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
    track: t.key, raceId, race: race.toBase58(), winners,
    changePpm: Object.fromEntries(settled.changePpm.map((p, i) => [LINEUP[i].symbol, toNum(p)])),
    pools: Object.fromEntries(settled.pools.map((p, i) => [LINEUP[i].symbol, toNum(p)])),
    totalPool: toNum(settled.totalPool), tickets: settled.tickets, ticks,
    sigs: { create: sigCreate, delegate: sigDel, start: sigStart, finish: sigFinish },
  };
  appendFileSync(join(here, "races.jsonl"), JSON.stringify(result) + "\n");
  log(`  ${tag} 🏆 ${winners.join(" & ")} wins race #${raceId} — settled on Solana`);

  try {
    const sig = await base.methods.sweepFee().accountsPartial({
      admin: keeper.publicKey, config: configPda(), treasury: keeper.publicKey, race, vault: vaultPda(race),
    }).rpc();
    log(`  ${tag} fee swept`, baseTx(sig));
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (!msg.includes("NoFee")) log("  sweep_fee:", msg.split("\n")[0].slice(0, 140));
  }
  // Claim this race, and retry any bot tickets left over from earlier races (e.g. a devnet timeout).
  if (bots.length) await botClaims(bots, raceId);
  return raceId;
}

/** Close settled races whose tickets are all claimed, returning their rent to the keeper. */
async function closeRaces(t: TrackInfo, ids: number[]): Promise<number[]> {
  const left: number[] = [];
  for (const id of ids) {
    const race = racePda(id);
    try {
      const r = await base.account.race.fetchNullable(race);
      if (!r) continue;
      if (r.claims < r.tickets) { left.push(id); continue; }
      await base.methods.closeRace().accountsPartial({
        admin: keeper.publicKey, config: configPda(), treasury: keeper.publicKey, race, vault: vaultPda(race),
      }).rpc();
      log(`  [${t.name}] race #${id} closed, rent reclaimed`);
    } catch (e) {
      log(`  [${t.name}] close #${id}:`, String((e as Error)?.message ?? e).split("\n")[0].slice(0, 120));
      left.push(id);
    }
  }
  return left;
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

/**
 * After a restart (every Render deploy), the race that was in flight on this track has no driver.
 * Still running and before its end: drive it to the finish as normal. Past its end: abort it after
 * the program's timeout so every ticket refunds (finishing late would score it on post-bell prices).
 */
async function adopt(t: TrackInfo, bots: Keypair[]): Promise<number | null> {
  const tr = await base.account.track.fetch(trackPda(t.id));
  if (toNum(tr.raceCount) === 0) return null;
  const id = toNum(tr.lastRaceId), race = racePda(id);
  const info = await baseConn.getAccountInfo(race);
  if (!info) return null;
  const onBase = info.owner.equals(PROGRAM_ID);
  const r = onBase ? await base.account.race.fetch(race) : await er.account.race.fetch(race);
  const st = statusName(r.status);
  if (onBase && (st === "finished" || st === "cancelled")) return null;
  const endTs = toNum(r.endTs);
  const live = onBase ? st === "betting" : st === "betting" || (st === "running" && now() < endTs - 2);
  if (live) {
    log(`[${t.name}] adopting race #${id} (${onBase ? "on Solana" : "on the ER"}, ${st}) after restart`);
    await drive(t, id, "", bots);
  } else {
    log(`[${t.name}] race #${id} was left ${st} by a restart; refunding it in the background`);
    void recover(id).catch((e) => log(`[${t.name}] recovery of #${id} failed:`, String(e).slice(0, 120)));
  }
  return id;
}

/**
 * Race only while someone is watching. Every race costs devnet SOL (about 0.003 of it is
 * delegation rent the keeper never gets back), so three tracks racing round the clock for an
 * empty site drains the wallet in hours. The app calls GET /seen every 30 s while it is open;
 * after IDLE_AFTER_S without one, each track finishes its race and waits. Only on a host (PORT
 * set), where the app can reach us; IDLE_AFTER_S=0 turns it off.
 */
const IDLE_MS = Number(process.env.IDLE_AFTER_S ?? 600) * 1000;
let lastSeen = Date.now(); // a fresh start counts as seen, so a redeploy never stalls a viewer
async function waitForViewers(t: TrackInfo) {
  if (!IDLE_MS || !Number(process.env.PORT) || Date.now() - lastSeen < IDLE_MS) return;
  log(`[${t.name}] nobody watching for ${Math.round((Date.now() - lastSeen) / 60_000)} min; pausing races`);
  while (Date.now() - lastSeen >= IDLE_MS) await sleep(1000);
  log(`[${t.name}] a viewer is back; racing`);
}

async function trackLoop(t: TrackInfo, bots: Keypair[], delayMs: number) {
  await sleep(delayMs);
  const done: number[] = []; // settled races, oldest first, waiting to be closed
  try { const id = await adopt(t, bots); if (id !== null) done.push(id); }
  catch (e) { log(`[${t.name}] adopt failed:`, String((e as Error)?.message ?? e).split("\n")[0].slice(0, 140)); }
  let closedNote = false;
  for (let n = 0; RACES === 0 || n < RACES; n++) {
    await waitForViewers(t);
    const age = await feedAge(t).catch(() => Infinity);
    if (age > 20) {
      if (!closedNote) log(`[${t.name}] feeds stale (${Number.isFinite(age) ? Math.round(age) + " s" : "unreadable"}); ${t.marketHours ? "market closed, " : ""}waiting`);
      closedNote = true; n--; await sleep(60_000); continue;
    }
    closedNote = false;
    let before = -1;
    try { const tr = await base.account.track.fetch(trackPda(t.id)); before = toNum(tr.raceCount); }
    catch (e) { log(`[${t.name}] rpc error, retrying in 10 s:`, String((e as Error)?.message ?? e).split("\n")[0]); await sleep(10000); n--; continue; }
    try { done.push(await runRace(t, bots)); } catch (e) {
      log(`[${t.name}] race failed:`, String((e as Error)?.message ?? e).split("\n")[0]);
      try {
        const tr = await base.account.track.fetch(trackPda(t.id));
        if (toNum(tr.raceCount) > before) { const id = toNum(tr.lastRaceId); await recover(id); done.push(id); }
      } catch (e2) { log(`[${t.name}] recovery failed:`, e2); }
    }
    // Keep the last two races readable for the app's "last race" panel; close older ones.
    if (done.length > 2) done.splice(0, done.length - 2, ...(await closeRaces(t, done.slice(0, done.length - 2))));
    if (arg("once")) break;
    await sleep(5000);
  }
}

// When a host gives us a PORT (Render web service), answer health checks and ping our own
// public URL every 10 min so the free instance never idles out.
function serveHealth() {
  const port = Number(process.env.PORT);
  if (!port) return;
  const started = new Date().toISOString();
  startHistory(erConn, (e) => log("history sample:", String((e as Error)?.message ?? e).split("\n")[0].slice(0, 100)));
  createServer((req, res) => {
    if (handleHistory(req, res)) return;
    if ((req.url ?? "").startsWith("/seen")) {
      lastSeen = Date.now();
      res.writeHead(204, { "access-control-allow-origin": "*", "cache-control": "no-store" });
      res.end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    const seenAgo = Math.round((Date.now() - lastSeen) / 1000);
    res.end(JSON.stringify({ ok: true, keeper: keeper.publicKey.toBase58(), started, lastViewerSecsAgo: seenAgo, idle: !!IDLE_MS && seenAgo * 1000 >= IDLE_MS }));
  }).listen(port, () => log(`health server on :${port}`));
  const self = process.env.KEEP_ALIVE_URL ?? process.env.RENDER_EXTERNAL_URL;
  if (self) setInterval(() => fetch(self).catch(() => {}), 10 * 60_000);
}

async function main() {
  serveHealth();
  log(`keeper ${keeper.publicKey.toBase58()} · program ${PROGRAM_ID.toBase58()}`);
  log(`balance ${fmtSol(await baseConn.getBalance(keeper.publicKey))} SOL`);
  await ensureConfig();
  await ensureTracks();
  const bots = loadBots(BOTS);
  if (bots.length) await fundBots(bots);
  setInterval(() => { if (bots.length) fundBots(bots).catch((e) => log("fund bots:", String(e).slice(0, 100))); }, 10 * 60_000);
  log(`running tracks: ${ACTIVE.map((t) => t.name).join(", ")}`);
  // Stagger the tracks so their phases (and RPC load) don't all line up.
  await Promise.all(ACTIVE.map((t, i) => trackLoop(t, bots, i * 25_000)));
}

process.on("unhandledRejection", (e) => log("unhandled (ignored):", String((e as Error)?.message ?? e).split("\n")[0]));
main().catch((e) => { console.error(e); process.exit(1); });
