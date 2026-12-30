"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";

/**
 * A rotary card file. Loose documents drift in space, fly into their slots and become one
 * ordered index that keeps turning. A few stay outside, linked to the index by moving data.
 */
const CARD = { w: 2.7, h: 1.62, d: 0.014 };
const HUB = 0.62;
const SLOTS = 45;
const OUTLIERS = 9;
const PAPER = ["#fffdf7", "#fbf6ea", "#f3ecdc", "#fffaf0"];
const ACCENT: Record<number, string> = { 4: "#e8753d", 11: "#c7f05a", 17: "#8c9b82", 23: "#e8753d", 30: "#c7f05a", 36: "#f16f61", 41: "#8c9b82" };

// Seeded, so the arrangement is the same on every visit and in the static fallback.
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function cardGeometry(tab: number): THREE.ExtrudeGeometry {
  const { w, h, d } = CARD;
  const left = -w / 2 + 0.12 + tab * 0.82;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(w / 2, h);
  shape.lineTo(left + 0.78, h);
  shape.lineTo(left + 0.7, h + 0.17);
  shape.lineTo(left + 0.08, h + 0.17);
  shape.lineTo(left, h);
  shape.lineTo(-w / 2, h);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geometry.translate(0, 0, -d / 2);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / w + 0.5, position.getY(i) / (h + 0.17));
  return geometry;
}

/** Ruled lines and a heading, drawn once and shared by every card. */
function cardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 340;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 512, 340);
  c.fillStyle = "rgba(23,27,24,.78)";
  c.fillRect(40, 66, 190, 13);
  c.fillStyle = "rgba(23,27,24,.26)";
  [430, 396, 418, 300, 410, 372, 240].forEach((width, i) => c.fillRect(40, 108 + i * 26, width, 6));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

interface CardState {
  slot: number;
  from: THREE.Vector3;
  spin: THREE.Quaternion;
  delay: number;
  lift: number;
}

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const X = new THREE.Vector3(1, 0, 0);

