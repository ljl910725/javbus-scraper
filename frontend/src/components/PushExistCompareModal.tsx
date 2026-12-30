import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, HardDrive, CloudDownload, Trash2 } from "lucide-react";
import { formatBytes } from "../lib/format";
import type { LibraryGroup, PushExistDecision } from "../lib/types";

interface PushExistCompareModalProps {
  request: { groups: LibraryGroup[]; totalCount: number } | null;
  onResolve: (decision: PushExistDecision) => void;
}

export function PushExistCompareModal({ request, onResolve }: PushExistCompareModalProps) {
  const groups = request?.groups || [];
  const totalCount = request?.totalCount || 0;

  const [skippedSet, setSkippedSet] = useState<Set<number>>(new Set());
  const [deleteOriginal, setDeleteOriginal] = useState(true);

  useEffect(() => {
    if (!request) return;
    setSkippedSet(new Set(request.groups.map((_, idx) => idx)));
    setDeleteOriginal(true);
  }, [request]);

  const stats = useMemo(() => {
    const effectiveTotal = Math.max(
      totalCount,
      groups.reduce((sum, g) => sum + Math.max(1, (g.incoming || []).length), 0)
    );
    let skippedGroups = 0;
    let skippedTargets = 0;
    let uncheckedGroups = 0;
    groups.forEach((g, idx) => {
      const units = Math.max(1, (g.incoming || []).length);
      if (skippedSet.has(idx)) {
        skippedGroups += 1;
        skippedTargets += units;
      } else {
        uncheckedGroups += 1;
      }
    });
    const pushCount = Math.max(0, effectiveTotal - skippedTargets);
    const deleteCount = deleteOriginal ? uncheckedGroups : 0;
    return { effectiveTotal, skippedGroups, skippedTargets, uncheckedGroups, pushCount, deleteCount };
  }, [groups, totalCount, skippedSet, deleteOriginal]);

  if (!request) return null;

  const allChecked = groups.length > 0 && skippedSet.size === groups.length;
  const toggleAll = (checked: boolean) => {
    setSkippedSet(checked ? new Set(groups.map((_, i) => i)) : new Set());
  };
  const toggleOne = (idx: number) => {
    setSkippedSet((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleCancel = () => {
    onResolve({ cancelled: true, skipGroups: [], deleteGroups: [], keepGroups: [], groups });
  };

  const handleConfirm = () => {
    const skipGroups: LibraryGroup[] = [];
    const uncheckedGroups: LibraryGroup[] = [];
    groups.forEach((g, idx) => {
      if (skippedSet.has(idx)) skipGroups.push(g);
      else uncheckedGroups.push(g);
    });
    onResolve({
      cancelled: false,
      skipGroups,
      deleteGroups: deleteOriginal ? uncheckedGroups : [],
      keepGroups: deleteOriginal ? [] : uncheckedGroups,
      groups,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleCancel}
    >
      <div
        className="animate-in w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl border p-5 shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)", boxShadow: "var(--shadow-modal)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-2">
          <div>
            <h3 className="m-0 text-base font-bold">本地已有同番号</h3>
            <p className="m-0 mt-0.5 text-xs" style={{ color: "var(--muted)" }}>
              已勾选条目将跳过推送；取消勾选将继续推送，可直接对比本地文件与本次待推资源的名称和体积。
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0 select-none px-2.5 py-1.5 rounded-lg border" style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}>
            <input
              type="checkbox"
              checked={allChecked}
              onChange={(e) => toggleAll(e.target.checked)}
              className="accent-amber-500"
            />
            全选跳过
          </label>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 my-3 pr-1">
          {groups.map((group, idx) => {
            const skipped = skippedSet.has(idx);
            const willDelete = !skipped && deleteOriginal;
            return (
              <div
                key={`${group.code}-${idx}`}
                onClick={() => toggleOne(idx)}
                className="rounded-xl border p-3.5 cursor-pointer transition-colors"
                style={{
                  background: skipped
                    ? "var(--bg-elevated)"
                    : willDelete
                      ? "color-mix(in srgb, var(--danger) 7%, var(--bg-elevated))"
                      : "color-mix(in srgb, var(--accent) 7%, var(--bg-elevated))",
                  borderColor: skipped
                    ? "var(--border)"
                    : willDelete
                      ? "color-mix(in srgb, var(--danger) 45%, var(--border))"
                      : "color-mix(in srgb, var(--accent) 45%, var(--border))",
                }}
              >
                <div className="flex items-center gap-2.5 mb-2.5">
                  <input
                    type="checkbox"
                    checked={skipped}
                    onChange={() => toggleOne(idx)}
                    onClick={(e) => e.stopPropagation()}
                    className="accent-amber-500 w-4 h-4"
                  />
                  <span className="font-mono-num font-semibold text-sm">{group.code}</span>
                  <span
                    className={`ml-auto badge ${
                      skipped ? "badge-muted" : willDelete ? "badge-danger" : "badge-hd"
                    }`}
                  >
                    {skipped ? "将跳过" : willDelete ? "删原视频并推送" : "保留原视频并推送"}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-stretch">
                  <div
                    className="rounded-lg p-2.5 border flex flex-col gap-1.5"
                    style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "var(--muted)" }}>
                      <HardDrive className="w-3.5 h-3.5" />
                      本地已有（{group.files.length}）
                    </div>
                    {group.files.map((file) => (
                      <div key={file.path} className="flex flex-col gap-0.5 pt-1 first:pt-0 border-t first:border-t-0" style={{ borderColor: "var(--border)" }}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs break-all leading-snug">{file.name}</span>
                          <span className="font-mono-num text-xs font-semibold shrink-0" style={{ color: "var(--accent)" }}>
                            {formatBytes(file.size) || "0 B"}
                          </span>
                        </div>
                        <span className="font-mono-num text-[11px] break-all" style={{ color: "var(--muted)" }}>
                          {file.path}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div
                    className="rounded-lg p-2.5 border flex flex-col gap-1.5"
                    style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "var(--sky)" }}>
                      <CloudDownload className="w-3.5 h-3.5" />
                      本次待推
                    </div>
                    {(group.incoming || []).length ? (
                      (group.incoming || []).map((inc, i) => (
                        <div key={`${inc.link}-${i}`} className="flex items-baseline justify-between gap-2 pt-1 first:pt-0 border-t first:border-t-0" style={{ borderColor: "var(--border)" }}>
                          <span className="text-xs break-all leading-snug">{inc.title || inc.code || "未命名资源"}</span>
                          <span className="font-mono-num text-xs font-semibold shrink-0" style={{ color: "var(--sky)" }}>
                            {inc.size || "体积未知"}
                          </span>
                        </div>
                      ))
                    ) : (
                      <span className="text-xs" style={{ color: "var(--muted)" }}>
                        未获取到待推资源信息
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-3 border-t flex flex-col gap-2.5" style={{ borderColor: "var(--border)" }}>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              checked={deleteOriginal}
              onChange={(e) => setDeleteOriginal(e.target.checked)}
              className="accent-red-500 w-4 h-4"
            />
            <Trash2 className="w-3.5 h-3.5" style={{ color: deleteOriginal ? "var(--danger)" : "var(--muted)" }} />
            <span>推送未跳过项时删除本地原视频</span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="m-0 text-xs" style={{ color: "var(--text-secondary)" }}>
              {stats.pushCount === 0
                ? `全部 ${stats.effectiveTotal} 项均已勾选跳过，点击「推送」后不会提交任务`
                : stats.deleteCount > 0
                  ? `将推送 ${stats.pushCount} 项（并删除 ${stats.deleteCount} 个本地已有番号的原视频）${stats.skippedTargets ? `，跳过 ${stats.skippedTargets} 项` : ""}`
                  : stats.uncheckedGroups > 0
                    ? `将推送 ${stats.pushCount} 项（保留本地原视频）${stats.skippedTargets ? `，跳过 ${stats.skippedTargets} 项` : ""}`
                    : `将跳过 ${stats.skippedTargets} 项本地已存在资源，推送其余 ${stats.pushCount} 项`}
            </p>
            <div className="flex items-center gap-2 ml-auto">
              <button type="button" className="btn btn-ghost" onClick={handleCancel}>
                取消
              </button>
              <button
                type="button"
                className={`btn ${stats.deleteCount > 0 ? "btn-danger" : "btn-primary"}`}
                onClick={handleConfirm}
              >
                推送
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
