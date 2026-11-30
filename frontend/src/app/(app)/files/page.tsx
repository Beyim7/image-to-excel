"use client";

import { useEffect, useState } from "react";
import { FileText, Files as FilesIcon, Image as ImageIcon, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { Badge, Card, EmptyState, NoticeBar, Skeleton, type Notice } from "@/components/ui";
import { formatBytes } from "@/lib/format";

interface MyFile {
  id: string;
  filename: string;
  size: number;
  mime: string;
  kind: string;
  conversion_id: string | null;
  created_at: string;
  extra: Record<string, unknown>;
}

export default function FilesPage() {
  const [files, setFiles] = useState<MyFile[] | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    api
      .myFiles()
      .then(setFiles)
      .catch((e) => {
        setFiles([]);
        setNotice({ kind: "error", text: e instanceof Error ? e.message : "Failed to load files" });
      });
  }, []);

  async function del(f: MyFile) {
    if (f.conversion_id) {
      setNotice({ kind: "info", text: "This file belongs to a conversion — delete the conversion instead." });
      return;
    }
    try {
      await api.deleteUpload(f.id);
      setFiles((prev) => prev?.filter((x) => x.id !== f.id) || []);
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Delete failed" });
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">My files</h1>
        <p className="mt-1 text-sm text-ink-500">
          Uploads and generated workbooks stored under your account.
        </p>
      </div>
      <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />
      {!files ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : files.length === 0 ? (
        <Card>
          <EmptyState icon={<FilesIcon size={36} />} title="No files yet" description="Uploaded files will appear here." />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-ink-50">
            {files.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-50 text-ink-500">
                  {f.mime === "application/pdf" ? (
                    <FileText size={16} />
                  ) : f.kind === "result" ? (
                    <FilesIcon size={16} className="text-emerald-600" />
                  ) : (
                    <ImageIcon size={16} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink-800">{f.filename}</p>
                  <p className="text-xs text-ink-400">
                    {formatBytes(f.size)} · {new Date(f.created_at).toLocaleString()}
                    {f.extra.page_count ? ` · ${f.extra.page_count} pages` : ""}
                  </p>
                </div>
                <Badge tone={f.kind === "result" ? "success" : "neutral"}>{f.kind}</Badge>
                {f.mime.startsWith("image/") && (
                  <a
                    href={api.uploadUrl(f.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold text-brand-600 hover:text-brand-700"
                  >
                    View
                  </a>
                )}
                {!f.conversion_id && (
                  <button onClick={() => void del(f)} className="rounded-lg p-1.5 text-ink-400 hover:text-red-600" aria-label="Delete file">
                    <Trash2 size={15} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
