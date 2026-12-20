//! Token Derby: six tokens race for N seconds; each horse's position is its live % price move.
//!
//! Lifecycle (see spec.md §7):
//!   base:  init_config → create_race → place_bet… → delegate_race
//!   ER:    start_race → tick… → finish_race (commit_and_undelegate)
//!   base:  claim… / sweep_fee          (abort_race / cancel_race are the timeout exits)
pub mod constants;
pub mod error;
pub mod oracle;
pub mod scoring;
pub mod state;

use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::{FoldableIntentBuilder, MagicIntentBundleBuilder};

pub use constants::*;
use error::DerbyError;
use scoring::Outcome;
pub use state::*;

declare_id!("AFeW6ooUCCx2Gqc8w7rUdK9NhdFWzy1fbDbyXPxDXJy9");

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ConfigParams {
    pub treasury: Pubkey,
    pub fee_bps: u16,
    pub bet_secs: u32,
    pub race_secs: u32,
    pub max_age_s: u32,
    pub min_bet: u64,
    pub horses: [Horse; NUM_HORSES],
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct TrackParams {
    pub name: [u8; 16],
    pub num_horses: u8,
    /// Slots at index >= num_horses are ignored (pass Pubkey::default()).
    pub horses: [Horse; NUM_HORSES],
    pub paused: bool,
}

impl TrackParams {
    fn validate(&self) -> Result<()> {
        require!(
            self.num_horses >= MIN_HORSES && (self.num_horses as usize) <= NUM_HORSES,
            DerbyError::InvalidConfig
        );
        for h in self.horses[..self.num_horses as usize].iter() {
            require!(h.feed != Pubkey::default(), DerbyError::InvalidConfig);
        }
        Ok(())
    }
}

impl ConfigParams {
    fn validate(&self) -> Result<()> {
        require!(self.fee_bps <= MAX_FEE_BPS, DerbyError::InvalidConfig);
        require!(self.bet_secs >= 5, DerbyError::InvalidConfig);
        require!(
            self.race_secs >= 5 && self.race_secs <= MAX_RACE_SECS,
            DerbyError::InvalidConfig
        );
        require!(self.max_age_s >= 1 && self.max_age_s <= 60, DerbyError::InvalidConfig);
        require!(self.min_bet > 0, DerbyError::InvalidConfig);
        for h in self.horses.iter() {
            require!(h.feed != Pubkey::default(), DerbyError::InvalidConfig);
        }
        Ok(())
    }
}

#[ephemeral]
#[program]
pub mod token_derby {
    use super::*;

    // ───────────────────────────── base layer: setup ─────────────────────────────

    pub fn init_config(ctx: Context<InitConfig>, params: ConfigParams) -> Result<()> {
        params.validate()?;
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.next_race_id = 0;
        c.bump = ctx.bumps.config;
        apply_params(c, &params);
        Ok(())
    }

    pub fn update_config(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
        params.validate()?;
        apply_params(&mut ctx.accounts.config, &params);
        Ok(())
    }

    /// Creates a basket of runners. Races on it copy its runners at creation.
    pub fn init_track(ctx: Context<InitTrack>, track_id: u8, params: TrackParams) -> Result<()> {
        require!(track_id < MAX_TRACKS, DerbyError::InvalidConfig);
        params.validate()?;
        let t = &mut ctx.accounts.track;
        t.track_id = track_id;
        t.bump = ctx.bumps.track;
        apply_track(t, &params);
        Ok(())
    }

    pub fn update_track(ctx: Context<UpdateTrack>, params: TrackParams) -> Result<()> {
        params.validate()?;
        apply_track(&mut ctx.accounts.track, &params);
        Ok(())
    }

    /// Opens a new race on a track. Anyone (normally the keeper) may call it.
    /// Race ids stay global so every race PDA, vault and ticket keeps its existing seeds.
    pub fn create_race(ctx: Context<CreateRace>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let config = &mut ctx.accounts.config;
        let track = &mut ctx.accounts.track;
        require!(!track.paused, DerbyError::TrackPaused);
        let race = &mut ctx.accounts.race;
        race.race_id = config.next_race_id;
        race.bump = ctx.bumps.race;
        race.status = RaceStatus::Betting;
        race.created_ts = now;
        race.bet_close_ts = now + config.bet_secs as i64;
        race.race_secs = config.race_secs;
        race.max_age_s = config.max_age_s;
        race.fee_bps = config.fee_bps;
        race.horses = track.horses;
        race.track_id = track.track_id;
        race.num_horses = track.num_horses;
        race.claims = 0;
        if track.race_count > 0 {
            track.prev_race_id = track.last_race_id;
        }
        track.last_race_id = race.race_id;
        track.race_count = track.race_count.checked_add(1).ok_or(DerbyError::MathOverflow)?;
        config.next_race_id = config.next_race_id.checked_add(1).ok_or(DerbyError::MathOverflow)?;

        let vault = &mut ctx.accounts.vault;
        vault.race = race.key();
        vault.bump = ctx.bumps.vault;
        Ok(())
    }

    // ───────────────────────────── base layer: betting ───────────────────────────

    pub fn place_bet(ctx: Context<PlaceBet>, horse: u8, amount: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let race = &mut ctx.accounts.race;
        require!(horse < race.num_horses, DerbyError::BadHorse);
        require!(race.status == RaceStatus::Betting, DerbyError::BettingClosed);
        require!(now < race.bet_close_ts, DerbyError::BettingClosed);
        require!(amount >= ctx.accounts.config.min_bet, DerbyError::BetTooSmall);

        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.player.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                },
            ),
            amount,
        )?;

        let ticket = &mut ctx.accounts.ticket;
        if ticket.amount == 0 {
            ticket.race = race.key();
            ticket.player = ctx.accounts.player.key();
            ticket.horse = horse;
            ticket.bump = ctx.bumps.ticket;
            race.tickets = race.tickets.checked_add(1).ok_or(DerbyError::MathOverflow)?;
        }
        ticket.amount = ticket.amount.checked_add(amount).ok_or(DerbyError::MathOverflow)?;
        let h = horse as usize;
        race.pools[h] = race.pools[h].checked_add(amount).ok_or(DerbyError::MathOverflow)?;
        race.total_pool = race.total_pool.checked_add(amount).ok_or(DerbyError::MathOverflow)?;

        emit!(BetPlaced { race_id: race.race_id, player: ticket.player, horse, amount });
        Ok(())
    }

    /// Hands the race account to the Ephemeral Rollup once betting has closed.
    /// Optional `remaining_accounts[0]` pins the ER validator identity.
    pub fn delegate_race(ctx: Context<DelegateRace>, race_id: u64) -> Result<()> {
        {
            require_keys_eq!(*ctx.accounts.race.owner, crate::ID, DerbyError::WrongStatus);
            let data = ctx.accounts.race.try_borrow_data()?;
            let race = Race::try_deserialize(&mut &data[..])?;
            require!(race.race_id == race_id, DerbyError::WrongStatus);
            require!(race.status == RaceStatus::Betting, DerbyError::WrongStatus);
            require!(
                Clock::get()?.unix_timestamp >= race.bet_close_ts,
                DerbyError::BettingOpen
            );
        }
        let validator = ctx.remaining_accounts.first().map(|v| v.key());
        ctx.accounts.delegate_race(
            &ctx.accounts.payer,
            &[RACE_SEED, &race_id.to_le_bytes()],
            DelegateConfig { validator, ..Default::default() },
        )?;
        Ok(())
    }

    // ───────────────────────────── ER: the race itself ───────────────────────────

    /// Gates open: records every horse's starting price. `remaining_accounts` = 6 feeds in order.
    pub fn start_race<'info>(ctx: Context<'info, RaceOnEr<'info>>) -> Result<()> {
        let clock = Clock::get()?;
        let race = &mut ctx.accounts.race;
        require!(race.status == RaceStatus::Betting, DerbyError::WrongStatus);
        require!(clock.unix_timestamp >= race.bet_close_ts, DerbyError::BettingOpen);
        let prices = read_all(race, ctx.remaining_accounts, &clock)?;
        race.start_price = prices;
        race.last_price = prices;
        race.change_ppm = [0; NUM_HORSES];
        race.start_ts = clock.unix_timestamp;
        race.end_ts = clock.unix_timestamp + race.race_secs as i64;
        race.status = RaceStatus::Running;
        race.last_tick_ts = clock.unix_timestamp;
        race.tick_count = 0;
        Ok(())
    }

    /// Records current positions. Permissionless and harmless: it only snapshots oracle prices.
    pub fn tick<'info>(ctx: Context<'info, RaceOnEr<'info>>) -> Result<()> {
        let clock = Clock::get()?;
        let race = &mut ctx.accounts.race;
        require!(race.status == RaceStatus::Running, DerbyError::WrongStatus);
        require!(clock.unix_timestamp < race.end_ts, DerbyError::RaceOver);
        update_positions(race, ctx.remaining_accounts, &clock)?;
        Ok(())
    }

    /// Photo finish: final read, pick the winner(s), settle the race account back to Solana.
    pub fn finish_race<'info>(ctx: Context<'info, SettleRace<'info>>) -> Result<()> {
        let clock = Clock::get()?;
        {
            let race = &mut ctx.accounts.race;
            require!(race.status == RaceStatus::Running, DerbyError::WrongStatus);
            require!(clock.unix_timestamp >= race.end_ts, DerbyError::RaceNotOver);
            update_positions(race, ctx.remaining_accounts, &clock)?;
            race.winner_mask = scoring::winner_mask(&race.change_ppm, race.num_horses as usize);
            race.status = RaceStatus::Finished;
            emit!(RaceFinished {
                race_id: race.race_id,
                winner_mask: race.winner_mask,
                change_ppm: race.change_ppm,
            });
        }
        commit_and_undelegate_race(&ctx)
    }

    /// Timeout exit on the ER: a race that never started or never finished is cancelled
    /// (full refunds) and returned to Solana.
    pub fn abort_race<'info>(ctx: Context<'info, SettleRace<'info>>) -> Result<()> {
        {
            let race = &mut ctx.accounts.race;
            require!(
                matches!(race.status, RaceStatus::Betting | RaceStatus::Running),
                DerbyError::WrongStatus
            );
            let deadline = race.bet_close_ts + race.race_secs as i64 + ABORT_GRACE_SECS;
            require!(Clock::get()?.unix_timestamp >= deadline, DerbyError::TooEarlyToAbort);
            race.status = RaceStatus::Cancelled;
        }
        commit_and_undelegate_race(&ctx)
    }

    // ───────────────────────────── base layer: settlement ────────────────────────

    /// Timeout exit on base for a race that was never delegated. The admin may cancel any time.
    pub fn cancel_race(ctx: Context<CancelRace>) -> Result<()> {
        let race = &mut ctx.accounts.race;
        require!(race.status == RaceStatus::Betting, DerbyError::WrongStatus);
        let is_admin = ctx.accounts.caller.key() == ctx.accounts.config.admin;
        let deadline = race.bet_close_ts + race.race_secs as i64 + ABORT_GRACE_SECS;
        require!(
            is_admin || Clock::get()?.unix_timestamp >= deadline,
            DerbyError::TooEarlyToAbort
        );
        race.status = RaceStatus::Cancelled;
        Ok(())
    }

    /// Pays a winning or refundable ticket and closes it (rent returns to the player).
    /// Losing tickets can also be closed this way to recover their rent.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let race = &mut ctx.accounts.race;
        let ticket = &ctx.accounts.ticket;
        let payout = match race.status {
            RaceStatus::Cancelled => ticket.amount,
            RaceStatus::Finished => match scoring::ticket_outcome(
                &race.pools,
                race.total_pool,
                race.fee_bps,
                race.winner_mask,
                ticket.horse,
                ticket.amount,
            ) {
                Outcome::Refund(x) | Outcome::Win(x) => x,
                Outcome::Lose => 0,
            },
            _ => return err!(DerbyError::WrongStatus),
        };
        if payout > 0 {
            pay_from_vault(
                &ctx.accounts.vault.to_account_info(),
                &ctx.accounts.player.to_account_info(),
                payout,
            )?;
            race.paid_out = race.paid_out.checked_add(payout).ok_or(DerbyError::MathOverflow)?;
        }
        race.claims = race.claims.saturating_add(1);
        emit!(Claimed { race_id: race.race_id, player: ticket.player, horse: ticket.horse, payout });
        Ok(())
    }

    /// Reclaims a settled race once every ticket is claimed. The race rent returns to the
    /// admin; whatever is left in the vault (the fee, rounding dust) goes to the treasury.
    pub fn close_race(ctx: Context<CloseRace>) -> Result<()> {
        let race = &ctx.accounts.race;
        require!(
            matches!(race.status, RaceStatus::Finished | RaceStatus::Cancelled),
            DerbyError::WrongStatus
        );
        require!(race.claims >= race.tickets, DerbyError::UnclaimedTickets);
        let vault = ctx.accounts.vault.to_account_info();
        let treasury = ctx.accounts.treasury.to_account_info();
        let all = vault.lamports();
        **vault.try_borrow_mut_lamports()? = 0;
        **treasury.try_borrow_mut_lamports()? += all;
        vault.assign(&anchor_lang::system_program::ID);
        vault.resize(0)?;
        Ok(())
    }

    pub fn sweep_fee(ctx: Context<SweepFee>) -> Result<()> {
        let race = &mut ctx.accounts.race;
        require!(race.status == RaceStatus::Finished, DerbyError::WrongStatus);
        require!(!race.fee_taken, DerbyError::NoFee);
        require!(!scoring::is_refund_race(&race.pools, race.winner_mask), DerbyError::NoFee);
        let fee = scoring::fee(race.total_pool, race.fee_bps);
        race.fee_taken = true;
        if fee > 0 {
            pay_from_vault(
                &ctx.accounts.vault.to_account_info(),
                &ctx.accounts.treasury.to_account_info(),
                fee,
            )?;
        }
        Ok(())
    }
}

