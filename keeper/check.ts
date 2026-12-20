import { Connection } from "@solana/web3.js";
import { BASE_RPC, racePda, vaultPda, readOnlyProgram, statusName, toNum } from "../client/derby";
const c = new Connection(BASE_RPC, "confirmed"); const p = readOnlyProgram(c);
const id = Number(process.argv[2] ?? 0); const race = racePda(id);
const r = await p.account.race.fetch(race);
const v = await c.getAccountInfo(vaultPda(race));
const rent = await c.getMinimumBalanceForRentExemption(v!.data.length);
console.log({ status: statusName(r.status), winnerMask: r.winnerMask, total: toNum(r.totalPool), paidOut: toNum(r.paidOut), feeTaken: r.feeTaken, vaultLeftOverRent: v!.lamports - rent, pools: r.pools.map(toNum) });
