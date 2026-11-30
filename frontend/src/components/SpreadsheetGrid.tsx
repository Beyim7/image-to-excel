"use client";

/**
 * Interactive spreadsheet editor: cell editing, merges, row/column ops,
 * formatting, undo/redo, search, zoom and confidence-crop verification.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronUp,
  Combine,
  Italic,
  Redo2,
  Search,
  SplitSquareHorizontal,
  Undo2,
  ZoomIn,
  ZoomOut,
  ArrowDownToLine,
  ArrowRightToLine,
  Trash2,
} from "lucide-react";
import type { Cell, Sheet } from "@/lib/api";
import { colLetter, cx, displayValue } from "@/lib/format";

const DEFAULT_COL_W = 110;
const DEFAULT_ROW_H = 28;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 1.8;

export interface GridHandle {
  undo: () => void;
  redo: () => void;
}

interface Props {
  sheet: Sheet;
  onChange: (sheet: Sheet) => void;
  cropImageUrl?: string | null; // processed source image URL for bbox crops
  cropImageSize?: { width: number; height: number } | null;
  searchQuery?: string;
}

type Pos = { r: number; c: number };

export function SpreadsheetGrid({
  sheet,
  onChange,
  cropImageUrl,
  cropImageSize,
  searchQuery,
}: Props) {
  const cropW = cropImageSize?.width ?? 2000;
  const cropH = cropImageSize?.height ?? 1400;
  const [sel, setSel] = useState<Pos>({ r: 0, c: 0 });
  const [range, setRange] = useState<{ start: Pos; end: Pos } | null>(null);
  const dragging = useRef(false);
  const [editing, setEditing] = useState<{ value: string; initial: boolean } | null>(null);
  const [zoom, setZoom] = useState(1);
  const undoStack = useRef<Sheet[]>([]);
  const redoStack = useRef<Sheet[]>([]);
  const [historyTick, setHistoryTick] = useState(0); // re-render undo/redo buttons
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<Pos | null>(null);
  const gridId = useMemo(() => `grid-${Math.random().toString(36).slice(2, 8)}`, []);

  /* ------------------------------------------------------- merge maps */
  const { anchorOf, spanOf, covered } = useMemo(() => {
    const anchorOf = new Map<string, Pos>();
    const spanOf = new Map<string, { rs: number; cs: number }>();
    const covered = new Set<string>();
    for (const m of sheet.merges) {
      const key = `${m.r1}:${m.c1}`;
      spanOf.set(key, { rs: m.r2 - m.r1 + 1, cs: m.c2 - m.c1 + 1 });
      for (let r = m.r1; r <= m.r2; r++) {
        for (let c = m.c1; c <= m.c2; c++) {
          if (r === m.r1 && c === m.c1) continue;
          covered.add(`${r}:${c}`);
          anchorOf.set(`${r}:${c}`, { r: m.r1, c: m.c1 });
        }
      }
    }
    return { anchorOf, spanOf, covered };
  }, [sheet.merges]);

  /* ------------------------------------------------------- mutations */
  const pushUndo = useCallback(() => {
    undoStack.current.push(JSON.parse(JSON.stringify(sheet)));
    if (undoStack.current.length > 100) undoStack.current.shift();
    redoStack.current = [];
    setHistoryTick((t) => t + 1);
  }, [sheet]);

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(JSON.parse(JSON.stringify(sheet)));
    onChange(prev);
    setHistoryTick((t) => t + 1);
  }, [sheet, onChange]);

  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(JSON.parse(JSON.stringify(sheet)));
    onChange(next);
    setHistoryTick((t) => t + 1);
  }, [sheet, onChange]);

  const setCell = useCallback(
    (r: number, c: number, patch: Partial<Cell>, record = true) => {
      if (record) pushUndo();
      const key = `${r}:${c}`;
      const existing = sheet.cells[key] || { v: null, t: "text" };
      const next: Sheet = {
        ...sheet,
        cells: { ...sheet.cells, [key]: { ...existing, ...patch } },
      };
      // keep style object identity-safe
      onChange(next);
    },
    [sheet, onChange, pushUndo]
  );

  const commitEdit = useCallback(
    (raw: string) => {
      if (!editing) return;
      const { r, c } = sel;
      const key = `${r}:${c}`;
      const existing = sheet.cells[key] || { v: null, t: "text" };
      const trimmed = raw.trim();
      if (trimmed === "" ) {
        setCell(r, c, { v: null, t: "empty", needs_review: false });
      } else if (trimmed.startsWith("=")) {
        setCell(r, c, { v: trimmed, t: "formula", needs_review: false });
      } else {
        // Retype simple numbers so the editor behaves like a spreadsheet.
        const num = parseNumeric(trimmed);
        if (num !== null && !/^0\d/.test(trimmed)) {
          setCell(r, c, {
            v: num.value,
            t: num.type,
            nf: existing.nf ?? num.nf ?? null,
            needs_review: false,
            note: undefined,
          });
        } else {
          setCell(r, c, { v: trimmed, t: "text", needs_review: false, note: undefined });
        }
      }
      setEditing(null);
    },
    [editing, sel, sheet.cells, setCell]
  );

  /* ------------------------------------------------------- structural ops */
  const insertRow = useCallback(
    (at: number) => {
      pushUndo();
      const cells: Record<string, Cell> = {};
      for (const [k, cell] of Object.entries(sheet.cells)) {
        const [r, c] = k.split(":").map(Number);
        cells[`${r >= at ? r + 1 : r}:${c}`] = cell;
      }
      const merges = sheet.merges.map((m) => ({
        r1: m.r1 >= at ? m.r1 + 1 : m.r1,
        r2: m.r2 >= at ? m.r2 + 1 : m.r2,
        c1: m.c1,
        c2: m.c2,
      }));
      const rows = [...sheet.rows];
      rows.splice(at, 0, { height: DEFAULT_ROW_H });
      onChange({ ...sheet, cells, merges, rows, nrows: sheet.nrows + 1 });
    },
    [sheet, onChange, pushUndo]
  );

  const deleteRow = useCallback(
    (at: number) => {
      if (sheet.nrows <= 1) return;
      pushUndo();
      const cells: Record<string, Cell> = {};
      for (const [k, cell] of Object.entries(sheet.cells)) {
        const [r, c] = k.split(":").map(Number);
        if (r === at) continue;
        cells[`${r > at ? r - 1 : r}:${c}`] = cell;
      }
      const merges = sheet.merges
        .map((m) => ({
          r1: m.r1 > at ? m.r1 - 1 : m.r1,
          r2: m.r2 >= at ? m.r2 - 1 : m.r2,
          c1: m.c1,
          c2: m.c2,
        }))
        .filter((m) => m.r2 >= m.r1);
      const rows = [...sheet.rows];
      rows.splice(at, 1);
      onChange({ ...sheet, cells, merges, rows, nrows: sheet.nrows - 1 });
      setSel((s) => ({ r: Math.min(s.r, sheet.nrows - 2), c: s.c }));
    },
    [sheet, onChange, pushUndo]
  );

  const insertCol = useCallback(
    (at: number) => {
      pushUndo();
      const cells: Record<string, Cell> = {};
      for (const [k, cell] of Object.entries(sheet.cells)) {
        const [r, c] = k.split(":").map(Number);
        cells[`${r}:${c >= at ? c + 1 : c}`] = cell;
      }
      const merges = sheet.merges.map((m) => ({
        r1: m.r1,
        r2: m.r2,
        c1: m.c1 >= at ? m.c1 + 1 : m.c1,
        c2: m.c2 >= at ? m.c2 + 1 : m.c2,
      }));
      const cols = [...sheet.cols];
      cols.splice(at, 0, { width: DEFAULT_COL_W });
      onChange({ ...sheet, cells, merges, cols, ncols: sheet.ncols + 1 });
    },
    [sheet, onChange, pushUndo]
  );

  const deleteCol = useCallback(
    (at: number) => {
      if (sheet.ncols <= 1) return;
      pushUndo();
      const cells: Record<string, Cell> = {};
      for (const [k, cell] of Object.entries(sheet.cells)) {
        const [r, c] = k.split(":").map(Number);
        if (c === at) continue;
        cells[`${r}:${c > at ? c - 1 : c}`] = cell;
      }
      const merges = sheet.merges
        .map((m) => ({
          r1: m.r1,
          r2: m.r2,
          c1: m.c1 > at ? m.c1 - 1 : m.c1,
          c2: m.c2 >= at ? m.c2 - 1 : m.c2,
        }))
        .filter((m) => m.c2 >= m.c1);
      const cols = [...sheet.cols];
      cols.splice(at, 1);
      onChange({ ...sheet, cells, merges, cols, ncols: sheet.ncols - 1 });
      setSel((s) => ({ r: s.r, c: Math.min(s.c, sheet.ncols - 2) }));
    },
    [sheet, onChange, pushUndo]
  );

  const selectionRect = useMemo(() => {
    if (range) {
      return {
        r1: Math.min(range.start.r, range.end.r),
        c1: Math.min(range.start.c, range.end.c),
        r2: Math.max(range.start.r, range.end.r),
        c2: Math.max(range.start.c, range.end.c),
      };
    }
    return { r1: sel.r, c1: sel.c, r2: sel.r, c2: sel.c };
  }, [range, sel]);

  const mergeSel = useCallback(() => {
    pushUndo();
    const { r1, c1, r2, c2 } = selectionRect;
    const existing = sheet.cells[`${r1}:${c1}`] || { v: null, t: "text" };
    const merges = [...sheet.merges, { r1, c1, r2, c2 }];
    onChange({ ...sheet, merges, cells: { ...sheet.cells, [`${r1}:${c1}`]: existing } });
    setRange(null);
  }, [sheet, selectionRect, onChange, pushUndo]);

  const unmergeSel = useCallback(() => {
    const m = sheet.merges.find(
      (m) => sel.r >= m.r1 && sel.r <= m.r2 && sel.c >= m.c1 && sel.c <= m.c2
    );
    if (!m) return;
    pushUndo();
    onChange({
      ...sheet,
      merges: sheet.merges.filter((x) => x !== m),
    });
  }, [sheet, sel, onChange, pushUndo]);

  const styleSel = useCallback(
    (patch: Record<string, unknown>, toggle = false) => {
      const key = `${sel.r}:${sel.c}`;
      const existing = sheet.cells[key];
      const style = { ...(existing?.style || {}) } as Record<string, unknown>;
      for (const [k, v] of Object.entries(patch)) {
        if (toggle && style[k] === v) delete style[k];
        else style[k] = v;
      }
      if (Object.keys(style).length === 0) {
        if (existing) setCell(sel.r, sel.c, { style: undefined });
        return;
      }
      setCell(sel.r, sel.c, { style: style as Cell["style"] });
    },
    [sheet.cells, sel, setCell]
  );

  const resizeCol = useCallback(
    (c: number, width: number) => {
      const cols = [...(sheet.cols.length ? sheet.cols : [])];
      while (cols.length < sheet.ncols) cols.push({ width: DEFAULT_COL_W });
      cols[c] = { width: Math.max(40, Math.round(width)) };
      onChange({ ...sheet, cols });
    },
    [sheet, onChange]
  );

  /* ------------------------------------------------------- keyboard */
  const move = useCallback(
    (dr: number, dc: number) => {
      setSel((s) => ({
        r: Math.max(0, Math.min(sheet.nrows - 1, s.r + dr)),
        c: Math.max(0, Math.min(sheet.ncols - 1, s.c + dc)),
      }));
      setEditing(null);
    },
    [sheet.nrows, sheet.ncols]
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (editing) {
        if (e.key === "Escape") setEditing(null);
        return; // input handles the rest
      }
      const jumpTargets = anchorOf.get(`${sel.r}:${sel.c}`);
      switch (e.key) {
        case "ArrowUp":
          e.preventDefault();
          move(-1, 0);
          break;
        case "ArrowDown":
        case "Enter":
          e.preventDefault();
          move(1, 0);
          break;
        case "ArrowLeft":
          e.preventDefault();
          move(0, -1);
          break;
        case "ArrowRight":
        case "Tab":
          e.preventDefault();
          move(0, 1);
          break;
        case "F2":
          e.preventDefault();
          startEdit("");
          break;
        case "Delete":
        case "Backspace":
          e.preventDefault();
          if (jumpTargets) setSel(jumpTargets);
          setCell(sel.r, sel.c, { v: null, t: "empty", needs_review: false });
          break;
        case "m":
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            mergeSel();
          }
          break;
        default:
          if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
            startEdit(e.key);
            e.preventDefault();
          }
      }
    },
    [editing, sel, move, setCell, undo, redo, mergeSel, anchorOf]
  );

  const startEdit = useCallback(
    (initial: string) => {
      const target = anchorOf.get(`${sel.r}:${sel.c}`) ?? sel;
      const cell = sheet.cells[`${target.r}:${target.c}`];
      setSel(target);
      setEditing({
        value: initial || (cell?.v ?? ""),
        initial: !!initial,
      });
    },
    [anchorOf, sel, sheet.cells]
  );

  /* scroll selected cell into view */
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`[data-cell="${sel.r}:${sel.c}"]`);
    if (el) el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sel]);

  useEffect(() => {
    setEditing(null);
  }, [sheet.name]);

  /* ------------------------------------------------------- derived */
  const colWidths = useMemo(() => {
    return Array.from({ length: sheet.ncols }, (_, i) => (sheet.cols[i]?.width ?? DEFAULT_COL_W) * zoom);
  }, [sheet.cols, sheet.ncols, zoom]);

  const rowHeights = useMemo(() => {
    return Array.from({ length: sheet.nrows }, (_, i) => Math.max(22, (sheet.rows[i]?.height ?? DEFAULT_ROW_H) * zoom));
  }, [sheet.rows, sheet.nrows, zoom]);

  const inRange = useCallback(
    (r: number, c: number) => {
      const { r1, c1, r2, c2 } = selectionRect;
      return r >= r1 && r <= r2 && c >= c1 && c <= c2 && (range !== null || (r === sel.r && c === sel.c));
    },
    [selectionRect, range, sel]
  );

  const selectedCell = sheet.cells[`${sel.r}:${sel.c}`];
  const matches = useMemo(() => {
    if (!searchQuery || searchQuery.length < 1) return new Set<string>();
    const q = searchQuery.toLowerCase();
    const out = new Set<string>();
    for (const [k, cell] of Object.entries(sheet.cells)) {
      if (cell.v && String(cell.v).toLowerCase().includes(q)) out.add(k);
    }
    return out;
  }, [searchQuery, sheet.cells]);

  const flaggedCount = useMemo(
    () => Object.values(sheet.cells).filter((c) => c.needs_review).length,
    [sheet.cells]
  );

  function jumpFlag(direction: 1 | -1) {
    const entries = Object.entries(sheet.cells)
      .filter(([, c]) => c.needs_review)
      .map(([k]) => ({ r: Number(k.split(":")[0]), c: Number(k.split(":")[1]) }))
      .sort((a, b) => a.r - b.r || a.c - b.c);
    if (!entries.length) return;
    const idx = entries.findIndex((e) => e.r === sel.r && e.c === sel.c);
    const next = entries[(idx + direction + entries.length * 2) % entries.length];
    setSel(next);
  }

  /* ------------------------------------------------------- render */
  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown} tabIndex={-1}>
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-ink-100 bg-white px-2 py-1.5">
        <ToolButton title="Undo (Ctrl+Z)" onClick={undo} disabled={undoStack.current.length === 0}>
          <Undo2 size={15} />
        </ToolButton>
        <ToolButton title="Redo (Ctrl+Shift+Z)" onClick={redo} disabled={redoStack.current.length === 0}>
          <Redo2 size={15} />
        </ToolButton>
        <Divider />
        <ToolButton
          title="Bold"
          onClick={() => styleSel({ bold: true }, true)}
          active={!!selectedCell?.style?.bold}
        >
          <Bold size={14} />
        </ToolButton>
        <ToolButton
          title="Italic"
          onClick={() => styleSel({ italic: true }, true)}
          active={!!selectedCell?.style?.italic}
        >
          <Italic size={14} />
        </ToolButton>
        <Divider />
        <ToolButton title="Align left" onClick={() => styleSel({ halign: "left" })} active={selectedCell?.style?.halign === "left"}>
          <AlignLeft size={14} />
        </ToolButton>
        <ToolButton title="Align center" onClick={() => styleSel({ halign: "center" })} active={selectedCell?.style?.halign === "center"}>
          <AlignCenter size={14} />
        </ToolButton>
        <ToolButton title="Align right" onClick={() => styleSel({ halign: "right" })} active={selectedCell?.style?.halign === "right"}>
          <AlignRight size={14} />
        </ToolButton>
        <Divider />
        <ColorMenu
          label="Text"
          colors={["111827", "b91c1c", "1d4ed8", "047857", "b45309", "7c3aed"]}
          onPick={(hex) => styleSel({ color: hex })}
          onClear={() => styleSel({ color: null })}
        />
        <ColorMenu
          label="Fill"
          colors={["fef3c7", "dbeafe", "dcfce7", "fee2e2", "ede9fe", "e5e7eb"]}
          onPick={(hex) => styleSel({ bg: hex })}
          onClear={() => styleSel({ bg: null })}
        />
        <Divider />
        <ToolButton title="Merge selection (adds a 1×1 merge — extend below)" onClick={mergeSel}>
          <Combine size={15} />
        </ToolButton>
        <ToolButton title="Unmerge" onClick={unmergeSel}>
          <SplitSquareHorizontal size={15} />
        </ToolButton>
        <Divider />
        <ToolButton title="Insert row below" onClick={() => insertRow(sel.r + 1)}>
          <ArrowDownToLine size={15} />
        </ToolButton>
        <ToolButton title="Delete row" onClick={() => deleteRow(sel.r)}>
          <Trash2 size={15} />
        </ToolButton>
        <ToolButton title="Insert column right" onClick={() => insertCol(sel.c + 1)}>
          <ArrowRightToLine size={15} />
        </ToolButton>
        <ToolButton title="Delete column" onClick={() => deleteCol(sel.c)}>
          <Trash2 size={15} />
        </ToolButton>
        <Divider />
        <ToolButton title="Zoom out" onClick={() => setZoom((z) => Math.max(MIN_ZOOM, +(z - 0.15).toFixed(2)))}>
          <ZoomOut size={15} />
        </ToolButton>
        <span className="w-10 text-center text-xs font-medium text-ink-500">{Math.round(zoom * 100)}%</span>
        <ToolButton title="Zoom in" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.15).toFixed(2)))}>
          <ZoomIn size={15} />
        </ToolButton>
        {flaggedCount > 0 && (
          <>
            <Divider />
            <span className="mx-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
              {flaggedCount} to review
            </span>
            <ToolButton title="Previous flagged" onClick={() => jumpFlag(-1)}>
              <ChevronUp size={15} />
            </ToolButton>
            <ToolButton title="Next flagged" onClick={() => jumpFlag(1)}>
              <ChevronDown size={15} />
            </ToolButton>
          </>
        )}
        <div className="ml-auto flex items-center gap-1.5 pr-1">
          <Search size={13} className="text-ink-400" />
          <input
            data-search-input
            placeholder="Find in sheet"
            className="h-7 w-28 rounded-lg border border-ink-200 px-2 text-xs outline-none focus:border-brand-400 sm:w-36"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.stopPropagation();
                const q = (e.target as HTMLInputElement).value.toLowerCase();
                if (!q) return;
                const hit = Object.keys(matches)[0];
                if (hit) setSel({ r: Number(hit.split(":")[0]), c: Number(hit.split(":")[1]) });
              }
            }}
          />
        </div>
      </div>

      {/* grid + crop panel */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div
          ref={containerRef}
          className="thin-scroll min-h-[280px] flex-1 overflow-auto bg-white"
          data-grid-id={gridId}
        >
          <table
            className="border-collapse select-none"
            style={{ width: colWidths.reduce((a, b) => a + b, 0) }}
          >
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-30 border-b border-r border-ink-200 bg-[var(--grid-header-bg)] text-[10px] font-medium text-ink-300" style={{ width: 34, minWidth: 34 }} />
                {colWidths.map((w, ci) => (
                  <th
                    key={ci}
                    className="sticky top-0 z-20 border-b border-r border-ink-200 bg-[var(--grid-header-bg)] px-1 text-[11px] font-semibold text-ink-500"
                    style={{ width: w, minWidth: w, height: 24 * zoom }}
                  >
                    <div className="flex items-center justify-center gap-0.5">
                      {colLetter(ci)}
                      <span
                        className="cursor-col-resize px-0.5 text-ink-300 hover:text-brand-500"
                        title="Drag to resize"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          const startX = e.clientX;
                          const startW = w / zoom;
                          const onMove = (ev: PointerEvent) => resizeCol(ci, startW + (ev.clientX - startX) / zoom);
                          const onUp = () => {
                            window.removeEventListener("pointermove", onMove);
                            window.removeEventListener("pointerup", onUp);
                          };
                          window.addEventListener("pointermove", onMove);
                          window.addEventListener("pointerup", onUp);
                        }}
                      >
                        ⋮
                      </span>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: sheet.nrows }, (_, ri) => {
                const h = rowHeights[ri];
                return (
                  <tr key={ri}>
                    <td
                      className={cx(
                        "sticky left-0 z-10 border-b border-r border-ink-200 bg-[var(--grid-header-bg)] text-center text-[10px] font-medium",
                        sel.r === ri ? "text-brand-700" : "text-ink-300"
                      )}
                      style={{ width: 34, minWidth: 34, height: h }}
                    >
                      {ri + 1}
                    </td>
                    {Array.from({ length: sheet.ncols }, (_, ci) => {
                      const key = `${ri}:${ci}`;
                      if (covered.has(key)) return null;
                      const anchor = anchorOf.get(key);
                      const realPos = anchor ?? { r: ri, c: ci };
                      const cellKey = `${realPos.r}:${realPos.c}`;
                      const cell = sheet.cells[cellKey];
                      const span = spanOf.get(cellKey);
                      const isSel = sel.r === realPos.r && sel.c === realPos.c;
                      const isEditing = isSel && editing !== null;
                      const showCrop = isSel && cell?.bbox && cropImageUrl && !isEditing;
                      const value = displayValue(cell || { v: null, t: "text" });
                      const isMatch = matches.has(cellKey);
                      const style = cell?.style || {};
                      const review = cell?.needs_review;
                      const borders = style.border || {};
                      const tdStyle: React.CSSProperties = {
                        width: span ? undefined : colWidths[ci],
                        height: h,
                        maxWidth: span ? undefined : colWidths[ci],
                        ...(style.bg ? { background: `#${style.bg}` } : {}),
                        ...(style.color ? { color: `#${style.color}` } : {}),
                        ...(style.bold ? { fontWeight: 700 } : {}),
                        ...(style.italic ? { fontStyle: "italic" } : {}),
                        ...(style.size ? { fontSize: style.size * zoom } : {}),
                        textAlign: (style.halign as React.CSSProperties["textAlign"]) || (cell?.t === "number" || cell?.t === "currency" || cell?.t === "percent" ? "right" : undefined),
                      };
                      const tdCls = cx(
                        "relative border-b border-r px-2 text-[13px] outline-none",
                        borders.top || (realPos.r === 0) || ri === realPos.r ? "" : "",
                        isSel
                          ? "z-10 border-brand-500 ring-2 ring-inset ring-brand-400/70"
                          : inRange(ri, ci)
                            ? "bg-brand-50/80 ring-1 ring-inset ring-brand-300"
                            : "",
                        review && !isSel ? "bg-amber-50/90" : "",
                        isMatch && !isSel ? "bg-sky-50" : ""
                      );
                      return (
                        <td
                          key={ci}
                          data-cell={key}
                          className={tdCls}
                          style={tdStyle}
                          rowSpan={span?.rs}
                          colSpan={span?.cs}
                          onMouseDown={(e) => {
                            if (e.shiftKey) {
                              e.preventDefault();
                              setRange((rg) => ({ start: rg?.start ?? sel, end: realPos }));
                              setEditing(null);
                              return;
                            }
                            dragging.current = true;
                            if (!isSel) {
                              setSel(realPos);
                              setRange(null);
                              setEditing(null);
                            }
                          }}
                          onMouseEnter={() => {
                            if (dragging.current && range) {
                              setRange((rg) => (rg ? { ...rg, end: realPos } : rg));
                            } else if (dragging.current) {
                              setRange({ start: sel, end: realPos });
                            }
                          }}
                          onMouseUp={() => {
                            dragging.current = false;
                          }}
                          onDoubleClick={() => {
                            setSel(realPos);
                            startEdit("");
                          }}
                          onTouchStart={(e) => {
                            if (isSel && editing === null) {
                              // second tap: start editing on touch devices
                              startEdit("");
                              e.preventDefault();
                              return;
                            }
                            if (!isSel) {
                              setSel(realPos);
                              setRange(null);
                              setEditing(null);
                            }
                          }}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              className="absolute inset-0 z-20 w-full bg-white px-2 text-[13px] text-ink-900 outline-none ring-2 ring-inset ring-brand-500"
                              value={editing.value}
                              onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                              onBlur={() => commitEdit(editing.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitEdit(editing.value);
                                  move(1, 0);
                                } else if (e.key === "Tab") {
                                  e.preventDefault();
                                  commitEdit(editing.value);
                                  move(0, 1);
                                }
                                e.stopPropagation();
                              }}
                            />
                          ) : (
                            <span
                              className={cx(
                                "block overflow-hidden text-ellipsis whitespace-pre",
                                cell?.t === "formula" && "font-mono text-[12px] text-emerald-700"
                              )}
                              style={{ maxHeight: h }}
                              title={cell?.note || (cell?.conf != null ? `OCR confidence ${Math.round(cell.conf * 100)}%` : undefined)}
                            >
                              {value}
                            </span>
                          )}
                          {review && !isSel && (
                            <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
                          )}
                          {showCrop && cell?.bbox && (
                            <CropPreview url={cropImageUrl} bbox={cell.bbox} imageW={cropW} imageH={cropH} />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* side panel: selected cell details */}
        <aside className="w-full shrink-0 border-t border-ink-100 bg-white lg:w-72 lg:border-l lg:border-t-0">
          <div className="p-4">
            <div className="flex items-center justify-between">
              <span className="rounded-md bg-ink-100 px-2 py-0.5 font-mono text-xs font-semibold text-ink-700">
                {colLetter(sel.c)}
                {sel.r + 1}
              </span>
              {selectedCell?.needs_review && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  Needs review
                </span>
              )}
            </div>
            {selectedCell?.conf != null && (
              <p className="mt-2 text-xs text-ink-500">
                OCR confidence{" "}
                <span
                  className={cx(
                    "font-semibold",
                    selectedCell.conf < 0.55 ? "text-red-600" : selectedCell.conf < 0.75 ? "text-amber-600" : "text-emerald-600"
                  )}
                >
                  {Math.round(selectedCell.conf * 100)}%
                </span>
              </p>
            )}
            {selectedCell?.note && <p className="mt-1.5 text-xs leading-relaxed text-ink-500">{selectedCell.note}</p>}
            {selectedCell?.bbox && cropImageUrl ? (
              <div className="mt-3">
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-400">
                  From the original image
                </p>
                <CropPreview url={cropImageUrl} bbox={selectedCell.bbox} imageW={cropW} imageH={cropH} large />
                <p className="mt-1.5 text-[11px] text-ink-400">
                  Compare the crop with the extracted value and correct it if needed.
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink-400">
                Select any cell to edit. Use arrow keys to navigate, type to replace, F2 to edit.
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                className="rounded-lg border border-ink-200 px-2 py-1.5 text-ink-600 hover:bg-ink-50"
                onClick={() => insertRow(sel.r + 1)}
              >
                + Row below
              </button>
              <button
                className="rounded-lg border border-ink-200 px-2 py-1.5 text-ink-600 hover:bg-ink-50"
                onClick={() => insertCol(sel.c + 1)}
              >
                + Column right
              </button>
              <button
                className="rounded-lg border border-ink-200 px-2 py-1.5 text-ink-600 hover:bg-ink-50"
                onClick={() => deleteRow(sel.r)}
              >
                Delete row
              </button>
              <button
                className="rounded-lg border border-ink-200 px-2 py-1.5 text-ink-600 hover:bg-ink-50"
                onClick={() => deleteCol(sel.c)}
              >
                Delete column
              </button>
              <button
                className="rounded-lg border border-ink-200 px-2 py-1.5 text-ink-600 hover:bg-ink-50"
                onClick={mergeSel}
              >
                Merge cells
              </button>
              <button
                className="rounded-lg border border-ink-200 px-2 py-1.5 text-ink-600 hover:bg-ink-50"
                onClick={unmergeSel}
              >
                Unmerge
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- helpers */

function parseNumeric(s: string): { value: string; type: string; nf?: string } | null {
  const cleaned = s.replace(/[\s'’]/g, "");
  if (!/^-?\(?\$?€?£?₹?\d[\d.,]*(\.\d+)?\)?%?$/.test(cleaned)) return null;
  let neg = false;
  let body = cleaned;
  if (/^\(.*\)$/.test(body)) {
    neg = true;
    body = body.slice(1, -1);
  }
  let type = "number";
  let nf: string | undefined;
  if (body.endsWith("%")) {
    type = "percent";
    nf = /\./.test(body) ? "0.00%" : "0%";
    body = body.slice(0, -1);
  }
  const symMatch = /^([$€£₹])/.exec(body);
  if (symMatch) {
    type = "currency";
    nf = /\./.test(body) ? `"${symMatch[1]}"#,##0.00` : `"${symMatch[1]}"#,##0`;
    body = body.slice(1);
  }
  if (body.startsWith("-")) {
    neg = true;
    body = body.slice(1);
  }
  if (body.includes(",") && body.includes(".")) {
    body = body.replace(/,/g, "");
  } else if (body.includes(",")) {
    if (/^\d{1,3}(,\d{3})+$/.test(body)) body = body.replace(/,/g, "");
    else if (/^\d+,\d{1,2}$/.test(body)) body = body.replace(",", ".");
    else return null;
  }
  if (!/^\d*\.?\d*$/.test(body) || body === "" || body === ".") return null;
  const num = parseFloat(body);
  if (isNaN(num)) return null;
  return { value: String(neg ? -num : num), type, nf };
}

function ToolButton({
  children,
  title,
  onClick,
  disabled,
  active,
}: {
  children: React.ReactNode;
  title: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "flex h-7 w-7 items-center justify-center rounded-md transition-colors",
        active ? "bg-brand-100 text-brand-700" : "text-ink-600 hover:bg-ink-100",
        disabled && "opacity-35"
      )}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-ink-200/70" />;
}

function ColorMenu({
  label,
  colors,
  onPick,
  onClear,
}: {
  label: string;
  colors: string[];
  onPick: (hex: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        title={`${label} color`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-600 hover:bg-ink-100"
      >
        <span className="h-3.5 w-3.5 rounded-sm border border-ink-300 bg-gradient-to-br from-ink-100 to-ink-400" />
        {label}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute left-0 z-30 mt-1 flex flex-col gap-1 rounded-xl border border-ink-100 bg-white p-2 shadow-lift">
            <div className="flex gap-1">
              {colors.map((c) => (
                <button
                  key={c}
                  className="h-5 w-5 rounded-md border border-ink-200"
                  style={{ background: `#${c}` }}
                  onClick={() => {
                    onPick(c);
                    setOpen(false);
                  }}
                  title={`#${c}`}
                />
              ))}
            </div>
            <button
              className="rounded-md px-1.5 py-1 text-[11px] text-ink-500 hover:bg-ink-50"
              onClick={() => {
                onClear();
                setOpen(false);
              }}
            >
              Clear {label.toLowerCase()}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Renders the crop of the source photo that a cell's bbox refers to. */
function CropPreview({
  url,
  bbox,
  imageW,
  imageH,
  large,
}: {
  url: string;
  bbox: number[];
  imageW: number;
  imageH: number;
  large?: boolean;
}) {
  // bbox coords are in processed-image pixels; the served image matches those dims,
  // so we scale via background-size to avoid needing naturalWidth here.
  const pad = 14;
  const x1 = Math.max(0, bbox[0] - pad);
  const y1 = Math.max(0, bbox[1] - pad);
  const x2 = Math.min(imageW, bbox[2] + pad);
  const y2 = Math.min(imageH, bbox[3] + pad);
  const cw = Math.max(24, x2 - x1);
  const ch = Math.max(16, y2 - y1);
  const height = large ? 96 : 56;
  const scale = height / ch;
  return (
    <div
      className={cx(
        "overflow-hidden rounded-lg border border-amber-200 bg-white",
        large ? "w-full" : "absolute -top-2 left-1/2 z-30 -translate-x-1/2 shadow-lift"
      )}
      style={
        large
          ? { height }
          : { height, width: Math.max(80, Math.round(cw * scale + 12)) }
      }
      title="Source crop"
    >
      <div
        className="h-full w-full"
        style={{
          backgroundImage: `url(${url})`,
          backgroundRepeat: "no-repeat",
          backgroundPosition: `${-x1 * scale}px ${-y1 * scale}px`,
          backgroundSize: `${imageW * scale}px ${imageH * scale}px`,
          imageRendering: "auto",
        }}
      />
    </div>
  );
}

export { Undo2 as UndoIcon, Redo2 as RedoIcon };
