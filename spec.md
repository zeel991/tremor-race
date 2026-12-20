# Token Derby — build spec

> **As built (2026-12-20):** implemented in `token-derby/` and deployed to devnet as `AFeW6ooUCCx2Gqc8w7rUdK9NhdFWzy1fbDbyXPxDXJy9`.
> Differences from this spec:
> - **Versions:** `anchor-lang 1.2.0` (to match the installed Anchor CLI) instead of 1.0.2, with `ephemeral-rollups-sdk 0.18.2`, whose `anchor` feature accepts Anchor 1.x.
> - **No onchain `history` array:** a 120×6 i32 history made Borsh decoding overflow the SBF 4 KB stack frame. The replay chart is recorded client-side instead.
> - **`abort_race` added on the ER**, alongside `cancel_race` on base: a permissionless timeout exit 180 s after the race should have ended.
> - **Losing tickets:** `claim` closes them for their rent instead of failing.
> - **Wallet button:** the app uses the core wallet-adapter hook with its own connect button (the `-react-ui` package bundled a duplicate wallet context under Vite), plus a demo burner wallet.

> **One line:** A horse race where the horses are tokens and their speed is the live price.
> **Event:** MagicBlock Solana Blitz v11, theme "Play the Market: Entertainment Finance". Online. Deadline is roughly 2026-12-22. The organizer's post on 2026-12-19 said "3 days left", but no exact time is published, so confirm it in their Telegram.
> **Spec date:** 2026-12-20. Facts marked *(checked on chain 2026-12-20)* came from live RPC reads. Facts marked *(skill)* come from the official MagicBlock dev skill (`magicblock-labs/magicblock-dev-skill@96cf2c4`, installed at `.claude/skills/magicblock`). Everything else is a design decision.

---

## 1. Product

### 1.1 How a race plays
1. **Betting (90 s).** Six horses line up: SOL, BTC, ETH, BONK, WIF, JUP. Players back one or more horses with SOL. The live board shows each horse's pool and its current odds (pari-mutuel: the payout depends on how much money is on each horse).
2. **Gates open.** Betting closes. The race account moves to the MagicBlock Ephemeral Rollup (ER), the program records every horse's starting price, and the race begins.
3. **Race (60 s).** Each horse's position is its **% price change since the start**. The track zooms so the leader is always near the finish line, and on-screen commentary calls the lead changes.
4. **Photo finish.** At 60 s the program reads the final prices and declares the winner. Result and pot settle back to Solana.
5. **Claim.** Backers of the winning horse split the pot, minus a 2% fee, in proportion to their stake.

### 1.2 Why it fits the theme and the judges
- **Real ownership:** players stake real tokens, and the result is settled onchain from verifiable price feeds.
- **Game mechanics on top:** horses, odds, a commentator and a photo finish.
- **Needs MagicBlock:** MagicBlock's live price feeds only update on the ER; the copies on base Solana are stale (*skill*: mainnet SOL/USD was 462 days old). The race checkpoints prices onchain every second for free, which is impractical on base Solana.
- **Not a clone:** it isn't Crash, card packs, a trading battle royale or a 1v1 duel, and it is none of the organizer's five "Requests for Apps".

### 1.3 Pitch assets
- **Tagline:** "Bet on a horse. The horse is BONK."
- **30-second demo:** 0–5 s, the betting board with odds moving as bets land. 5–8 s, "And they're off!" 8–25 s, horses jostling while the commentary says "WIF takes the lead… BONK surges on the rail!". 25–30 s, photo finish, the winner's wallet claims, and the explorer link shows the settled transaction.

---

## 2. Scope

**Must have (submission):**
- One Anchor program with a race lifecycle: base layer → ER → base layer.
- Six fixed horses, SOL stakes and a pari-mutuel payout with tie and refund rules.
- A keeper script that runs back-to-back races.
- A React web app: betting board, animated race, claim button.
- Deployed on devnet, plus a demo video and README.