// ───────────────────────────── helpers ─────────────────────────────

fn apply_params(c: &mut Config, p: &ConfigParams) {
    c.treasury = p.treasury;
    c.fee_bps = p.fee_bps;
    c.bet_secs = p.bet_secs;
    c.race_secs = p.race_secs;
    c.max_age_s = p.max_age_s;
    c.min_bet = p.min_bet;
    c.horses = p.horses;
}

fn apply_track(t: &mut Track, p: &TrackParams) {
    t.name = p.name;
    t.num_horses = p.num_horses;
    t.horses = p.horses;
    t.paused = p.paused;
}

/// Prices for the race's real runners; unused slots stay 0.
fn read_all(race: &Race, feeds: &[AccountInfo], clock: &Clock) -> Result<[i64; NUM_HORSES]> {
    let n = race.num_horses as usize;
    require!(feeds.len() >= n, DerbyError::MissingFeeds);
    let mut out = [0i64; NUM_HORSES];
    for i in 0..n {
        out[i] = oracle::read_price(&feeds[i], &race.horses[i].feed, clock, race.max_age_s)?;
    }
    Ok(out)
}

fn update_positions(race: &mut Race, feeds: &[AccountInfo], clock: &Clock) -> Result<()> {
    let prices = read_all(race, feeds, clock)?;
    for i in 0..race.num_horses as usize {
        race.last_price[i] = prices[i];
        race.change_ppm[i] =
            scoring::change_ppm(race.start_price[i], prices[i]).ok_or(DerbyError::MathOverflow)?;
    }
    race.tick_count = race.tick_count.saturating_add(1);
    race.last_tick_ts = clock.unix_timestamp;
    Ok(())
}

