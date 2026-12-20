# Tremor: race the market, live

**Tokens race for sixty seconds. Each runner's speed is its live price move. Back one with SOL and the biggest move takes the pot.**

**Play it:** [tremor.in](https://tremor.in) (Solana devnet). Built for MagicBlock **Solana Blitz v11** ("Play the Market: Entertainment Finance").

Every race is shown as a floodlit 3D TV broadcast: the horses load into the stalls, break at the gun and race down the straight with a camera director cutting between tracking, rail, helicopter and head-on shots. A slow-motion replay and a photo-finish print settle close races. Behind the broadcast, the race itself is onchain. Every horse's position is its % price move since the gun, read every second from MagicBlock's real-time oracle (Pyth Lazer feeds) inside an Ephemeral Rollup. Winners split the pot pari-mutuel style.

**Four tracks, racing back to back:**

| Track | Runners |
|---|---|
| Majors | BTC, ETH, SOL, XRP, SUI, HYPE |
| Memes | BONK, WIF, PEPE, DOGE, FART, PENGU |
| Solana | SOL, JUP, JTO, RAY, PYTH, DRIFT |
| Wall St | AAPL, NVDA, TSLA, GOLD, SILVER (market hours only) |

Sign in with email, Google or X (Privy creates an embedded Solana wallet), connect Phantom or Backpack, or use a one-click demo wallet.

| | |
|---|---|
| Program (devnet) | [`AFeW6ooUCCx2Gqc8w7rUdK9NhdFWzy1fbDbyXPxDXJy9`](https://explorer.solana.com/address/AFeW6ooUCCx2Gqc8w7rUdK9NhdFWzy1fbDbyXPxDXJy9?cluster=devnet) |
| Race runtime | MagicBlock Ephemeral Rollup, `devnet-as.magicblock.app` (validator `MAS1Dt9q…`) |
| Price oracle | MagicBlock real-time pricing oracle `PriCems5…` (feeds are fresh only on the ER) |

## How a race works

```
 Solana (base)                         MagicBlock Ephemeral Rollup
 ─────────────                         ───────────────────────────
 create_race                         
 place_bet ×N   (60 s, SOL → vault)
 delegate_race ───────────────────────▶ start_race   (reads 6 feeds: starting prices)
                                        tick ×60     (free tx every second: live % moves)
                ◀── commit+undelegate ─ finish_race  (final read → winner_mask)
 claim ×N       (winners split 98%; refunds if nobody backed the winner)
 sweep_fee      (2% to treasury)
```

**Why MagicBlock is load-bearing, not decorative:**
- **Live prices only exist on the ER.** The oracle's base-layer copies are stale. Checked 2026-12-20: on base devnet they hold price 0.
- **Free ticks.** The race checkpoints every horse's price onchain once a second at zero fee. On Solana that would cost a fee for every tick.
- **Money never leaves Solana.** Stakes sit in a vault PDA that is never delegated. Only the race account moves to the ER, and it commits back exactly once.

**Rules** (all enforced onchain, see `programs/token-derby/src/scoring.rs`):
- **Score:** % change in parts per million, `(now − start) × 1e6 / start`, using integer math.
- **Winner:** the biggest move. Ties share the win.
- **Payout:** `stake × (pot − 2%) / pool_on_winner(s)`.
- **Full refunds, no fee:** if nobody backed a winning horse, or fewer than two horses got bets.
- **Stuck races:** `cancel_race` (on Solana) and `abort_race` (on the ER, permissionless after a timeout) return them with every ticket refundable.

## Repo layout

```
programs/token-derby/   Anchor program (Rust)
  src/lib.rs            instructions + account contexts
  src/scoring.rs        race + payout math (unit tested)
  src/oracle.rs         safe oracle feed reads (key, owner, posted_slot, freshness, >0)
client/derby.ts         shared TS: addresses, PDAs, feed decoding, odds/payout math
keeper/index.ts         race runner (create → delegate → start → tick → finish → sweep), demo bots
keeper/test-recovery.ts devnet test of cancel_race / abort_race refunds
app/                    React + Vite web app (paddock, tickets, form guide)
  src/Race3D.tsx        three.js race broadcast: stalls, camera director, slow-mo replay, photo print
  src/RaceFlat.tsx      2D fallback when WebGL is unavailable
spec.md                 design spec
```

## Run it

Requirements: Rust plus the Solana CLI, Anchor CLI 1.2.0, and Node 20+. You also need a devnet keypair at `~/.config/solana/id.json` holding a few devnet SOL.

```bash
npm install
cargo test -p token-derby --lib          # scoring/payout unit tests
anchor build                              # program + IDL (already deployed to devnet)
```

Run races (the keeper wallet becomes config admin and treasury on first run):
```bash
npm run keeper -- --bots 3                # forever; 60 s betting + 60 s race
npm run keeper -- --once --bet-secs 30 --race-secs 30
```

Web app:
```bash
npm run dev                               # http://127.0.0.1:5173
```
Connect Phantom or Backpack (set to devnet), or click **Use demo wallet** and send it some devnet SOL.

Redeploying under your own program id: `solana-keygen new -o target/deploy/token_derby-keypair.json`, put the new id in `declare_id!` and `Anchor.toml`, then run `anchor build && solana program deploy target/deploy/token_derby.so --program-id target/deploy/token_derby-keypair.json -u devnet`, and copy `target/idl/token_derby.json` and `target/types/token_derby.ts` into `client/`.

## Stack and versions

- `anchor-lang 1.2.0`
- `ephemeral-rollups-sdk 0.18.2` (feature `anchor`); 0.18.x supports the 2.x validators every public ER runs
- `pyth-solana-receiver-sdk 2.0.0`; used only for the `PriceUpdateV2` layout, decoded with `try_deserialize_unchecked` after key and owner checks
- Client: `@coral-xyz/anchor 0.32.1`, `@solana/web3.js 1.98.4`, `@solana/wallet-adapter-react`, Privy, React 18, Vite 6, `three` 0.187

Built with the official [MagicBlock dev skill](https://github.com/magicblock-labs/magicblock-dev-skill) and [Solana dev skill](https://github.com/solana-foundation/solana-dev-skill).

## Known limits (hackathon scope)

- **Finish timing:** `finish_race` is permissionless and accepts the first fresh read at or after `end_ts`. The keeper calls it immediately, so a slow caller could shift the photo finish by a second or two.
- **No onchain replay:** the replay chart in the UI is recorded client-side. The 120-row onchain history from the spec was dropped because decoding it overflowed the SBF 4 KB stack.
- **Small moves:** 60-second moves are often only a few basis points. Scoring is in ppm, ties are handled, and the track auto-zooms to the spread.
- **Devnet only.** There is no USDC/eSPL, Hydra crank or session keys yet; these are the stretch goals in `spec.md`.

## Credits

- Horse model: ["Horse" by MAXDESIGN-3D](https://sketchfab.com/3d-models/horse-6d0f9c1ce82f41048a282b6c47a50684), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Used unmodified apart from runtime coat tinting; the stalls, riders, tack, track and grandstand are built in code.