**Stretch, in order:**
1. A Hydra crank drives the `tick` instruction instead of the keeper.
2. Stakes in devnet USDC through Ephemeral SPL.
3. "Cheer" taps: free ER transactions that add crowd noise and confetti, with no effect on the result.
4. Session keys so cheer taps need no wallet popup.
5. Leaderboard of top winners.

**Non-goals:** mainnet, user-created races or horse lineups, privacy, leverage, mobile app.

---

## 3. Architecture

### 3.1 Decision
Use **public Ephemeral Rollup + Pricing Oracle** for the 60-second race. Keep **bets, pot and payouts on base Solana**. Settle with a single **commit-and-undelegate** when the race finishes.

The design leaves these out on purpose:
- **No session keys:** each player signs only one or two transactions per race.
- **No VRF:** nothing is random.
- **No Ephemeral SPL in the base build:** the SOL pot never leaves base, so we avoid eSPL delegation and withdrawal entirely.
- **No privacy:** nothing is secret.

These are the smallest product set, as the skill's `architecture-planning.md` recommends.

### 3.2 Components
```
┌──────────────┐  place_bet / claim   ┌─────────────────────────────┐
│  Web app     │ ───────────────────► │ Solana devnet (base)        │
│  (React)     │                      │  Config, Race*, Vault,      │
│              │ ◄─ ws: Race, feeds ─ │  Ticket PDAs                │
└─────┬────────┘                      └──────────┬──────────────────┘
      │ subscribe (ER)                  delegate │  ▲ commit_and_undelegate
      ▼                                          ▼  │
┌─────────────────────────────────────────────────────────────────┐
│ MagicBlock ER (devnet-as)                                       │
│  Race (delegated) ← start_race / tick / finish_race             │
│  Pyth Lazer feed PDAs (owned by PriCems…, updated every 50–200 ms) │
└─────────────────────────────────────────────────────────────────┘
      ▲
┌─────┴────────┐  create_race → delegate_race → start → tick… → finish
│ Keeper (Node)│  (a Hydra crank can replace tick in stretch goal 1)
└──────────────┘
*Race lives on base during betting/claims, on the ER during the race.
```

### 3.3 Endpoints
| Use | URL |
|---|---|
| Base RPC | `https://rpc.magicblock.app/devnet` (or `https://api.devnet.solana.com`) |
| Router (delegation status) | `https://devnet-router.magicblock.app/` |
| ER | Use the `fqdn` the router returns. Pin delegation to the **devnet-as** validator (`MAS1Dt9q…`), so the race runs where we read the feeds. |

Validator versions *(checked on chain 2026-12-20)*: devnet-as and devnet-us report core 2.1.3; devnet-eu reports core 2.2.0.

---

## 4. Price feeds

Program `PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd`. Each feed address is the PDA `["price_feed", "pyth-lazer", "<lazer id as decimal string>"]` (*skill*, confirmed on chain).

| Horse | Lazer id | Feed account | Exponent | Update rate |
|---|---|---|---|---|
| SOL | 6 | `ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu` | −8 | 50 ms |
| BTC | 1 | `71wtTRDY8Gxgw56bXFt2oc6qeAbTxzStdNiC425Z51sr` | −8 | 50 ms |
| ETH | 2 | `5vaYr1hpv8yrSpu8w3K95x22byYxUJCCNCSYJtqVWPvG` | −8 | 50 ms |
| BONK | 9 | `4WWpu2fva3uZjmZS95fezYFfoydmYi3PU7ApnqG9cYss` | −10 | 200 ms |
| WIF | 10 | `Cy6KSY9DCcJ5HiKL3H4ir6XiSC1PczCCJj7LEe9Y8A7x` | see list | 200 ms |
| JUP | 92 | `G2kZYbT2e2qig54RH8FY6G5ihq1QsxTZsNVuAZMV7AW2` | see list | 200 ms |

