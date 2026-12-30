import React, { useState } from "react";
import { KeyRound, X } from "lucide-react";
import { apiJson } from "../lib/api";
import type { User } from "../lib/types";

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (token: string, user: User) => void;
}

const REMEMBER_OPTIONS = [
  { value: 1, label: "1 天" },
  { value: 7, label: "7 天" },
  { value: 30, label: "30 天（推荐）" },
  { value: 365, label: "365 天" },
];

export function LoginModal({ open, onClose, onSuccess }: LoginModalProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [rememberDays, setRememberDays] = useState<number>(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const data = await apiJson<{ access_token: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          username: username.trim(),
          password,
          remember_days: rememberDays,
        }),
      });
      setPassword("");
      onSuccess(data.access_token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="animate-in w-full max-w-sm rounded-2xl border p-6 shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)", boxShadow: "var(--shadow-modal)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <KeyRound className="w-4 h-4" />
            </span>
            <div>
              <h2 className="m-0 text-base font-bold">登录账号</h2>
              <p className="m-0 text-xs" style={{ color: "var(--muted)" }}>
                同步个人代理、推送与片库配置
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="btn btn-subtle btn-sm !p-1" aria-label="关闭">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            用户名
            <input
              type="text"
              className="studio-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            密码
            <input
              type="password"
              className="studio-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            保持登录时长
            <select
              className="studio-input"
              value={rememberDays}
              onChange={(e) => setRememberDays(Number(e.target.value))}
            >
              {REMEMBER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {error && (
            <div
              className="text-xs px-3 py-2 rounded-lg"
              style={{ background: "var(--danger-soft)", color: "var(--danger)" }}
            >
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn btn-primary w-full mt-1 py-2.5">
            {submitting ? "登录中..." : "登录"}
          </button>
        </form>
      </div>
    </div>
  );
}
