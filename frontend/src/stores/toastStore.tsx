import React, { createContext, useCallback, useContext, useState } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  pushToast: (message: string, type?: ToastType, timeout?: number) => void;
  success: (message: string, timeout?: number) => void;
  error: (message: string, timeout?: number) => void;
  info: (message: string, timeout?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

let nextToastId = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, type: ToastType = "info", timeout = 4200) => {
      const text = String(message || "").trim();
      if (!text) return;
      const id = nextToastId++;
      setItems((prev) => [...prev.slice(-4), { id, type, message: text }]);
      if (timeout > 0) {
        window.setTimeout(() => remove(id), timeout);
      }
    },
    [remove]
  );

  const value: ToastContextValue = {
    pushToast,
    success: (m, t) => pushToast(m, "success", t ?? 3800),
    error: (m, t) => pushToast(m, "error", t ?? 6500),
    info: (m, t) => pushToast(m, "info", t ?? 3800),
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="fixed top-4 right-4 z-[90] flex flex-col gap-2.5 w-[min(380px,calc(100vw-2rem))] pointer-events-none"
        aria-live="polite"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className="pointer-events-auto animate-in flex items-start gap-2.5 px-3.5 py-3 rounded-xl border shadow-xl backdrop-blur-md"
            style={{
              background: "color-mix(in srgb, var(--surface) 94%, transparent)",
              borderColor:
                item.type === "error"
                  ? "color-mix(in srgb, var(--danger) 45%, var(--border))"
                  : item.type === "success"
                    ? "color-mix(in srgb, var(--emerald) 45%, var(--border))"
                    : "var(--border-strong)",
            }}
          >
            <span className="mt-0.5 shrink-0">
              {item.type === "success" ? (
                <CheckCircle2 className="w-4 h-4" style={{ color: "var(--emerald)" }} />
              ) : item.type === "error" ? (
                <AlertCircle className="w-4 h-4" style={{ color: "var(--danger)" }} />
              ) : (
                <Info className="w-4 h-4" style={{ color: "var(--accent)" }} />
              )}
            </span>
            <p className="flex-1 m-0 text-[13px] leading-relaxed break-words">{item.message}</p>
            <button
              type="button"
              onClick={() => remove(item.id)}
              className="p-0.5 rounded-md opacity-60 hover:opacity-100 cursor-pointer bg-transparent border-0 text-current"
              aria-label="关闭通知"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