Before coding, copy each exponent from `pyth_lazer_list.json` in `magicblock-labs/real-time-pricing-oracle`. The exponent stored in the account is wrong (*skill*). It does not matter for scoring, because a % change uses a ratio and the exponent cancels, but the UI needs it to show real prices.

*(Checked on chain 2026-12-20)* All feeds above exist on devnet-as, devnet-eu and devnet-us, are owned by `PriCems…` and are 144 bytes. Their publish time was 0.2–0.7 s old and advanced every second for 60 s. On **base** devnet the same accounts are owned by the delegation program and read price 0, so **never read them on base**.

**Reading a feed in the program** (*skill* `pricing-oracle.md`):
- Check that the key equals the configured feed address and that the owner is `PriCems…`.
- Decode with `PriceUpdateV2::try_deserialize_unchecked`. Never declare the account as `Account<PriceUpdateV2>`, which fails with error 3007.
- Call `get_price_no_older_than(clock, MAX_AGE_S, &feed_key.to_bytes())`. The feed id is the account's own address, not the Lazer id.
- Require `price > 0` and `posted_slot > 0`.
- Do not use `conf`; it is always 0.

```rust
fn read_price(feed: &AccountInfo, expected: &Pubkey, clock: &Clock) -> Result<(i64, i64)> {
    require_keys_eq!(*feed.key, *expected, DerbyError::WrongFeed);
    require_keys_eq!(*feed.owner, ORACLE_PROGRAM_ID, DerbyError::WrongFeedOwner);
    let data = feed.try_borrow_data()?;
    let pu = PriceUpdateV2::try_deserialize_unchecked(&mut &data[..])?;
    require!(pu.posted_slot > 0, DerbyError::FeedNotInitialized);
    let p = pu.get_price_no_older_than(clock, MAX_AGE_S, &expected.to_bytes())
        .map_err(|_| DerbyError::StaleFeed)?;
    require!(p.price > 0, DerbyError::BadPrice);
    Ok((p.price, p.publish_time))
}
```
Compare this with the feed read in `binary-prediction/anchor` (it also uses the unchecked decode with a key check) before you finalize it. Byte offsets for client-side decoding *(checked on chain)*:
- price `i64` @73
- exponent `i32` @89
- publish_time (s) `i64` @93
- posted_slot `u64` @125
- publish_time (ms) `i64` @133
- discriminator `[234,161,14,36,172,239,15,232]`

### 4.1 Movement reality check
In a 60-second sample *(2026-12-20)*, the range from high to low was only **0.007%–0.098%**, and BONK's smallest price step is about 0.005%. That shapes four parts of the design:
- **Scoring:** fixed-point **ppm** (parts per million) with i128 arithmetic. Basis points are too coarse.
- **Ties:** expected, especially at 0 ppm. Tied horses share the win (§6).
- **Track:** the UI scales positions to the current spread, so the leader sits at 85% of the track and a 0.01% lead looks like a full length.
- **Race length:** `RACE_SECS` is a config value. The default is 60. Raise it to 120 for the demo if markets are quiet. Consider swapping in more volatile horses (DOGE 13, PEPE 4, FARTCOIN 182, PENGU 97); their addresses are in `research_notes/token_derby_build_facts.md`.

---

## 5. Onchain program (`token_derby`, Anchor)

### 5.1 Dependencies
Pin exactly and verify by compiling on Day 0.
```toml
anchor-lang = "=1.0.2"
ephemeral-rollups-sdk = { version = "=0.18.2", features = ["anchor"] }   # add "crank" for stretch goal 1
pyth-solana-receiver-sdk = "=2.0.0"
# hydra-api = "0.2"   # only for stretch goal 1
```
Why these pins:
- **SDK 0.18.2:** the skill recommends it with Anchor 1.0.x. 0.18.x works with validator 2.x; 0.20.x requires anchor-lang ≥ 1.2.2, and a plain `cargo add` pulls in 0.20.
- **The example repo** (`binary-prediction`) pins SDK 0.16.2. If 0.18.2 causes trouble, fall back to its exact pins (anchor 1.0.2, SDK 0.16.2, pyth 2.0.0).
- **TypeScript:** `@magicblock-labs/ephemeral-rollups-sdk@0.18.2` (npm `legacy` tag), pinned exactly. Do not rely on `GetCommitmentSignature`; to detect settlement, poll the race account's owner on base instead.
- **Toolchain** (matches binary-prediction): Agave 3.1.9, Rust 1.89, Anchor CLI 1.0.2, Node 24.

