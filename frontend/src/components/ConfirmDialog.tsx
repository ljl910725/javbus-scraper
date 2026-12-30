import React from "react";
import { AlertTriangle, X } from "lucide-react";

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface ConfirmDialogProps {
  options: ConfirmOptions | null;
  onResolve: (accepted: boolean) => void;
}

export function ConfirmDialog({ options, onResolve }: ConfirmDialogProps) {
  if (!options) return null;
  return (
    <div
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => onResolve(false)}
    >
      <div
        className="animate-in w-full max-w-md rounded-2xl border p-5 shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)", boxShadow: "var(--shadow-modal)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            {options.danger && (
              <span
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: "var(--danger-soft)", color: "var(--danger)" }}
              >
                <AlertTriangle className="w-4 h-4" />
              </span>
            )}
            <h3 className="m-0 text-base font-semibold">{options.title || "请确认"}</h3>
          </div>
          <button
            type="button"
            onClick={() => onResolve(false)}
            className="btn btn-subtle btn-sm !p-1"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p
          className="m-0 mb-5 text-sm leading-relaxed whitespace-pre-wrap max-h-[50vh] overflow-y-auto"
          style={{ color: "var(--text-secondary)" }}
        >
          {options.message}
        </p>
        <div className="flex items-center justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => onResolve(false)}>
            {options.cancelText || "取消"}
          </button>
          <button
            type="button"
            className={`btn ${options.danger ? "btn-danger" : "btn-primary"}`}
            onClick={() => onResolve(true)}
          >
            {options.confirmText || "确定"}
          </button>
        </div>
      </div>
    </div>
  );
}
