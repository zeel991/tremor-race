use anchor_lang::prelude::*;

use crate::constants::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, PartialEq, Eq)]
pub struct Horse {
    /// MagicBlock oracle feed PDA (read on the ER only).
    pub feed: Pubkey,
    /// ASCII symbol, zero padded, e.g. b"SOL\0\0\0\0\0".
    pub symbol: [u8; 8],
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub treasury: Pubkey,
    pub fee_bps: u16,
    pub bet_secs: u32,
    pub race_secs: u32,
    pub max_age_s: u32,
    pub min_bet: u64,
    pub next_race_id: u64,
    pub horses: [Horse; NUM_HORSES],
    pub bump: u8,
}

/// A basket of runners (crypto majors, memes, stocks...). Each track runs its own races.
#[account]
#[derive(InitSpace)]
pub struct Track {
    pub track_id: u8,
    /// Display name, zero padded.
    pub name: [u8; 16],
    pub num_horses: u8,
    pub horses: [Horse; NUM_HORSES],
    /// Latest race opened on this track and the one before it (valid once has_race / race_count > 1).
    pub last_race_id: u64,
    pub prev_race_id: u64,
    pub race_count: u64,
    pub paused: bool,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum RaceStatus {
    /// On base: accepting bets until `bet_close_ts`, then delegated to the ER.
    Betting,
    /// On the ER: horses are running.
    Running,
    /// Result recorded and committed back to base.
    Finished,
    /// Aborted; every ticket refunds in full.
    Cancelled,
}

#[account]
#[derive(InitSpace)]
pub struct Race {
    pub race_id: u64,
    pub bump: u8,
    pub status: RaceStatus,
    pub created_ts: i64,
    pub bet_close_ts: i64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub race_secs: u32,
    pub max_age_s: u32,
    pub fee_bps: u16,
    pub horses: [Horse; NUM_HORSES],
    pub start_price: [i64; NUM_HORSES],
    pub last_price: [i64; NUM_HORSES],
    /// Price change since the start in parts per million.
    pub change_ppm: [i64; NUM_HORSES],
    pub pools: [u64; NUM_HORSES],
    pub total_pool: u64,
    pub tickets: u32,
    /// Bit i set => horse i won (ties set several bits).
    pub winner_mask: u8,
    pub tick_count: u32,
    pub last_tick_ts: i64,
    pub fee_taken: bool,
    pub paid_out: u64,
    /// Track this race ran on, and how many of `horses` are real runners.
    pub track_id: u8,
    pub num_horses: u8,
    /// Tickets claimed (and closed) so far; the race can be closed once this equals `tickets`.
    pub claims: u32,
}

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub race: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Ticket {
    pub race: Pubkey,
    pub player: Pubkey,
    pub horse: u8,
    pub amount: u64,
    pub bump: u8,
}

#[event]
pub struct BetPlaced {
    pub race_id: u64,
    pub player: Pubkey,
    pub horse: u8,
    pub amount: u64,
}

#[event]
pub struct RaceFinished {
    pub race_id: u64,
    pub winner_mask: u8,
    pub change_ppm: [i64; NUM_HORSES],
}

#[event]
pub struct Claimed {
    pub race_id: u64,
    pub player: Pubkey,
    pub horse: u8,
    pub payout: u64,
}
