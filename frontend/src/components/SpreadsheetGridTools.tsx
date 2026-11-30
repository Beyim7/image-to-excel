"use client";

/** Shared tiny toolbar button used by the grid and the compare view. */
import { cx } from "@/lib/format";

export function ToolButton({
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
