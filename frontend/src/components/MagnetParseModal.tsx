import React, { useEffect, useMemo, useState } from "react";
import { CloudUpload, Film, Loader2, X } from "lucide-react";
import { apiJson } from "../lib/api";
import { formatBytes, VIDEO_EXTENSIONS } from "../lib/format";
import type { P115MagnetParseResponse } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";

export interface MagnetParseModalRequest {
  magnet: string;
  code?: string;
  title?: string;
  size?: string;
  target?: "cd2" | "p115";
  onSuccess?: () => void;
}

interface Props {
  request: MagnetParseModalRequest | null;
  onClose: () => void;
}

function splitPath(path: string) {
  const raw = String(path || "").replace(/\\/g, "/");
  const idx = raw.lastIndexOf("/");
  if (idx < 0) return { dir: "", base: raw || "未命名文件" };
  return { dir: raw.slice(0, idx), base: raw.slice(idx + 1) || raw };
}

export function MagnetParseModal({ request, onClose }: Props) {
  const { pushStatus, pushEntries, openPushExistModal, refreshSummary } = useApp();
  const toast = useToast();

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [parsed, setParsed] = useState<P115MagnetParseResponse | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [statusMsg, setStatusMsg] = useState("");
  const [isError, setIsError] = useState(false);

  const target: "cd2" | "p115" =
    request?.target ||
    (pushStatus?.backend === "cd2" ? "cd2" : pushStatus?.p115_ready ? "p115" : "cd2");
  const label = target === "cd2" ? "CD2" : "115";
  const previewOnly = target === "cd2" || parsed?.selectable === false;

  useEffect(() => {
    if (!request?.magnet) return;
    let cancelled = false;
    setLoading(true);
    setParsed(null);
    setSelected(new Set());
    setStatusMsg("正在解析种子文件列表...");
    setIsError(false);

    apiJson<P115MagnetParseResponse>("/api/p115/magnet/parse", {
      method: "POST",
      body: JSON.stringify({ magnet: request.magnet }),
    })
      .then((data) => {
        if (cancelled) return;
        setParsed(data);
        const init = new Set<number>();
        for (const f of data.files || []) {
          if (f.wanted) init.add(f.index);
        }
        setSelected(init);
        if (!data.parsed) {
          setStatusMsg(data.message || "未能列出文件，确认后将整条链接推送");
          setIsError(true);
        } else if (target === "cd2") {
          setStatusMsg("CD2 将整条推送，以下文件列表供确认");
        } else if (data.selectable === false) {
          setStatusMsg(data.message || "当前无法勾选单文件，确认后将整条推送");
        } else {
          setStatusMsg(data.message || "已默认勾选较大视频文件，可调整后推送");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setParsed({
          magnet: request.magnet,
          info_hash: "",
          name: "",
          files: [],
          parsed: false,
          selectable: false,
          message: "",
          folder_cid: "",
          folder_path: "",
        });
        setStatusMsg(err instanceof Error ? `${err.message}，仍可整条推送` : "解析失败，仍可整条推送");
        setIsError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [request, target]);

  const stats = useMemo(() => {
    const files = parsed?.files || [];
    const totalBytes = files.reduce((s, f) => s + (Number(f.size) || 0), 0);
    let selCount = 0;
    let selBytes = 0;
    for (const f of files) {
      if (selected.has(f.index)) {
        selCount += 1;
        selBytes += Number(f.size) || 0;
      }
    }
    return { count: files.length, totalBytes, selCount, selBytes };
  }, [parsed, selected]);

  if (!request) return null;

  const toggleIndex = (idx: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectVideosOnly = () => {
    const next = new Set<number>();
    for (const f of parsed?.files || []) {
      const lower = (f.path || "").toLowerCase();
      if (VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        next.add(f.index);
      }
    }
    setSelected(next);
  };

  const handleConfirm = async () => {
    const files = parsed?.files || [];
    const wanted = previewOnly ? [] : Array.from(selected);
    if (target === "p115" && parsed?.parsed && !previewOnly && files.length && !wanted.length) {
      setStatusMsg("请至少选择一个文件");
      setIsError(true);
      return;
    }

    let incomingTitle = request.title || "";
    let incomingSize = request.size || "";
    if (parsed?.parsed && files.length) {
      const chosen = previewOnly ? files : files.filter((f) => selected.has(f.index));
      const active = chosen.length ? chosen : files;
      const bytes = active.reduce((s, f) => s + (Number(f.size) || 0), 0);
      if (bytes > 0) incomingSize = formatBytes(bytes);
      if (active.length === 1) {
        incomingTitle = splitPath(active[0].path).base || parsed.name || incomingTitle;
      } else if (parsed.name) {
        incomingTitle = `${parsed.name}（${active.length} 个文件）`;
      }
    }

    if (target === "cd2") {
      setSubmitting(true);
      try {
        const ok = await pushEntries({
          entries: [{ code: request.code || "", link: request.magnet, title: incomingTitle, size: incomingSize }],
          onSuccess: request.onSuccess,
        });
        if (ok) onClose();
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // 115 selective push: check local library first
    setSubmitting(true);
    try {
      const lookup = await apiJson<{ groups: import("../lib/types").LibraryGroup[] }>("/api/library/lookup", {
        method: "POST",
        body: JSON.stringify({
          codes: [],
          links: [],
          items: [{ code: request.code || "", link: request.magnet }],
        }),
      }).catch(() => ({ groups: [] }));

      let deleteGroups: import("../lib/types").LibraryGroup[] = [];
      if (lookup.groups?.length) {
        const enriched = lookup.groups.map((g) => ({
          ...g,
          incoming: [{ code: request.code || "", link: request.magnet, title: incomingTitle || request.magnet, size: incomingSize }],
        }));
        const decision = await openPushExistModal({ groups: enriched, totalCount: 1 });
        if (decision.cancelled) return;
        if (decision.skipGroups.length) {
          toast.success(`已跳过本地已存在的资源${request.code ? `（${request.code}）` : ""}`);
          onClose();
          return;
        }
        deleteGroups = decision.deleteGroups;
      }

      const data = await apiJson<{ success: boolean; message: string }>("/api/p115/magnet/push", {
        method: "POST",
        body: JSON.stringify({
          magnet: request.magnet,
          info_hash: parsed?.info_hash || "",
          wanted,
          code: request.code || "",
        }),
      });
      if (!data.success) {
        throw new Error(data.message || "推送 115 失败");
      }
      for (const group of deleteGroups) {
        for (const file of group.files || []) {
          await apiJson("/api/duplicates/delete", {
            method: "POST",
            body: JSON.stringify({ path: file.path }),
          }).catch(() => null);
        }
      }
      toast.success(`115 ${data.message || "推送成功"}`);
      refreshSummary();
      request.onSuccess?.();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "推送失败";
      setStatusMsg(msg);
      setIsError(true);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[78] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="animate-in w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border p-5 shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)", boxShadow: "var(--shadow-modal)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-2">
          <div>
            <h3 className="m-0 text-base font-bold">解析链接并推送到 {label}</h3>
            <p className="m-0 text-xs mt-0.5 font-mono-num" style={{ color: "var(--muted)" }}>
              {target === "p115"
                ? pushStatus?.p115_folder_path
                  ? `保存目录：${pushStatus.p115_folder_path}`
                  : "保存到 115 默认离线目录"
                : "整条任务推送至 CD2"}
            </p>
          </div>
          <button type="button" className="btn btn-subtle btn-sm !p-1" onClick={onClose}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {stats.count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 my-2">
            <div className="flex items-center gap-2 text-xs font-mono-num" style={{ color: "var(--text-secondary)" }}>
              <span className="badge badge-muted">{stats.count} 个文件</span>
              <span className="badge badge-muted">共 {formatBytes(stats.totalBytes) || "0 B"}</span>
              {!previewOnly && (
                <span className="badge badge-hd">
                  已选 {stats.selCount} · {formatBytes(stats.selBytes) || "0 B"}
                </span>
              )}
            </div>
            {!previewOnly && (
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-ghost btn-sm" onClick={selectVideosOnly}>
                  <Film className="w-3.5 h-3.5" />
                  只要视频
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelected(new Set((parsed?.files || []).map((f) => f.index)))}
                >
                  全选
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
                  全不选
                </button>
              </div>
            )}
          </div>
        )}

        <div
          className="flex-1 min-h-0 overflow-y-auto rounded-xl border p-2 my-2 flex flex-col gap-1"
          style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
        >
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs" style={{ color: "var(--muted)" }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              正在解析种子元数据...
            </div>
          ) : parsed?.files?.length ? (
            parsed.files.map((file) => {
              const { dir, base } = splitPath(file.path);
              const checked = selected.has(file.index);
              return (
                <label
                  key={file.index}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg cursor-pointer hover:bg-white/[0.03]"
                >
                  {!previewOnly && (
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleIndex(file.index)}
                      className="accent-amber-500 w-4 h-4 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    {dir && (
                      <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }}>
                        {dir}
                      </div>
                    )}
                    <div className="text-xs break-all leading-snug">{base}</div>
                  </div>
                  <span className="font-mono-num text-xs shrink-0" style={{ color: "var(--accent)" }}>
                    {formatBytes(file.size) || "0 B"}
                  </span>
                </label>
              );
            })
          ) : (
            <p className="text-xs text-center py-8" style={{ color: "var(--muted)" }}>
              {parsed?.parsed ? "种子里没有文件" : "未能列出文件，确认后将整条链接推送"}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p
            className="m-0 text-xs flex-1 min-w-[180px]"
            style={{ color: isError ? "var(--danger)" : "var(--muted)" }}
          >
            {statusMsg}
          </p>
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={loading || submitting}
              onClick={handleConfirm}
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
              {submitting ? "推送中..." : `推送到 ${label}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
