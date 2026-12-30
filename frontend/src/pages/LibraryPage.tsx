import React, { useCallback, useEffect, useState } from "react";
import {
  Copy,
  Database,
  FolderPlus,
  HardDrive,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { apiJson } from "../lib/api";
import { copyText, formatBytes } from "../lib/format";
import { streamSseJson } from "../lib/sse";
import type { LibraryOverview } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { FolderBrowserModal } from "../components/FolderBrowserModal";

export function LibraryPage() {
  const { user, summary, openLoginModal, openMovieDrawer, confirm, refreshSummary } = useApp();
  const toast = useToast();

  const [data, setData] = useState<LibraryOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [scanningPath, setScanningPath] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<{ scanned: number; added: number; current: string } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const overview = await apiJson<LibraryOverview>("/api/library");
      setData(overview);
      refreshSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载本地片库失败");
    } finally {
      setLoading(false);
    }
  }, [user, refreshSummary, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) {
    return (
      <div className="studio-card p-10 text-center flex flex-col items-center gap-3">
        <p className="m-0 text-sm" style={{ color: "var(--muted)" }}>
          请先登录后管理本地番号库
        </p>
        <button type="button" className="btn btn-primary" onClick={openLoginModal}>
          立即登录
        </button>
      </div>
    );
  }

  const handleAddFolder = async (path: string) => {
    setBrowseOpen(false);
    try {
      const overview = await apiJson<LibraryOverview>("/api/library/paths", {
        method: "POST",
        body: JSON.stringify({ path }),
      });
      setData(overview);
      toast.success(`已添加监控目录：${path}`);
      refreshSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "添加目录失败");
    }
  };

  const handleRemoveFolder = async (path: string) => {
    const ok = await confirm({
      title: "移出片库目录",
      message: `确定从本地番号库移出以下目录？\n${path}\n（仅移除索引记录，不会删除磁盘上的视频文件）`,
      confirmText: "移出",
    });
    if (!ok) return;
    try {
      const overview = await apiJson<LibraryOverview>(
        `/api/library/paths?path=${encodeURIComponent(path)}`,
        { method: "DELETE" }
      );
      setData(overview);
      toast.success("已移出目录");
      refreshSummary();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移出失败");
    }
  };

  const handleScan = async (path: string) => {
    setScanningPath(path);
    setScanProgress({ scanned: 0, added: 0, current: path });
    try {
      let addedCount = 0;
      let dupCount = 0;
      await streamSseJson("/api/library/scan/stream", { path }, (ev) => {
        if (ev.type === "progress") {
          setScanProgress({
            scanned: Number(ev.scanned) || 0,
            added: Number(ev.added) || 0,
            current: String(ev.current || ""),
          });
        } else if (ev.type === "done") {
          const res = (ev.result as { added?: number; duplicates?: unknown[] }) || {};
          addedCount = Number(res.added) || 0;
          dupCount = Array.isArray(res.duplicates) ? res.duplicates.length : 0;
        } else if (ev.type === "error") {
          throw new Error(String(ev.message || "扫描失败"));
        }
      });
      await load();
      toast.success(`扫描完成：新入库 ${addedCount} 条${dupCount ? `，发现 ${dupCount} 组重复番号` : ""}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "扫描失败");
    } finally {
      setScanningPath(null);
      setScanProgress(null);
    }
  };

  const handleDeleteFile = async (path: string, name: string) => {
    const ok = await confirm({
      title: "删除本地视频",
      message: `删除后不可恢复，确定删除：\n${name}\n${path}`,
      confirmText: "确认删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson("/api/duplicates/delete", {
        method: "POST",
        body: JSON.stringify({ path }),
      });
      toast.success(`已删除 ${name}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  const paths = data?.paths || [];
  const duplicates = data?.duplicates || [];
  const daily = data?.daily || {};

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "已索引视频", value: String(summary?.library_videos ?? paths.reduce((s, p) => s + p.count, 0)) },
          { label: "独立番号", value: String(summary?.library_codes ?? "-") },
          { label: "片库总占用", value: formatBytes(summary?.library_bytes) || "0 B" },
          { label: "库内重复番号", value: String(duplicates.length), danger: duplicates.length > 0 },
        ].map((kpi) => (
          <div key={kpi.label} className="studio-card p-4">
            <div className="text-xs" style={{ color: "var(--muted)" }}>
              {kpi.label}
            </div>
            <div
              className="font-mono-num text-xl font-bold mt-1"
              style={{ color: kpi.danger ? "var(--danger)" : "var(--text)" }}
            >
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Monitored Folders */}
      <section className="studio-card p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4" style={{ color: "var(--accent)" }} />
              <h2 className="m-0 text-sm font-bold">监控目录</h2>
            </div>
            <p className="m-0 text-xs mt-1" style={{ color: "var(--muted)" }}>
              {daily.at
                ? `每日自动核对上次执行：${daily.at}（新增 ${daily.added || 0}，清理失效 ${daily.removed || 0}）`
                : "每日后台自动核对新增与失效文件，推送前会自动查重对比。"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-ghost btn-sm" disabled={loading} onClick={load}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setBrowseOpen(true)}>
              <FolderPlus className="w-3.5 h-3.5" />
              添加目录
            </button>
          </div>
        </div>

        {scanProgress && (
          <div
            className="rounded-xl border p-3.5 flex flex-col gap-1.5"
            style={{ background: "var(--bg-elevated)", borderColor: "var(--accent)" }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 font-medium">
                <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: "var(--accent)" }} />
                正在批量入库扫描：{scanningPath}
              </span>
              <span className="font-mono-num" style={{ color: "var(--accent)" }}>
                已扫描 {scanProgress.scanned} · 新增 {scanProgress.added}
              </span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }}>
              <div className="h-full rounded-full progress-indeterminate" style={{ background: "var(--accent)" }} />
            </div>
            <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }}>
              {scanProgress.current}
            </div>
          </div>
        )}

        {paths.length ? (
          <div className="flex flex-col gap-2">
            {paths.map((item) => (
              <div
                key={item.path}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <HardDrive className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
                  <div className="min-w-0">
                    <div className="font-mono-num text-xs font-semibold truncate">{item.path}</div>
                    <div className="font-mono-num text-[11px]" style={{ color: "var(--muted)" }}>
                      已索引 {item.count || 0} 个视频
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={Boolean(scanningPath)}
                    onClick={() => handleScan(item.path)}
                  >
                    {scanningPath === item.path ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    扫描追加
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={Boolean(scanningPath)}
                    onClick={() => handleRemoveFolder(item.path)}
                  >
                    移出
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-xs" style={{ color: "var(--muted)" }}>
            还没有配置本地片库目录，点击右上角「添加目录」开始建立索引
          </div>
        )}
      </section>

      {/* Duplicate Codes inside Library */}
      <section className="studio-card p-5 flex flex-col gap-3">
        <h2 className="m-0 text-sm font-bold">库内重复番号（{duplicates.length} 组）</h2>
        {duplicates.length ? (
          <div className="flex flex-col gap-3">
            {duplicates.map((group) => (
              <div
                key={`${group.code}-${group.part || ""}`}
                className="rounded-xl border p-3.5 flex flex-col gap-2"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openMovieDrawer(group.code)}
                      className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md border-0 cursor-pointer"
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
                  <span className="badge badge-danger">{group.files.length} 个文件</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {group.files.map((file) => (
                    <div
                      key={file.path}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border"
                      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium break-all">{file.name}</span>
                          <span className="font-mono-num text-xs font-semibold shrink-0" style={{ color: "var(--accent)" }}>
                            {formatBytes(file.size) || "0 B"}
                          </span>
                        </div>
                        <div className="font-mono-num text-[11px] break-all" style={{ color: "var(--muted)" }}>
                          {file.path}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm shrink-0"
                        onClick={() => handleDeleteFile(file.path, file.name)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        删除
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 text-xs py-6 text-center" style={{ color: "var(--muted)" }}>
            当前片库没有重复番号
          </p>
        )}
      </section>

      <FolderBrowserModal
        open={browseOpen}
        mode="local"
        title="添加本地片库目录"
        pickLabel="加入片库"
        onClose={() => setBrowseOpen(false)}
        onSelectFolder={({ path }) => handleAddFolder(path)}
      />
    </div>
  );
}