fn commit_and_undelegate_race<'info>(ctx: &Context<'info, SettleRace<'info>>) -> Result<()> {
    // Serialize our changes into the account before the commit CPI reads its data.
    ctx.accounts.race.exit(&crate::ID)?;
    MagicIntentBundleBuilder::new(
        ctx.accounts.payer.to_account_info(),
        ctx.accounts.magic_context.to_account_info(),
        ctx.accounts.magic_program.to_account_info(),
    )
    .commit_and_undelegate(&[ctx.accounts.race.to_account_info()])
    .build_and_invoke()?;
    Ok(())
}

fn pay_from_vault(vault: &AccountInfo, to: &AccountInfo, amount: u64) -> Result<()> {
    let rent_min = Rent::get()?.minimum_balance(vault.data_len());
    let available = vault.lamports().saturating_sub(rent_min);
    require!(available >= amount, DerbyError::VaultShort);
    **vault.try_borrow_mut_lamports()? -= amount;
    **to.try_borrow_mut_lamports()? += amount;
    Ok(())
}

// ───────────────────────────── account contexts ─────────────────────────────

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DerbyError::Unauthorized)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
#[instruction(track_id: u8)]
pub struct InitTrack<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DerbyError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(init, payer = admin, space = 8 + Track::INIT_SPACE, seeds = [TRACK_SEED, &[track_id]], bump)]
    pub track: Account<'info, Track>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateTrack<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DerbyError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [TRACK_SEED, &[track.track_id]], bump = track.bump)]
    pub track: Account<'info, Track>,
}

