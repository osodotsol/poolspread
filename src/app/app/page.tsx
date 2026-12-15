import type { Metadata } from "next";
import Providers from "@/components/Providers";
import Workspace from "@/components/app/Workspace";
import { PageTransition } from "@/components/landing/Chrome";

export const metadata: Metadata = {
  title: "Scanner · PoolSpread",
  description: "Solana tokens trading in more than one pool. Compare pools and verify trades with live quotes.",
};

export default function AppPage() {
  return (
    <PageTransition>
      <Providers>
        <Workspace />
      </Providers>
    </PageTransition>
  );
}
