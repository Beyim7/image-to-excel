"use client";

import { useState } from "react";
import { KeyRound, Save, UserCog } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button, Card, NoticeBar, type Notice } from "@/components/ui";

export default function SettingsPage() {
  const { user, refresh } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [defaultTableType, setDefaultTableType] = useState(
    String(user?.settings?.default_table_type ?? "auto")
  );
  const [flagThreshold, setFlagThreshold] = useState<number>(
    Number(user?.settings?.flag_low_confidence_threshold ?? 0.55)
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);

  async function saveProfile() {
    setSaving(true);
    setNotice(null);
    try {
      await api.updateMe({
        name,
        default_table_type: defaultTableType,
        flag_low_confidence_threshold: flagThreshold,
      });
      await refresh();
      setNotice({ kind: "success", text: "Settings saved." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  }

  async function changePassword() {
    setPwBusy(true);
    setNotice(null);
    try {
      await api.changePassword(currentPw, newPw);
      setCurrentPw("");
      setNewPw("");
      setNotice({ kind: "success", text: "Password updated." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Password change failed" });
    } finally {
      setPwBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink-900">Settings</h1>
        <p className="mt-1 text-sm text-ink-500">Profile and conversion defaults.</p>
      </div>
      <NoticeBar notice={notice} onDismiss={() => setNotice(null)} />

      <Card className="p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <UserCog size={16} className="text-brand-600" /> Profile
        </h2>
        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="set-name" className="mb-1.5 block text-sm font-medium text-ink-700">
              Display name
            </label>
            <input
              id="set-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
          </div>
          <div>
            <label htmlFor="set-email" className="mb-1.5 block text-sm font-medium text-ink-700">
              Email
            </label>
            <input id="set-email" value={user?.email ?? ""} disabled className="w-full rounded-xl border border-ink-100 bg-ink-50 px-3.5 py-2.5 text-sm text-ink-400" />
          </div>
          <div>
            <label htmlFor="set-table" className="mb-1.5 block text-sm font-medium text-ink-700">
              Default table type
            </label>
            <select
              id="set-table"
              value={defaultTableType}
              onChange={(e) => setDefaultTableType(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand-400"
            >
              <option value="auto">Automatic detection</option>
              <option value="printed">Printed spreadsheet</option>
              <option value="handwritten">Handwritten table</option>
              <option value="screenshot">Screenshot</option>
              <option value="multi">Multiple tables per image</option>
            </select>
          </div>
          <div>
            <label htmlFor="set-flag" className="flex items-center justify-between text-sm font-medium text-ink-700">
              Flag cells below confidence
              <span className="text-xs font-normal text-ink-400">{Math.round(flagThreshold * 100)}%</span>
            </label>
            <input
              id="set-flag"
              type="range"
              min={0.3}
              max={0.9}
              step={0.05}
              value={flagThreshold}
              onChange={(e) => setFlagThreshold(Number(e.target.value))}
              className="mt-2 w-full accent-brand-600"
            />
            <p className="mt-1 text-xs text-ink-400">
              Cells with OCR confidence under this threshold are highlighted for review.
            </p>
          </div>
          <Button onClick={() => void saveProfile()} loading={saving}>
            <Save size={15} /> Save settings
          </Button>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-900">
          <KeyRound size={16} className="text-brand-600" /> Change password
        </h2>
        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="cur-pw" className="mb-1.5 block text-sm font-medium text-ink-700">
              Current password
            </label>
            <input
              id="cur-pw"
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              autoComplete="current-password"
              className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none focus:border-brand-400"
            />
          </div>
          <div>
            <label htmlFor="new-pw" className="mb-1.5 block text-sm font-medium text-ink-700">
              New password
            </label>
            <input
              id="new-pw"
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              autoComplete="new-password"
              className="w-full rounded-xl border border-ink-200 px-3.5 py-2.5 text-sm outline-none focus:border-brand-400"
            />
          </div>
          <Button variant="secondary" onClick={() => void changePassword()} loading={pwBusy} disabled={!currentPw || !newPw}>
            Update password
          </Button>
        </div>
      </Card>
    </div>
  );
}
