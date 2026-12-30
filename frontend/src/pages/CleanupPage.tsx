import React, { useEffect, useRef, useState } from "react";
import { Folder, Loader2, Search, Trash2, X } from "lucide-react";
import { apiJson } from "../lib/api";
import { formatBytes } from "../lib/format";
import { streamSseJson } from "../lib/sse";
import type { CleanupResult } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { FolderBrowserModal } from "../components/FolderBrowserModal";
import { FolderChipsBar } from "../components/FolderChipsBar";

interface CleanupRules {
  delete_html: boolean;
  delete_txt: boolean;
  delete_small_video: boolean;
  small_video_mb: number;
  extra_exts: string;
}

const DEFAULT_RULES: CleanupRules = {
  delete_html: true,
  delete_txt: true,
  delete_small_video: true,
  small_video_mb: 100,
  extra_exts: "",
};

const REASON_LABELS: Record<string, string> = {
  html: "HTML",
  txt: "TXT",
  small_video: "小视频",
  extra: "额外后缀",
};

export function CleanupPage() {
  const { user, openLoginModal, confirm } = useApp();
  const toast = useToast();

  const [folders, setFolders] = useState<string[]>([]);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [rules, setRules] = useState<CleanupRules>(() => {
    try {
      const raw = localStorage.getItem("javbus_cleanup_rules");
      if (raw) return { ...DEFAULT_RULES, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return DEFAULT_RULES;
  });
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ text: string; dir: string; percent: number | null } | null>(null);
  const [result, setResult] = useState<{ data: CleanupResult; ran: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const saveTimerRef = useRef<number>(0);

  useEffect(() => {
    if (!user) return;
    apiJson<{ settings?: Record<string, unknown> }>("/api/settings")
      .then((res) => {
        const s = res.settings || {};
        if (typeof s.cleanup_small_video_mb === "number") {
          setRules({
            delete_html: s.cleanup_delete_html !== false,
            delete_txt: s.cleanup_delete_txt !== false,
            delete_small_video: s.cleanup_delete_small_video !== false,
            small_video_mb: Math.max(1, Math.min(10240, Number(s.cleanup_small_video_mb) || 100)),
            extra_exts: String(s.cleanup_extra_exts || ""),
          });
        }
      })
      .catch(() => null);
  }, [user]);

  const updateRules = (patch: Partial<CleanupRules>) => {
    setRules((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem("javbus_cleanup_rules", JSON.stringify(next));
      } catch {
        /* ignore */
      }
      window.clearTimeout(saveTimerRef.current);
      if (user) {
        saveTimerRef.current = window.setTimeout(() => {
          apiJson("/api/settings", {
            method: "PUT",
            body: JSON.stringify({
              cleanup_delete_html: next.delete_html,
              cleanup_delete_txt: next.delete_txt,
              cleanup_delete_small_video: next.delete_small_video,
              cleanup_small_video_mb: next.small_video_mb,
              cleanup_extra_exts: next.extra_exts,
            }),
          }).catch(() => null);
        }, 450);
      }
      return next;
    });
  };

  const runStream = async (mode: "scan" | "run") => {
    if (!user) {
      toast.error("清理垃圾文件需要先登录");
      openLoginModal();
      return;
    }
    if (!folders.length) {
      toast.info("请先选择至少一个文件夹");
      return;
    }
    if (mode === "run") {
      const preview = result && !result.ran ? result.data : null;
      const previewHint = preview
        ? `\n预览匹配：${preview.matched || 0} 个文件（约 ${formatBytes(preview.bytes) || "0 B"}），${preview.empty_dir_count || 0} 个空子目录。`
        : "";
      const ok = await confirm({
        title: "确认执行清理",
        message: `删除后不可恢复，匹配到符合条件的文件会边扫边删。${previewHint}\n变空的子文件夹也会被清理，选中的根目录即使空了也不会删除。`,
        confirmText: "开始清理",
        danger: true,
      });
      if (!ok) return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setProgress({ text: "正在连接清理任务...", dir: folders[0], percent: null });

    try {
      let finalData: CleanupResult | null = null;
      await streamSseJson(
        mode === "run" ? "/api/cleanup/run/stream" : "/api/cleanup/scan/stream",
        {
          folders,
          ...rules,
        },
        (ev) => {
          if (ev.type === "progress") {
            const pct = Number(ev.percent);
            const phase =
              ev.phase === "deleting"
                ? "正在扫描并删除"
                : ev.phase === "pruning"
                  ? "正在清理空目录"
                  : "正在扫描";
            const extra =
              ev.phase === "deleting" || ev.phase === "pruning"
                ? ` · 已删文件 ${ev.deleted_files || 0} · 空目录 ${ev.deleted_dirs || 0}`
                : ` · 匹配 ${ev.matched || 0} 个`;
            setProgress({
              text: `${phase} · 已扫 ${ev.scanned || 0} 项${extra}`,
              dir: String(ev.current_dir || ""),
              percent: Number.isFinite(pct) && pct > 0 ? Math.max(4, Math.min(100, pct)) : null,
            });
          } else if (ev.type === "done" || ev.type === "cancelled") {
            finalData = (ev.result as CleanupResult) || null;
          } else if (ev.type === "error") {
            throw new Error(String(ev.message || "操作失败"));
          }
        },
        ctrl.signal
      );
      if (finalData) {
        const d = finalData as CleanupResult;
        setResult({ data: d, ran: mode === "run" });
        if (mode === "run") {
          toast.success(
            `已删除 ${d.deleted_files || 0} 个文件、${d.deleted_dirs || 0} 个空目录，释放 ${formatBytes(d.bytes) || "0 B"}`
          );
        } else {
          toast.info(`扫描预览完成：匹配 ${d.matched || 0} 个文件，约 ${formatBytes(d.bytes) || "0 B"}`);
        }
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") toast.info("已取消操作");
      else toast.error(err instanceof Error ? err.message : "操作失败");
    } finally {
      setRunning(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const d = result?.data;
  const counts = d?.counts || {};

  return (
    <div className="flex flex-col gap-5">
      <section className="studio-card p-5 flex flex-col gap-4">
        <FolderChipsBar
          folders={folders}
          disabled={running}
          onAddClick={() => {
            if (!user) {
              toast.error("请先登录");
              openLoginModal();
              return;
            }
            setBrowseOpen(true);
          }}
          onRemove={(p) => setFolders((prev) => prev.filter((x) => x !== p))}
          onClear={() => {
            setFolders([]);
            setResult(null);
          }}
        />

        {/* Visual Cleanup Rules */}
        <div
          className="rounded-xl border p-4 grid grid-cols-1 md:grid-cols-2 gap-3"
          style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
        >
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={rules.delete_html}
                disabled={running}
                onChange={(e) => updateRules({ delete_html: e.target.checked })}
                className="accent-amber-500"
              />
              HTML / HTM
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={rules.delete_txt}
                disabled={running}
                onChange={(e) => updateRules({ delete_txt: e.target.checked })}
                className="accent-amber-500"
              />
              TXT 文本
            </label>
            <div className="inline-flex items-center gap-2 text-xs font-medium">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.delete_small_video}
                  disabled={running}
                  onChange={(e) => updateRules({ delete_small_video: e.target.checked })}
                  className="accent-amber-500"
                />
                小于
              </label>
              <input
                type="number"
                min={1}
                max={10240}
                className="studio-input !w-20 !py-1 text-xs font-mono-num"
                value={rules.small_video_mb}
                disabled={running || !rules.delete_small_video}
                onChange={(e) =>
                  updateRules({ small_video_mb: Math.max(1, Math.min(10240, Number(e.target.value) || 100)) })
                }
              />
              <span>MB 的视频</span>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium">
            <span className="shrink-0" style={{ color: "var(--muted)" }}>
              额外后缀
            </span>
            <input
              type="text"
              className="studio-input !py-1.5 text-xs font-mono-num"
              value={rules.extra_exts}
              disabled={running}
              onChange={(e) => updateRules({ extra_exts: e.target.value })}
              placeholder="例如 nfo, url, jpg（空格或逗号分隔）"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs" style={{ color: "var(--muted)" }}>
            规则自动保存；建议先「扫描预览」确认再执行清理，选中根目录即使变空也会保留。
          </span>
          <div className="flex items-center gap-2 ml-auto">
            {running ? (
              <button type="button" className="btn btn-danger" onClick={() => abortRef.current?.abort()}>
                <X className="w-4 h-4" />
                取消
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => runStream("scan")}>
                  <Search className="w-4 h-4" />
                  扫描预览
                </button>
                <button type="button" className="btn btn-danger" onClick={() => runStream("run")}>
                  <Trash2 className="w-4 h-4" />
                  开始清理
                </button>
              </>
            )}
          </div>
        </div>

        {progress && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: "var(--accent)" }} />
              <span>{progress.text}</span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }}>
              <div
                className={`h-full rounded-full ${progress.percent === null ? "progress-indeterminate" : "transition-all"}`}
                style={{
                  width: progress.percent === null ? undefined : `${progress.percent}%`,
                  background: "var(--accent)",
                }}
              />
            </div>
            {progress.dir && (
              <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }}>
                当前：{progress.dir}
              </div>
            )}
          </div>
        )}
      </section>

      {d && (
        <section className="flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              [result.ran ? "已删文件" : "待删文件", String(result.ran ? d.deleted_files ?? 0 : d.matched ?? 0)],
              ["HTML", String(counts.html || 0)],
              ["TXT", String(counts.txt || 0)],
              ["小视频", String(counts.small_video || 0)],
              [result.ran ? "已删空目录" : "空子目录", String(result.ran ? d.deleted_dirs ?? 0 : d.empty_dir_count ?? 0)],
              [result.ran ? "已释放空间" : "预计释放", formatBytes(d.bytes) || "0 B"],
            ].map(([label, value]) => (
              <div key={label} className="studio-card p-3.5">
                <div className="text-[11px]" style={{ color: "var(--muted)" }}>
                  {label}
                </div>
                <div className="font-mono-num text-lg font-bold mt-1">{value}</div>
              </div>
            ))}
          </div>

          {d.files && d.files.length > 0 && (
            <div className="studio-card p-4 flex flex-col gap-2">
              <h3 className="m-0 text-xs font-bold">
                匹配文件样例（{d.files.length}）{d.sample_truncated ? " · 仅展示部分" : ""}
              </h3>
              <div className="flex flex-col gap-1.5 max-h-80 overflow-y-auto pr-1">
                {d.files.map((f, i) => (
                  <div
                    key={`${f.path}-${i}`}
                    className="px-3 py-2 rounded-lg border flex flex-wrap items-center justify-between gap-2"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate">{f.name}</div>
                      <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }}>
                        {f.path}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {f.reason && <span className="badge badge-muted">{REASON_LABELS[f.reason] || f.reason}</span>}
                      {f.size && (
                        <span className="font-mono-num text-xs" style={{ color: "var(--accent)" }}>
                          {formatBytes(f.size)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {d.empty_dirs && d.empty_dirs.length > 0 && (
            <div className="studio-card p-4 flex flex-col gap-2">
              <h3 className="m-0 text-xs font-bold">空子目录（{d.empty_dirs.length}）</h3>
              <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-1">
                {d.empty_dirs.map((dir, i) => (
                  <div
                    key={`${dir.path}-${i}`}
                    className="px-3 py-2 rounded-lg border flex items-center gap-2"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                  >
                    <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent)" }} />
                    <span className="font-mono-num text-xs truncate">{dir.path}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <FolderBrowserModal
        open={browseOpen}
        mode="local"
        title="选择要清理的文件夹"
        pickLabel="加入清理"
        onClose={() => setBrowseOpen(false)}
        onSelectFolder={({ path }) => {
          setFolders((prev) => (prev.includes(path) ? prev : [...prev, path]));
          setBrowseOpen(false);
        }}
      />
    </div>
  );
}
