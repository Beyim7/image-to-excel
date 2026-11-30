"use client";

/**
 * The full conversion experience:
 *   upload → review/adjust → options → animated pipeline progress → editor → download.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudUpload,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Share2,
  SplitSquareHorizontal,
  Table2,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { api, type Conversion, type ImageMeta, type PreviewData, type Sheet, type UploadedFile } from "@/lib/api";
import { cx, formatBytes, STAGE_LABELS, STAGE_ORDER } from "@/lib/format";
import { Badge, Button, Card, LinkButton, Modal, NoticeBar, type Notice } from "./ui";
import { Dropzone } from "./upload/Dropzone";
import { ImageAdjustModal } from "./upload/ImageAdjustModal";
import { SpreadsheetGrid } from "./SpreadsheetGrid";
import { CompareView } from "./CompareView";

interface FileItem {
  file: File;
  id?: string; // backend FileAsset id once uploaded
  previewUrl: string;
  uploading: boolean;
  error?: string;
  adjusting?: boolean;
}

type Mode = "single" | "multi_one" | "multi_many";

interface Props {
  mode?: Mode;
  defaultTableType?: string;
}

export function ConversionFlow({ mode = "single", defaultTableType = "auto" }: Props) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [notice, setNotice] = useState<Notice>(null);
  const [adjustingFile, setAdjustingFile] = useState<FileItem | null>(null);
  const [tableType, setTableType] = useState(defaultTableType);
  const [output, setOutput] = useState("xlsx");
  const [multiTable, setMultiTable] = useState(true);
  const [removeEmpty, setRemoveEmpty] = useState(false);
  const [detectDuplicates, setDetectDuplicates] = useState(false);
  const [inferFormulas, setInferFormulas] = useState(true);
  const [conversion, setConversion] = useState<Conversion | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translateOpen, setTranslateOpen] = useState(false);
  const [translationEnabled, setTranslationEnabled] = useState(false);
  const [maxFiles, setMaxFiles] = useState(20);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    api
      .publicConfig()
      .then((c) => {
        setTranslationEnabled(c.translation_enabled);
        setMaxFiles(c.max_files_per_conversion);
      })
      .catch(() => {});
  }, []);

  useEffect(
    () => () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
    },
    []
  );

  /* ------------------------------------------------------------- upload */

  const addFiles = useCallback(
    async (incoming: File[]) => {
      const items: FileItem[] = incoming.map((f) => ({
        file: f,
        previewUrl: URL.createObjectURL(f),
        uploading: true,
      }));
      setFiles((prev) => [...prev, ...items].slice(0, maxFiles));
      try {
        const uploaded = await api.upload(incoming.slice(0, maxFiles));
        setFiles((prev) => {
          let idx = 0;
          return prev.map((it) => {
            if (!it.uploading) return it;
            const u = uploaded[idx++];
            return u ? { ...it, id: u.id, uploading: false } : it;
          });
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Upload failed";
        setNotice({ kind: "error", text: msg });
        setFiles((prev) => prev.map((it) => (it.uploading ? { ...it, uploading: false, error: msg } : it)));
      }
    },
    [maxFiles]
  );

  function removeFile(target: FileItem) {
    URL.revokeObjectURL(target.previewUrl);
    setFiles((prev) => prev.filter((f) => f !== target));
    if (target.id) void api.deleteUpload(target.id).catch(() => {});
  }

  function replaceWithAdjusted(original: FileItem, corrected: File) {
    // replace in list, re-upload
    setFiles((prev) =>
      prev.map((f) =>
        f === original
          ? { file: corrected, previewUrl: URL.createObjectURL(corrected), uploading: true, id: undefined }
          : f
      )
    );
    if (original.id) void api.deleteUpload(original.id).catch(() => {});
    void api
      .upload([corrected])
      .then((uploaded) => {
        setFiles((prev) =>
          prev.map((f) => (f.file === corrected ? { ...f, id: uploaded[0]?.id, uploading: false } : f))
        );
      })
      .catch((e) => {
        setNotice({ kind: "error", text: e instanceof Error ? e.message : "Re-upload failed" });
        setFiles((prev) => prev.map((f) => (f.file === corrected ? { ...f, uploading: false } : f)));
      });
    setAdjustingFile(null);
  }

  /* ------------------------------------------------------------ convert */

  const allUploaded = files.length > 0 && files.every((f) => f.id);

  async function startConversion() {
    const ids = files.map((f) => f.id).filter(Boolean) as string[];
    if (!ids.length) return;
    setNotice(null);
    try {
      const conv = await api.convert({
        file_ids: ids,
        table_type: tableType,
        output: "xlsx",
        multi_table: multiTable,
        merge_images: mode === "multi_one",
        remove_empty_rows: removeEmpty,
        remove_empty_cols: removeEmpty,
        detect_duplicates: detectDuplicates,
        infer_formulas: inferFormulas,
      });
      setConversion(conv);
      pollTimer.current = setInterval(async () => {
        try {
          const c = await api.conversion(conv.id);
          setConversion(c);
          if (c.status === "done") {
            if (pollTimer.current) clearInterval(pollTimer.current);
            const p = await api.preview(conv.id);
            setPreview(p);
            setSheets(p.sheets);
            setDirty(false);
          } else if (c.status === "failed") {
            if (pollTimer.current) clearInterval(pollTimer.current);
            setNotice({ kind: "error", text: c.error || "Conversion failed" });
          }
        } catch {
          /* transient poll errors are fine */
        }
      }, 900);
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Could not start conversion" });
    }
  }

  function reset() {
    if (pollTimer.current) clearInterval(pollTimer.current);
    files.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    setFiles([]);
    setConversion(null);
    setPreview(null);
    setSheets(null);
    setNotice(null);
    setShowCompare(false);
    setActiveSheet(0);
    setDirty(false);
  }

  /* ------------------------------------------------------------ editing */

  const currentImage = preview?.images[Math.min(activeSheet, preview.images.length - 1)];

  async function save() {
    if (!sheets || !conversion) return;
    setSaving(true);
    try {
      const p = await api.saveSpreadsheet(conversion.id, sheets, preview?.warnings);
      setPreview(p);
      setSheets(p.sheets);
      setDirty(false);
      setNotice({ kind: "success", text: "Changes saved — downloads now include your edits." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  }

  async function download(format: string) {
    if (!conversion) return;
    if (dirty) await save();
    window.location.href = `/api/conversion/${conversion.id}/download?format=${format}`;
  }

  async function share() {
    if (!conversion) return;
    try {
      const { url } = await api.downloadLink(conversion.id);
      await navigator.clipboard.writeText(window.location.origin + url).catch(() => {});
      setNotice({ kind: "info", text: "Signed download link copied — valid for 10 minutes." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Could not create link" });
    }
  }

  async function translate(target: string) {
    if (!conversion || !sheets) return;
    setTranslating(true);
    try {
      await api.translate(conversion.id, target, activeSheet);
      const p = await api.preview(conversion.id);
      setPreview(p);
      setSheets(p.sheets);
      setDirty(false);
      setNotice({ kind: "success", text: `Sheet translated to ${target.toUpperCase()}.` });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Translation unavailable" });
    } finally {
      setTranslating(false);
      setTranslateOpen(false);
    }
  }

  const stageIndex = conversion ? STAGE_ORDER.indexOf(conversion.stage) : -1;

  /* ============================================================== render */

  if (conversion && conversion.status !== "done" && conversion.status !== "failed") {
    return <ProcessingPanel conversion={conversion} stageIndex={stageIndex} onReset={reset} />;
  }

  if (conversion?.status === "failed") {
    return (
      <div className="mx-auto max-w-xl py-6">
        <Card className="p-7 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-500">
            <AlertTriangle size={26} />
          </div>
          <h2 className="mt-4 text-lg font-bold text-ink-900">Conversion failed</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-500">{conversion.error}</p>
          <div className="mt-6 flex justify-center gap-2">
            <Button onClick={reset} variant="secondary">
              <RotateCcw size={15} /> Start over
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (sheets && preview) {
    return (
      <div className="flex flex-col gap-4">
        <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />
        {/* header bar */}
        <Card className="flex flex-wrap items-center gap-2 p-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 size={18} />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink-900">
                {preview.stats.tables} sheet{preview.stats.tables === 1 ? "" : "s"} ·{" "}
                {preview.stats.cells} cells
                {preview.stats.avg_conf ? ` · ${Math.round(preview.stats.avg_conf * 100)}% avg confidence` : ""}
              </p>
              <p className="text-xs text-ink-400">
                {preview.stats.flagged > 0
                  ? `${preview.stats.flagged} cell${preview.stats.flagged === 1 ? "" : "s"} need review`
                  : "No uncertain cells"}
                {dirty ? " · unsaved changes" : preview.saved ? " · saved" : ""}
              </p>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {preview.stats.flagged > 0 && (
              <Badge tone="warn">
                <AlertTriangle size={12} /> {preview.stats.flagged} flagged
              </Badge>
            )}
            <Button variant={showCompare ? "primary" : "secondary"} size="sm" onClick={() => setShowCompare((v) => !v)}>
              <SplitSquareHorizontal size={14} /> {showCompare ? "Hide" : "Show"} compare
            </Button>
            {translationEnabled && (
              <Button variant="ghost" size="sm" onClick={() => setTranslateOpen(true)}>
                Translate sheet
              </Button>
            )}
            <Button variant="secondary" size="sm" loading={saving} onClick={() => void save()} disabled={!dirty}>
              <Save size={14} /> Save
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void share()}>
              <Share2 size={14} /> Share
            </Button>
            <Button size="sm" onClick={() => void download("xlsx")}>
              <Download size={14} /> Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void download("csv")}>
              CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void download("pdf")}>
              PDF
            </Button>
          </div>
        </Card>

        {preview.warnings.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
            <ul className="list-inside list-disc space-y-1">
              {preview.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        <Modal open={translateOpen} onClose={() => setTranslateOpen(false)} label="Translate sheet">
          <div className="p-5 sm:p-6">
            <h2 className="text-lg font-bold text-ink-900">Translate “{sheets[activeSheet].name}”</h2>
            <p className="mt-1 text-sm text-ink-500">
              All text cells on this sheet are translated; numbers, dates and formulas stay
              untouched.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                ["en", "English"],
                ["de", "German"],
                ["fr", "French"],
                ["es", "Spanish"],
                ["ar", "Arabic"],
                ["ur", "Urdu"],
                ["hi", "Hindi"],
                ["tr", "Turkish"],
                ["zh", "Chinese"],
              ].map(([code, label]) => (
                <button
                  key={code}
                  onClick={() => void translate(code)}
                  disabled={translating}
                  className="rounded-xl border border-ink-200 px-3 py-2.5 text-sm font-medium text-ink-700 transition hover:border-brand-300 hover:bg-brand-50 disabled:opacity-50"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </Modal>

        {/* sheet tabs */}
        {sheets.length > 1 && (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
            {sheets.map((s, i) => (
              <button
                key={i}
                onClick={() => setActiveSheet(i)}
                className={cx(
                  "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  i === activeSheet
                    ? "bg-ink-900 text-white shadow-soft"
                    : "bg-white text-ink-600 hover:bg-ink-50 border border-ink-100"
                )}
              >
                <Table2 size={13} /> {s.name}
              </button>
            ))}
          </div>
        )}

        {/* compare or editor */}
        {showCompare && currentImage ? (
          <div className="grid gap-4 lg:grid-cols-[1fr]">
            <CompareView
              imageUrl={api.sourceImageUrl(conversion!.id, currentImage.index, true)}
              sheet={sheets[activeSheet]}
              imageMeta={currentImage}
            />
          </div>
        ) : (
          <Card className="flex h-[560px] flex-col overflow-hidden p-0 sm:h-[620px]">
            <SpreadsheetGrid
              sheet={sheets[activeSheet]}
              onChange={(next) => {
                setSheets((prev) => (prev ? prev.map((s, i) => (i === activeSheet ? next : s)) : prev));
                setDirty(true);
              }}
              cropImageUrl={currentImage ? api.sourceImageUrl(conversion!.id, currentImage.index, true) : null}
              cropImageSize={
                currentImage?.processed_width
                  ? { width: currentImage.processed_width, height: currentImage.processed_height ?? 0 }
                  : null
              }
            />
          </Card>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <p className="text-xs text-ink-400">
            Check flagged (amber) cells against the photo crop, then download. Edits are preserved when
            you save.
          </p>
          <Button variant="ghost" size="sm" onClick={reset}>
            <CloudUpload size={14} /> Convert another file
          </Button>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------- upload screen */
  return (
    <div className="flex flex-col gap-5">
      <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />
      <Dropzone onFiles={(f) => void addFiles(f)} maxFiles={maxFiles} />

      {files.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {files.map((f, i) => (
              <FileCard
                key={i}
                item={f}
                onRemove={() => removeFile(f)}
                onAdjust={() => setAdjustingFile(f)}
              />
            ))}
          </div>

          <Card className="p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
              <Wand2 size={16} className="text-brand-600" /> Conversion settings
            </h3>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Table type</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {[
                    ["auto", "Auto detect"],
                    ["printed", "Printed sheet"],
                    ["handwritten", "Handwritten"],
                    ["screenshot", "Screenshot"],
                    ["multi", "Multiple tables"],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      onClick={() => setTableType(value)}
                      className={cx(
                        "rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors",
                        tableType === value
                          ? "border-brand-400 bg-brand-50 text-brand-700"
                          : "border-ink-200 bg-white text-ink-600 hover:bg-ink-50"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Layout</p>
                <div className="space-y-2">
                  {mode !== "multi_many" && files.length > 1 && (
                    <label className="flex items-center gap-2 text-sm text-ink-700">
                      <input
                        type="checkbox"
                        checked={mode === "multi_one"}
                        disabled
                        className="h-4 w-4 accent-brand-600"
                      />
                      One workbook, tables stacked in one sheet
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-sm text-ink-700">
                    <input
                      type="checkbox"
                      checked={multiTable}
                      onChange={(e) => setMultiTable(e.target.checked)}
                      className="h-4 w-4 accent-brand-600"
                    />
                    Split multiple tables per image into separate sheets
                  </label>
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-ink-100 pt-4">
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={removeEmpty}
                  onChange={(e) => setRemoveEmpty(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                Remove empty rows &amp; columns
              </label>
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={detectDuplicates}
                  onChange={(e) => setDetectDuplicates(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                Detect duplicate rows
              </label>
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={inferFormulas}
                  onChange={(e) => setInferFormulas(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                Infer totals as formulas
              </label>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button size="lg" disabled={!allUploaded} loading={files.some((f) => f.uploading)} onClick={() => void startConversion()}>
                <FileSpreadsheet size={17} />
                Convert to Excel
              </Button>
              {!allUploaded && (
                <p className="flex items-center gap-1.5 text-xs text-ink-400">
                  <Loader2 size={13} className="animate-spin" /> Finishing upload…
                </p>
              )}
              <Button variant="ghost" size="sm" onClick={reset}>
                Clear all
              </Button>
            </div>
          </Card>
        </>
      )}

      <ImageAdjustModal
        open={!!adjustingFile}
        onClose={() => setAdjustingFile(null)}
        file={adjustingFile?.file ?? null}
        onApply={(corrected) => adjustingFile && replaceWithAdjusted(adjustingFile, corrected)}
      />

      {files.length === 0 && <TipsPanel />}
    </div>
  );
}

/* ------------------------------------------------------------ subcomponents */

function FileCard({ item, onRemove, onAdjust }: { item: FileItem; onRemove: () => void; onAdjust: () => void }) {
  const isPdf = item.file.type === "application/pdf" || item.file.name.toLowerCase().endsWith(".pdf");
  return (
    <motion.div layout initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
      <Card className="group relative overflow-hidden">
        <div className="relative flex h-28 items-center justify-center overflow-hidden bg-ink-50">
          {isPdf ? (
            <FileSpreadsheet size={30} className="text-red-400" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.previewUrl} alt={item.file.name} className="h-full w-full object-cover" />
          )}
          <button
            onClick={onRemove}
            className="absolute right-1.5 top-1.5 rounded-lg bg-white/90 p-1.5 text-ink-500 opacity-0 shadow-soft transition-opacity hover:text-red-600 group-hover:opacity-100"
            aria-label={`Remove ${item.file.name}`}
          >
            <X size={14} />
          </button>
          {item.uploading && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/70">
              <Loader2 size={20} className="animate-spin text-brand-600" />
            </div>
          )}
        </div>
        <div className="p-2.5">
          <p className="truncate text-xs font-medium text-ink-800" title={item.file.name}>
            {item.file.name}
          </p>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-[11px] text-ink-400">{formatBytes(item.file.size)}</span>
            {!isPdf && (
              <button
                onClick={onAdjust}
                className="text-[11px] font-semibold text-brand-600 hover:text-brand-700"
              >
                Adjust
              </button>
            )}
          </div>
          {item.error && <p className="mt-1 text-[11px] text-red-600">{item.error}</p>}
        </div>
      </Card>
    </motion.div>
  );
}

function ProcessingPanel({
  conversion,
  stageIndex,
  onReset,
}: {
  conversion: Conversion;
  stageIndex: number;
  onReset: () => void;
}) {
  const stages = STAGE_ORDER.slice(0, 6);
  return (
    <div className="mx-auto max-w-xl py-8">
      <Card className="overflow-hidden p-7">
        <div className="text-center">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
            className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-ink-900 text-white"
          >
            <Loader2 size={26} />
          </motion.div>
          <h2 className="mt-4 text-lg font-bold text-ink-900">Converting your file…</h2>
          <p className="mt-1 text-sm text-ink-500">{conversion.stage_detail || STAGE_LABELS[conversion.stage]}</p>
        </div>
        <div className="mt-7 space-y-2.5">
          {stages.map((stage, i) => {
            const done = i < stageIndex;
            const active = i === stageIndex;
            return (
              <div
                key={stage}
                className={cx(
                  "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-all",
                  done
                    ? "border-emerald-100 bg-emerald-50/60"
                    : active
                      ? "border-brand-200 bg-brand-50/70"
                      : "border-ink-100 bg-white"
                )}
              >
                {done ? (
                  <CheckCircle2 size={17} className="text-emerald-500" />
                ) : active ? (
                  <Loader2 size={17} className="animate-spin text-brand-600" />
                ) : (
                  <span className="h-[17px] w-[17px] rounded-full border-2 border-ink-200" />
                )}
                <span
                  className={cx(
                    "text-sm font-medium",
                    done ? "text-emerald-700" : active ? "text-brand-700" : "text-ink-400"
                  )}
                >
                  {STAGE_LABELS[stage]}
                </span>
                {active && (
                  <motion.span
                    className="ml-auto text-xs font-semibold text-brand-600"
                    animate={{ opacity: [1, 0.4, 1] }}
                    transition={{ duration: 1.4, repeat: Infinity }}
                  >
                    working…
                  </motion.span>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-ink-100">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-brand-500 to-violet2-500"
            style={{ width: `${Math.round(conversion.progress * 100)}%` }}
            animate={{ width: `${Math.round(conversion.progress * 100)}%` }}
            transition={{ duration: 0.6 }}
          />
        </div>
        <p className="mt-2 text-center text-[11px] text-ink-400">
          Real progress from the processing pipeline ({Math.round(conversion.progress * 100)}%)
        </p>
        <div className="mt-5 text-center">
          <Button variant="ghost" size="sm" onClick={onReset}>
            <X size={14} /> Cancel
          </Button>
        </div>
      </Card>
    </div>
  );
}

function TipsPanel() {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {[
        {
          icon: <Camera size={18} />,
          title: "Photographing a table?",
          text: "Fill the frame, avoid shadows and glare, and hold the phone parallel to the page. The auto-deskew handles small tilts.",
        },
        {
          icon: <Info size={18} />,
          title: "Adjust before converting",
          text: "Use “Adjust” on any uploaded image to rotate, fix perspective, or improve brightness and contrast for tricky photos.",
        },
        {
          icon: <CheckCircle2 size={18} />,
          title: "Verify flagged cells",
          text: "After conversion, amber-highlighted cells show their photo crop beside the value — review them before downloading.",
        },
      ].map((t) => (
        <Card key={t.title} className="p-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
            {t.icon}
          </span>
          <h4 className="mt-3 text-sm font-semibold text-ink-900">{t.title}</h4>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-500">{t.text}</p>
        </Card>
      ))}
    </div>
  );
}
