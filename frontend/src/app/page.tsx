"use client";

import Link from "next/link";
import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  CloudUpload,
  FileText,
  FileSpreadsheet,
  Images,
  Layers,
  Merge,
  MousePointerClick,
  PenLine,
  ScanSearch,
  Search,
  ShieldCheck,
  Sparkles,
  Table2,
  Undo2,
  ZoomIn,
  Crop,
  RotateCw,
  Languages,
  Braces,
  Download,
} from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site";
import { Badge, Card, LinkButton } from "@/components/ui";

const fadeUp = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-80px" },
  transition: { duration: 0.55, ease: "easeOut" as const },
};

export default function LandingPage() {
  const reduceMotion = useReducedMotion();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main>
        {/* ------------------------------------------------------------ Hero */}
        <section className="relative overflow-hidden">
          <div className="grid-paper absolute inset-0" aria-hidden />
          <div
            className="absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-brand-400/15 blur-3xl"
            aria-hidden
          />
          <div className="relative mx-auto max-w-6xl px-4 pb-16 pt-14 sm:px-6 sm:pb-24 sm:pt-20">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="mx-auto max-w-3xl text-center"
            >
              <Badge tone="brand" className="mb-5 px-3 py-1 text-[13px] shadow-soft">
                <Sparkles size={13} /> AI spreadsheet reconstruction — not just OCR
              </Badge>
              <h1 className="text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl md:text-[3.4rem]">
                Turn Spreadsheet Photos Into{" "}
                <span className="text-gradient">Excel in Seconds.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-ink-500 sm:text-lg">
                Take a picture of any table — printed, handwritten or on screen. BEY!M rebuilds it
                as a real <strong className="font-semibold text-ink-800">.xlsx</strong> workbook with
                cells, merged headers, colors and number formats intact. Edit the preview, verify
                uncertain cells against the photo, then download.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <LinkButton href="/convert" size="lg" className="w-full sm:w-auto">
                  Convert Your Image <ArrowRight size={17} />
                </LinkButton>
                <LinkButton href="#how" variant="secondary" size="lg" className="w-full sm:w-auto">
                  See How It Works
                </LinkButton>
              </div>
              <p className="mt-4 text-xs text-ink-400">
                JPG · PNG · WEBP · HEIC · PDF · up to 25 MB per file
              </p>
            </motion.div>

            <HeroIllustration reduce={!!reduceMotion} />
          </div>
        </section>

        {/* --------------------------------------------------------- How it works */}
        <section id="how" className="border-y border-ink-100 bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">How it works</h2>
              <p className="mt-3 text-ink-500">
                Four steps from camera roll to a clean workbook — with a real processing pipeline
                behind every stage.
              </p>
            </motion.div>
            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: <Camera size={22} />,
                  step: "01",
                  title: "Snap or upload",
                  text: "Use your phone camera, drag & drop files, paste from clipboard, or upload PDFs and whole folders of images.",
                },
                {
                  icon: <ScanSearch size={22} />,
                  step: "02",
                  title: "AI reconstructs the table",
                  text: "Deskewing, perspective and lighting fixes, grid detection, OCR, merged-cell detection and number-format recognition run automatically.",
                },
                {
                  icon: <MousePointerClick size={22} />,
                  step: "03",
                  title: "Verify & edit",
                  text: "Low-confidence cells are highlighted and shown next to their original photo crop — fix anything in a click, with undo/redo.",
                },
                {
                  icon: <Download size={22} />,
                  step: "04",
                  title: "Download real Excel",
                  text: "A genuine .xlsx workbook (or CSV/PDF) with formatting, widths, merges and formulas — opens perfectly in Excel, Numbers or Sheets.",
                },
              ].map((s, i) => (
                <motion.div
                  key={s.step}
                  {...fadeUp}
                  transition={{ ...fadeUp.transition, delay: i * 0.08 }}
                >
                  <Card hover className="h-full p-6">
                    <div className="flex items-center justify-between">
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                        {s.icon}
                      </span>
                      <span className="text-xs font-bold tracking-widest text-ink-300">{s.step}</span>
                    </div>
                    <h3 className="mt-4 font-semibold text-ink-900">{s.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-500">{s.text}</p>
                  </Card>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------- Features */}
        <section id="features" className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Built for accuracy, not demos
              </h2>
              <p className="mt-3 text-ink-500">
                Every feature below is wired to the real pipeline — no fake progress bars, no
                hardcoded spreadsheets.
              </p>
            </motion.div>
            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  icon: <Layers size={20} />,
                  title: "Merged cells & multi-table pages",
                  text: "Separator maps record which grid lines actually exist, so merged headers are rebuilt as real merges and two tables on one page become two sheets.",
                },
                {
                  icon: <Table2 size={20} />,
                  title: "Typed values, not strings",
                  text: "Numbers, dates, currency, percentages and times are recognized and written with proper Excel number formats — totals can become live =SUM() formulas.",
                },
                {
                  icon: <PenLine size={20} />,
                  title: "Handwritten tables",
                  text: "A dedicated preprocessing mode tuned for wobbly hand-drawn grids and ballpoint handwriting.",
                },
                {
                  icon: <ShieldCheck size={20} />,
                  title: "Honest confidence scoring",
                  text: "Uncertain OCR results are flagged — never silently invented. Every flagged cell links to its source crop for one-tap verification.",
                },
                {
                  icon: <Undo2 size={20} />,
                  title: "A real spreadsheet editor",
                  text: "Edit cells, add/remove rows and columns, merge/unmerge, resize, search, zoom, undo/redo — right in the browser.",
                },
                {
                  icon: <Images size={20} />,
                  title: "Batch & PDF pipelines",
                  text: "Convert multi-page PDFs and image sets into one workbook or separate files, with per-image progress.",
                },
                {
                  icon: <FileText size={20} />,
                  title: "Excel → CSV / PDF too",
                  text: "Round-trip existing workbooks to CSV or print-ready PDF with formatting preserved.",
                },
                {
                  icon: <Languages size={20} />,
                  title: "Translate a sheet",
                  text: "Translate extracted text with DeepL or any OpenAI-compatible API when configured — numbers and formulas stay untouched.",
                },
                {
                  icon: <Search size={20} />,
                  title: "Duplicate & cleaning tools",
                  text: "Detect duplicate rows, strip empty rows/columns, and spot suspicious number formats before export.",
                },
              ].map((f, i) => (
                <motion.div
                  key={f.title}
                  {...fadeUp}
                  transition={{ ...fadeUp.transition, delay: (i % 3) * 0.06 }}
                >
                  <Card hover className="h-full p-6">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-ink-900/95 p-2.5 text-white">
                      {f.icon}
                    </span>
                    <h3 className="mt-4 font-semibold">{f.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-500">{f.text}</p>
                  </Card>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- Formats */}
        <section className="border-y border-ink-100 bg-white py-14">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div {...fadeUp} className="text-center">
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Supported file formats</h2>
            </motion.div>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              {["JPG", "JPEG", "PNG", "WEBP", "HEIC", "PDF", "XLSX", "→ CSV", "→ PDF", "→ TSV"].map(
                (f) => (
                  <span
                    key={f}
                    className="rounded-xl border border-ink-200 bg-ink-50/60 px-4 py-2 text-sm font-semibold text-ink-700"
                  >
                    {f}
                  </span>
                )
              )}
            </div>
            <motion.p {...fadeUp} className="mx-auto mt-6 max-w-xl text-center text-sm text-ink-500">
              Upload one file or many. Multi-page PDFs are rendered page by page; image sets become
              one workbook or separate files — your choice.
            </motion.p>
          </div>
        </section>

        {/* --------------------------------------------------- Before / After */}
        <section id="example" className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Before → After</h2>
              <p className="mt-3 text-ink-500">
                An angled, shadowed photo of a printed report — and the workbook BEY!M rebuilds from
                it, merges and currency formats included.
              </p>
            </motion.div>
            <motion.div {...fadeUp} className="mt-10">
              <BeforeAfter />
            </motion.div>
          </div>
        </section>

        {/* ---------------------------------------------------------- Accuracy */}
        <section className="border-y border-ink-100 bg-white py-16 sm:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
            <motion.div {...fadeUp}>
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Accuracy you can verify
              </h2>
              <p className="mt-4 leading-relaxed text-ink-500">
                OCR is never perfect — so BEY!M never pretends it is. Every cell carries a
                confidence score. Anything below the threshold is highlighted in amber, and tapping
                it shows the exact crop of the photo the value came from.
              </p>
              <ul className="mt-6 space-y-3 text-sm">
                {[
                  "Typed cells: numbers, currency, dates, percentages, times",
                  "Merged-cell reconstruction from separator evidence",
                  "Column widths & row heights measured from the photo",
                  "Colors, bold headers and alignment sampled per cell",
                  "Conservative formula inference — only when the math checks out",
                  "Duplicate-row detection and empty-row cleaning before export",
                ].map((li) => (
                  <li key={li} className="flex items-start gap-2.5 text-ink-700">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-500" />
                    {li}
                  </li>
                ))}
              </ul>
            </motion.div>
            <motion.div {...fadeUp} transition={{ ...fadeUp.transition, delay: 0.1 }}>
              <Card className="overflow-hidden">
                <div className="border-b border-ink-100 bg-ink-50/50 px-4 py-2.5 text-xs font-medium text-ink-500">
                  Editor · flagged cell selected
                </div>
                <div className="p-4">
                  <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <div className="h-14 w-28 shrink-0 overflow-hidden rounded-lg border border-amber-200 bg-white">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/samples/clean-table.png"
                        alt="Source crop"
                        className="h-full w-full object-cover object-left"
                      />
                    </div>
                    <div className="text-sm">
                      <div className="font-medium text-ink-900">B4 · flagged 61% confidence</div>
                      <div className="mt-0.5 text-ink-500">
                        “2024- -02-03” — compare with the photo crop and correct it.
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 overflow-hidden rounded-lg border border-ink-100">
                    <table className="w-full text-sm">
                      <tbody>
                        {[
                          ["", "A", "B", "C"],
                          ["1", "Item", "Order Date", "Units"],
                          ["2", "Widgets", "2024-01-15", "120"],
                          ["3", "Gadgets", "2024-02-03", "85"],
                        ].map((row, ri) => (
                          <tr key={ri} className={ri === 3 ? "bg-amber-50/60" : undefined}>
                            {row.map((v, ci) => (
                              <td
                                key={ci}
                                className={cxCell(v, ri, ci, ri === 3 && ci === 2)}
                              >
                                {v}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex items-center gap-2 text-xs text-ink-400">
                    <ZoomIn size={14} /> Synchronised side-by-side view helps you check every value.
                  </div>
                </div>
              </Card>
            </motion.div>
          </div>
        </section>

        {/* --------------------------------------------------------------- FAQ */}
        <section id="faq" className="py-16 sm:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <motion.h2 {...fadeUp} className="text-center text-3xl font-bold tracking-tight sm:text-4xl">
              Frequently asked questions
            </motion.h2>
            <div className="mt-10 space-y-3">
              {FAQS.map((f, i) => (
                <Faq key={i} q={f.q} a={f.a} defaultOpen={i === 0} />
              ))}
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------------- CTA */}
        <section className="pb-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div
              {...fadeUp}
              className="relative overflow-hidden rounded-3xl bg-ink-900 px-6 py-14 text-center text-white sm:px-12"
            >
              <div
                className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl"
                aria-hidden
              />
              <div
                className="absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-violet2-600/20 blur-3xl"
                aria-hidden
              />
              <h2 className="relative text-3xl font-bold tracking-tight sm:text-4xl">
                Stop retyping tables.
              </h2>
              <p className="relative mx-auto mt-3 max-w-xl text-ink-200">
                Create a free account or try the demo login — your first conversion is one click
                away.
              </p>
              <div className="relative mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <LinkButton href="/convert" size="lg" variant="secondary" className="w-full sm:w-auto">
                  Convert Your Image <ArrowRight size={17} />
                </LinkButton>
                <LinkButton
                  href="/login?demo=1"
                  size="lg"
                  className="w-full border border-white/25 bg-white/10 text-white hover:bg-white/20 sm:w-auto"
                >
                  Try the demo account
                </LinkButton>
              </div>
            </motion.div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function cxCell(v: string, ri: number, ci: number, flagged: boolean) {
  const base = "border-b border-r border-[var(--grid-line)] px-2.5 py-1.5";
  if (ci === 0) return `${base} bg-[var(--grid-header-bg)] text-ink-300 text-xs text-center`;
  if (ri === 1)
    return `${base} bg-[var(--grid-header-bg)] font-semibold text-ink-800 ${flagged ? "" : ""}`;
  if (flagged) return `${base} bg-amber-50 text-amber-900`;
  return `${base} text-ink-700`;
}

/* --------------------------------------------------------- Before / After */

function BeforeAfter() {
  const [split, setSplit] = useState(50);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 bg-ink-50/50 px-4 py-2.5">
        <span className="text-xs font-semibold text-ink-500">
          Drag the divider — photo left, workbook right
        </span>
        <div className="flex items-center gap-3 text-[11px] text-ink-400">
          <span>IMG_2047.jpg · rotated 3° · shadows</span>
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <CheckCircle2 size={12} /> 29 cells · 1 merge · currency & totals intact
          </span>
        </div>
      </div>
      <div className="relative select-none">
        {/* right: workbook */}
        <div className="w-full overflow-x-auto no-scrollbar bg-white">
          <table className="min-w-[640px] border-collapse text-sm">
            <tbody>
              {[
                ["Quarterly Sales Report – 2024", "", "", "", ""],
                ["Item", "Order Date", "Units", "Unit Price", "Revenue"],
                ["Widgets", "2024-01-15", "120", "$4.50", "$540.00"],
                ["Gadgets", "2024-02-03", "85", "$12.00", "$1,020.00"],
                ["Gizmos", "2024-02-18", "210", "$7.25", "$1,522.50"],
                ["Sprockets", "2024-03-07", "64", "$19.99", "$1,279.36"],
                ["Total", "", "479", "", "$4,361.86"],
              ].map((row, ri) => (
                <tr key={ri}>
                  {row.map((v, ci) => (
                    <td
                      key={ci}
                      className={`border-b border-r border-[var(--grid-line)] px-3 py-2 ${
                        ri === 1 ? "bg-[#eef3ff] font-semibold text-ink-800" : "text-ink-700"
                      } ${ri === 0 ? "bg-white text-center text-base font-bold text-ink-900" : ""} ${
                        ci === 0 ? "border-l" : ""
                      } ${ci >= 2 && ri > 1 ? "text-right" : ""} ${ri === 6 ? "font-semibold" : ""}`}
                      colSpan={ri === 0 ? 5 : undefined}
                    >
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* left: photo overlay */}
        <div
          className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-brand-500"
          style={{ width: `${split}%` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/samples/photo-table.jpg"
            alt="Original photo"
            className="absolute inset-y-0 left-0 h-full w-[100vw] max-w-none object-cover"
            style={{ width: `${(100 / Math.max(split, 1)) * 100 * (split / 100)}%` }}
          />
          <span className="absolute left-3 top-3 rounded-lg bg-ink-900/85 px-2.5 py-1 text-[11px] font-semibold text-white">
            Photo
          </span>
        </div>
        <span
          className="absolute right-3 top-3 rounded-lg bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-ink-800 shadow-soft"
          style={{ opacity: split > 82 ? 0 : 1 }}
        >
          Excel workbook
        </span>
        {/* drag handle */}
        <input
          type="range"
          min={5}
          max={95}
          value={split}
          onChange={(e) => setSplit(Number(e.target.value))}
          className="absolute inset-x-0 bottom-3 mx-auto w-[92%] cursor-ew-resize accent-brand-500"
          aria-label="Comparison divider"
        />
      </div>
    </Card>
  );
}

/* ------------------------------------------------------- Hero illustration */

function HeroIllustration({ reduce }: { reduce: boolean }) {
  const rows = [
    ["Item", "Units", "Revenue"],
    ["Widgets", "120", "$540.00"],
    ["Gadgets", "85", "$1,020.00"],
    ["Total", "205", "$1,560.00"],
  ];
  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.25, duration: 0.7, ease: "easeOut" }}
      className="relative mx-auto mt-14 max-w-4xl"
      aria-hidden={reduce}
    >
      <div className="relative rounded-2xl border border-ink-100 bg-white p-4 shadow-lift sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          {/* before: a photo */}
          <motion.div
            animate={reduce ? {} : { rotate: [-0.4, 0.4, -0.4] }}
            transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
            className="relative overflow-hidden rounded-xl border border-ink-200 bg-[#f2f0eb]"
          >
            <div className="flex items-center gap-1.5 border-b border-ink-100 bg-white/80 px-3 py-2">
              <Camera size={13} className="text-ink-400" />
              <span className="text-[11px] font-medium text-ink-400">IMG_2047.jpg · photo</span>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/samples/photo-table.jpg"
              alt="Photographed spreadsheet"
              className="h-44 w-full object-cover sm:h-56"
            />
            {!reduce && (
              <motion.div
                className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-brand-500 to-transparent"
                animate={{ top: ["8%", "88%", "8%"] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
              />
            )}
          </motion.div>

          {/* arrow */}
          <div className="absolute left-1/2 top-1/2 z-10 hidden -translate-x-1/2 -translate-y-1/2 sm:block">
            <motion.div
              animate={reduce ? {} : { x: [0, 6, 0] }}
              transition={{ duration: 1.8, repeat: Infinity }}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-900 text-white shadow-lift ring-4 ring-white"
            >
              <ArrowRight size={18} />
            </motion.div>
          </div>

          {/* after: the workbook */}
          <motion.div
            animate={reduce ? {} : { rotate: [0.3, -0.3, 0.3] }}
            transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
            className="overflow-hidden rounded-xl border border-ink-200 bg-white"
          >
            <div className="flex items-center gap-1.5 border-b border-ink-100 bg-ink-50/70 px-3 py-2">
              <FileSpreadsheet size={13} className="text-emerald-600" />
              <span className="text-[11px] font-medium text-ink-500">quarterly-report.xlsx</span>
              <CheckCircle2 size={13} className="ml-auto text-emerald-500" />
            </div>
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full min-w-[280px] border-collapse text-sm">
                <tbody>
                  {rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((v, ci) => (
                        <td
                          key={ci}
                          className={`border-b border-r border-[var(--grid-line)] px-2.5 py-1.5 ${
                            ri === 0 ? "bg-[#eef3ff] font-semibold text-ink-800" : "text-ink-700"
                          } ${ci === 0 ? "border-l" : ""} ${ci === 2 && ri > 0 ? "text-right" : ""} ${
                            ri === 3 ? "font-semibold" : ""
                          }`}
                        >
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <td className="border-r border-[var(--grid-line)] px-2.5 py-1.5 text-[11px] text-ink-300">
                      5
                    </td>
                    <td colSpan={3} className="px-2.5 py-1.5 text-[11px] italic text-emerald-600">
                      =SUM(C2:C3) → 1,560.00
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </motion.div>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-ink-400">
        <span className="inline-flex items-center gap-1.5">
          <Crop size={13} /> Perspective correction
        </span>
        <span className="inline-flex items-center gap-1.5">
          <RotateCw size={13} /> Auto deskew
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Merge size={13} /> Merged cells
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Braces size={13} /> Live formulas
        </span>
        <span className="inline-flex items-center gap-1.5">
          <CloudUpload size={13} /> Batch & PDF
        </span>
      </div>
    </motion.div>
  );
}

/* ----------------------------------------------------------------- FAQ item */

function Faq({ q, a, defaultOpen }: { q: string; a: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <Card className="overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
        aria-expanded={open}
      >
        <span className="font-medium text-ink-900">{q}</span>
        <motion.span animate={{ rotate: open ? 45 : 0 }} className="text-xl leading-none text-ink-400">
          +
        </motion.span>
      </button>
      <motion.div
        initial={false}
        animate={{ height: open ? "auto" : 0, opacity: open ? 1 : 0 }}
        transition={{ duration: 0.22 }}
        className="overflow-hidden"
      >
        <p className="px-5 pb-5 text-sm leading-relaxed text-ink-500">{a}</p>
      </motion.div>
    </Card>
  );
}

const FAQS = [
  {
    q: "Is it really an Excel file I can edit?",
    a: "Yes. BEY!M generates a genuine .xlsx workbook (via Openpyxl) with typed values, number formats, merged cells, column widths, colors and borders. It opens in Microsoft Excel, Numbers, Google Sheets and LibreOffice exactly like any other spreadsheet.",
  },
  {
    q: "How accurate is it?",
    a: "Clean printed tables and screenshots usually convert almost perfectly. Angled photos, shadows and handwriting reduce accuracy — that's why uncertain cells are flagged for review instead of silently written wrong, and why the side-by-side view lets you check every value against the photo.",
  },
  {
    q: "What about handwritten tables?",
    a: "There's a dedicated processing mode for handwriting with preprocessing tuned for wobbly pen lines. Expect good results on neat handwriting; messy notes may need a few corrections in the editor.",
  },
  {
    q: "Can it handle two tables in one photo?",
    a: "Yes. BEY!M detects separate table regions and can split them into individual worksheets, or merge them into one sheet — you choose before converting.",
  },
  {
    q: "Which devices are supported?",
    a: "Anything with a modern browser: Windows, Mac, Linux, iPads, Android and iPhone. On mobile the camera button opens your phone camera directly, and the whole interface adapts to small screens.",
  },
  {
    q: "What happens to my files?",
    a: "Uploads and results are stored under your account only, downloads use short-lived signed URLs, and you can delete any conversion permanently. Files are automatically purged after the retention window.",
  },
  {
    q: "Does it invent missing values?",
    a: "Never. Cells the OCR couldn't read confidently are left flagged for your review. Totals are turned into =SUM() formulas only when the math exactly matches the photographed value.",
  },
];
