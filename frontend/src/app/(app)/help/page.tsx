"use client";

import { Card, LinkButton } from "@/components/ui";
import { Camera, FileQuestion, ShieldCheck, Table2 } from "lucide-react";

export default function HelpPage() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Help &amp; support</h1>
        <p className="mt-1 text-sm text-ink-500">Get the best results out of BEY!M.</p>
      </div>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-semibold text-ink-900">
          <Camera size={18} className="text-brand-600" /> Photographing tables
        </h2>
        <ul className="mt-3 list-inside list-disc space-y-1.5 text-sm leading-relaxed text-ink-600">
          <li>Fill the frame with the table — crop empty desk space.</li>
          <li>Hold the phone parallel to the page; small tilts are auto-corrected.</li>
          <li>Avoid shadows and glare; diffused indoor light works best.</li>
          <li>For handwritten tables, pick the “Handwritten” table type before converting.</li>
          <li>Use “Adjust” on an uploaded photo to rotate, fix perspective or boost contrast.</li>
        </ul>
      </Card>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-semibold text-ink-900">
          <Table2 size={18} className="text-brand-600" /> Editing the result
        </h2>
        <ul className="mt-3 list-inside list-disc space-y-1.5 text-sm leading-relaxed text-ink-600">
          <li>Click a cell to select it; type to replace its content; F2 edits; arrows navigate.</li>
          <li>Amber cells were OCR-uncertain — select one to see the exact photo crop.</li>
          <li>Toolbar supports bold/italic, colors, alignment, merges, row/column ops, undo/redo.</li>
          <li>Drag the small handle on a column header to resize it.</li>
          <li>Use “Show compare” to check the reconstruction against the photo side by side.</li>
          <li>Save before downloading so your edits are included in the workbook.</li>
        </ul>
      </Card>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-semibold text-ink-900">
          <ShieldCheck size={18} className="text-brand-600" /> Privacy &amp; limits
        </h2>
        <ul className="mt-3 list-inside list-disc space-y-1.5 text-sm leading-relaxed text-ink-600">
          <li>Files are visible only to your account; download links are short-lived and signed.</li>
          <li>Upload limit: 25 MB per file, up to 20 files per conversion, 30 PDF pages.</li>
          <li>Conversions and their files are deleted permanently from the history page.</li>
          <li>Automatic cleanup purges old files after the retention window.</li>
        </ul>
      </Card>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-semibold text-ink-900">
          <FileQuestion size={18} className="text-brand-600" /> Still stuck?
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-600">
          If a conversion fails, the error message explains what went wrong — usually the photo is
          too dark, blurry, or the table is cut off. Retake the photo with the whole table visible
          and try again. For anything else, write to{" "}
          <a className="font-semibold text-brand-600 hover:text-brand-700" href="mailto:support@beyim.app">
            support@beyim.app
          </a>
          .
        </p>
        <div className="mt-4">
          <LinkButton href="/convert">Start a conversion</LinkButton>
        </div>
      </Card>
    </div>
  );
}
