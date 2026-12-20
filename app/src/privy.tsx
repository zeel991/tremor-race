// Privy sign-in: email, Google or X, with an embedded Solana wallet created on first login.
// Off unless VITE_PRIVY_APP_ID is set, so the app still runs with the demo wallet and Phantom alone.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { useWallets, useSignTransaction } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { Wallet } from "@coral-xyz/anchor";
import { BASE_RPC, BASE_WS } from "../../client/derby";

export const PRIVY_APP_ID: string | undefined = import.meta.env.VITE_PRIVY_APP_ID || undefined;

export interface PrivyState {
  enabled: boolean;
  ready: boolean;
  authenticated: boolean;
  /** Embedded wallet as an Anchor wallet, once Privy has created it. */
  wallet: (Wallet & { publicKey: PublicKey }) | null;
  email: string | null;
  login: () => void;
  logout: () => Promise<void>;
}

const OFF: PrivyState = { enabled: false, ready: true, authenticated: false, wallet: null, email: null, login: () => {}, logout: async () => {} };
const Ctx = createContext<PrivyState>(OFF);
export const usePrivyPlayer = () => useContext(Ctx);

const DEVNET = "solana:devnet" as const;

function Bridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { wallets } = useWallets();
  const { signTransaction } = useSignTransaction();
  const embedded = wallets[0] ?? null;

  const wallet = useMemo(() => {
    if (!authenticated || !embedded) return null;
    const publicKey = new PublicKey(embedded.address);
    // Privy signs raw bytes; Anchor hands us web3.js transactions. Bets sign without a popup.
    const sign = async <T extends Transaction | VersionedTransaction>(tx: T): Promise<T> => {
      const bytes = tx instanceof VersionedTransaction
        ? tx.serialize()
        : tx.serialize({ requireAllSignatures: false, verifySignatures: false });
      const { signedTransaction } = await signTransaction({
        transaction: bytes, wallet: embedded, chain: DEVNET, options: { uiOptions: { showWalletUIs: false } },
      });
      return (tx instanceof VersionedTransaction
        ? VersionedTransaction.deserialize(signedTransaction)
        : Transaction.from(signedTransaction)) as T;
    };
    return {
      publicKey,
      signTransaction: sign,
      signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => {
        const out: T[] = [];
        for (const t of txs) out.push(await sign(t));
        return out;
      },
    } as unknown as Wallet & { publicKey: PublicKey };
  }, [authenticated, embedded, signTransaction]);

  const value = useMemo<PrivyState>(() => ({
    enabled: true, ready, authenticated, wallet,
    email: user?.email?.address ?? user?.google?.email ?? (user?.twitter?.username ? `@${user.twitter.username}` : null),
    login: () => login(),
    logout,
  }), [ready, authenticated, wallet, user, login, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function PrivyShell({ children }: { children: ReactNode }) {
  if (!PRIVY_APP_ID) return <>{children}</>;
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        loginMethods: ["email", "google", "twitter"],
        appearance: { theme: "dark", accentColor: "#c8f04b", walletChainType: "solana-only", landingHeader: "Sign in to Tremor" },
        embeddedWallets: { solana: { createOnLogin: "users-without-wallets" } },
        solana: {
          rpcs: { [DEVNET]: { rpc: createSolanaRpc(BASE_RPC), rpcSubscriptions: createSolanaRpcSubscriptions(BASE_WS) } },
        },
      }}
    >
      <Bridge>{children}</Bridge>
    </PrivyProvider>
  );
}
