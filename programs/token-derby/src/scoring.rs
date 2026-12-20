//! Pure race and payout math. No account access, so it is unit tested on the host.
use crate::constants::{NUM_HORSES, PPM};

/// (now - start) / start in parts per million, truncated toward zero.
pub fn change_ppm(start: i64, now: i64) -> Option<i64> {
    if start <= 0 || now <= 0 {
        return None;
    }
    let diff = (now as i128).checked_sub(start as i128)?;
    let v = diff.checked_mul(PPM)?.checked_div(start as i128)?;
    i64::try_from(v).ok()
}

/// Every runner (among the first `n`) sharing the best change wins.
pub fn winner_mask(ppm: &[i64; NUM_HORSES], n: usize) -> u8 {
    let n = n.clamp(1, NUM_HORSES);
    let best = *ppm[..n].iter().max().unwrap();
    ppm[..n]
        .iter()
        .enumerate()
        .filter(|(_, p)| **p == best)
        .fold(0u8, |m, (i, _)| m | (1 << i))
}

pub fn fee(total: u64, fee_bps: u16) -> u64 {
    ((total as u128) * (fee_bps as u128) / 10_000) as u64
}

pub fn winning_pool(pools: &[u64; NUM_HORSES], mask: u8) -> u64 {
    pools
        .iter()
        .enumerate()
        .filter(|(i, _)| mask & (1 << i) != 0)
        .map(|(_, p)| *p)
        .sum()
}

/// A finished race refunds everyone (no fee) when nobody backed a winner or
/// when fewer than two horses attracted bets (no real contest).
pub fn is_refund_race(pools: &[u64; NUM_HORSES], mask: u8) -> bool {
    let horses_with_bets = pools.iter().filter(|p| **p > 0).count();
    winning_pool(pools, mask) == 0 || horses_with_bets < 2
}

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    Refund(u64),
    Win(u64),
    Lose,
}

/// What a single ticket is owed once the race is Finished.
pub fn ticket_outcome(
    pools: &[u64; NUM_HORSES],
    total: u64,
    fee_bps: u16,
    mask: u8,
    horse: u8,
    amount: u64,
) -> Outcome {
    if is_refund_race(pools, mask) {
        return Outcome::Refund(amount);
    }
    if mask & (1 << horse) == 0 {
        return Outcome::Lose;
    }
    let net = total - fee(total, fee_bps);
    let wp = winning_pool(pools, mask) as u128;
    Outcome::Win(((amount as u128) * (net as u128) / wp) as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ppm_math() {
        assert_eq!(change_ppm(100_000_000, 100_010_000), Some(100)); // +0.01%
        assert_eq!(change_ppm(20_442, 20_443), Some(48)); // one BONK tick
        assert_eq!(change_ppm(20_442, 20_441), Some(-48));
        assert_eq!(change_ppm(0, 5), None);
        assert_eq!(change_ppm(5, -1), None);
        // huge values do not overflow
        assert!(change_ppm(i64::MAX / 2, i64::MAX).is_some());
    }

    #[test]
    fn winners_and_ties() {
        assert_eq!(winner_mask(&[1, 5, 3, -2, 0, 4], NUM_HORSES), 0b000010);
        assert_eq!(winner_mask(&[7, 5, 7, -2, 0, 4], NUM_HORSES), 0b000101);
        assert_eq!(winner_mask(&[0; 6], NUM_HORSES), 0b111111);
        // a five-runner track ignores the unused sixth slot
        assert_eq!(winner_mask(&[1, 5, 3, -2, 0, 9], 5), 0b000010);
        assert_eq!(winner_mask(&[0; 6], 5), 0b011111);
    }

    #[test]
    fn payouts() {
        let pools = [100, 300, 0, 0, 0, 0];
        let total = 400;
        // horse 0 wins with 2% fee: net 392, horse-0 pool 100
        assert_eq!(ticket_outcome(&pools, total, 200, 0b01, 0, 50), Outcome::Win(196));
        assert_eq!(ticket_outcome(&pools, total, 200, 0b01, 1, 300), Outcome::Lose);
        // tie between 0 and 1: share 392 over 400
        assert_eq!(ticket_outcome(&pools, total, 200, 0b11, 1, 300), Outcome::Win(294));
        // nobody on winner => refund
        assert_eq!(ticket_outcome(&pools, total, 200, 0b100, 1, 300), Outcome::Refund(300));
        // single-horse race => refund
        assert_eq!(ticket_outcome(&[500, 0, 0, 0, 0, 0], 500, 200, 0b1, 0, 500), Outcome::Refund(500));
    }

    #[test]
    fn payouts_never_exceed_net_pot() {
        let pools = [333_333, 333_333, 333_334, 1, 0, 0];
        let total: u64 = pools.iter().sum();
        let mask = 0b111;
        let tickets = [(0u8, 111_111u64), (0, 222_222), (1, 333_333), (2, 333_334)];
        let paid: u64 = tickets
            .iter()
            .map(|(h, a)| match ticket_outcome(&pools, total, 200, mask, *h, *a) {
                Outcome::Win(x) => x,
                _ => 0,
            })
            .sum();
        assert!(paid <= total - fee(total, 200));
    }
}
