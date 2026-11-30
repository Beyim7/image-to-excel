"use client";

/** Side-by-side comparison: original photo (left) vs reconstructed grid (right). */

import { useEffect, useRef, useState } from "react";
import { ZoomIn, ZoomOut, Maximize2, Minimize2 } from "lucide-react";
import type { Sheet } from "@/lib/api";
import { colLetter, cx, displayValue } from "@/lib/format";
import { ToolButton } from "./SpreadsheetGridTools";

interface Props {
  imageUrl: string;
  sheet: Sheet;
  imageMeta?: { processed_width?: number; processed_height?: number };
  onClose?: () => void;
}

export function CompareView({ imageUrl, sheet, imageMeta, onClose }: Props) {
  const [zoom, setZoom] = useState(0.8);
  const [sync, setSync] = useState(true);
  const [full, setFull] = useState(false);
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  useEffect(() => {
    const attach = (el: HTMLDivElement | null, other: HTMLDivElement | null) => {
      if (!el || !other) return () => {};
      const onScroll = () => {
        if (!sync || syncing.current) return;
        syncing.current = true;
        other.scrollTop = el.scrollTop;
        other.scrollLeft = el.scrollLeft;
        requestAnimationFrame(() => (syncing.current = false));
      };
      el.addEventListener("scroll", onScroll);
      return () => el.removeEventListener("scroll", onScroll);
    };
    const a = attach(leftRef.current, rightRef.current);
    const b = attach(rightRef.current, leftRef.current);
    return () => {
      a();
      b();
    };
  }, [sync]);

  const bbox = sheet.source?.bbox;
  const iw = imageMeta?.processed_width ?? 0;
  const ih = imageMeta?.processed_height ?? 0;
  const highlight =
    bbox && iw && ih
      ? {
          left: `${(bbox[0] / iw) * 100}%`,
          top: `${(bbox[1] / ih) * 100}%`,
          width: `${((bbox[2] - bbox[0]) / iw) * 100}%`,
          height: `${((bbox[3] - bbox[1]) / ih) * 100}%`,
        }
      : null;

  return (
    <div
      className={cx(
        "flex flex-col overflow-hidden rounded-2xl border border-ink-100 bg-white",
        full ? "fixed inset-2 z-50 shadow-lift sm:inset-6" : ""
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-100 px-3 py-2">
        <span className="text-xs font-semibold text-ink-600">Compare original ↔ reconstructed</span>
        <ToolButton title="Zoom out" onClick={() => setZoom((z) => Math.max(0.3, z - 0.15))}>
          <ZoomOut size={15} />
        </ToolButton>
        <span className="w-10 text-center text-xs text-ink-500">{Math.round(zoom * 100)}%</span>
        <ToolButton title="Zoom in" onClick={() => setZoom((z) => Math.min(2.5, z + 0.15))}>
          <ZoomIn size={15} />
        </ToolButton>
        <button
          onClick={() => setSync((v) => !v)}
          className={cx(
            "ml-1 rounded-lg px-2.5 py-1 text-xs font-medium",
            sync ? "bg-brand-50 text-brand-700" : "text-ink-500 hover:bg-ink-50"
          )}
        >
          {sync ? "Scroll sync: on" : "Scroll sync: off"}
        </button>
        <div className="ml-auto flex items-center gap-1.5">
          {onClose && (
            <button onClick={onClose} className="rounded-lg px-2.5 py-1 text-xs font-medium text-ink-600 hover:bg-ink-50">
              Close
            </button>
          )}
          <ToolButton
            title={full ? "Exit full screen" : "Full screen"}
            onClick={() => setFull((v) => !v)}
          >
            {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </ToolButton>
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 divide-ink-100 md:grid-cols-2 md:divide-x">
        <div ref={leftRef} className="thin-scroll min-h-[200px] overflow-auto bg-ink-50/60 p-4">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Original</p>
          <div className="relative inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt="Original upload"
              style={{ width: `${zoom * 100}%`, maxWidth: "none" }}
              className="block rounded-lg border border-ink-200 bg-white shadow-soft"
            />
            {highlight && (
              <div
                className="pointer-events-none absolute rounded-sm border-2 border-brand-500 bg-brand-500/10"
                style={highlight}
              />
            )}
          </div>
        </div>
        <div ref={rightRef} className="thin-scroll min-h-[200px] overflow-auto bg-white p-4">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Reconstructed</p>
          <table className="border-collapse" style={{ transformOrigin: "top left" }}>
            <tbody>
              {Array.from({ length: sheet.nrows }, (_, r) => (
                <tr key={r}>
                  <td className="border border-ink-100 bg-[var(--grid-header-bg)] px-1 text-center text-[10px] text-ink-300">
                    {r + 1}
                  </td>
                  {Array.from({ length: sheet.ncols }, (_, c) => {
                    const cell = sheet.cells[`${r}:${c}`];
                    const style = cell?.style || {};
                    return (
                      <td
                        key={c}
                        className="border border-ink-100 px-2 py-1 text-[12px]"
                        style={{
                          width: (sheet.cols[c]?.width ?? 110) * zoom * 0.9,
                          minWidth: (sheet.cols[c]?.width ?? 110) * zoom * 0.9,
                          height: Math.max(20, (sheet.rows[r]?.height ?? 28) * zoom * 0.85),
                          background: style.bg ? `#${style.bg}` : undefined,
                          color: style.color ? `#${style.color}` : undefined,
                          fontWeight: style.bold ? 700 : undefined,
                          fontStyle: style.italic ? "italic" : undefined,
                          textAlign: (style.halign as React.CSSProperties["textAlign"]) || undefined,
                        }}
                      >
                        <span className="block max-w-full overflow-hidden text-ellipsis whitespace-pre">
                          {displayValue(cell || { v: null, t: "text" })}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// avoid unused import warning for colLetter if the table header row changes
void colLetter;