Program attributes: `#[ephemeral]` goes **before** `#[program]` (*skill*).

### 5.2 Accounts
| Account | Seeds | Fields | Created on | Delegated? | Lifecycle |
|---|---|---|---|---|---|
| `Config` | `["config"]` | admin, treasury, fee_bps (200), bet_secs (90), race_secs (60), max_age_s (5), next_race_id, horses: [HorseCfg; 6] {feed: Pubkey, symbol: [u8;8], expo: i8} | base | no | permanent |
| `Race` | `["race", race_id.to_le_bytes()]` | race_id, status, bet_close_ts, start_ts, end_ts, horses: [HorseState; 6] {start_price i64, last_price i64, change_ppm i64}, pools: [u64; 6], total_pool u64, winner_mask u8, history: [[i32; 6]; 120] (ppm per checkpoint), history_len u16, tick_count u32, bump | base | **yes**, during the race only | delegated at gates, commit-and-undelegate at finish, closable after claims |
| `Vault` | `["vault", race]` | (system account holding SOL) | base | **never** | holds the pot, paid out by `claim` |
| `Ticket` | `["ticket", race, player, horse_idx]` | player, horse_idx, amount u64, claimed bool | base | never | one per player per horse; closed on claim (rent back to player) |

The `Race` account is about 3.2 KB, under the 10,240-byte commit limit (*skill*). Status: `Betting → Delegated → Running → Finished → Settled`, plus a side status `Cancelled`.

### 5.3 Instructions
| # | Instruction | Layer | Signer | Checks | Effect |
|---|---|---|---|---|---|
| 1 | `init_config` | base | admin | one time | writes Config, horses and feeds |
| 2 | `create_race` | base | anyone (keeper) | no other race open | Race{Betting}, bet_close_ts = now + bet_secs, creates Vault |
| 3 | `place_bet(horse, lamports)` | base | player | status Betting, now < bet_close_ts, lamports ≥ min (0.01 SOL), horse < 6 | SOL player → Vault; Ticket.amount += lamports; pools[h] += lamports; total += lamports |
| 4 | `delegate_race` | base | anyone (keeper) | status Betting, now ≥ bet_close_ts | status = Delegated; `delegate_race(...)` with `DelegateConfig { validator: Some(devnet-as) }` |
| 5 | `start_race` | **ER** | anyone | status Delegated; 6 feed accounts passed in `remaining_accounts` in Config order | reads 6 prices → start_price = last_price; start_ts = now; end_ts = now + race_secs; status Running |
| 6 | `tick` | **ER** | anyone | status Running, now < end_ts | reads 6 prices → last_price, change_ppm; appends a history row if ≥ 1 s since the last; tick_count++ |
| 7 | `finish_race` | **ER** | anyone | status Running, now ≥ end_ts | final read → change_ppm; winner_mask = all horses with max ppm; status Finished; `MagicIntentBundleBuilder…commit_and_undelegate(&[race])` |
| 8 | `claim` | base | player | Race owned by the program again (undelegated), status Finished or Settled, ticket's horse is in winner_mask, not claimed | pays out (§6); closes Ticket |
| 9 | `refund` | base | player | status Cancelled, **or** Finished with zero pool on the winning horses | returns ticket.amount; closes Ticket |
| 10 | `cancel_race` | base / ER | admin | stuck: the race is not finished by end_ts + 120 s | status Cancelled (on ER: commit_and_undelegate) |
| 11 | `sweep_fee` | base | admin | Finished, fee not yet taken | Vault → treasury: total_pool × fee_bps / 10 000 |

