import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { duration } from "@/lib/format";
import type { Health } from "@/types/api";

const STATE = {
  ok: { icon: CircleCheck, tone: "text-moss", label: "Working" },
  down: { icon: CircleAlert, tone: "text-brick", label: "Not working" },
  off: { icon: CircleDashed, tone: "text-muted", label: "Optional, not running" },
};

export function HealthList({ health }: { health: Health }) {
  return (
    <ul className="divide-y border-y">
      {health.services.map((s) => {
        const { icon: Icon, tone, label } = STATE[s.status];
        return (
          <li key={s.name} className="grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-3 py-2.5">
            <Icon className={`mt-0.5 size-[18px] ${tone}`} role="img" aria-label={label} />
            <div className="min-w-0"><p className="font-medium">{s.name}</p><p className="text-[13px] break-words text-muted">{s.detail}</p></div>
            {s.status === "ok" && <span className="tnum text-[13px] text-muted">{duration(s.latency_ms)}</span>}
          </li>
        );
      })}
    </ul>
  );
}
