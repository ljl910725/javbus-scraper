import React, { useRef, useState } from "react";
import { Copy, Loader2, Play, Trash2, X } from "lucide-react";
import { apiJson } from "../lib/api";
import { copyText, formatBytes, parseSizeToBytes } from "../lib/format";
import { streamSseJson } from "../lib/sse";
import type { DuplicateScanResult } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { FolderBrowserModal } from "../components/FolderBrowserModal";
import { FolderChipsBar } from "../components/FolderChipsBar";

export function DuplicatesPage() {
  const { user, openLoginModal, openMovieDrawer, confirm, refreshSummary } = useApp();
  const toast = useToast();

  const [folders, setFolders] = useState<string[]>([]);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ text: string; dir: string; percent: number | null } | null>(null);
  const [result, setResult] = useState<DuplicateScanResult | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const abortRef = useRef<AbortController | null>(null);

  const startScan = async () => {
    if (!user) {
      toast.error("筛选相同文件需要先登录");
      openLoginModal();
      return;
    }
    if (!folders.length) {
      toast.info("请先选择至少一个文件夹");
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setResult(null);
    setPage(1);
    setProgress({ text: "正在连接扫描任务...", dir: folders[0], percent: null });

    try {
      let finalData: DuplicateScanResult | null = null;
      await streamSseJson(
        "/api/duplicates/scan/stream",
        { folders },
        (ev) => {
          if (ev.type === "progress") {
            const totalF = Number(ev.folder_total) || 0;
            const idxF = Number(ev.folder_index) || 0;
            const pct = Number(ev.percent);
            const phase = ev.phase === "summarizing" ? "正在汇总重复项" : "正在扫描";
            setProgress({
              text: `${phase} · 目录 ${Math.min(idxF + 1, totalF)}/${totalF || 1} · 已扫 ${ev.scanned || 0} 项 · 视频 ${ev.videos || 0} 个 · 发现 ${ev.duplicate_codes || 0} 组`,
              dir: String(ev.current_dir || ""),
              percent: Number.isFinite(pct) && totalF > 1 ? Math.max(4, Math.min(100, pct)) : null,
            });
          } else if (ev.type === "done") {
            finalData = ev.result as DuplicateScanResult;
          } else if (ev.type === "error") {
            throw new Error(String(ev.message || "扫描失败"));
          }
        },
        ctrl.signal
      );
      if (finalData) {
        setResult(finalData);
        const r = finalData as DuplicateScanResult;
        toast.success(`扫描完成：发现 ${r.duplicate_codes} 组相同番号（${r.duplicate_files} 个文件）`);
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") toast.info("已取消扫描");
      else toast.error(err instanceof Error ? err.message : "扫描失败");
    } finally {
      setRunning(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const handleDelete = async (path: string, name: string) => {
    const ok = await confirm({
      title: "删除重复视频",
      message: `删除后不可恢复，确定删除以下文件？\n${name}\n${path}`,
      confirmText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson("/api/duplicates/delete", {
        method: "POST",
        body: JSON.stringify({ path }),
      });
      setResult((prev) => {
        if (!prev) return prev;
        const groups = prev.groups
          .map((g) => {
            const files = g.files.filter((f) => f.path !== path);
            return { ...g, files, count: files.length };
          })
          .filter((g) => g.count >= 2);
        return {
          ...prev,
          groups,
          duplicate_codes: groups.length,
          duplicate_files: groups.reduce((s, g) => s + g.count, 0),
        };
      });
      refreshSummary();
      toast.success(`已删除 ${name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  const groups = result?.groups || [];
  const totalPages = Math.max(1, Math.ceil(groups.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageGroups = groups.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="flex flex-col gap-5">
      <section className="studio-card p-5 flex flex-col gap-4">
        <p className="m-0 text-xs" style={{ color: "var(--muted)" }}>
          自动忽略大小写、`-C / -U / -ch` 后缀与扩展名，找出番号相同的视频（`-cd1` 与 `-cd2` 不会误判为同名）。
        </p>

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
          onClear={() => setFolders([])}
          actions={
            <>
              <select
                className="studio-input !w-auto !py-1 text-xs"
                value={pageSize}
                disabled={running}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
              >
                {[10, 20, 50, 100].map((s) => (
                  <option key={s} value={s}>
                    每页 {s} 组
                  </option>
                ))}
              </select>
              {running ? (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => abortRef.current?.abort()}>
                  <X className="w-3.5 h-3.5" />
                  取消
                </button>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" onClick={startScan}>
                  <Play className="w-3.5 h-3.5" />
                  开始筛选
                </button>
              )}
            </>
          }
        />

        {progress && (
          <div className="flex flex-col gap-1.5 pt-1">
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

      {result && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num" style={{ color: "var(--muted)" }}>
            <span>
              已扫描 {result.scanned} 项 · 视频 {result.videos} 个 · 重复 {result.duplicate_codes} 组（{result.duplicate_files} 个文件）
            </span>
            {groups.length > pageSize && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  上一页
                </button>
                <span>
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  下一页
                </button>
              </div>
            )}
          </div>

          {pageGroups.length ? (
            pageGroups.map((group) => {
              const maxBytes = Math.max(...group.files.map((f) => parseSizeToBytes(f.size)));
              return (
                <div key={`${group.code}-${group.part}`} className="studio-card p-4 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openMovieDrawer(group.code)}
                        className="font-mono-num text-xs font-bold px-2.5 py-1 rounded-lg border-0 cursor-pointer"
                        style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                      >
                        {group.code}
                        {group.part ? ` · ${group.part}` : ""}
                      </button>
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm !p-1"
                        onClick={async () => {
                          await copyText(group.code);
                          toast.success(`已复制 ${group.code}`);
                        }}
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="badge badge-danger">{group.count} 个重复文件</span>
                  </div>

                  <div className="flex flex-col gap-2">
                    {group.files.map((file) => {
                      const bytes = parseSizeToBytes(file.size);
                      const isLargest = maxBytes > 0 && bytes === maxBytes;
                      const hasSub = /(?:^|[-_.\s])c(?:[-_.\s.]|$)/i.test(file.name);
                      return (
                        <div
                          key={file.path}
                          className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border"
                          style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold break-all">{file.name}</span>
                              {hasSub && <span className="badge badge-sub">含字幕 -C</span>}
                              {isLargest && <span className="badge badge-uhd">最大体积</span>}
                              {file.size && (
                                <span className="font-mono-num text-xs font-semibold" style={{ color: "var(--accent)" }}>
                                  {formatBytes(file.size)}
                                </span>
                              )}
                            </div>
                            <div className="font-mono-num text-[11px] break-all mt-0.5" style={{ color: "var(--muted)" }}>
                              {file.path}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm shrink-0"
                            onClick={() => handleDelete(file.path, file.name)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            删除
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="studio-card py-12 text-center text-sm" style={{ color: "var(--muted)" }}>
              没有发现相同番号的重复视频
            </div>
          )}
        </section>
      )}

      <FolderBrowserModal
        open={browseOpen}
        mode="local"
        title="选择要筛选的文件夹"
        pickLabel="加入筛选"
        onClose={() => setBrowseOpen(false)}
        onSelectFolder={({ path }) => {
          setFolders((prev) => (prev.includes(path) ? prev : [...prev, path]));
          setBrowseOpen(false);
        }}
      />
    </div>
  );
}
