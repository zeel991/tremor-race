use anchor_lang::prelude::*;

#[error_code]
pub enum DerbyError {
    #[msg("Signer is not the config admin")]
    Unauthorized,
    #[msg("Invalid config value")]
    InvalidConfig,
    #[msg("Horse index out of range")]
    BadHorse,
    #[msg("Bet is below the minimum")]
    BetTooSmall,
    #[msg("Betting is closed for this race")]
    BettingClosed,
    #[msg("Betting is still open")]
    BettingOpen,
    #[msg("Race is not in the required state")]
    WrongStatus,
    #[msg("Race has not reached its end time")]
    RaceNotOver,
    #[msg("Race is already over; call finish_race")]
    RaceOver,
    #[msg("Too early to abort this race")]
    TooEarlyToAbort,
    #[msg("Price feed account does not match the race configuration")]
    WrongFeed,
    #[msg("Price feed is not owned by the MagicBlock oracle")]
    WrongFeedOwner,
    #[msg("Price feed account could not be decoded")]
    BadFeedData,
    #[msg("Price feed has never been published")]
    FeedNotInitialized,
    #[msg("Price feed is stale")]
    StaleFeed,
    #[msg("Price must be positive")]
    BadPrice,
    #[msg("Expected one feed account per horse in remaining accounts")]
    MissingFeeds,
    #[msg("Ticket does not belong to this race or player")]
    WrongTicket,
    #[msg("Fee already swept or not applicable")]
    NoFee,
    #[msg("Vault does not hold enough lamports")]
    VaultShort,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Race belongs to another track")]
    WrongTrack,
    #[msg("Track is paused")]
    TrackPaused,
    #[msg("Race still has unclaimed tickets")]
    UnclaimedTickets,
}
