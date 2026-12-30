import "@fontsource-variable/geist";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import "@fontsource-variable/space-grotesk";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "NEXUS AI, Enterprise Intelligence Platform", template: "%s, NEXUS AI" },
  description: "Turn organizational knowledge into actionable intelligence: verified, cited answers from your own documents.",
};
export const viewport: Viewport = { themeColor: "#f5f1e8" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
