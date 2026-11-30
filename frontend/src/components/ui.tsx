"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useEffect } from "react";
import { cx } from "@/lib/format";

/* ------------------------------------------------------------------ Button */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle";

export function Button({
  children,
  variant = "primary",
  className,
  size = "md",
  loading,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}) {
  const base =
    "relative inline-flex items-center justify-center gap-2 font-semibold rounded-xl transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 disabled:opacity-55 disabled:pointer-events-none select-none";
  const sizes = {
    sm: "text-sm px-3 py-1.5",
    md: "text-sm px-4 py-2.5",
    lg: "text-base px-6 py-3.5",
  } as const;
  const variants = {
    primary:
      "bg-ink-900 text-white hover:bg-ink-800 shadow-soft hover:shadow-lift active:scale-[.98]",
    secondary:
      "bg-white text-ink-800 border border-ink-200 hover:border-ink-300 hover:bg-ink-50 shadow-soft active:scale-[.98]",
    ghost: "text-ink-600 hover:bg-ink-100/70 hover:text-ink-900",
    danger: "bg-red-600 text-white hover:bg-red-700 shadow-soft active:scale-[.98]",
    subtle: "bg-brand-50 text-brand-700 hover:bg-brand-100 active:scale-[.98]",
  } as const;
  return (
    <button className={cx(base, sizes[size], variants[variant], className)} {...props}>
      {loading && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  children,
  variant = "primary",
  size = "md",
  className,
}: {
  href: string;
  children: React.ReactNode;
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const cls = {
    primary:
      "bg-ink-900 text-white hover:bg-ink-800 shadow-soft hover:shadow-lift",
    secondary:
      "bg-white text-ink-800 border border-ink-200 hover:border-ink-300 hover:bg-ink-50 shadow-soft",
    ghost: "text-ink-600 hover:bg-ink-100/70 hover:text-ink-900",
    danger: "bg-red-600 text-white hover:bg-red-700",
    subtle: "bg-brand-50 text-brand-700 hover:bg-brand-100",
  }[variant];
  const sizes = {
    sm: "text-sm px-3 py-1.5",
    md: "text-sm px-4 py-2.5",
    lg: "text-base px-6 py-3.5",
  };
  return (
    <Link
      href={href}
      className={cx(
        "inline-flex items-center justify-center gap-2 font-semibold rounded-xl transition-all duration-150 active:scale-[.98]",
        cls,
        sizes[size],
        className
      )}
    >
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------------ Card */

export function Card({
  children,
  className,
  hover,
}: {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return (
    <div
      className={cx(
        "rounded-2xl bg-white border border-ink-100 shadow-soft",
        hover && "transition-shadow hover:shadow-lift",
        className
      )}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ Modal */

export function Modal({
  open,
  onClose,
  children,
  wide,
  label,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  label?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div
            className="absolute inset-0 bg-ink-950/45 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            className={cx(
              "relative bg-white w-full rounded-t-2xl sm:rounded-2xl shadow-lift max-h-[92vh] sm:max-h-[85vh] overflow-y-auto thin-scroll",
              wide ? "sm:max-w-3xl" : "sm:max-w-lg"
            )}
            initial={{ y: 28, scale: 0.98, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 20, scale: 0.98, opacity: 0 }}
            transition={{ type: "spring", damping: 26, stiffness: 300 }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ Notice */

export type Notice = { kind: "error" | "success" | "info"; text: string } | null;

export function NoticeBar({ notice, onDismiss }: { notice: Notice; onDismiss?: () => void }) {
  return (
    <AnimatePresence>
      {notice && (
        <motion.div
          initial={{ opacity: 0, y: -8, height: 0 }}
          animate={{ opacity: 1, y: 0, height: "auto" }}
          exit={{ opacity: 0, y: -8, height: 0 }}
          className={cx(
            "rounded-xl border px-4 py-3 text-sm flex items-start gap-2 overflow-hidden",
            notice.kind === "error" && "bg-red-50 border-red-200 text-red-800",
            notice.kind === "success" && "bg-emerald-50 border-emerald-200 text-emerald-800",
            notice.kind === "info" && "bg-brand-50 border-brand-200 text-brand-800"
          )}
        >
          <span className="flex-1 break-words">{notice.text}</span>
          {onDismiss && (
            <button onClick={onDismiss} className="opacity-60 hover:opacity-100 shrink-0" aria-label="Dismiss">
              ✕
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ Skeleton */

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cx(
        "animate-pulse rounded-lg bg-gradient-to-r from-ink-100 via-ink-50 to-ink-100 bg-[length:200%_100%] animate-shimmer",
        className
      )}
    />
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cx(
        "inline-block h-4 w-4 animate-spin rounded-full border-2 border-ink-300 border-t-brand-600",
        className
      )}
    />
  );
}

/* ------------------------------------------------------------------ Badge */

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: "neutral" | "brand" | "success" | "warn" | "danger";
  className?: string;
}) {
  const tones = {
    neutral: "bg-ink-100 text-ink-700",
    brand: "bg-brand-50 text-brand-700",
    success: "bg-emerald-50 text-emerald-700",
    warn: "bg-amber-50 text-amber-700",
    danger: "bg-red-50 text-red-700",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ Empty */

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center text-center py-14 px-6">
      {icon && <div className="mb-4 text-ink-300">{icon}</div>}
      <h3 className="font-semibold text-ink-900">{title}</h3>
      {description && <p className="mt-1.5 text-sm text-ink-500 max-w-sm">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
