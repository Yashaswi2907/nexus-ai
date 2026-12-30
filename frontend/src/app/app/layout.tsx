import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell";

export const metadata: Metadata = { title: "Workspace", robots: { index: false } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}
