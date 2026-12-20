import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider, useAnchorWallet } from "@solana/wallet-adapter-react";
import { Keypair, Transaction, VersionedTransaction, type PublicKey } from "@solana/web3.js";
import type { Wallet } from "@coral-xyz/anchor";
import { TRACKS, setTrack } from "../../client/derby";
import { BASE_RPC, BASE_WS } from "../../client/derby";
import { App } from "./App";
import { Landing } from "./landing/Landing";
import { useRoute } from "./ui";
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
    document.title = path.startsWith("/play") ? "Play · Tremor" : "Tremor: race the market, live";
  }, [path]);
  if (!path.startsWith("/play")) { setTrack(TRACKS[0].id); return <Landing />; }
  // /play/<track>: pick the basket before rendering, and remount the game page per track
  const key = path.split("/")[2];
  const track = TRACKS.find((t) => t.key === key) ?? TRACKS[0];
  setTrack(track.id);
  return <App key={track.id} />;
}

export function Root() {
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