**Every price read** uses `read_price` (§4) with `max_age_s = 5`. If any feed is stale, the instruction fails, and the keeper retries on the next tick. `start_race` and `finish_race` fail the same way, so `cancel_race` is the way out (§10).

**Timing rule:** `finish_race` is permissionless but fails before `end_ts`. The keeper calls it immediately, so the finish price is the first fresh read at or after `end_ts`. The keeper sends ticks every second, so a lagging caller can shift the finish by at most a second or two. That is acceptable for the hackathon and is listed in §10.

### 5.4 Scoring
```
change_ppm[h] = (last_price[h] - start_price[h]) * 1_000_000 / start_price[h]   // i128, checked, truncating
winner_mask   = { h : change_ppm[h] == max_h change_ppm }
```
Exponents cancel, because each horse's change is measured against its own start price.

---

## 6. Money rules (pari-mutuel)
- `net_pot = total_pool − fee`, where `fee = total_pool × fee_bps / 10_000`.
- `winning_pool = Σ pools[h]` for h in winner_mask. Tied horses share one combined pool.
- `payout(ticket) = ticket.amount × net_pot / winning_pool`, in u128 math, rounding down. The rounding dust stays in the Vault and is swept with the fee.
- If `winning_pool == 0` (nobody backed the winner), every ticket refunds its full stake and no fee is taken.
- If only one horse has bets, the race still runs, but refund it with no fee, since a race with no competition is not a real bet.
- The Vault is never delegated, so payouts never depend on eSPL or the ER.
- **Odds shown in the UI during betting:** `odds[h] = net_pot / pools[h]` (e.g. "4.2×").

---

## 7. Transaction routing and lifecycle

| Flow | Signer | Writable | Sent to | Confirmed when | On failure |
|---|---|---|---|---|---|
| create_race | keeper | Config, Race, Vault | base | Race exists | retry |
| place_bet | player | Race, Vault, Ticket | base | Ticket.amount updated | show error, allow retry |
| delegate_race | keeper | Race (+ delegation accounts) | base | router `getDelegationStatus(race).isDelegated` | retry; after 60 s, `cancel_race` |
| start_race / tick / finish_race | keeper | Race | ER `fqdn` | ER tx status OK (keep preflight on; skipping it hides errors on the ER — *skill*) | retry next second |
| settle (automatic) | — | Race | ER → base | Race owner on base == program, status Finished | after 60 s, run the debugging runbook (§11) |
| claim / refund | player | Vault, Ticket, player | base | Ticket closed | retry |

```mermaid
sequenceDiagram
  participant K as Keeper
  participant B as Base (devnet)
  participant E as ER (devnet-as)
  participant P as Players
  K->>B: create_race
  P->>B: place_bet ×N (90 s)
  K->>B: delegate_race
  K->>E: start_race (reads 6 feeds)
  loop every 1 s for 60 s
    K->>E: tick
  end
  K->>E: finish_race → commit_and_undelegate
  E-->>B: Race settles (Finished)
  P->>B: claim
```

**Cost per race:** each delegation pays a deposit of about 0.003 SOL (the session fee), and there is a single commit, far below the 10-commit cap (*skill* `fees-and-commit-economics.md`). The keeper pays both.

---

## 8. Keeper (`keeper/`, Node + TS)
A single loop:
`create_race` → wait until `bet_close_ts` → `delegate_race` → poll the router until delegated → `start_race` → `tick` every 1 s → `finish_race` after `end_ts` → poll base until the Race owner is the program → log the result → sleep 10 s → repeat.

