import React from "react";
import { FolderDown, X } from "lucide-react";
import type { PushFolderInfo } from "../lib/types";

interface PushFolderSelectModalProps {
  folders: PushFolderInfo[] | null;
  onSelect: (folderId: string | null) => void;
}

export function PushFolderSelectModal({ folders, onSelect }: PushFolderSelectModalProps) {
  if (!folders) return null;
  return (
    <div
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => onSelect(null)}
    >
      <div
        className="animate-in w-full max-w-md rounded-2xl border p-5 shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)", boxShadow: "var(--shadow-modal)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="m-0 text-base font-bold">选择 CD2 推送目录</h3>
            <p className="m-0 text-xs mt-0.5" style={{ color: "var(--muted)" }}>
              请选择本次离线任务保存的目标目录
            </p>
          </div>
          <button type="button" className="btn btn-subtle btn-sm !p-1" onClick={() => onSelect(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {folders.map((folder) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => onSelect(folder.id)}
              className="flex items-center gap-3 w-full text-left px-3.5 py-3 rounded-xl border cursor-pointer transition-colors hover:border-amber-500/60"
              style={{ background: "var(--bg-elevated)", borderColor: "var(--border)", color: "var(--text)" }}
            >
              <span
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                <FolderDown className="w-4 h-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold truncate">{folder.name}</div>
                <div className="font-mono-num text-xs truncate" style={{ color: "var(--muted)" }}>
                  {folder.path}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
