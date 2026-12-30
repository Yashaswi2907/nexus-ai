"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { Component, useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/format";

const Scene = dynamic(() => import("./rotary-scene"), { ssr: false });

/** If the 3D scene fails for any reason, the still image underneath stays visible. */
class Quiet extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function canRender3D(): boolean {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (memory < 3 || saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export function HeroVisual({ className }: { className?: string }) {
  const [mode, setMode] = useState<"still" | "3d">("still");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!canRender3D()) return;
    // Let the headline paint before downloading three.js.
    const id = window.setTimeout(() => setMode("3d"), 150);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className={cn("relative lg:[mask-image:linear-gradient(to_right,transparent,#000_16%)]", className)} aria-hidden>
      <Image src="/hero-still.webp" alt="" fill priority sizes="(max-width: 1024px) 100vw, 60vw" className={cn("object-contain transition-opacity duration-700", mode === "3d" && ready && "opacity-0")} />
      {mode === "3d" && <div className={cn("absolute inset-0 transition-opacity duration-700", ready ? "opacity-100" : "opacity-0")}><Quiet onFail={() => setReady(false)}><Scene onReady={() => setReady(true)} /></Quiet></div>}
    </div>
  );
}