- Logs every signature so we can link to it from the demo.
- **Demo mode:** `--bots N` places random bets from N funded burner wallets, so the board looks busy.
- Exits cleanly on SIGINT. If the current race is stuck, it calls `cancel_race`.
- **Stretch 1 — Hydra crank:** in `start_race`, create a Hydra crank with `interval_slots ≈ 100` (about 1 s at the 10 ms ER block time from the router) and `remaining = race_secs`, calling `tick`. `tick` must then check `require_hydra_crank(instructions_sysvar, &race.crank, 0)`, or stay permissionless, which is safe because `tick` only records prices. Follow `crank-counter/anchor`. It isn't confirmed that MagicBlock's public cranker runs on devnet, so keep the keeper tick as the fallback.

---

## 9. Web app (`app/`, Vite + React + TS)

**Libraries:**
- `@solana/kit` or web3.js, plus the Phantom/Backpack wallet adapter on devnet.
- Anchor client generated from the IDL.
- `@magicblock-labs/ephemeral-rollups-sdk@0.18.2`.

**Screens:**
1. **Paddock (betting):**
   - Six horse cards showing name, live price, pool and odds, with a "Back" button and an amount picker (0.01 / 0.05 / 0.1 SOL).
   - A countdown to the gates.
   - A "My tickets" strip.
2. **Track (race):**
   - Six lanes, drawn with CSS transforms or PixiJS.
   - Each horse's x-position is `0.1 + 0.75 × (ppm − min) / max(spread, 50 ppm)`, eased with a 150 ms tween. The leader wears a crown, and each horse shows a ±% label.
   - A commentary ticker is generated from lead changes, big moves (> 2× the median), and the final 10 s ("Down the stretch…").
   - Countdown and a progress bar.
3. **Photo finish / results:**
   - A freeze frame, the winner banner and payout per 1 SOL.
   - A "Claim X SOL" button, and links to the race on the explorer for base and ER transactions.

**Data feeds:**
- **During the race:** use `accountSubscribe` on the ER for the Race account, which updates each tick, so all clients see the same onchain state. Also subscribe to the 6 feed accounts on the ER (50–200 ms) to draw smooth motion between ticks. When the race finishes, snap to the onchain `change_ppm`.
- **During betting and claims:** subscribe to Race on base.
- **Replay:** draw the `history` array as a sparkline per horse on the results screen.

**Polish (Day 2):**
- Hoof sounds, a starting bell and a crowd roar on the lead change.
- Confetti for winners.
- A "BONK is a longshot at 9.1×" badge for the highest odds.

---

## 10. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Prices barely move in 60 s, so ties and a dull race | ppm scoring; ties split the pot; zoom the track to the spread; `race_secs` is configurable; volatile horse lineup as an option (§4.1) |
| A feed is stale or the oracle is down | `max_age_s` check fails the instruction; keeper retries; `cancel_race` → refunds. Check `https://status.magicblock.app/api/services` (service `pricing_oracle`) before the demo |
| Delegation or settlement gets stuck | router status checks; `cancel_race` after a timeout; the debugging runbook in skill `debugging.md` |
| SDK version mismatch (0.18 vs 0.20 vs 0.16) | exact pins (§5.1); compile on Day 0 before writing logic |
| The finish caller can shift the timing slightly | keeper finishes immediately; disclose it; future fix: crank-driven finish |
| Gambling perception | framed as a game with a skill element (reading the market); devnet only; 2% fee; no house edge beyond the fee |
| Rounding dust in the Vault | swept with the fee |
| Same player backs every horse | allowed: it is just a hedge, and the fee makes it slightly losing |

---

## 11. Testing
- **Unit tests (Rust):** scoring math (ties, negative moves, overflow), payout math (single winner, tie, nobody on the winner, a single-horse race), status transitions.
- **Local:** MagicSVM 0.3.1 (as binary-prediction uses) for delegate → ER instructions → commit_and_undelegate. Its vendored oracle `.so` predates the 2026-12-18 signed-update change, so write feed accounts as fixtures built from a dumped live devnet-as account, per the skill's `pricing-oracle.md` advice.
- **Devnet (required):** a full race end to end with 3 wallets; a stale-feed case (pass the wrong feed → `WrongFeed`); claiming twice must fail; a refund when nobody backed the winner.
- **Debugging invariant** (*skill*): a delegated Race is owned by the delegation program on base, owned by `token_derby` on the ER fqdn, and reports `isDelegated: true`.