#[derive(Accounts)]
pub struct CloseRace<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DerbyError::Unauthorized, has_one = treasury @ DerbyError::Unauthorized)]
    pub config: Account<'info, Config>,
    /// CHECK: must equal config.treasury (has_one above); only receives lamports.
    #[account(mut)]
    pub treasury: UncheckedAccount<'info>,
    #[account(mut, close = admin, seeds = [RACE_SEED, &race.race_id.to_le_bytes()], bump = race.bump)]
    pub race: Box<Account<'info, Race>>,
    /// CHECK: the race's vault PDA (seeds checked); emptied and handed back to the system program.
    #[account(mut, seeds = [VAULT_SEED, race.key().as_ref()], bump)]
    pub vault: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CreateRace<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [TRACK_SEED, &[track.track_id]], bump = track.bump)]
    pub track: Account<'info, Track>,
    #[account(
        init,
        payer = payer,
        space = 8 + Race::INIT_SPACE,
        seeds = [RACE_SEED, &config.next_race_id.to_le_bytes()],
        bump
    )]
    pub race: Box<Account<'info, Race>>,
    #[account(
        init,
        payer = payer,
        space = 8 + Vault::INIT_SPACE,
        seeds = [VAULT_SEED, race.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, Vault>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(horse: u8)]
