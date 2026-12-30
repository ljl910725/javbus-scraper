import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  EyeOff,
  History,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { apiJson, nosubImageUrl } from "../lib/api";
import { formatBytes, formatDateTime } from "../lib/format";
import { streamSseJson } from "../lib/sse";
import type {
  IgnoredMissingSubItem,
  MissingSubItem,
  NosubReplaceItem,
  NosubReplaceJob,
} from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { FolderBrowserModal } from "../components/FolderBrowserModal";
import { FolderChipsBar } from "../components/FolderChipsBar";
import { PrivacyImage } from "../components/PrivacyImage";

type NosubTab = "scan" | "ignored" | "logs";

const STATUS_META: Record<string, { label: string; cls: string }> = {
  replaced: { label: "已替换", cls: "badge-sub" },
  not_found: { label: "无字幕源", cls: "badge-muted" },
  push_failed: { label: "推送失败", cls: "badge-danger" },
  error: { label: "错误", cls: "badge-danger" },
  ignored: { label: "已忽略", cls: "badge-muted" },
  deleted: { label: "已删原片", cls: "badge-muted" },
};

export function NosubPage() {
  const {
    user,
    openLoginModal,
    openMovieDrawer,
    confirm,
    setBgTask,
    refreshSummary,
  } = useApp();
  const toast = useToast();

  const [tab, setTab] = useState<NosubTab>("scan");
  const [folders, setFolders] = useState<string[]>([]);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [pageSize, setPageSize] = useState(10);

  // Scan state
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ text: string; dir: string } | null>(null);
  const [scanItems, setScanItems] = useState<MissingSubItem[]>([]);
  const [scanPage, setScanPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const scanAbortRef = useRef<AbortController | null>(null);

  // Live one-click replace state
  const [replacing, setReplacing] = useState(false);
  const [liveCounts, setLiveCounts] = useState({
    total: 0,
    done: 0,
    replaced: 0,
    not_found: 0,
    push_failed: 0,
    error: 0,
  });
  const [liveText, setLiveText] = useState("");
  const [liveItems, setLiveItems] = useState<NosubReplaceItem[]>([]);
  const [liveFilter, setLiveFilter] = useState("all");
  const replaceAbortRef = useRef<AbortController | null>(null);

  // Ignored list state
  const [ignoredItems, setIgnoredItems] = useState<IgnoredMissingSubItem[]>([]);
  const [ignoredLoading, setIgnoredLoading] = useState(false);
  const [checkingIgnored, setCheckingIgnored] = useState(false);

  // Replace logs state
  const [jobs, setJobs] = useState<NosubReplaceJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [selectedJob, setSelectedJob] = useState<NosubReplaceJob | null>(null);
  const [reportFilter, setReportFilter] = useState("all");

  const loadIgnored = useCallback(async () => {
    if (!user) return;
    setIgnoredLoading(true);
    try {
      const data = await apiJson<{ items: IgnoredMissingSubItem[] }>("/api/missing-subs/ignored");
      setIgnoredItems(data.items || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载忽略列表失败");
    } finally {
      setIgnoredLoading(false);
    }
  }, [user, toast]);

  const loadJobs = useCallback(async () => {
    if (!user) return;
    setJobsLoading(true);
    try {
      const data = await apiJson<{ items: NosubReplaceJob[] }>("/api/missing-subs/replace/jobs");
      setJobs(data.items || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载执行记录失败");
    } finally {
      setJobsLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    if (tab === "ignored") loadIgnored();
    else if (tab === "logs") loadJobs();
  }, [tab, loadIgnored, loadJobs]);

  const runScan = async (targetPage = 1) => {
    if (!user) {
      toast.error("排查无字幕需要先登录");
      openLoginModal();
      return;
    }
    if (!folders.length) {
      toast.info("请先选择至少一个文件夹");
      return;
    }
    scanAbortRef.current?.abort();
    const ctrl = new AbortController();
    scanAbortRef.current = ctrl;
    setScanning(true);
    setScanPage(targetPage);
    setScanProgress({ text: "正在扫描无字幕视频...", dir: folders[0] });

    try {
      let finalRes: { items?: MissingSubItem[]; has_more?: boolean } | null = null;
      await streamSseJson(
        "/api/missing-subs/scan/stream",
        { folders, limit: pageSize, offset: (targetPage - 1) * pageSize },
        (ev) => {
          if (ev.type === "progress") {
            setScanProgress({
              text: `已扫 ${ev.scanned || 0} 项 · 视频 ${ev.videos || 0} 个 · 本页已发现 ${ev.found || 0} 条无字幕`,
              dir: String(ev.current_dir || ""),
            });
          } else if (ev.type === "done") {
            finalRes = ev.result as { items?: MissingSubItem[]; has_more?: boolean };
          } else if (ev.type === "error") {
            throw new Error(String(ev.message || "排查失败"));
          }
        },
        ctrl.signal
      );
      if (finalRes) {
        const r = finalRes as { items?: MissingSubItem[]; has_more?: boolean };
        setScanItems(r.items || []);
        setHasMore(Boolean(r.has_more));
        toast.info(`第 ${targetPage} 页找到 ${(r.items || []).length} 条无字幕视频`);
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") toast.info("已取消排查");
      else toast.error(err instanceof Error ? err.message : "排查失败");
    } finally {
      setScanning(false);
      setScanProgress(null);
      scanAbortRef.current = null;
    }
  };

  const runOneClickReplace = async () => {
    if (!user) {
      toast.error("一键替换需要先登录");
      openLoginModal();
      return;
    }
    if (!folders.length) {
      toast.info("请先选择至少一个文件夹");
      return;
    }
    const ok = await confirm({
      title: "开始一键替换无字幕视频",
      message: `将扫描已选 ${folders.length} 个文件夹中的无字幕视频，自动查找带字幕磁力并推送，推送成功后删除本地无字幕原视频；未找到字幕的将自动加入忽略列表。`,
      confirmText: "开始替换",
      danger: true,
    });
    if (!ok) return;

    replaceAbortRef.current?.abort();
    const ctrl = new AbortController();
    replaceAbortRef.current = ctrl;
    setReplacing(true);
    setLiveItems([]);
    setLiveFilter("all");
    setLiveCounts({ total: 0, done: 0, replaced: 0, not_found: 0, push_failed: 0, error: 0 });
    setLiveText("正在启动一键替换任务...");
    setBgTask({ id: "nosub-replace", label: "一键替换进行中", detail: "准备中", route: "nosub" });

    try {
      await streamSseJson(
        "/api/missing-subs/replace/stream",
        { folders },
        (ev) => {
          if (ev.type === "scan_progress") {
            const detail = `扫描中 (${ev.found || 0} 待处理)`;
            setLiveText(`扫描目录：已看 ${ev.scanned || 0} 项 · 发现 ${ev.found || 0} 条无字幕`);
            setBgTask({ id: "nosub-replace", label: "一键替换扫描", detail, route: "nosub" });
          } else if (ev.type === "scan_done") {
            const total = Number(ev.total) || 0;
            setLiveCounts((prev) => ({ ...prev, total }));
            setLiveText(`扫描完成，共 ${total} 条待处理，开始自动查找替换...`);
            setBgTask({ id: "nosub-replace", label: "一键替换", detail: `0 / ${total}`, route: "nosub" });
          } else if (ev.type === "item_done" || ev.type === "item") {
            const item = (ev.item || ev) as NosubReplaceItem;
            setLiveItems((prev) => [item, ...prev]);
            setLiveCounts((prev) => {
              const next = {
                total: Number(ev.total) || prev.total,
                done: Number(ev.done ?? ev.completed) || prev.done + 1,
                replaced: Number(ev.replaced_count ?? prev.replaced + (item.status === "replaced" ? 1 : 0)),
                not_found: Number(ev.not_found_count ?? prev.not_found + (item.status === "not_found" ? 1 : 0)),
                push_failed: Number(ev.push_failed_count ?? prev.push_failed + (item.status === "push_failed" ? 1 : 0)),
                error: Number(ev.error_count ?? prev.error + (item.status === "error" ? 1 : 0)),
              };
              setBgTask({
                id: "nosub-replace",
                label: "一键替换",
                detail: `${next.done} / ${next.total || "?"}`,
                route: "nosub",
              });
              return next;
            });
            setLiveText(`已处理 ${item.code || item.name}：${item.message || item.status}`);
          } else if (ev.type === "done") {
            const job = ev.job as NosubReplaceJob | undefined;
            setLiveText(job?.message || "一键替换任务完成");
            toast.success(
              `一键替换完成：替换 ${job?.replaced_count ?? 0}，未找到 ${job?.not_found_count ?? 0}，推送失败 ${job?.push_failed_count ?? 0}`
            );
            refreshSummary();
          } else if (ev.type === "error") {
            throw new Error(String(ev.message || "一键替换失败"));
          }
        },
        ctrl.signal
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setLiveText("已手动中断一键替换任务");
        toast.info("已中断一键替换");
      } else {
        const msg = err instanceof Error ? err.message : "一键替换失败";
        setLiveText(msg);
        toast.error(msg);
      }
    } finally {
      setReplacing(false);
      setBgTask(null);
      replaceAbortRef.current = null;
      refreshSummary();
    }
  };

  const handleIgnoreItem = async (item: MissingSubItem) => {
    try {
      await apiJson("/api/missing-subs/ignore", {
        method: "POST",
        body: JSON.stringify({
          path: item.path,
          name: item.name,
          code: item.code,
          part: item.part,
          title: item.title,
          size: item.size,
          parent_dir: item.parent_dir,
        }),
      });
      setScanItems((prev) => prev.filter((x) => x.path !== item.path));
      toast.success(`已忽略 ${item.code || item.name}`);
      refreshSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "忽略失败");
    }
  };

  const handleDeleteItem = async (path: string, name: string) => {
    const ok = await confirm({
      title: "删除无字幕原视频",
      message: `删除后不可恢复，确定删除：\n${name}\n${path}`,
      confirmText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson("/api/missing-subs/delete", {
        method: "POST",
        body: JSON.stringify({ path }),
      });
      setScanItems((prev) => prev.filter((x) => x.path !== path));
      toast.success(`已删除 ${name}`);
      refreshSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  const handleManualReplaced = async (item: { path: string; code: string; name?: string }) => {
    try {
      await apiJson("/api/missing-subs/replace/mark-replaced", {
        method: "POST",
        body: JSON.stringify({ path: item.path, message: "手动查找推送成功" }),
      }).catch(() => null);
      await apiJson("/api/missing-subs/delete", {
        method: "POST",
        body: JSON.stringify({ path: item.path }),
      }).catch(() => null);
      setScanItems((prev) => prev.filter((x) => x.path !== item.path));
      setLiveItems((prev) =>
        prev.map((x) => (x.path === item.path ? { ...x, status: "replaced", message: "手动查找推送成功" } : x))
      );
      if (selectedJob) {
        setSelectedJob((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((x) =>
                  x.path === item.path ? { ...x, status: "replaced", message: "手动查找推送成功" } : x
                ),
              }
            : null
        );
      }
      refreshSummary();
    } catch {
      /* ignore */
    }
  };

  const handleCheckIgnored = async (itemId: number | null = null) => {
    setCheckingIgnored(true);
    try {
      const res = await apiJson<{ message: string }>("/api/missing-subs/ignored/check", {
        method: "POST",
        body: JSON.stringify({ id: itemId }),
      });
      toast.success(res.message || "检查完成");
      await loadIgnored();
      refreshSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "检查失败");
    } finally {
      setCheckingIgnored(false);
    }
  };

  const handleUnignore = async (itemId: number) => {
    try {
      await apiJson(`/api/missing-subs/ignored/${itemId}`, { method: "DELETE" });
      setIgnoredItems((prev) => prev.filter((x) => x.id !== itemId));
      toast.success("已移出忽略列表");
      refreshSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移除失败");
    }
  };

  const openJobDetail = async (jobId: number) => {
    try {
      const job = await apiJson<NosubReplaceJob>(`/api/missing-subs/replace/jobs/${jobId}`);
      setSelectedJob(job);
      setReportFilter("all");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载任务详情失败");
    }
  };

  const visibleLiveItems =
    liveFilter === "all" ? liveItems : liveItems.filter((item) => item.status === liveFilter);

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex p-1 rounded-xl border"
          style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
        >
          {(
            [
              ["scan", "排查与一键替换"],
              ["ignored", "忽略列表"],
              ["logs", "执行记录"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`btn btn-sm !rounded-lg ${tab === id ? "btn-primary" : "btn-subtle"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Live One-Click Replace Dashboard */}
      {(replacing || liveItems.length > 0) && (
        <section
          className="studio-card p-5 flex flex-col gap-3.5"
          style={{ borderColor: replacing ? "var(--accent)" : "var(--border)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {replacing ? (
                <Loader2 className="w-4 h-4 animate-spin" style={{ color: "var(--accent)" }} />
              ) : (
                <CheckCircle2 className="w-4 h-4" style={{ color: "var(--emerald)" }} />
              )}
              <h2 className="m-0 text-sm font-bold">
                {replacing ? "一键替换进行中（切去其他页面也不会中断）" : "最近一次一键替换看板"}
              </h2>
            </div>
            {replacing ? (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => replaceAbortRef.current?.abort()}>
                <X className="w-3.5 h-3.5" />
                停止任务
              </button>
            ) : (
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => setLiveItems([])}>
                收起看板
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { key: "replaced", label: "已替换", val: liveCounts.replaced, color: "var(--emerald)" },
              { key: "not_found", label: "未找到字幕", val: liveCounts.not_found, color: "var(--muted)" },
              { key: "push_failed", label: "推送失败", val: liveCounts.push_failed, color: "var(--danger)" },
              { key: "error", label: "其他错误", val: liveCounts.error, color: "var(--danger)" },
            ].map((k) => (
              <button
                key={k.key}
                type="button"
                onClick={() => setLiveFilter((f) => (f === k.key ? "all" : k.key))}
                className="rounded-xl border p-3 text-left cursor-pointer transition-colors"
                style={{
                  background: liveFilter === k.key ? "var(--accent-soft)" : "var(--bg-elevated)",
                  borderColor: liveFilter === k.key ? "var(--accent)" : "var(--border)",
                }}
              >
                <div className="text-[11px]" style={{ color: "var(--muted)" }}>
                  {k.label}
                </div>
                <div className="font-mono-num text-lg font-bold mt-0.5" style={{ color: k.color }}>
                  {k.val}
                </div>
              </button>
            ))}
          </div>

          {liveCounts.total > 0 && (
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, Math.round((liveCounts.done / liveCounts.total) * 100))}%`,
                  background: "var(--accent)",
                }}
              />
            </div>
          )}

          {liveText && (
            <div className="text-xs truncate" style={{ color: "var(--text-secondary)" }}>
              {liveText}
            </div>
          )}

          {visibleLiveItems.length > 0 && (
            <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-1">
              {visibleLiveItems.map((item, idx) => {
                const meta = STATUS_META[item.status] || { label: item.status, cls: "badge-muted" };
                return (
                  <div
                    key={`${item.path}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`badge ${meta.cls}`}>{meta.label}</span>
                        <span className="font-mono-num font-bold">{item.code || item.name}</span>
                      </div>
                      <div className="text-[11px] truncate mt-0.5" style={{ color: "var(--muted)" }}>
                        {item.message}
                      </div>
                    </div>
                    {item.code && item.status !== "replaced" && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm shrink-0"
                        onClick={() =>
                          openMovieDrawer(item.code, {
                            onPushSuccess: () => handleManualReplaced(item),
                          })
                        }
                      >
                        手动查找
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 1: Scan */}
      {tab === "scan" && (
        <>
          <section className="studio-card p-5 flex flex-col gap-4">
            <p className="m-0 text-xs" style={{ color: "var(--muted)" }}>
              递归查找文件名不含独立 `-C` 字幕标识的视频（`-cd1 / -cd2` 不会误判）。已知有字幕与已忽略文件下次自动跳过。
            </p>
            <FolderChipsBar
              folders={folders}
              disabled={scanning || replacing}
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
                    disabled={scanning}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                  >
                    {[10, 20, 50, 100].map((s) => (
                      <option key={s} value={s}>
                        每页 {s} 条
                      </option>
                    ))}
                  </select>
                  {scanning ? (
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => scanAbortRef.current?.abort()}>
                      <X className="w-3.5 h-3.5" />
                      取消扫描
                    </button>
                  ) : (
                    <>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={replacing} onClick={() => runScan(1)}>
                        <Play className="w-3.5 h-3.5" />
                        开始排查
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" disabled={replacing} onClick={runOneClickReplace}>
                        <Sparkles className="w-3.5 h-3.5" />
                        一键替换
                      </button>
                    </>
                  )}
                </>
              }
            />

            {scanProgress && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-xs">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: "var(--accent)" }} />
                  <span>{scanProgress.text}</span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }}>
                  <div className="h-full rounded-full progress-indeterminate" style={{ background: "var(--accent)" }} />
                </div>
                <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }}>
                  {scanProgress.dir}
                </div>
              </div>
            )}
          </section>

          {scanItems.length > 0 && (
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between text-xs font-mono-num" style={{ color: "var(--muted)" }}>
                <span>第 {scanPage} 页 · 共 {scanItems.length} 条无字幕视频</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={scanPage <= 1 || scanning}
                    onClick={() => runScan(scanPage - 1)}
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!hasMore || scanning}
                    onClick={() => runScan(scanPage + 1)}
                  >
                    下一页
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {scanItems.map((item) => {
                  const gallery = (item.images || []).map((imgPath, i) => ({
                    src: nosubImageUrl(imgPath),
                    alt: item.code || item.name,
                    label: `本地图 ${i + 1}`,
                  }));
                  return (
                    <article key={item.path} className="studio-card p-3.5 flex gap-3.5">
                      <div className="w-28 shrink-0">
                        <PrivacyImage src={gallery[0]?.src || ""} alt={item.code || item.name} gallery={gallery} compact />
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num text-xs font-bold" style={{ color: "var(--accent)" }}>
                            {item.code || "未识别番号"}
                            {item.part ? ` · ${item.part}` : ""}
                          </span>
                          {item.size && (
                            <span className="font-mono-num text-xs" style={{ color: "var(--muted)" }}>
                              {formatBytes(item.size)}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-semibold line-clamp-2">{item.title || item.name}</div>
                        <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }} title={item.path}>
                          {item.path}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
                          {item.code && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() =>
                                openMovieDrawer(item.code, {
                                  onPushSuccess: () => handleManualReplaced(item),
                                })
                              }
                            >
                              <Search className="w-3 h-3" />
                              查找字幕源
                            </button>
                          )}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleIgnoreItem(item)}>
                            <EyeOff className="w-3 h-3" />
                            忽略
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteItem(item.path, item.name)}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* TAB 2: Ignored List */}
      {tab === "ignored" && (
        <section className="studio-card p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="m-0 text-sm font-bold">忽略列表（{ignoredItems.length}）</h2>
              <p className="m-0 text-xs mt-0.5" style={{ color: "var(--muted)" }}>
                可一键检查等待中的条目是否已出现中字磁力，找到后自动推送并删除原文件。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="btn btn-ghost btn-sm" disabled={ignoredLoading} onClick={loadIgnored}>
                <RefreshCw className={`w-3.5 h-3.5 ${ignoredLoading ? "animate-spin" : ""}`} />
                刷新
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={checkingIgnored || !ignoredItems.some((i) => i.status === "ignored")}
                onClick={() => handleCheckIgnored(null)}
              >
                {checkingIgnored ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                立即检查全部等待项
              </button>
            </div>
          </div>

          {ignoredItems.length ? (
            <div className="flex flex-col gap-2">
              {ignoredItems.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3 rounded-xl border"
                  style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`badge ${item.status === "replaced" ? "badge-sub" : "badge-muted"}`}>
                        {item.status === "replaced" ? "已替换" : "等待字幕"}
                      </span>
                      <span className="font-mono-num text-xs font-bold" style={{ color: "var(--accent)" }}>
                        {item.code || item.name}
                      </span>
                      {item.size && (
                        <span className="font-mono-num text-xs" style={{ color: "var(--muted)" }}>
                          {formatBytes(item.size) || item.size}
                        </span>
                      )}
                    </div>
                    <div className="font-mono-num text-[11px] truncate mt-1" style={{ color: "var(--muted)" }}>
                      {item.path}
                    </div>
                    {item.message && (
                      <div className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                        {item.message}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.code && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => openMovieDrawer(item.code)}
                      >
                        查找
                      </button>
                    )}
                    {item.status === "ignored" && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={checkingIgnored}
                        onClick={() => handleCheckIgnored(item.id)}
                      >
                        检查
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      onClick={() => handleUnignore(item.id)}
                      title="移出忽略列表"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="m-0 text-xs py-10 text-center" style={{ color: "var(--muted)" }}>
              {ignoredLoading ? "加载中..." : "暂无忽略记录"}
            </p>
          )}
        </section>
      )}

      {/* TAB 3: Replace Jobs History */}
      {tab === "logs" && (
        <section className="studio-card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4" style={{ color: "var(--accent)" }} />
              <h2 className="m-0 text-sm font-bold">一键替换执行记录（{jobs.length}）</h2>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" disabled={jobsLoading} onClick={loadJobs}>
              <RefreshCw className={`w-3.5 h-3.5 ${jobsLoading ? "animate-spin" : ""}`} />
              刷新
            </button>
          </div>

          {jobs.length ? (
            <div className="flex flex-col gap-2">
              {jobs.map((job) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => openJobDetail(job.id)}
                  className="w-full text-left px-4 py-3 rounded-xl border cursor-pointer transition-colors hover:border-amber-500/50"
                  style={{ background: "var(--bg-elevated)", borderColor: "var(--border)", color: "var(--text)" }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-num text-xs font-bold">
                      任务 #{job.id} · {formatDateTime(job.started_at)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="badge badge-sub">替换 {job.replaced_count}</span>
                      <span className="badge badge-muted">未找到 {job.not_found_count}</span>
                      {job.push_failed_count > 0 && (
                        <span className="badge badge-danger">推失败 {job.push_failed_count}</span>
                      )}
                      {job.error_count > 0 && <span className="badge badge-danger">错误 {job.error_count}</span>}
                    </div>
                  </div>
                  <div className="font-mono-num text-[11px] truncate mt-1" style={{ color: "var(--muted)" }}>
                    目录：{(job.folders || []).join("、") || "-"}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <p className="m-0 text-xs py-10 text-center" style={{ color: "var(--muted)" }}>
              {jobsLoading ? "加载中..." : "暂无一键替换执行记录"}
            </p>
          )}
        </section>
      )}

      {/* Job Detail Report Modal */}
      {selectedJob && (
        <div
          className="fixed inset-0 z-[76] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedJob(null)}
        >
          <div
            className="animate-in w-full max-w-3xl max-h-[84vh] flex flex-col rounded-2xl border p-5 shadow-2xl"
            style={{ background: "var(--surface)", borderColor: "var(--border-strong)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="m-0 text-base font-bold">一键替换报告 #{selectedJob.id}</h3>
                <p className="m-0 text-xs font-mono-num mt-0.5" style={{ color: "var(--muted)" }}>
                  {formatDateTime(selectedJob.started_at)} · 共 {selectedJob.total} 条
                </p>
              </div>
              <button type="button" className="btn btn-subtle btn-sm !p-1" onClick={() => setSelectedJob(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-3">
              {[
                ["all", `全部 (${selectedJob.items.length})`],
                ["replaced", `已替换 (${selectedJob.replaced_count})`],
                ["not_found", `未找到 (${selectedJob.not_found_count})`],
                ["push_failed", `推送失败 (${selectedJob.push_failed_count})`],
                ["error", `错误 (${selectedJob.error_count})`],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setReportFilter(val)}
                  className={`btn btn-sm ${reportFilter === val ? "btn-primary" : "btn-subtle"}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2 pr-1">
              {(reportFilter === "all"
                ? selectedJob.items
                : selectedJob.items.filter((i) => i.status === reportFilter)
              ).map((item) => {
                const meta = STATUS_META[item.status] || { label: item.status, cls: "badge-muted" };
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`badge ${meta.cls}`}>{meta.label}</span>
                        <span className="font-mono-num font-bold">{item.code || item.name}</span>
                      </div>
                      <div className="text-[11px] mt-0.5" style={{ color: "var(--text-secondary)" }}>
                        {item.message}
                      </div>
                    </div>
                    {item.code && item.status !== "replaced" && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm shrink-0"
                        onClick={() =>
                          openMovieDrawer(item.code, {
                            onPushSuccess: () => handleManualReplaced(item),
                          })
                        }
                      >
                        手动查找
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <FolderBrowserModal
        open={browseOpen}
        mode="local"
        title="选择要排查无字幕的文件夹"
        pickLabel="加入排查"
        onClose={() => setBrowseOpen(false)}
        onSelectFolder={({ path }) => {
          setFolders((prev) => (prev.includes(path) ? prev : [...prev, path]));
          setBrowseOpen(false);
        }}
      />
    </div>
  );
}
