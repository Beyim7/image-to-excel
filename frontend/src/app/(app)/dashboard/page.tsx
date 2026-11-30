"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  FileStack,
  FileSpreadsheet,
  Files,
  History,
  ShieldAlert,
  Table2,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { api, type HistoryItem } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cx, formatBytes } from "@/lib/format";
import { Badge, Card, EmptyState, LinkButton, Skeleton } from "@/components/ui";

export default function DashboardPage() {
  const { user } = useAuth();
  const [history, setHistory] = useState<HistoryItem[] | null>(null);

  useEffect(() => {
    api
      .history(8)
      .then(setHistory)
      .catch(() => setHistory([]));
  }, []);

  const done = (history || []).filter((c) => c.status === "done");
  const totalCells = done.reduce((a, c) => a + (c.stats?.cells || 0), 0);
  const totalTables = done.reduce((a, c) => a + (c.stats?.tables || 0), 0);
  const flagged = done.reduce((a, c) => a + (c.stats?.flagged || 0), 0);
  const failed = (history || []).filter((c) => c.status === "failed").length;

  const stats = [
    { label: "Conversions", value: done.length, icon: <CheckCircle2 size={18} />, tone: "text-emerald-600 bg-emerald-50" },
    { label: "Sheets rebuilt", value: totalTables, icon: <Table2 size={18} />, tone: "text-brand-600 bg-brand-50" },
    { label: "Cells extracted", value: totalCells, icon: <FileSpreadsheet size={18} />, tone: "text-violet2-600 bg-violet-50" },
    { label: "Cells flagged", value: flagged, icon: <ShieldAlert size={18} />, tone: "text-amber-600 bg-amber-50" },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* welcome */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900">
            Welcome back{user?.name ? `, ${user.name.split(" ")[0]}` : ""} 👋
          </h1>
          <p className="mt-1 text-sm text-ink-500">Convert a new file or pick up where you left off.</p>
        </div>
        <LinkButton href="/convert" size="lg">
          <ArrowLeftRight size={17} /> Convert Your Image
        </LinkButton>
      </div>

      {/* upload area */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <Card className="relative overflow-hidden p-6 sm:p-8">
          <div className="grid-paper absolute inset-0 opacity-60" aria-hidden />
          <div className="relative flex flex-col items-center text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-900 text-white shadow-soft">
              <FileSpreadsheet size={24} />
            </span>
            <h2 className="mt-4 text-lg font-bold text-ink-900">Drop a spreadsheet photo</h2>
            <p className="mt-1 max-w-md text-sm text-ink-500">
              Photos, screenshots, handwritten tables and PDFs become editable Excel files with
              formatting preserved.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <LinkButton href="/convert">New conversion</LinkButton>
              <LinkButton href="/batch" variant="secondary">
                <FileStack size={15} /> Batch conversion
              </LinkButton>
            </div>
          </div>
        </Card>
      </motion.div>

      {/* stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s, i) => (
          <motion.div
            key={s.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
          >
            <Card className="p-4">
              <span className={cx("flex h-9 w-9 items-center justify-center rounded-lg", s.tone)}>
                {s.icon}
              </span>
              <p className="mt-3 text-2xl font-bold text-ink-900">{history ? s.value : "—"}</p>
              <p className="text-xs text-ink-400">{s.label}</p>
            </Card>
          </motion.div>
        ))}
      </div>

      {/* recent conversions */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-ink-900">Recent conversions</h3>
          <Link href="/history" className="text-xs font-semibold text-brand-600 hover:text-brand-700">
            View all →
          </Link>
        </div>
        {!history ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : history.length === 0 ? (
          <EmptyState
            icon={<History size={36} />}
            title="No conversions yet"
            description="Your conversion history will appear here once you convert your first file."
            action={<LinkButton href="/convert">Convert Your Image</LinkButton>}
          />
        ) : (
          <ul className="divide-y divide-ink-50">
            {history.slice(0, 6).map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-5 py-3.5">
                <span
                  className={cx(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                    c.status === "done"
                      ? "bg-emerald-50 text-emerald-600"
                      : c.status === "failed"
                        ? "bg-red-50 text-red-500"
                        : "bg-amber-50 text-amber-600"
                  )}
                >
                  {c.status === "done" ? (
                    <CheckCircle2 size={16} />
                  ) : c.status === "failed" ? (
                    <XCircle size={16} />
                  ) : (
                    <Clock size={16} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink-800">
                    {c.files[0]?.filename || "Conversion"}
                    {c.source_count > 1 && (
                      <span className="ml-1.5 text-xs font-normal text-ink-400">+{c.source_count - 1} more</span>
                    )}
                  </p>
                  <p className="text-xs text-ink-400">
                    {new Date(c.created_at).toLocaleString()} ·{" "}
                    {c.stats ? `${c.stats.tables} sheets · ${c.stats.cells} cells` : c.status}
                  </p>
                </div>
                {c.status === "done" && (
                  <div className="flex items-center gap-2">
                    <Badge tone="success">{Math.round((c.stats?.avg_conf || 0) * 100)}%</Badge>
                    <LinkButton href={`/history?open=${c.id}`} size="sm" variant="subtle">
                      Open
                    </LinkButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* quick actions */}
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { href: "/convert", icon: <ArrowLeftRight size={17} />, title: "Image → Excel", text: "Single photo to workbook" },
          { href: "/files", icon: <Files size={17} />, title: "My files", text: "Browse uploads & results" },
          { href: "/history", icon: <History size={17} />, title: "History", text: "Re-open past conversions" },
        ].map((a) => (
          <Link key={a.href} href={a.href}>
            <Card hover className="flex items-center gap-3 p-4">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink-900 text-white">
                {a.icon}
              </span>
              <div>
                <p className="text-sm font-semibold text-ink-900">{a.title}</p>
                <p className="text-xs text-ink-400">{a.text}</p>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
