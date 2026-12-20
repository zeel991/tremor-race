use anchor_lang::prelude::*;

pub const NUM_HORSES: usize = 6;
/// A track (basket) races between this many and NUM_HORSES runners.
pub const MIN_HORSES: u8 = 2;
pub const MAX_TRACKS: u8 = 16;
pub const MAX_RACE_SECS: u32 = 600;
pub const MAX_FEE_BPS: u16 = 1_000;
/// A stuck race can be aborted (refunds) this long after it should have ended.
pub const ABORT_GRACE_SECS: i64 = 180;
pub const PPM: i128 = 1_000_000;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const TRACK_SEED: &[u8] = b"track";
#[constant]
pub const RACE_SEED: &[u8] = b"race";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const TICKET_SEED: &[u8] = b"ticket";

/// MagicBlock real-time pricing oracle (republishes Pyth Lazer feeds on the ER).
pub const ORACLE_PROGRAM_ID: Pubkey = pubkey!("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd");
