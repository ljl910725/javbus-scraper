import React, { useEffect, useState } from "react";
import { FolderSearch, Save, X } from "lucide-react";
import { apiJson } from "../lib/api";
import type { SubtitleItem } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { FolderBrowserModal } from "./FolderBrowserModal";

export interface SubtitleSaveRequest {
  code: string;
  item: SubtitleItem;
}

interface Props {
  request: SubtitleSaveRequest | null;
  onClose: () => void;
}

export function SubtitleSaveModal({ request, onClose }: Props) {
  const { subtitleSaveDir, setSubtitleSaveDir } = useApp();
  const toast = useToast();

  const [filename, setFilename] = useState("");
  const [targetDir, setTargetDir] = useState("");
  const [browseOpen, setBrowseOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!request) return;
    const safeCode = (request.code || "subtitle").trim().toUpperCase();
    const lang = (request.item.language_code || "zh").trim().toLowerCase();
    setFilename(`${safeCode}.${lang}.srt`);
    setTargetDir(subtitleSaveDir || "");
    setError("");
  }, [request, subtitleSaveDir]);

  if (!request) return null;

  const handleSave = async () => {
    if (!targetDir.trim()) {
      setError("请先选择保存目录");
      return;
    }
    if (!filename.trim()) {
      setError("请填写字幕文件名");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await apiJson<{ path: string }>("/api/subtitles/save", {
        method: "POST",
        body: JSON.stringify({
          provider: request.item.provider,
          sub_id: request.item.sub_id,
          rev_id: request.item.rev_id || "",
          detail_url: request.item.detail_url,
          code: request.code,
          language_code: request.item.language_code || "",
          target_dir: targetDir.trim(),
          filename: filename.trim(),
        }),
      });
      setSubtitleSaveDir(targetDir.trim());
      toast.success(`字幕已保存至 ${res.path}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[79] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          className="animate-in w-full max-w-lg rounded-2xl border p-5 shadow-2xl"
          style={{ background: "var(--surface)", borderColor: "var(--border-strong)", boxShadow: "var(--shadow-modal)" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="m-0 text-base font-bold">保存外挂字幕到 NAS</h3>
              <p className="m-0 text-xs mt-0.5 truncate" style={{ color: "var(--muted)" }}>
                {request.item.title || request.code}
              </p>
            </div>
            <button type="button" className="btn btn-subtle btn-sm !p-1" onClick={onClose}>
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col gap-3.5">
            <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              保存目录
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  className="studio-input font-mono-num text-xs"
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  placeholder="点击右侧浏览选择 NAS 目录或匹配视频"
                />
                <button type="button" className="btn btn-ghost shrink-0" onClick={() => setBrowseOpen(true)}>
                  <FolderSearch className="w-4 h-4" />
                  浏览/匹配
                </button>
              </div>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              字幕文件名
              <input
                type="text"
                className="studio-input font-mono-num text-xs"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="SSNI-730.zh.srt"
              />
            </label>

            {error && (
              <div className="text-xs px-3 py-2 rounded-lg" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 mt-1">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
                <Save className="w-3.5 h-3.5" />
                {saving ? "保存中..." : "保存到目录"}
              </button>
            </div>
          </div>
        </div>
      </div>

      <FolderBrowserModal
        open={browseOpen}
        mode="local"
        title="选择保存目录或匹配同名视频"
        initialPath={targetDir}
        allowFileMatch
        pickLabel="选为目录"
        onClose={() => setBrowseOpen(false)}
        onSelectFolder={({ path }) => {
          setTargetDir(path);
          setBrowseOpen(false);
        }}
        onMatchVideoFile={({ parentDir, srtName }) => {
          setTargetDir(parentDir);
          setFilename(srtName);
          setBrowseOpen(false);
        }}
      />
    </>
  );
}
