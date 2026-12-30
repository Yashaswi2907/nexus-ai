"use client";

import { Bars, DailyChart } from "@/components/charts";
import { EmptyState, Figures, Table } from "@/components/ui";
import { duration, number, plural } from "@/lib/format";
import type { Monitoring } from "@/types/api";

export function MonitoringView({ data }: { data: Monitoring }) {
  const { requests: r, agents: a, ingestion: i } = data;
  if (!r.total) return <EmptyState title="No requests measured yet" body="Figures appear a few seconds after people start using the workspace." />;
  return (
    <div className="space-y-14">
      <Figures items={[
        { label: "Requests", value: number(r.total), note: `${number(r.successful)} succeeded` }, { label: "Server errors", value: number(r.failed), note: `${number(r.rejected)} rejected, such as expired sign-ins` },
        { label: "Average response", value: duration(r.average_ms), note: `95% within ${duration(r.p95_ms)}` }, { label: "Agent retries", value: number(a.retries), note: `in ${plural(a.runs, "run")}` },
        { label: "Not fully verified", value: number(a.verification_failures), note: "Partial or declined answers" }, { label: "Files that failed", value: number(i.failed), note: `${number(i.ready)} processed` },
      ]} />
      <div className="grid gap-x-16 gap-y-12 lg:grid-cols-2">
        <section><h2 className="mb-3 text-lg font-medium">Requests per day</h2><DailyChart label="Requests per day" data={data.daily} series={[{ key: "requests", label: "Requests" }, { key: "failed", label: "Server errors" }]} /></section>
        <section><h2 className="mb-4 text-lg font-medium">Where answer time goes</h2>
          {data.steps.length ? <Bars label="Average time by agent step" format={duration} items={data.steps.map((s) => ({ key: s.label, value: s.average_ms, label: <>{s.label} <span className="text-muted">{s.agent}</span></> }))} /> : <p className="text-muted">No questions were asked in this period.</p>}
          {a.runs > 0 && <p className="mt-5 text-sm text-muted">An average answer takes {duration(a.average_ms)}. {a.tokens ? `${number(a.tokens)} model tokens were used.` : "No language model tokens were used, because answers were quoted directly."}</p>}
        </section>
      </div>
      <section><h2 className="mb-3 text-lg font-medium">Busiest endpoints</h2>
        <Table label="Endpoints" head={["Endpoint", { label: "Requests", right: true }, { label: "Average", right: true }, { label: "95th percentile", right: true }, { label: "Errors", right: true }]}>
          {data.routes.map((x) => <tr key={x.method + x.route} className="tnum"><td className="break-all"><span className="mr-2 text-muted">{x.method}</span>{x.route.replace("/api/v1", "")}</td><td className="text-right">{number(x.count)}</td><td className="text-right">{duration(x.average_ms)}</td><td className="text-right">{duration(x.p95_ms)}</td><td className="text-right">{x.failed}</td></tr>)}
        </Table>
      </section>
    </div>
  );
}
