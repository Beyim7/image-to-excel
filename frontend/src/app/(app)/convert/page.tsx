"use client";

import { ConversionFlow } from "@/components/ConversionFlow";

export default function ConvertPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">New conversion</h1>
        <p className="mt-1 text-sm text-ink-500">
          Upload a photo, screenshot or PDF — BEY!M rebuilds it as an editable Excel workbook.
        </p>
      </div>
      <ConversionFlow mode="single" />
    </div>
  );
}
