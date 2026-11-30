"use client";

import { ConversionFlow } from "@/components/ConversionFlow";

export default function BatchPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Batch conversion</h1>
        <p className="mt-1 text-sm text-ink-500">
          Upload many images or PDFs at once. Choose whether everything lands in one workbook
          (tables stacked into a single sheet) or a separate workbook per file.
        </p>
      </div>
      <ConversionFlow mode="multi_one" />
    </div>
  );
}
