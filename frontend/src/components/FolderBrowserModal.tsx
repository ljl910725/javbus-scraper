import React, { useEffect, useState } from "react";
import { ArrowUp, Folder, FolderOpen, FileVideo, FileText, Search, X, Check } from "lucide-react";
import { apiJson } from "../lib/api";
import { formatBytes, subtitleFilenameFromVideo } from "../lib/format";
import type { SubtitleBrowseFile, SubtitleBrowseResponse } from "../lib/types";

export interface FolderBrowserProps {
  open: boolean;
  mode: "local" | "cd2" | "p115";
  title?: string;
  initialPath?: string;
  initialCid?: string;
  cd2Payload?: Record<string, unknown>;
  allowFileMatch?: boolean;
  pickLabel?: string;
  onClose: () => void;
  onSelectFolder: (picked: { path: string; name?: string; cid?: string }) => void;
  onMatchVideoFile?: (file: { parentDir: string; fileName: string; srtName: string }) => void;
}

export function FolderBrowserModal({
  open,
  mode,
  title = "选择文件夹",
  initialPath = "",
  initialCid = "0",
  cd2Payload,
  allowFileMatch = false,
  pickLabel = "选择此目录",
  onClose,
  onSelectFolder,
  onMatchVideoFile,
}: FolderBrowserProps) {
  const [currentPath, setCurrentPath] = useState("");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [currentCid, setCurrentCid] = useState("0");
  const [parentCid, setParentCid] = useState<string | null>(null);
  const [folders, setFolders] = useState<{ name: string; path?: string; cid?: string; can_offline?: boolean }[]>([]);
  const [files, setFiles] = useState<SubtitleBrowseFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SubtitleBrowseFile[] | null>(null);
  const [searching, setSearching] = useState(false);

  const loadLocal = async (path: string) => {
    setLoading(true);
    setError("");
    setSearchResults(null);
    try {
      const qs = path ? `?path=${encodeURIComponent(path)}` : "";
      const data = await apiJson<SubtitleBrowseResponse>(`/api/subtitles/browse${qs}`);
      setCurrentPath(data.current_path || "");
      setParentPath(data.parent_path ?? null);
      setFolders(data.folders || []);
      setFiles(data.files || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载目录失败");
      setFolders([]);
      setFiles([]);
    } finally {
      setLoading(false);
    }
  };

  const loadCd2 = async (path: string) => {
    setLoading(true);
    setError("");
    try {
      const data = await apiJson<{
        current_path: string;
        parent_path: string | null;
        folders: { name: string; path: string; can_offline: boolean }[];
      }>("/api/cd2/folders", {
        method: "POST",
        body: JSON.stringify({ ...(cd2Payload || {}), path: path || "/" }),
      });
      setCurrentPath(data.current_path || "/");
      setParentPath(data.parent_path ?? null);
      setFolders(data.folders || []);
      setFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载 CD2 目录失败");
      setFolders([]);
    } finally {
      setLoading(false);
    }
  };

  const loadP115 = async (cid: string) => {
    setLoading(true);
    setError("");
    try {
      const data = await apiJson<{
        current_cid: string;
        current_path: string;
        parent_cid: string | null;
        folders: { name: string; cid: string }[];
      }>(`/api/p115/folders?cid=${encodeURIComponent(cid || "0")}`);
      setCurrentCid(data.current_cid || "0");
      setParentCid(data.parent_cid ?? null);
      setCurrentPath(data.current_path || "/");
      setFolders(data.folders || []);
      setFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载 115 目录失败，请先保存有效 Cookie");
      setFolders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setSearchQuery("");
    setSearchResults(null);
    if (mode === "local") loadLocal(initialPath);
    else if (mode === "cd2") loadCd2(initialPath || "/");
    else loadP115(initialCid || "0");
  }, [open, mode, initialPath, initialCid]);

  if (!open) return null;

  const handleUp = () => {
    if (mode === "local" && parentPath !== null) loadLocal(parentPath);
    else if (mode === "cd2" && parentPath) loadCd2(parentPath);
    else if (mode === "p115" && parentCid !== null) loadP115(parentCid);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setError("请输入至少 2 个字符");
      return;
    }
    setSearching(true);
    setError("");
    try {
      const data = await apiJson<{ results: SubtitleBrowseFile[] }>(
        `/api/subtitles/search-files?q=${encodeURIComponent(q)}`
      );
      setSearchResults(data.results || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "搜索失败");
    } finally {
      setSearching(false);
    }
  };

  const canGoUp = mode === "p115" ? parentCid !== null : parentPath !== null;

  return (
    <div
      className="fixed inset-0 z-[82] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="animate-in w-full max-w-2xl max-h-[84vh] flex flex-col rounded-2xl border p-5 shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)", boxShadow: "var(--shadow-modal)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <h3 className="m-0 text-base font-bold">{title}</h3>
          <button type="button" className="btn btn-subtle btn-sm !p-1" onClick={onClose}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-3">
          <button type="button" className="btn btn-ghost btn-sm" disabled={!canGoUp || loading} onClick={handleUp}>
            <ArrowUp className="w-3.5 h-3.5" />
            上级目录
          </button>
          <div
            className="flex-1 min-w-[140px] font-mono-num text-xs px-3 py-1.5 rounded-lg border truncate"
            style={{ background: "var(--bg-elevated)", borderColor: "var(--border)", color: "var(--text-secondary)" }}
            title={currentPath || "挂载根目录"}
          >
            {currentPath || "挂载根目录"}
          </div>
          {(mode === "local" || mode === "p115") && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={mode === "local" && !currentPath}
              onClick={() => {
                onSelectFolder({
                  path: currentPath || "/",
                  name: (currentPath || "/").split("/").filter(Boolean).pop() || "/",
                  cid: mode === "p115" ? currentCid : undefined,
                });
              }}
            >
              <Check className="w-3.5 h-3.5" />
              使用当前目录
            </button>
          )}
        </div>

        {mode === "local" && allowFileMatch && (
          <form onSubmit={handleSearch} className="flex items-center gap-2 mb-3">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--muted)" }} />
              <input
                type="text"
                className="studio-input !pl-8 !py-1.5 text-xs"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="递归搜索视频文件名，如 SSNI-730 或 .mp4"
              />
            </div>
            <button type="submit" className="btn btn-ghost btn-sm" disabled={searching}>
              {searching ? "搜索中..." : "搜索"}
            </button>
            {searchResults !== null && (
              <button type="button" className="btn btn-subtle btn-sm" onClick={() => setSearchResults(null)}>
                返回目录
              </button>
            )}
          </form>
        )}

        {error && (
          <div className="text-xs px-3 py-2 rounded-lg mb-2.5" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
            {error}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 pr-1">
          {loading ? (
            <p className="text-xs text-center py-8" style={{ color: "var(--muted)" }}>
              正在读取目录...
            </p>
          ) : searchResults !== null ? (
            searchResults.length ? (
              searchResults.map((file) => {
                const srt = subtitleFilenameFromVideo(file.name);
                return (
                  <div
                    key={file.path}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {file.is_video ? (
                          <FileVideo className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
                        ) : (
                          <FileText className="w-4 h-4 shrink-0" style={{ color: "var(--muted)" }} />
                        )}
                        <span className="text-xs font-medium truncate">{file.name}</span>
                        {file.size && (
                          <span className="font-mono-num text-[11px] shrink-0" style={{ color: "var(--muted)" }}>
                            {formatBytes(file.size)}
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num text-[11px] truncate mt-0.5" style={{ color: "var(--muted)" }}>
                        {file.parent_dir}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => loadLocal(file.parent_dir)}
                      >
                        定位
                      </button>
                      {onMatchVideoFile && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            onMatchVideoFile({ parentDir: file.parent_dir, fileName: file.name, srtName: srt })
                          }
                        >
                          匹配同名
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-center py-8" style={{ color: "var(--muted)" }}>
                未找到匹配文件
              </p>
            )
          ) : (
            <>
              {folders.map((folder, i) => {
                const fullPath =
                  mode === "p115"
                    ? currentPath === "/"
                      ? `/${folder.name}`
                      : `${currentPath.replace(/\/$/, "")}/${folder.name}`
                    : folder.path || "";
                const canPick = mode === "cd2" ? Boolean(folder.can_offline) : true;
                return (
                  <div
                    key={`${fullPath || folder.cid}-${i}`}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border hover:border-amber-500/40 transition-colors"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                  >
                    <button
                      type="button"
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left bg-transparent border-0 text-current cursor-pointer p-0"
                      onClick={() => {
                        if (mode === "local") loadLocal(folder.path || "");
                        else if (mode === "cd2") loadCd2(folder.path || "/");
                        else loadP115(folder.cid || "0");
                      }}
                    >
                      <Folder className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold truncate">{folder.name}</span>
                          {mode === "cd2" && (
                            <span className={`badge ${folder.can_offline ? "badge-sub" : "badge-muted"}`}>
                              {folder.can_offline ? "可离线" : "普通"}
                            </span>
                          )}
                        </div>
                        <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }}>
                          {mode === "p115" ? `cid=${folder.cid}` : fullPath}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        className="btn btn-subtle btn-sm"
                        onClick={() => {
                          if (mode === "local") loadLocal(folder.path || "");
                          else if (mode === "cd2") loadCd2(folder.path || "/");
                          else loadP115(folder.cid || "0");
                        }}
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        进入
                      </button>
                      {canPick && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            onSelectFolder({
                              path: fullPath,
                              name: folder.name,
                              cid: folder.cid,
                            })
                          }
                        >
                          {pickLabel}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {allowFileMatch &&
                files.map((file) => {
                  const srt = subtitleFilenameFromVideo(file.name);
                  return (
                    <div
                      key={file.path}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border"
                      style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {file.is_video ? (
                          <FileVideo className="w-4 h-4 shrink-0" style={{ color: "var(--sky)" }} />
                        ) : (
                          <FileText className="w-4 h-4 shrink-0" style={{ color: "var(--muted)" }} />
                        )}
                        <span className="text-xs truncate">{file.name}</span>
                        {file.size && (
                          <span className="font-mono-num text-[11px] shrink-0" style={{ color: "var(--muted)" }}>
                            {formatBytes(file.size)}
                          </span>
                        )}
                      </div>
                      {onMatchVideoFile && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm shrink-0"
                          onClick={() =>
                            onMatchVideoFile({
                              parentDir: file.parent_dir || currentPath,
                              fileName: file.name,
                              srtName: srt,
                            })
                          }
                        >
                          匹配同名 .srt
                        </button>
                      )}
                    </div>
                  );
                })}

              {!folders.length && (!allowFileMatch || !files.length) && (
                <p className="text-xs text-center py-8" style={{ color: "var(--muted)" }}>
                  当前目录为空
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
