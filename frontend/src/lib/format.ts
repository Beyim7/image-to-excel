"use client";

import type { Cell } from "./api";

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/** 0 -> A, 25 -> Z, 26 -> AA */
export function colLetter(idx: number): string {
  let s = "";
  let i = idx + 1;
  while (i > 0) {
    const rem = (i - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

export function formatBytes(n: number): string {
  if (!n && n !== 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Display value for a cell (matches Excel rendering of typed values). */
export function displayValue(cell: Cell): string {
  if (!cell || cell.v === null || cell.v === undefined) return "";
  if (cell.t === "percent") {
    const num = parseFloat(cell.v);
    if (!isNaN(num)) {
      const pct = num * 100;
      const decimals = decimalsFromFormat(cell.nf);
      return `${pct.toFixed(decimals)}%`;
    }
    return cell.v;
  }
  if (cell.t === "currency") {
    const num = parseFloat(cell.v);
    if (!isNaN(num)) {
      const sym = currencySymbol(cell.nf);
      const decimals = cell.nf?.endsWith("0.00") ? 2 : 0;
      const abs = Math.abs(num);
      const body = abs.toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      return `${num < 0 ? "-" : ""}${sym}${body}`;
    }
    return cell.v;
  }
  if (cell.t === "number") {
    const num = parseFloat(cell.v);
    if (!isNaN(num) && cell.v !== null && !cell.v.includes(".")) {
      return num.toLocaleString("en-US");
    }
    return cell.v;
  }
  if (cell.t === "formula") return cell.v; // shown as-is; Excel will evaluate
  return cell.v;
}

function currencySymbol(nf?: string | null): string {
  if (!nf) return "$";
  const m = /"([^"]+)"/.exec(nf);
  return m ? m[1] : "$";
}

function decimalsFromFormat(nf?: string | null): number {
  if (!nf) return 0;
  const dot = nf.indexOf(".");
  if (dot === -1) return 0;
  let n = 0;
  for (let i = dot + 1; i < nf.length && nf[i] === "0"; i++) n++;
  return n;
}

/** Excel-ish semantic comparison used by the merge/sort utilities. */
export function isEmptyCell(cell?: Cell): boolean {
  return !cell || cell.v === null || cell.v === undefined || cell.v === "";
}

export function confidenceTone(cell: Cell): "bad" | "warn" | "ok" | null {
  if (cell.needs_review) return "bad";
  if (typeof cell.conf === "number" && cell.conf < 0.75) return "warn";
  return null;
}

export const STAGE_LABELS: Record<string, string> = {
  upload: "Uploading",
  preprocess: "Enhancing image",
  detect: "Detecting tables",
  ocr: "Recognizing text",
  reconstruct: "Reconstructing cells",
  generate: "Generating Excel",
  complete: "Done",
};

export const STAGE_ORDER = [
  "upload",
  "preprocess",
  "detect",
  "ocr",
  "reconstruct",
  "generate",
  "complete",
];
