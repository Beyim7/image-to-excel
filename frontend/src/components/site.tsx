"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cx } from "@/lib/format";
import { LinkButton } from "./ui";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 group" aria-label="BEY!M home">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-ink-900 text-white shadow-soft transition-transform group-hover:scale-105">
        <FileSpreadsheet className="h-4.5 w-4.5" size={18} />
        <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-brand-500 ring-2 ring-white" />
      </span>
      {!compact && (
        <span className="text-lg font-extrabold tracking-tight text-ink-900">
          BEY<span className="text-brand-600">!</span>M
        </span>
      )}
    </Link>
  );
}

export function SiteHeader() {
  const { user, logout, loading } = useAuth();
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  const links = [
    { href: "/convert", label: "Convert" },
    { href: "/#how", label: "How it works" },
    { href: "/#features", label: "Features" },
    { href: "/#faq", label: "FAQ" },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-ink-100/80 bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="rounded-lg px-3 py-2 text-sm font-medium text-ink-600 transition-colors hover:bg-ink-50 hover:text-ink-900"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          {!loading && user ? (
            <div className="relative">
              <button
                onClick={() => setMenuOpen((v) => !v)}
                className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-ink-50 transition-colors"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-sm font-bold uppercase">
                  {(user.name || user.email).slice(0, 1)}
                </span>
                <span className="max-w-[120px] truncate text-sm font-medium text-ink-800">
                  {user.name || user.email}
                </span>
                <ChevronDown size={14} className="text-ink-400" />
              </button>
              <AnimatePresence>
                {menuOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      className="absolute right-0 z-20 mt-2 w-52 overflow-hidden rounded-xl border border-ink-100 bg-white shadow-lift"
                      role="menu"
                    >
                      <MenuLink href="/dashboard" icon={<LayoutDashboard size={15} />} label="Dashboard" />
                      <MenuLink href="/settings" icon={<Settings size={15} />} label="Settings" />
                      <button
                        onClick={() => void logout()}
                        className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-ink-700 hover:bg-ink-50"
                        role="menuitem"
                      >
                        <LogOut size={15} className="text-ink-400" /> Sign out
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <>
              <Link href="/login" className="px-3 py-2 text-sm font-medium text-ink-700 hover:text-ink-900">
                Sign in
              </Link>
              <LinkButton href="/signup" size="sm">
                Get started
              </LinkButton>
            </>
          )}
        </div>
        <button
          className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-ink-50 md:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.nav
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden border-t border-ink-100 bg-white md:hidden"
            aria-label="Mobile"
          >
            <div className="space-y-1 px-4 py-3">
              {links.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className="block rounded-lg px-3 py-2.5 text-[15px] font-medium text-ink-700 hover:bg-ink-50"
                >
                  {l.label}
                </Link>
              ))}
              <div className="border-t border-ink-100 pt-2 mt-2">
                {user ? (
                  <>
                    <Link href="/dashboard" className="block rounded-lg px-3 py-2.5 text-[15px] font-medium text-ink-700 hover:bg-ink-50">
                      Dashboard
                    </Link>
                    <button
                      onClick={() => void logout()}
                      className="block w-full text-left rounded-lg px-3 py-2.5 text-[15px] font-medium text-ink-700 hover:bg-ink-50"
                    >
                      Sign out
                    </button>
                  </>
                ) : (
                  <div className="flex gap-2 px-1 pt-1">
                    <LinkButton href="/login" variant="secondary" className="flex-1">
                      Sign in
                    </LinkButton>
                    <LinkButton href="/signup" className="flex-1">
                      Get started
                    </LinkButton>
                  </div>
                )}
              </div>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}

function MenuLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-ink-700 hover:bg-ink-50"
      role="menuitem"
    >
      <span className="text-ink-400">{icon}</span> {label}
    </Link>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-ink-100 bg-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4">
        <div className="md:col-span-2">
          <Logo />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-500">
            BEY!M turns photographs of spreadsheets, printed tables and screenshots into real,
            editable Excel workbooks — preserving cells, merges, colors and number formats.
          </p>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-ink-900">Product</h4>
          <ul className="mt-3 space-y-2 text-sm text-ink-500">
            <li><Link className="hover:text-ink-900" href="/convert">Convert a file</Link></li>
            <li><Link className="hover:text-ink-900" href="/dashboard">Dashboard</Link></li>
            <li><Link className="hover:text-ink-900" href="/history">Conversion history</Link></li>
            <li><Link className="hover:text-ink-900" href="/batch">Batch conversion</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-ink-900">Support</h4>
          <ul className="mt-3 space-y-2 text-sm text-ink-500">
            <li><Link className="hover:text-ink-900" href="/help">Help &amp; support</Link></li>
            <li><Link className="hover:text-ink-900" href="/#faq">FAQ</Link></li>
            <li><a className="hover:text-ink-900" href="mailto:support@beyim.app">support@beyim.app</a></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-ink-100 py-5 text-center text-xs text-ink-400">
        © {new Date().getFullYear()} BEY!M — built for people who hate retyping tables.
      </div>
    </footer>
  );
}
