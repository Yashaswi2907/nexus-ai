"use client";

import { motion } from "motion/react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { number } from "@/lib/format";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const COLORS = ["#d9632b", "#1f8a70"];

/** Daily totals. Two series at most, labelled in a legend and in the tooltip, with the numbers in a table below. */
export function DailyChart<K extends string>({ data, series, label }: { data: ({ date: string } & Record<K, number>)[]; series: { key: K; label: string }[]; label: string }) {
  const peak = Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key] as number)));
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-graphite">
        {series.map((s, i) => <span key={s.key} className="flex items-center gap-2"><span className="h-0.5 w-4" style={{ background: COLORS[i] }} aria-hidden />{s.label}</span>)}
      </figcaption>
      <div className="h-60" role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 240 }}>
          <AreaChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="#ddd7c8" vertical={false} />
            <XAxis dataKey="date" tickFormatter={day} tick={{ fill: "#63645c", fontSize: 12 }} tickLine={false} axisLine={{ stroke: "#171b18" }} minTickGap={36} />
            <YAxis allowDecimals={false} domain={[0, peak]} tick={{ fill: "#63645c", fontSize: 12 }} tickLine={false} axisLine={false} />
            <Tooltip
              cursor={{ stroke: "#171b18", strokeDasharray: "3 3" }}
              content={({ active, payload, label: date }) => active && payload?.length ? (
                <div className="rounded-md bg-ink px-3 py-2 text-[13px] text-ivory shadow-lg"><p className="mb-1 text-ivory/70">{day(String(date))}</p>
                  {series.map((s, i) => <p key={s.key} className="flex items-center gap-2"><span className="size-2" style={{ background: COLORS[i] }} />{s.label}<span className="tnum ml-auto pl-4 font-medium">{number(Number(payload.find((p) => p.dataKey === s.key)?.value ?? 0))}</span></p>)}</div>
              ) : null}
            />
            <Area type="linear" dataKey={series[0].key} stroke={COLORS[0]} strokeWidth={2} fill={COLORS[0]} fillOpacity={0.1} animationDuration={600} activeDot={{ r: 4, stroke: "#f5f1e8", strokeWidth: 2 }} />
            {series[1] && <Area type="linear" dataKey={series[1].key} stroke={COLORS[1]} strokeWidth={2} fill="none" animationDuration={600} activeDot={{ r: 4, stroke: "#f5f1e8", strokeWidth: 2 }} />}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-[13px] text-muted"><summary>Show as table</summary>
        <div className="scroll-slim mt-2 max-h-60 overflow-auto"><table className="tnum w-full max-w-md text-left"><thead><tr><th className="py-1 font-medium">Day</th>{series.map((s) => <th key={s.key} className="py-1 text-right font-medium">{s.label}</th>)}</tr></thead><tbody>{data.map((d) => <tr key={d.date} className="border-t"><td className="py-1">{day(d.date)}</td>{series.map((s) => <td key={s.key} className="py-1 text-right">{number(d[s.key] as number)}</td>)}</tr>)}</tbody></table></div>
      </details>
    </figure>
  );
}

/** Ranked magnitudes with the value written at the end of each bar. */
export function Bars({ items, format = number, label }: { items: { key: string; label: React.ReactNode; value: number; color?: string }[]; format?: (n: number) => string; label: string }) {
  const max = Math.max(...items.map((i) => i.value), 0) || 1;
  return (
    <ul aria-label={label} className="space-y-3">
      {items.map((item) => (
        <li key={item.key} className="text-sm">
          <div className="mb-1 flex justify-between gap-4"><span className="min-w-0 truncate">{item.label}</span><span className="tnum shrink-0 font-medium">{format(item.value)}</span></div>
          <div className="h-2 bg-sand"><motion.div initial={{ width: 0 }} animate={{ width: `${(item.value / max) * 100}%` }} transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }} className="h-full rounded-r-[3px]" style={{ background: item.color ?? "#d9632b" }} /></div>
        </li>
      ))}
    </ul>
  );
}
