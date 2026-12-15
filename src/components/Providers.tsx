"use client";
import { WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@/styles/wallet-adapter.css";

/** Wallet Standard wallets are auto-detected. The wallet only supplies a public key (the quote `taker`); nothing is ever signed. */
export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <WalletProvider wallets={[]} autoConnect>
      <WalletModalProvider>{children}</WalletModalProvider>
    </WalletProvider>
  );
}