function Index({ still, energy }: { still: boolean; energy: RefObject<number> }) {
  const wheel = useRef<THREE.Group>(null);
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const hovered = useRef(-1);
  const started = useRef<number | null>(null);
  const texture = useMemo(cardTexture, []);
  const geometries = useMemo(() => [0, 1, 2].map(cardGeometry), []);
  const cards = useMemo<CardState[]>(() => {
    const random = seeded(7);
    return Array.from({ length: SLOTS }, (_, slot) => ({
      slot,
      from: new THREE.Vector3((random() - 0.5) * 13, (random() - 0.5) * 9, (random() - 0.5) * 7 - 1),
      spin: new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 5, random() * 5, random() * 5)),
      delay: random() * 1.5,
      lift: 0,
    }));
  }, []);
  const work = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1), home: new THREE.Quaternion() }), []);

  useLayoutEffect(() => {
    const color = new THREE.Color();
    cards.forEach(({ slot }) => meshes.current[slot % 3]?.setColorAt(Math.floor(slot / 3), color.set(ACCENT[slot] ?? PAPER[slot % PAPER.length])));
    meshes.current.forEach((m) => m?.instanceColor && (m.instanceColor.needsUpdate = true));
  }, [cards]);
  useEffect(() => () => { texture.dispose(); geometries.forEach((g) => g.dispose()); }, [texture, geometries]);

  useFrame(({ clock }, delta) => {
    started.current ??= clock.elapsedTime;
    const time = still ? 99 : clock.elapsedTime - started.current;
    if (wheel.current && !still) {
      energy.current *= Math.exp(-delta * 2.2);
      const speed = (hovered.current >= 0 ? 0.03 : 0.13) + energy.current;
      wheel.current.rotation.x += Math.min(delta, 0.05) * speed;
    }
    for (const card of cards) {
      const t = ease(THREE.MathUtils.clamp((time - 0.35 - card.delay) / 2.1, 0, 1));
      card.lift = THREE.MathUtils.damp(card.lift, hovered.current === card.slot ? 0.34 : 0, 9, delta);
      const angle = (card.slot / SLOTS) * Math.PI * 2;
      const radius = HUB + card.lift;
      work.home.setFromAxisAngle(X, angle);
      // Each card's own origin is its bottom edge, so it stands on the hub like a real card.
      work.p.set(0, Math.cos(angle) * radius, Math.sin(angle) * radius).lerp(card.from, 1 - t);
      work.q.copy(card.spin).slerp(work.home, t);
      work.m.compose(work.p, work.q, work.s);
      meshes.current[card.slot % 3]?.setMatrixAt(Math.floor(card.slot / 3), work.m);
    }
    meshes.current.forEach((m) => m && (m.instanceMatrix.needsUpdate = true));
  });
  const over = (tab: number) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId !== undefined) hovered.current = e.instanceId * 3 + tab;
  };
  return (
    <group ref={wheel} rotation={[0.35, 0, 0]}>
      {geometries.map((geometry, tab) => (
        <instancedMesh key={tab} ref={(m) => void (meshes.current[tab] = m)} args={[geometry, undefined, SLOTS / 3]} frustumCulled={false} onPointerMove={still ? undefined : over(tab)} onPointerOut={() => void (hovered.current = -1)}>
          <meshStandardMaterial map={texture} roughness={0.82} metalness={0} side={THREE.DoubleSide} />
        </instancedMesh>
      ))}
      <mesh rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[HUB, HUB, CARD.w + 0.12, 48]} /><meshStandardMaterial color="#171b18" roughness={0.45} metalness={0.35} /></mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (CARD.w / 2 + 0.16), 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <mesh><cylinderGeometry args={[HUB + 0.2, HUB + 0.2, 0.14, 48]} /><meshStandardMaterial color="#20261f" roughness={0.4} metalness={0.4} /></mesh>
          <mesh position={[0, -side * 0.09, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[HUB - 0.12, 0.035, 12, 48]} /><meshStandardMaterial color="#c7f05a" emissive="#c7f05a" emissiveIntensity={0.55} /></mesh>
          <mesh position={[0, -side * 0.2, 0]}><cylinderGeometry args={[0.26, 0.26, 0.34, 32]} /><meshStandardMaterial color="#e8753d" roughness={0.55} /></mesh>
        </group>
      ))}
    </group>
  );
}

