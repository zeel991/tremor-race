//! Reading MagicBlock pricing-oracle feeds safely (see the magicblock skill's pricing-oracle.md).
//! Feeds are PriceUpdateV3 accounts owned by the oracle program with a PriceUpdateV2-compatible
//! layout, so they are decoded with `try_deserialize_unchecked` after explicit key/owner checks.
use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::constants::ORACLE_PROGRAM_ID;
use crate::error::DerbyError;

pub fn read_price(feed: &AccountInfo, expected: &Pubkey, clock: &Clock, max_age_s: u32) -> Result<i64> {
    require_keys_eq!(*feed.key, *expected, DerbyError::WrongFeed);
    require_keys_eq!(*feed.owner, ORACLE_PROGRAM_ID, DerbyError::WrongFeedOwner);
    let data = feed.try_borrow_data()?;
    let update = PriceUpdateV2::try_deserialize_unchecked(&mut &data[..])
        .map_err(|_| error!(DerbyError::BadFeedData))?;
    require!(update.posted_slot > 0, DerbyError::FeedNotInitialized);
    // The stored feed id is the feed account's own address, not the Pyth Lazer id.
    let price = update
        .get_price_no_older_than(clock, max_age_s as u64, &expected.to_bytes())
        .map_err(|_| error!(DerbyError::StaleFeed))?;
    require!(price.price > 0, DerbyError::BadPrice);
    Ok(price.price)
}
