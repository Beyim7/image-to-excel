"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  History as HistoryIcon,
  Loader2,
  Share2,
  Trash2,
  XCircle,
} from "lucide-react";
import { api, type HistoryItem } from "@/lib/api";
import { Badge, Button, Card, EmptyState, NoticeBar, Skeleton, type Notice } from "@/components/ui";
import { cx, formatBytes } from "@/lib/format";

function HistoryInner() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const params = useSearchParams();

  useEffect(() => {
    api
      .history(100)
      .then((h) => {
        setItems(h);
        const open = params.get("open");
        if (open) {
          const found = h.find((c) => c.id === open);
          if (found) window.location.href = `/api/conversion/${found.id}/download?format=xlsx`;
        }
      })
      .catch((e) => {
        setItems([]);
        setNotice({ kind: "error", text: e instanceof Error ? e.message : "Failed to load history" });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function del(id: string) {
    if (!confirm("Delete this conversion and all its files? This cannot be undone.")) return;
    try {
      await api.deleteConversion(id);
      setItems((prev) => prev?.filter((c) => c.id !== id) || []);
      setNotice({ kind: "success", text: "Conversion deleted." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Delete failed" });
    }
  }

  async function share(id: string) {
    try {
      const { url } = await api.downloadLink(id);
      await navigator.clipboard.writeText(window.location.origin + url).catch(() => {});
      setNotice({ kind: "info", text: "Signed download link copied — valid for 10 minutes." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Could not create link" });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Conversion history</h1>
        <p className="mt-1 text-sm text-ink-500">
          Re-download past workbooks or clean up old conversions. Files auto-expire after the
          retention window.
        </p>
      </div>
      <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />
      {!items ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<HistoryIcon size={36} />}
            title="Nothing here yet"
            description="Convert your first image to see it in your history."
          />
        </Card>
      ) : (
        <ul className="space-y-3">
          {items.map((c) => (
            <Card key={c.id} className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={cx(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                    c.status === "done"
                      ? "bg-emerald-50 text-emerald-600"
                      : c.status === "failed"
                        ? "bg-red-50 text-red-500"
                        : "bg-amber-50 text-amber-600"
                  )}
                >
                  {c.status === "done" ? (
                    <CheckCircle2 size={18} />
                  ) : c.status === "failed" ? (
                    <XCircle size={18} />
                  ) : (
                    <Clock size={18} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink-900">
                    {c.files[0]?.filename || "Conversion"}
                    {c.source_count > 1 && (
                      <span className="ml-1.5 font-normal text-ink-400">+{c.source_count - 1} more</span>
                    )}
                  </p>
                  <p className="text-xs text-ink-400">
                    {new Date(c.created_at).toLocaleString()}
                    {c.files[0] ? ` · ${formatBytes(c.files[0].size)}` : ""}
                  </p>
                  {c.error && <p className="mt-1 text-xs text-red-600">{c.error}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {c.stats && (
                    <>
                      <Badge tone="brand">{c.stats.tables} sheets</Badge>
                      <Badge>{c.stats.cells} cells</Badge>
                      {c.stats.flagged > 0 && (
                        <Badge tone="warn">
                          <AlertTriangle size={11} /> {c.stats.flagged}
                        </Badge>
                      )}
                      <Badge tone="success">{Math.round((c.stats.avg_conf || 0) * 100)}%</Badge>
                    </>
                  )}
                  {c.status === "done" && (
                    <>
                      <Button size="sm" onClick={() => (window.location.href = `/api/conversion/${c.id}/download?format=xlsx`)}>
                        <Download size={14} /> Excel
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => void share(c.id)}>
                        <Share2 size={14} />
                      </Button>
                    </>
                  )}
                  {c.status !== "processing" && (
                    <Button variant="ghost" size="sm" onClick={() => void del(c.id)} aria-label="Delete conversion">
                      <Trash2 size={14} className="text-red-500" />
                    </Button>
                  )}
                  {c.status === "processing" && <Loader2 size={16} className="animate-spin text-amber-500" />}
                </div>
              </div>
            </Card>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function HistoryPage() {
  return (
    <Suspense>
      <HistoryInner />
    </Suspense>
  );
}
