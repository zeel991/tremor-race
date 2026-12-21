// Track lineups: plain data with no program client attached, so server functions can use it too.
import { PublicKey } from "@solana/web3.js";

export interface HorseInfo {
  symbol: string;
  feed: PublicKey;
  /** |exponent| from pyth_lazer_list.json (display only; % change ignores it). */
  decimals: number;
  color: string;
  silks: string;
}

export const pk = (s: string) => new PublicKey(s);
const H = (symbol: string, feed: string, decimals: number, color: string, silks: string): HorseInfo =>
  ({ symbol, feed: pk(feed), decimals, color, silks });

export interface TrackInfo {
  id: number;
  key: string;
  name: string;
  blurb: string;
  /** Feeds only publish while their market is open (US stocks, metals). */
  marketHours?: boolean;
  runners: HorseInfo[];
}

/** Baskets. Runner colours start from each token's own and are adjusted per track so the six
 *  runners on one track stay apart, including for colour-blind viewers (checked all-pairs).
 *  Feed PDAs = ["price_feed","pyth-lazer",<lazer id>] under the oracle program;
 *  every crypto feed here was polled live on devnet-as on 2026-12-20. */
export const TRACKS: TrackInfo[] = [
  { id: 0, key: "majors", name: "Majors", blurb: "The big six of crypto", runners: [
    H("BTC", "71wtTRDY8Gxgw56bXFt2oc6qeAbTxzStdNiC425Z51sr", 8, "#F7931A", "●"),
    H("ETH", "5vaYr1hpv8yrSpu8w3K95x22byYxUJCCNCSYJtqVWPvG", 8, "#4F6BE0", "▲"),
    H("SOL", "ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu", 8, "#C86BFF", "◆"),
    H("XRP", "6ghNHfjf5YP1aKtpAfdHK1KrtKEm5Ww6SaDffDTxf5xX", 8, "#E4E8EE", "✕"),
    H("SUI", "5WLZBMYdJ9PyNLEVxUumz9XZ11446L6dEPHGkPGehJ2j", 8, "#6FBCF0", "◗"),
    H("HYPE", "CxEkVoCUwSAprvAhdWRPH63JeioQVNDtyZYEMRXuLu6x", 8, "#3EE3A8", "≈"),
  ] },
  { id: 1, key: "memes", name: "Memes", blurb: "Pure chaos, biggest swings", runners: [
    H("BONK", "4WWpu2fva3uZjmZS95fezYFfoydmYi3PU7ApnqG9cYss", 10, "#FF5C00", "★"),
    H("WIF", "Cy6KSY9DCcJ5HiKL3H4ir6XiSC1PczCCJj7LEe9Y8A7x", 8, "#C9A27A", "■"),
    H("PEPE", "4vNPKfsD743Qixa993s4woso36m69H3uuqcnj6GMdH7x", 10, "#45A236", "◉"),
    H("DOGE", "Gi5NTTpv9bzBQTgjKyqczJPtSbH1ojebLFgRrP3JKZYZ", 8, "#F5D547", "Ð"),
    H("FART", "CVFcoSKcJZGMDv9xJWNERXxHjs7KcT3RYBPLCHdG2Jok", 8, "#FF7EB6", "~"),
    H("PENGU", "4guYu7di8tSfFgt7hWntxr2v4ZJLf6yp4X8Dq7ECEbqW", 8, "#7AB8FF", "▼"),
  ] },
  { id: 2, key: "solana", name: "Solana", blurb: "Ecosystem tokens head to head", runners: [
    H("SOL", "ENYwebBThHzmzwPLAQvCucUTsjyfBSZdD9ViXksS4jPu", 8, "#9945FF", "◆"),
    H("JUP", "G2kZYbT2e2qig54RH8FY6G5ihq1QsxTZsNVuAZMV7AW2", 8, "#19C37D", "✚"),
    H("JTO", "G27CrnbG37qfRH15eaXbPtNQ48VagMttoJQBarpRK5nc", 8, "#F2F2EA", "▣"),
    H("RAY", "uXugBZDXUvFnBYF5Yizrf8TqfxsgnKBXWEEDZRC3ZtY", 8, "#4DD2FF", "✦"),
    H("PYTH", "8s2NFDX4KSoFPndkajFmWAjGhG7hhH1qnkLu4EMZqzHF", 8, "#B58CFF", "ψ"),
    H("DRIFT", "C2kx6UftgvUYF3ZsTTGnMCvT8GmbK79ZpDtoGr9yCWWz", 8, "#FF8A3D", "⌁"),
  ] },
  { id: 3, key: "wallst", name: "Wall St", blurb: "Stocks and metals, market hours only", marketHours: true, runners: [
    H("AAPL", "B3P5AnSryJKeMk3FZcXsmpKVqoNmGYQE1rfE5KaoZNt1", 5, "#F2F2EE", "A"),
    H("NVDA", "3AD13yFytFWiLQbcGsnEXDeWZ9GZezSx6Y3NqZRoJMaC", 5, "#76B900", "N"),
    H("TSLA", "8L7ccCxTBZaLsMMdhAod5fFnpdEWGSDPW4y1td7y3y8N", 5, "#E82127", "T"),
    H("GOLD", "9Eko45pM9kMQpz9N5d6Rcki8FMKUeyFb1tWhvixhBHBn", 5, "#F0C14B", "Au"),
    H("SILVER", "EB7efVhxL25Jthxf6jJyzFdbJnRvsvJ2CurdRxyGucmS", 5, "#7D8FA3", "Ag"),
  ] },
];