pub struct PlaceBet<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [RACE_SEED, &race.race_id.to_le_bytes()], bump = race.bump)]
    pub race: Box<Account<'info, Race>>,
    #[account(mut, seeds = [VAULT_SEED, race.key().as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
    #[account(
        init_if_needed,
        payer = player,
        space = 8 + Ticket::INIT_SPACE,
        seeds = [TICKET_SEED, race.key().as_ref(), player.key().as_ref(), &[horse]],
        bump
    )]
    pub ticket: Account<'info, Ticket>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(race_id: u64)]
pub struct DelegateRace<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: the race PDA; owner, discriminator and state are checked in the handler.
    #[account(mut, del, seeds = [RACE_SEED, &race_id.to_le_bytes()], bump)]
    pub race: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct RaceOnEr<'info> {
    pub caller: Signer<'info>,
    #[account(mut, seeds = [RACE_SEED, &race.race_id.to_le_bytes()], bump = race.bump)]
    pub race: Box<Account<'info, Race>>,
}

#[commit]
#[derive(Accounts)]
pub struct SettleRace<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [RACE_SEED, &race.race_id.to_le_bytes()], bump = race.bump)]
    pub race: Box<Account<'info, Race>>,
}

#[derive(Accounts)]
pub struct CancelRace<'info> {
    pub caller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [RACE_SEED, &race.race_id.to_le_bytes()], bump = race.bump)]
    pub race: Box<Account<'info, Race>>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut, seeds = [RACE_SEED, &race.race_id.to_le_bytes()], bump = race.bump)]
    pub race: Box<Account<'info, Race>>,
    #[account(mut, seeds = [VAULT_SEED, race.key().as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
    #[account(
        mut,
        close = player,
        seeds = [TICKET_SEED, race.key().as_ref(), player.key().as_ref(), &[ticket.horse]],
        bump = ticket.bump,
        has_one = player @ DerbyError::WrongTicket,
        has_one = race @ DerbyError::WrongTicket,
    )]
    pub ticket: Account<'info, Ticket>,
}

#[derive(Accounts)]
pub struct SweepFee<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DerbyError::Unauthorized, has_one = treasury @ DerbyError::Unauthorized)]
    pub config: Account<'info, Config>,
    /// CHECK: must equal config.treasury (has_one above); only receives lamports.
    #[account(mut)]
    pub treasury: UncheckedAccount<'info>,
    #[account(mut, seeds = [RACE_SEED, &race.race_id.to_le_bytes()], bump = race.bump)]
    pub race: Box<Account<'info, Race>>,
    #[account(mut, seeds = [VAULT_SEED, race.key().as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}
