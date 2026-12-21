import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider, useAnchorWallet } from "@solana/wallet-adapter-react";
import { Keypair, Transaction, VersionedTransaction, type PublicKey } from "@solana/web3.js";
import type { Wallet } from "@coral-xyz/anchor";
import { TRACKS, setTrack } from "../../client/derby";
import { BASE_RPC, BASE_WS } from "../../client/derby";
import { App } from "./App";
import { Portfolio, WinPage } from "./Portfolio";
import { Landing } from "./landing/Landing";
import { ON_RACE, raceUrl, useRoute } from "./ui";
import { PrivyShell, usePrivyPlayer } from "./privy";

/** The signer the game uses: a browser wallet (Phantom, Backpack…) or a local demo burner. */
export interface Player { publicKey: PublicKey; wallet: Wallet; kind: "privy" | "wallet" | "burner" }

const PlayerCtx = createContext<{ player: Player | null; useBurner: () => void; dropBurner: () => void }>({
  player: null, useBurner: () => {}, dropBurner: () => {},
});
export const usePlayer = () => useContext(PlayerCtx);

const BURNER_KEY = "token-derby-burner";
function burnerWallet(kp: Keypair): Wallet {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T) => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]); else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async (tx) => sign(tx),
    signAllTransactions: async (txs) => txs.map(sign),
  } as Wallet;
}

function PlayerProvider({ children }: { children: ReactNode }) {
  const adapter = useAnchorWallet();
  const privy = usePrivyPlayer();
  const [burner, setBurner] = useState<Keypair | null>(() => {
    const s = localStorage.getItem(BURNER_KEY);
    return s ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(s))) : null;
  });
  useEffect(() => { if ((adapter || privy.wallet) && burner) setBurner(null); }, [adapter, privy.wallet, burner]);
  const player = useMemo<Player | null>(() => {
    if (privy.wallet) return { publicKey: privy.wallet.publicKey, wallet: privy.wallet, kind: "privy" };
    if (adapter) return { publicKey: adapter.publicKey, wallet: adapter as Wallet, kind: "wallet" };
    if (burner) return { publicKey: burner.publicKey, wallet: burnerWallet(burner), kind: "burner" };
    return null;
  }, [privy.wallet, adapter, burner]);
  const value = useMemo(() => ({
    player,
    useBurner: () => {
      const s = localStorage.getItem(BURNER_KEY);
      const kp = s ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(s))) : Keypair.generate();
      localStorage.setItem(BURNER_KEY, JSON.stringify(Array.from(kp.secretKey)));
      setBurner(kp);
    },
    dropBurner: () => setBurner(null),
  }), [player]);
  return <PlayerCtx.Provider value={value}>{children}</PlayerCtx.Provider>;
}

function Page() {
  const path = useRoute();
  useEffect(() => {
    if (path.startsWith("/portfolio") || path.startsWith("/w/")) return; // those pages title themselves
    document.title = ON_RACE ? "Play · Tremor" : "Tremor: race the market, live";
  }, [path]);
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "w" && parts.length === 4) return <WinPage raceId={Number(parts[1])} player={parts[2]} horse={Number(parts[3])} />;
  if (!ON_RACE) {
    // the race app moved to race.<site>: send old /play and /portfolio links there
    if (parts[0] === "play" || parts[0] === "portfolio") {
      window.location.replace(raceUrl(parts[0] === "play" ? `/${parts.slice(1).join("/")}` : path));
      return null;
    }
    setTrack(TRACKS[0].id);
    return <Landing />;
  }
  if (parts[0] === "portfolio") return <Portfolio key={parts[1] ?? "me"} address={parts[1]} />;
  // /<track> (or / for the first track): pick the basket before rendering, and remount the game page per track
  const track = TRACKS.find((t) => t.key === parts[0]) ?? TRACKS[0];
  setTrack(track.id);
  return <App key={track.id} />;
}

/** Tell the keeper someone is watching: it pauses races when nobody has the site open. */
const KEEPER_URL = (import.meta.env.VITE_KEEPER_URL as string | undefined) ?? "https://tremor-keeper.onrender.com";
function usePresence() {
  useEffect(() => {
    const ping = () => { if (!document.hidden) fetch(`${KEEPER_URL}/seen`, { mode: "cors", cache: "no-store" }).catch(() => {}); };
    ping();
    const id = setInterval(ping, 30_000);
    document.addEventListener("visibilitychange", ping);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", ping); };
  }, []);
}

export function Root() {
  usePresence();
  return (
    <ConnectionProvider endpoint={BASE_RPC} config={{ commitment: "confirmed", wsEndpoint: BASE_WS }}>
      <WalletProvider wallets={[]} autoConnect>
        <PrivyShell>
          <PlayerProvider>
            <Page />
          </PlayerProvider>
        </PrivyShell>
      </WalletProvider>
    </ConnectionProvider>
  );
}
