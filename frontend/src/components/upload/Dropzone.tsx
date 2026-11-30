"use client";

/** Upload surface: drag & drop, browse, clipboard paste, mobile camera. */

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Camera, ClipboardPaste, ImagePlus, UploadCloud } from "lucide-react";
import { cx } from "@/lib/format";

interface Props {
  onFiles: (files: File[]) => void;
  maxFiles: number;
  disabled?: boolean;
}

export function Dropzone({ onFiles, maxFiles, disabled }: Props) {
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [pasteHint, setPasteHint] = useState(false);

  const handleFiles = useCallback(
    (list: FileList | File[] | null) => {
      if (!list) return;
      const files = Array.from(list);
      if (files.length) onFiles(files.slice(0, maxFiles));
    },
    [onFiles, maxFiles]
  );

  // Clipboard paste (images) — works when the page has focus.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (disabled) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) {
        onFiles(files);
        setPasteHint(true);
        setTimeout(() => setPasteHint(false), 1500);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [onFiles, disabled]);

  return (
    <div
      className={cx(
        "relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all sm:py-14",
        dragOver
          ? "border-brand-500 bg-brand-50/70 scale-[1.01]"
          : "border-ink-200 bg-white hover:border-brand-300 hover:bg-brand-50/30",
        disabled && "pointer-events-none opacity-60"
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        handleFiles(e.dataTransfer.files);
      }}
    >
      <motion.div
        initial={false}
        animate={{ y: dragOver ? -6 : 0, scale: dragOver ? 1.06 : 1 }}
        className="flex h-16 w-16 items-center justify-center rounded-2xl bg-ink-900 text-white shadow-soft"
      >
        <UploadCloud size={28} />
      </motion.div>
      <p className="mt-4 text-base font-semibold text-ink-900">
        {dragOver ? "Drop to upload" : "Drag & drop files here"}
      </p>
      <p className="mt-1 text-sm text-ink-500">
        JPG, PNG, WEBP, HEIC or PDF · up to {maxFiles} files · or
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-ink-900 px-4 py-2 text-sm font-semibold text-white shadow-soft transition hover:bg-ink-800 active:scale-[.98]"
        >
          <ImagePlus size={16} /> Browse files
        </button>
        <button
          type="button"
          onClick={() => cameraInput.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 shadow-soft transition hover:border-ink-300 hover:bg-ink-50 active:scale-[.98]"
        >
          <Camera size={16} /> Take a photo
        </button>
        <span
          className={cx(
            "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors",
            pasteHint ? "bg-emerald-50 text-emerald-700" : "text-ink-400"
          )}
        >
          <ClipboardPaste size={14} />
          {pasteHint ? "Pasted!" : "Paste from clipboard (Ctrl+V)"}
        </span>
      </div>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {/* Mobile camera capture: opens the native camera app */}
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