---

## 12. Build plan (about 2 days)
**Day 0 (2 h):**
- Install the toolchain.
- `anchor init token_derby`, add the pinned dependencies, add `#[ephemeral]`, and build.
- Deploy a "hello" program to devnet.
- Read one feed from devnet-as in a script.

**Day 1:**
- Program: Config, Race, Vault, Ticket and instructions 1–9.
- Unit tests.
- Deploy to devnet.
- Keeper loop running real races with bot bets.

**Day 2 (morning):**
- Web app: paddock, track, results and claim, with ER subscriptions.

**Day 2 (afternoon):**
- Polish: commentary, sound, odds badges.
- `cancel_race` and refund.
- README with an architecture diagram and devnet program id.
- Record the 30-second demo and a 2-minute walkthrough.
- Submit at `build.magicblock.app/?stage=blitz#submit`.

**Optional:** cross-submit to CoinGecko's Long Tail hackathon, which the event page allows.

**Cut line if late:** drop the history sparkline, sounds and wallet adapter (use burner wallets, as binary-prediction does). Never cut claim and refund.

---

## 13. Repo layout
```
token-derby/
  programs/token_derby/src/{lib.rs, state.rs, oracle.rs, scoring.rs, errors.rs, instructions/*.rs}
  keeper/src/{index.ts, race.ts, bots.ts, config.ts}
  app/src/{App.tsx, screens/{Paddock,Track,Results}.tsx, lib/{program.ts, er.ts, feeds.ts, odds.ts}}
  tests/          # MagicSVM + unit
  README.md  spec.md
```

---

## 14. Open questions
1. **Exact submission deadline:** ask in the Blitz Telegram.
2. **WIF and JUP exponents:** take them from `pyth_lazer_list.json`. They are display-only.
3. **Does MagicBlock's public Hydra cranker serve devnet ERs?** It only matters for stretch goal 1.
4. **Does `ephemeral-rollups-sdk =0.18.2` compile cleanly with `anchor-lang =1.0.2` and the `anchor` feature?** Verify on Day 0; the fallback is binary-prediction's 0.16.2.

---

## 15. References
- **Official skills, installed in this folder:**
  - `.claude/skills/magicblock`, from [magicblock-labs/magicblock-dev-skill](https://github.com/magicblock-labs/magicblock-dev-skill), commit 96cf2c4 (2026-12-14). Read `SKILL.md`, then `references/{pricing-oracle, delegation, cranks, fees-and-commit-economics, debugging}.md`.
  - `.claude/skills/solana-dev`, from [solana-foundation/solana-dev-skill](https://github.com/solana-foundation/solana-dev-skill), v2.9.0, commit a21c280.
- [MagicBlock docs](https://docs.magicblock.gg) · [AI dev skill page](https://docs.magicblock.gg/pages/overview/additional-information/ai-dev-skill) · [Pricing oracle docs](https://docs.magicblock.gg/pages/tools/oracle/introduction)
- [real-time-pricing-oracle](https://github.com/magicblock-labs/real-time-pricing-oracle) (feed list `pyth_lazer_list.json`)
- [magicblock-engine-examples](https://github.com/magicblock-labs/magicblock-engine-examples) — `binary-prediction/anchor` (oracle and ER patterns), `crank-counter/anchor` (Hydra), `roll-dice` (VRF, not used)
- [Solana skills](https://solana.com/skills)
- Research notes: `research_notes/token_derby_build_facts.md` (feed addresses, template details, on-chain checks) and `reports/Solana Blitz v11 game ideas.md`
