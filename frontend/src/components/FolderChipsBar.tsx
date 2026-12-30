import React from "react";
import { Folder, FolderPlus, X } from "lucide-react";

interface FolderChipsBarProps {
  folders: string[];
  disabled?: boolean;
  onAddClick: () => void;
  onRemove: (path: string) => void;
  onClear: () => void;
  actions?: React.ReactNode;
}

export function FolderChipsBar({
  folders,
  disabled = false,
  onAddClick,
  onRemove,
  onClear,
  actions,
}: FolderChipsBarProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {folders.length ? (
          folders.map((path) => (
            <span
              key={path}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono-num"
              style={{ background: "var(--bg-elevated)", borderColor: "var(--border-strong)" }}
            >
              <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent)" }} />
              <span className="max-w-[260px] truncate" title={path}>
                {path}
              </span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onRemove(path)}
                  className="p-0.5 rounded hover:bg-white/10 bg-transparent border-0 text-current cursor-pointer"
                  aria-label="移除目录"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))
        ) : (
          <span className="text-xs" style={{ color: "var(--muted)" }}>
            暂未选择目录，请点击「选择文件夹」添加需要扫描的路径
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={onAddClick}>
          <FolderPlus className="w-3.5 h-3.5" />
          选择文件夹
        </button>
        {folders.length > 0 && (
          <button type="button" className="btn btn-subtle btn-sm" disabled={disabled} onClick={onClear}>
            清空已选
          </button>
        )}
        <div className="flex flex-wrap items-center gap-2 ml-auto">{actions}</div>
      </div>
    </div>
  );
}