/** Documents not filed yet, and the links that carry their contents to the index. */
function Outliers({ still }: { still: boolean }) {
  const texture = useMemo(cardTexture, []);
  const geometry = useMemo(() => cardGeometry(0), []);
  const items = useMemo(() => {
    const random = seeded(23);
    return Array.from({ length: OUTLIERS }, (_, i) => {
      const angle = (i / OUTLIERS) * Math.PI * 2 + 0.3;
      const at = new THREE.Vector3(Math.cos(angle) * (3.5 + random() * 0.9), Math.sin(angle) * (2.35 + random() * 0.6), -0.6 - random() * 2.2);
      const end = at.clone().multiplyScalar(0.28).setZ(0.2);
      const middle = at.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.55, 0.9));
      const curve = new THREE.QuadraticBezierCurve3(at, middle, end);
      return { at, curve, line: new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)), new THREE.LineBasicMaterial({ color: "#171b18", transparent: true, opacity: 0 })), turn: new THREE.Euler(random() * 0.8 - 0.4, random() * 1.2 - 0.6, random() * 0.8 - 0.4), phase: random() * 6, color: i % 4 === 1 ? "#e8753d" : i % 4 === 3 ? "#c7f05a" : "#fffaf0" };
    });
  }, []);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const dots = useRef<THREE.InstancedMesh>(null);
  const PER = 3;
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const point = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => { texture.dispose(); geometry.dispose(); items.forEach(({ line }) => { line.geometry.dispose(); line.material.dispose(); }); }, [texture, geometry, items]);
  useFrame(({ clock }) => {
    const time = still ? 7.3 : clock.elapsedTime;
    const appear = still ? 1 : THREE.MathUtils.smoothstep(time, 2.6, 4.4);
    items.forEach((item, i) => {
      item.line.material.opacity = 0.42 * appear;
      const group = groups.current[i];
      if (group) {
        group.position.y = item.at.y + Math.sin(time * 0.6 + item.phase) * 0.1;
        group.rotation.z = item.turn.z + Math.sin(time * 0.4 + item.phase) * 0.06;
      }
      for (let k = 0; k < PER; k++) {
        const t = (time * 0.13 + k / PER + item.phase) % 1;
        item.curve.getPoint(t, point);
        const size = Math.sin(t * Math.PI) * appear;
        dots.current?.setMatrixAt(i * PER + k, matrix.makeScale(size, size, size).setPosition(point));
      }
    });
    if (dots.current) dots.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      {items.map((item, i) => (
        <group key={i}>
          <group ref={(g) => void (groups.current[i] = g)} position={item.at} rotation={item.turn} scale={0.34}>
            <mesh geometry={geometry} position={[0, -CARD.h / 2, 0]}><meshStandardMaterial map={texture} color={item.color} roughness={0.85} side={THREE.DoubleSide} /></mesh>
          </group>
          <primitive object={item.line} />
        </group>
      ))}
      <instancedMesh ref={dots} args={[undefined, undefined, OUTLIERS * PER]} frustumCulled={false}><sphereGeometry args={[0.042, 10, 10]} /><meshBasicMaterial color="#d2571f" /></instancedMesh>
    </>
  );
}

function Camera({ still, energy }: { still: boolean; energy: RefObject<number> }) {
  const { camera, size } = useThree();
  const scroll = useRef(0);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      energy.current = Math.min(2.4, energy.current + Math.abs(y - last) * 0.004);
      scroll.current = Math.min(1, y / window.innerHeight);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [energy]);
  useFrame(({ pointer }, delta) => {
    const distance = size.width / size.height < 0.9 ? 11.6 : 10.7;
    const s = scroll.current;
    const target = still ? [-3.1, 1.7, distance] : [-3.1 + pointer.x * 0.7 + s * 2.4, 1.7 + pointer.y * 0.45 + s * 1.8, distance - s * 2.2];
    const k = still ? 1 : 1 - Math.exp(-delta * 2.6);
    camera.position.lerp(new THREE.Vector3(...(target as [number, number, number])), k);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

export default function RotaryScene({ still = false, onReady }: { still?: boolean; onReady?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const energy = useRef(0);
  const [visible, setVisible] = useState(true);
  const [dpr, setDpr] = useState(1.5);
  // Stop rendering entirely while the hero is off screen or the tab is hidden.
  useEffect(() => {
    let onScreen = true;
    const update = () => setVisible(onScreen && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; update(); });
    observer.observe(box.current!);
    document.addEventListener("visibilitychange", update);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", update); };
  }, []);
  return (
    <div ref={box} className="size-full">
      <Canvas flat
        dpr={dpr} frameloop={visible ? "always" : "never"} camera={{ fov: 34, position: [-3.1, 1.7, 9.4], near: 0.1, far: 60 }} gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        eventSource={typeof document === "undefined" ? undefined : document.body} eventPrefix="client" onCreated={() => onReady?.()} style={{ pointerEvents: "none" }}
      >
        <PerformanceMonitor onDecline={() => setDpr(1)} />
        <ambientLight intensity={2.1} />
        <directionalLight position={[-4, 7, 6]} intensity={1.55} color="#fff6e6" />
        <directionalLight position={[6, -2, 3]} intensity={0.35} color="#e8753d" />
        <Camera still={still} energy={energy} />
        <group rotation={[0, 0, -0.1]}><Index still={still} energy={energy} /></group>
        <Outliers still={still} />
      </Canvas>
    </div>
  );
}
