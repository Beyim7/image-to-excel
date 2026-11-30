import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";

export const metadata: Metadata = {
  title: {
    default: "BEY!M — Turn Spreadsheet Photos Into Excel",
    template: "%s · BEY!M",
  },
  description:
    "BEY!M converts photos of spreadsheets, printed tables, handwritten tables and screenshots into real, editable Excel files — with cells, merges, colors and number formats reconstructed automatically.",
  keywords: ["image to excel", "photo to spreadsheet", "OCR", "xlsx", "table recognition"],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7f9fc",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
