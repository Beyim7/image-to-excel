"use client";

/**
 * Image adjustment modal: rotate, brightness/contrast, and perspective
 * correction (auto-detected quad + draggable corners). Produces a corrected
 * File that replaces the original before conversion.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, RotateCw, Sparkles } from "lucide-react";
import { Button, Modal } from "@/components/ui";
import { cx } from "@/lib/format";

interface Props {
  open: boolean;
  onClose: () => void;
  file: File | null;
  onApply: (corrected: File) => void;
}

interface Quad {
  // normalized 0..1
  tl: [number, number];
  tr: [number, number];
  br: [number, number];
  bl: [number, number];
}

export function ImageAdjustModal({ open, onClose, file, onApply }: Props) {
  const [rotation, setRotation] = useState(0); // degrees, 90-step + fine
  const [fine, setFine] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [usePerspective, setUsePerspective] = useState(false);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragCorner = useRef<string | null>(null);

  useEffect(() => {
    if (!file || !open) return;
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    setRotation(0);
    setFine(0);
    setBrightness(100);
    setContrast(100);
    setQuad(null);
    setUsePerspective(false);
    setError(null);
    return () => URL.revokeObjectURL(url);
  }, [file, open]);

  const detectCorners = useCallback(async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/tools/image/auto-corners", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail || "Detection failed");
      const q = body.quad as [number, number][] | null;
      if (!q || !body.width) {
        setError("No document edges detected — drag the corners manually instead.");
        const w = imgSize?.w ?? 1;
        const h = imgSize?.h ?? 1;
        setQuad({
          tl: [0.06, 0.06],
          tr: [(w - 8) / w, 0.06],
          br: [(w - 8) / w, (h - 8) / h],
          bl: [0.06, (h - 8) / h],
        });
        setUsePerspective(true);
        return;
      }
      setQuad({
        tl: [q[0][0] / body.width, q[0][1] / body.height],
        tr: [q[1][0] / body.width, q[1][1] / body.height],
        br: [q[2][0] / body.width, q[2][1] / body.height],
        bl: [q[3][0] / body.width, q[3][1] / body.height],
      });
      setUsePerspective(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Detection failed");
    } finally {
      setBusy(false);
    }
  }, [file, imgSize]);

  function apply(): void {
    if (!file || !imgRef.current) return;
    setBusy(true);
    try {
      const img = imgRef.current;
      // rotation total
      const total = ((rotation + fine) % 360 + 360) % 360;
      const rad = (total * Math.PI) / 180;
      const swapped = Math.abs(total % 180) === 90;
      const outW = swapped ? img.naturalHeight : img.naturalWidth;
      const outH = swapped ? img.naturalWidth : img.naturalHeight;
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate(rad);
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();

      const srcPoints = quad && usePerspective ? quad : null;

      const finish = (dataUrl: string) => {
        void fetch(dataUrl)
          .then((r) => r.blob())
          .then((blob) => {
            const corrected = new File([blob], file.name.replace(/\.[^.]+$/, "") + "-adjusted.png", {
              type: "image/png",
            });
            onApply(corrected);
          })
          .finally(() => setBusy(false));
      };

      if (srcPoints) {
        // Server-side warp for quality (OpenCV perspective transform).
        const form = new FormData();
        form.append("file", file);
        const q = srcPoints;
        const payload = {
          data: null,
          quad: [
            [q.tl[0] * img.naturalWidth, q.tl[1] * img.naturalHeight],
            [q.tr[0] * img.naturalWidth, q.tr[1] * img.naturalHeight],
            [q.br[0] * img.naturalWidth, q.br[1] * img.naturalHeight],
            [q.bl[0] * img.naturalWidth, q.bl[1] * img.naturalHeight],
          ],
        };
        // Send rotation-adjusted quad: rotating the image rotates the quad the same way.
        const rotatedQuad = rotateQuad(payload.quad, total, img.naturalWidth, img.naturalHeight);
        void fetch("/api/tools/image/warp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: null, quad: rotatedQuad, image_id: null }),
        })
          .then(async (res) => {
            if (!res.ok) {
              const body = await res.json().catch(() => ({}));
              throw new Error(body.detail || "Perspective correction failed");
            }
            return res.blob();
          })
          .then(async (blob) => {
            // apply brightness/contrast on the warped result client-side
            const bmp = await createImageBitmap(blob);
            const c2 = document.createElement("canvas");
            c2.width = bmp.width;
            c2.height = bmp.height;
            const c2ctx = c2.getContext("2d")!;
            c2ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
            c2ctx.drawImage(bmp, 0, 0);
            finish(c2.toDataURL("image/png"));
          })
          .catch((e) => {
            setError(e instanceof Error ? e.message : "Correction failed");
            setBusy(false);
          });
      } else {
        finish(canvas.toDataURL("image/png"));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Adjustment failed");
      setBusy(false);
    }
  }

  const cornerHandlers = (name: keyof Quad) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragCorner.current = name;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (dragCorner.current !== name || !boxRef.current) return;
      const rect = boxRef.current.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      setQuad((q) => (q ? { ...q, [name]: [x, y] } : q));
    },
    onPointerUp: () => {
      dragCorner.current = null;
    },
  });

  return (
    <Modal open={open} onClose={onClose} wide label="Adjust image">
      <div className="p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-ink-900">Adjust image</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-50" aria-label="Close">
            ✕
          </button>
        </div>
        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_240px]">
          {/* preview */}
          <div
            ref={boxRef}
            className="relative min-h-[240px] overflow-hidden rounded-xl border border-ink-200 bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:16px_16px]"
          >
            {objectUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                ref={imgRef}
                src={objectUrl}
                alt="Preview"
                className="mx-auto max-h-[46vh] w-full select-none object-contain"
                style={{
                  transform: `rotate(${rotation + fine}deg)`,
                  filter: `brightness(${brightness}%) contrast(${contrast}%)`,
                }}
                onLoad={(e) => {
                  const el = e.currentTarget;
                  setImgSize({ w: el.naturalWidth, h: el.naturalHeight });
                }}
                draggable={false}
              />
            )}
            {/* perspective quad overlay */}
            {quad && usePerspective && (
              <svg className="pointer-events-none absolute inset-0 h-full w-full">
                <polygon
                  points={`${quad.tl[0] * 100}%,${quad.tl[1] * 100} ${quad.tr[0] * 100}%,${quad.tr[1] * 100} ${quad.br[0] * 100}%,${quad.br[1] * 100} ${quad.bl[0] * 100}%,${quad.bl[1] * 100}`}
                  fill="rgba(94,108,242,0.12)"
                  stroke="#5e6cf2"
                  strokeWidth="2"
                />
              </svg>
            )}
            {quad && usePerspective &&
              (Object.keys(quad) as (keyof Quad)[]).map((k) => (
                <button
                  key={k}
                  {...cornerHandlers(k)}
                  aria-label={`Drag ${k} corner`}
                  className={cx(
                    "absolute z-10 h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-white bg-brand-500 shadow-lift active:cursor-grabbing",
                    ""
                  )}
                  style={{ left: `${quad[k][0] * 100}%`, top: `${quad[k][1] * 100}%` }}
                />
              ))}
          </div>

          {/* controls */}
          <div className="space-y-4">
            <div>
              <label className="flex items-center justify-between text-sm font-medium text-ink-700">
                Rotate <span className="text-xs text-ink-400">{rotation + fine}°</span>
              </label>
              <div className="mt-1.5 flex gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => setRotation((r) => (r + 270) % 360)}>
                  <RotateCw size={14} className="rotate-180" /> 90°⟲
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setRotation((r) => (r + 90) % 360)}>
                  <RotateCw size={14} /> 90°⟳
                </Button>
              </div>
              <input
                type="range"
                min={-15}
                max={15}
                step={0.5}
                value={fine}
                onChange={(e) => setFine(Number(e.target.value))}
                className="mt-2 w-full accent-brand-600"
                aria-label="Fine rotation"
              />
            </div>
            <div>
              <label className="flex items-center justify-between text-sm font-medium text-ink-700">
                Brightness <span className="text-xs text-ink-400">{brightness}%</span>
              </label>
              <input
                type="range"
                min={40}
                max={180}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="mt-1.5 w-full accent-brand-600"
              />
            </div>
            <div>
              <label className="flex items-center justify-between text-sm font-medium text-ink-700">
                Contrast <span className="text-xs text-ink-400">{contrast}%</span>
              </label>
              <input
                type="range"
                min={40}
                max={200}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="mt-1.5 w-full accent-brand-600"
              />
            </div>
            <div className="rounded-xl border border-ink-100 bg-ink-50/60 p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
                <input
                  type="checkbox"
                  checked={usePerspective}
                  disabled={!quad}
                  onChange={(e) => setUsePerspective(e.target.checked)}
                  className="h-4 w-4 accent-brand-600"
                />
                <Maximize2 size={14} /> Perspective correction
              </label>
              <Button variant="subtle" size="sm" className="mt-2 w-full" loading={busy} onClick={() => void detectCorners()}>
                <Sparkles size={14} /> Auto-detect corners
              </Button>
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-400">
                {quad
                  ? "Drag the four dots onto the table corners, then apply."
                  : "Detects the paper edges — or enable after manual drag."}
              </p>
            </div>
            <Button className="w-full" onClick={apply} loading={busy}>
              Apply adjustments
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function rotateQuad(
  quad: number[][],
  deg: number,
  w: number,
  h: number
): number[][] {
  const rad = (deg * Math.PI) / 180;
  const swapped = Math.abs(deg % 180) === 90;
  const ow = swapped ? h : w;
  const oh = swapped ? w : h;
  return quad.map(([x, y]) => {
    const dx = x - w / 2;
    const dy = y - h / 2;
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    return [rx + ow / 2, ry + oh / 2];
  });
}
