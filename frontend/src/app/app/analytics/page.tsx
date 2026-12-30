"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Bars, DailyChart } from "@/components/charts";
import { Button, EmptyState, ErrorState, Figures, PageHeader, Segmented, Skeleton } from "@/components/ui";
import { STATUS_LABEL, duration, number, plural, timeZone } from "@/lib/format";
import { api } from "@/services/api";
import type { Analytics } from "@/types/api";

export default function AnalyticsPage() {
  const [days, setDays] = useState("30");
  const query = useQuery({ queryKey: ["analytics", Number(days)], queryFn: () => api.get<Analytics>("/analytics/overview", { days, tz: timeZone() }), placeholderData: keepPreviousData });
  const a = query.data;
  const t = a?.totals;
  const rated = a ? Object.values(a.feedback).reduce((x, y) => x + y, 0) : 0;
  return (
    <div>
      <PageHeader title="Analytics" lead={a?.scope === "you" ? "Your own activity. Only you see this." : "How your organization uses its knowledge."} actions={<Segmented label="Period" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />} />
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : !a || !t ? <div role="status" aria-label="Loading analytics" className="space-y-8"><Skeleton className="h-20" /><Skeleton className="h-64" /></div> : t.questions === 0 ? (
        <EmptyState title="Nothing to measure yet" body={`No questions were asked in the last ${days} days. These charts fill in as people use the assistant.`} action={<Button asChild><Link href="/app/assistant?new=1">Ask a question</Link></Button>} />
      ) : (
        <>
          <Figures items={[
            { label: "Questions", value: number(t.questions), note: a.scope === "organization" ? `from ${plural(t.active_people, "person", "people")}` : undefined },
            { label: "Answered with evidence", value: `${Math.round((t.answered / t.questions) * 100)}%`, note: `${t.answered} of ${t.questions}` },
            { label: "Declined, no evidence", value: number(t.abstained) },
            { label: "Average time to answer", value: duration(t.average_latency_ms) },
            { label: "Model tokens used", value: number(t.prompt_tokens + t.completion_tokens), note: "All processed locally" },
          ]} />
          <div className="mt-12 grid gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <section><h2 className="mb-3 text-lg font-medium">Questions per day</h2><DailyChart label={`Questions per day over ${days} days`} data={a.daily} series={[{ key: "questions", label: "Asked" }, { key: "answered", label: "Answered with evidence" }]} /></section>
            <section><h2 className="mb-4 text-lg font-medium">Documents behind the answers</h2>{a.most_cited.length ? <Bars label="Most cited documents" items={a.most_cited.map((d) => ({ key: d.document_id, value: d.answers, label: <Link href={`/app/documents/${d.document_id}`} className="hover:text-ember hover:underline">{d.title}</Link> }))} /> : <p className="text-muted">No answer has cited a document yet.</p>}</section>
            <section><h2 className="mb-4 text-lg font-medium">How questions ended</h2><Bars label="Outcomes" items={[...a.outcomes].sort((x, y) => y.count - x.count).map((o) => ({ key: o.status, label: STATUS_LABEL[o.status] ?? o.status, value: o.count }))} /></section>
            <section><h2 className="mb-4 text-lg font-medium">Reader feedback</h2>{rated ? <Bars label="Feedback" items={[{ key: "h", label: "Helpful", value: a.feedback.helpful }, { key: "p", label: "Partly correct", value: a.feedback.partially_correct }, { key: "i", label: "Incorrect", value: a.feedback.incorrect }]} /> : <p className="text-muted">No answers have been rated in this period. Rating buttons are under every answer.</p>}</section>
          </div>
        </>
      )}
    </div>
  );
}
