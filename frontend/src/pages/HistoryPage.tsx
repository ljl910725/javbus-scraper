import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Search,
  XCircle,
} from "lucide-react";
import { apiJson } from "../lib/api";
import { copyText, formatDateTime } from "../lib/format";
import type { PushHistoryItem, PushHistoryResponse } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";

export function HistoryPage() {
  const { user, openLoginModal, openMovieDrawer, pushEntries } = useApp();
  const toast = useToast();

  const [items, setItems] = useState<PushHistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [backend, setBackend] = useState("");
  const [offset, setOffset] = useState(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const limit = 30;

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (backend) params.set("backend", backend);
      const data = await apiJson<PushHistoryResponse>(`/api/push/history?${params}`);
      setItems(data.items || []);
      setTotal(data.total ?? data.items.length);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载推送历史失败");
    } finally {
      setLoading(false);
    }
  }, [user, offset, q, status, backend, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) {
    return (
      <div className="studio-card p-10 text-center flex flex-col items-center gap-3">
        <p className="m-0 text-sm" style={{ color: "var(--muted)" }}>
          请先登录后查看推送历史记录
        </p>
        <button type="button" className="btn btn-primary" onClick={openLoginModal}>
          立即登录
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="studio-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--muted)" }} />
          <input
            type="text"
            className="studio-input !pl-9 !py-1.5 text-xs"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="搜索番号、标题或错误信息..."
          />
        </div>

        <div className="flex items-center gap-1.5">
          {[
            ["", "全部状态"],
            ["success", "成功"],
            ["failed", "失败"],
          ].map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                setStatus(val);
                setOffset(0);
              }}
              className={`btn btn-sm ${status === val ? "btn-primary" : "btn-subtle"}`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          className="studio-input !w-auto !py-1.5 text-xs"
          value={backend}
          onChange={(e) => {
            setBackend(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">全部后端</option>
          <option value="cd2">CD2</option>
          <option value="p115">115</option>
        </select>

        <button type="button" className="btn btn-ghost btn-sm" disabled={loading} onClick={load}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          刷新
        </button>
      </section>

      {items.length ? (
        <div className="flex flex-col gap-2.5">
          {items.map((item) => (
            <article key={item.id} className="studio-card p-4 flex flex-col gap-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {item.success ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "var(--emerald)" }} />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" style={{ color: "var(--danger)" }} />
                  )}
                  {item.code && (
                    <button
                      type="button"
                      onClick={() => openMovieDrawer(item.code)}
                      className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md border-0 cursor-pointer"
                      style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                    >
                      {item.code}
                    </button>
                  )}
                  <span className="text-sm font-semibold break-all">
                    {item.magnet_title || item.code || "磁力推送"}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`badge ${item.success ? "badge-sub" : "badge-danger"}`}>
                    {item.success ? "成功" : "失败"}
                  </span>
                  {item.backend && <span className="badge badge-muted uppercase">{item.backend}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono-num" style={{ color: "var(--muted)" }}>
                <span>{formatDateTime(item.created_at)}</span>
                {(item.folder_name || item.folder_path) && (
                  <span>
                    目标：{item.folder_name ? `${item.folder_name} (${item.folder_path})` : item.folder_path}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span
                  className="text-xs truncate flex-1"
                  style={{ color: item.success ? "var(--text-secondary)" : "var(--danger)" }}
                >
                  {item.message || (item.success ? "推送成功" : "推送失败")}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!item.success && item.message && (
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      onClick={() => setExpandedId(expandedId === item.id ? null : item.id)}
                    >
                      {expandedId === item.id ? "收起原因" : "详细错误"}
                    </button>
                  )}
                  {item.code && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => openMovieDrawer(item.code)}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      详情
                    </button>
                  )}
                  {item.magnet_link && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={async () => {
                          await copyText(item.magnet_link);
                          toast.success("已复制链接");
                        }}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {!item.success && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            pushEntries({
                              entries: [
                                {
                                  code: item.code || "",
                                  link: item.magnet_link,
                                  title: item.magnet_title || item.code || "",
                                  size: "",
                                },
                              ],
                              onSuccess: () => load(),
                            })
                          }
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          重试
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {expandedId === item.id && (
                <pre
                  className="m-0 mt-1 p-3 rounded-xl text-xs font-mono-num whitespace-pre-wrap break-all overflow-x-auto"
                  style={{ background: "var(--bg-elevated)", color: "var(--danger)" }}
                >
                  {item.message}
                </pre>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="studio-card py-14 text-center text-sm" style={{ color: "var(--muted)" }}>
          {loading ? "加载中..." : "暂无匹配的推送记录"}
        </div>
      )}

      {total > limit && (
        <div className="flex items-center justify-between text-xs font-mono-num" style={{ color: "var(--muted)" }}>
          <span>
            共 {total} 条 · 当前显示 {offset + 1} - {Math.min(offset + items.length, total)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={offset <= 0}
              onClick={() => setOffset((o) => Math.max(0, o - limit))}
            >
              上一页
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={offset + limit >= total}
              onClick={() => setOffset((o) => o + limit)}
            >
              下一页
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
