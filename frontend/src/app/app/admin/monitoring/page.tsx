"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { HealthList } from "@/components/health-list";
import { MonitoringView } from "@/components/monitoring-view";
import { ErrorState, LoadingRows, PageHeader, Segmented, Skeleton, Tag } from "@/components/ui";
import { timeZone } from "@/lib/format";
import { api } from "@/services/api";
import type { Health, Monitoring } from "@/types/api";

export default function MonitoringPage() {
  const [days, setDays] = useState("7");
  const data = useQuery({ queryKey: ["admin", "monitoring", days], queryFn: () => api.get<Monitoring>("/admin/monitoring", { days, tz: timeZone() }), placeholderData: keepPreviousData, refetchInterval: 15_000 });
  const health = useQuery({ queryKey: ["admin", "health"], queryFn: () => api.get<Health>("/admin/health"), refetchInterval: 30_000 });
  return (
    <div>
      <PageHeader title="Monitoring" lead="Measured by the backend. Updates every 15 seconds." actions={<Segmented label="Period" value={days} onChange={setDays} options={[{ value: "1", label: "Today" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }]} />} />
      {data.error ? <ErrorState error={data.error} onRetry={() => void data.refetch()} /> : !data.data ? <div className="space-y-8"><Skeleton className="h-20" /><Skeleton className="h-64" /></div> : <MonitoringView data={data.data} />}
      <section className="mt-14 max-w-2xl"><h2 className="mb-3 flex items-center gap-3 text-lg font-medium">Services{health.data && <Tag tone={health.data.status === "ok" ? "good" : "bad"}>{health.data.status === "ok" ? "All required services working" : "Needs attention"}</Tag>}</h2>{health.error ? <ErrorState error={health.error} onRetry={() => void health.refetch()} /> : health.isPending ? <LoadingRows label="Checking services" /> : <HealthList health={health.data} />}</section>
    </div>
  );
}
