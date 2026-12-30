"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { HealthList } from "@/components/health-list";
import { MonitoringView } from "@/components/monitoring-view";
import { Button, Confirm, ErrorState, LoadingRows, PageHeader, Table, Tag } from "@/components/ui";
import { shortDate, timeZone } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api } from "@/services/api";
import { toast } from "@/stores/toast";
import type { PlatformOverview } from "@/types/api";

type Org = PlatformOverview["organizations"][number];

export default function PlatformPage() {
  const data = useQuery({ queryKey: ["platform"], queryFn: () => api.get<PlatformOverview>("/platform/overview", { tz: timeZone() }) });
  const [target, setTarget] = useState<Org | null>(null);
  const [busy, setBusy] = useState(false);
  async function setActive(org: Org, is_active: boolean) {
    setBusy(true);
    try { await api.patch(`/platform/organizations/${org.id}`, { is_active }); toast.success(is_active ? `${org.name} is active again` : `${org.name} is suspended`); setTarget(null); await queryClient.invalidateQueries({ queryKey: ["platform"] }); } catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  return (
    <div>
      <PageHeader title="Platform console" lead="Every organization on this installation. You see counts and system measurements, never their documents or conversations." />
      {data.error ? <ErrorState error={data.error} onRetry={() => void data.refetch()} /> : data.isPending ? <LoadingRows rows={8} /> : (
        <div className="space-y-14">
          <Table label="Organizations" head={["Organization", { label: "People", right: true }, { label: "Documents", right: true }, "Created", "State", { label: "Actions", hide: true }]}>
            {data.data.organizations.map((o) => (
              <tr key={o.id}><td className="font-medium">{o.name}</td><td className="tnum text-right">{o.people}</td><td className="tnum text-right">{o.documents}</td><td className="text-muted">{shortDate(o.created_at)}</td><td><Tag tone={o.is_active ? "good" : "bad"}>{o.is_active ? "Active" : "Suspended"}</Tag></td>
                <td className="text-right"><Button size="sm" variant="ghost" onClick={() => (o.is_active ? setTarget(o) : void setActive(o, true))}>{o.is_active ? "Suspend" : "Reactivate"}</Button></td></tr>
            ))}
          </Table>
          <MonitoringView data={data.data.monitoring} />
          <section className="max-w-2xl"><h2 className="mb-3 text-lg font-medium">Services</h2><HealthList health={data.data.health} /></section>
        </div>
      )}
      <Confirm open={!!target} onOpenChange={(o) => !o && setTarget(null)} title={`Suspend ${target?.name}?`} body="Its people lose access immediately. Nothing is deleted, and you can reactivate it." action="Suspend organization" busy={busy} onConfirm={() => void setActive(target!, false)} />
    </div>
  );
}
