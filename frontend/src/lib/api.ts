"use client";

/** Typed API client. All calls go through Next.js rewrites to the FastAPI backend. */

export interface User {
  id: string;
  email: string;
  name: string;
  created_at: string;
  settings: Record<string, unknown>;
}

export interface UploadedFile {
  id: string;
  filename: string;
  size: number;
  mime: string;
  kind: string;
  extra: Record<string, unknown>;
}

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  size?: number;
  color?: string;
  bg?: string;
  halign?: "left" | "center" | "right";
  valign?: "top" | "center" | "bottom";
  border?: Record<string, string | undefined>;
}

export interface Cell {
  v: string | null;
  t: string;
  nf?: string | null;
  conf?: number | null;
  needs_review?: boolean | null;
  bbox?: number[] | null;
  style?: CellStyle;
  note?: string | null;
}

export interface Sheet {
  name: string;
  nrows: number;
  ncols: number;
  cells: Record<string, Cell>;
  merges: { r1: number; c1: number; r2: number; c2: number }[];
  rows: { height: number }[];
  cols: { width: number }[];
  source?: { imageIndex: number; bbox: number[] } | null;
  stats?: Record<string, number>;
}

export interface ImageMeta {
  index: number;
  source_file: string;
  width: number;
  height: number;
  processed_key?: string;
  processed_width?: number;
  processed_height?: number;
  deskew_angle?: number;
}

export interface Conversion {
  id: string;
  status: "queued" | "processing" | "done" | "failed";
  stage: string;
  stage_detail: string;
  progress: number;
  params: Record<string, unknown>;
  error: string | null;
  warnings: string[];
  source_count: number;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface HistoryItem extends Conversion {
  files: UploadedFile[];
  stats: { tables: number; cells: number; flagged: number; avg_conf: number } | null;
}

export interface PreviewData {
  conversion_id: string;
  sheets: Sheet[];
  images: ImageMeta[];
  stats: Record<string, number>;
  warnings: string[];
  saved: boolean;
}

export interface PublicConfig {
  max_upload_mb: number;
  max_files_per_conversion: number;
  max_pdf_pages: number;
  google_login_enabled: boolean;
  translation_enabled: boolean;
  demo_login_enabled: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...init?.headers,
    },
    credentials: "same-origin",
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
      else if (Array.isArray(body.detail) && body.detail[0]?.msg) detail = body.detail[0].msg;
    } catch {
      /* keep default */
    }
    throw new ApiError(res.status, detail);
  }
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

function qs(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") search.set(k, String(v));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}

export const api = {
  // ---- config ----
  publicConfig: () => request<PublicConfig>("/api/config"),

  // ---- auth ----
  register: (email: string, password: string, name: string) =>
    request<User>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, name }),
    }),
  login: (email: string, password: string) =>
    request<User>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  me: () => request<User>("/api/auth/me"),
  updateMe: (patch: Record<string, unknown>) =>
    request<User>("/api/auth/me", { method: "PUT", body: JSON.stringify(patch) }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ ok: boolean }>("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),

  // ---- uploads ----
  upload: async (files: File[]): Promise<UploadedFile[]> => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    return request<UploadedFile[]>("/api/upload", { method: "POST", body: form });
  },
  deleteUpload: (id: string) => request<{ ok: boolean }>(`/api/upload/${id}`, { method: "DELETE" }),
  uploadUrl: (id: string) => `/api/upload/${id}/file`,

  // ---- conversions ----
  convert: (body: {
    file_ids: string[];
    table_type?: string;
    output?: string;
    multi_table?: boolean;
    merge_images?: boolean;
    remove_empty_rows?: boolean;
    remove_empty_cols?: boolean;
    detect_duplicates?: boolean;
    infer_formulas?: boolean;
  }) => request<Conversion>("/api/convert", { method: "POST", body: JSON.stringify(body) }),
  conversion: (id: string) => request<Conversion>(`/api/conversion/${id}`),
  preview: (id: string) => request<PreviewData>(`/api/conversion/${id}/preview`),
  saveSpreadsheet: (id: string, sheets: Sheet[], warnings?: string[]) =>
    request<PreviewData>(`/api/conversion/${id}/spreadsheet`, {
      method: "PUT",
      body: JSON.stringify({ sheets, warnings }),
    }),
  history: (limit = 50) => request<HistoryItem[]>(`/api/history${qs({ limit })}`),
  myFiles: () =>
    request<
      {
        id: string;
        filename: string;
        size: number;
        mime: string;
        kind: string;
        conversion_id: string | null;
        created_at: string;
        extra: Record<string, unknown>;
      }[]
    >("/api/files"),
  deleteConversion: (id: string) =>
    request<{ ok: boolean }>(`/api/conversion/${id}`, { method: "DELETE" }),
  downloadLink: (id: string) =>
    request<{ url: string; expires_in: number }>(`/api/conversion/${id}/download-link`, {
      method: "POST",
    }),
  translate: (id: string, target_lang: string, sheet_index: number) =>
    request<{ ok: boolean; translated: number }>(`/api/conversion/${id}/translate`, {
      method: "POST",
      body: JSON.stringify({ target_lang, sheet_index }),
    }),
  sourceImageUrl: (conversionId: string, index: number, processed = false) =>
    `/api/conversion/${conversionId}/image/${index}${processed ? "?processed=1" : ""}`,
  spreadsheetConvertUrl: "/api/tools/spreadsheet-convert",
};
