"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { Logo } from "@/components/site";
import { Button, Card, NoticeBar, type Notice } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";

function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [demoEnabled, setDemoEnabled] = useState(false);

  useEffect(() => {
    api
      .publicConfig()
      .then((c) => setDemoEnabled(c.demo_login_enabled))
      .catch(() => {});
  }, []);

  async function doLogin(mail: string, pass: string) {
    setBusy(true);
    setNotice(null);
    try {
      await login(mail, pass);
      router.push(params.get("next") || "/dashboard");
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Sign in failed" });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (params.get("demo") === "1" && demoEnabled && !busy) {
      void doLogin("demo@beyim.app", "beyim-demo-2024");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoEnabled]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f7f9fc] px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-md"
      >
        <div className="mb-8 text-center">
          <Logo />
        </div>
        <Card className="p-7">
          <h1 className="text-xl font-bold text-ink-900">Welcome back</h1>
          <p className="mt-1 text-sm text-ink-500">Sign in to convert and manage your files.</p>
          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void doLogin(email, password);
            }}
          >
            <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-ink-700">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                placeholder="you@company.com"
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink-700">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                placeholder="••••••••"
              />
            </div>
            <Button type="submit" className="w-full" size="lg" loading={busy}>
              Sign in
            </Button>
          </form>
          {demoEnabled && (
            <button
              onClick={() => void doLogin("demo@beyim.app", "beyim-demo-2024")}
              disabled={busy}
              className="mt-3 w-full rounded-xl border border-dashed border-brand-300 bg-brand-50/60 px-4 py-2.5 text-sm font-medium text-brand-700 transition hover:bg-brand-50 disabled:opacity-60"
            >
              Use the demo account
            </button>
          )}
          <p className="mt-5 text-center text-sm text-ink-500">
            No account yet?{" "}
            <Link href="/signup" className="font-semibold text-brand-600 hover:text-brand-700">
              Create one
            </Link>
          </p>
        </Card>
      </motion.div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
