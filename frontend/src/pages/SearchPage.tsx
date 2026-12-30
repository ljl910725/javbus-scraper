import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  CloudUpload,
  Copy,
  Grid2x2,
  List,
  Loader2,
  RotateCcw,
  Search,
  Square,
  SquareX,
  Subtitles,
  X,
} from "lucide-react";
import { apiJson, proxyCoverUrl } from "../lib/api";
import {
  copyText,
  movieToListItem,
  parseBatchCodes,
} from "../lib/format";
import { streamSseJson } from "../lib/sse";
import type { BatchError, MovieInfo, PushEntry, SearchListItem } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { PrivacyImage } from "../components/PrivacyImage";

const FILTER_OPTIONS = [
  { value: "all", label: "全部" },
  { value: "ultra", label: "4K / UHD" },
  { value: "hd", label: "HD" },
  { value: "subtitle", label: "有字幕" },
  { value: "full_tags", label: "画质 + 字幕" },
  { value: "has_magnet", label: "有磁力" },
  { value: "no_magnet", label: "无磁力" },
];

const SORT_OPTIONS = [
  { value: "input", label: "输入顺序" },
  { value: "date_desc", label: "发行日期：新 → 旧" },
  { value: "date_asc", label: "发行日期：旧 → 新" },
  { value: "quality_desc", label: "画质优先" },
  { value: "code_asc", label: "番号：A → Z" },
];

const PAGE_SIZES = [10, 20, 30, 50, 100];

function qualityScore(item: SearchListItem): number {
  return (item.has_ultra ? 100 : 0) + (item.has_hd ? 50 : 0) + (item.has_subtitle ? 10 : 0);
}

function matchesFilter(item: SearchListItem, filter: string): boolean {
  switch (filter) {
    case "ultra":
      return item.has_ultra;
    case "hd":
      return item.has_hd && !item.has_ultra;
    case "subtitle":
      return item.has_subtitle;
    case "full_tags":
      return (item.has_hd || item.has_ultra) && item.has_subtitle;
    case "has_magnet":
      return Boolean(item.best_magnet_link);
    case "no_magnet":
      return !item.best_magnet_link;
    default:
      return true;
  }
}

export function SearchPage() {
  const {
    user,
    config,
    pushStatus,
    openMovieDrawer,
    openMagnetParseModal,
    pushEntries,
    movieCacheRef,
  } = useApp();
  const toast = useToast();

  const [mode, setMode] = useState<"exact" | "fuzzy">("exact");
  const [codesText, setCodesText] = useState("");
  const [fuzzyQuery, setFuzzyQuery] = useState("");
  const [downloadCover, setDownloadCover] = useState(false);

  const [results, setResults] = useState<SearchListItem[]>([]);
  const [errors, setErrors] = useState<BatchError[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);

  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("input");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState(1);

  const [bulkMode, setBulkMode] = useState(false);
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (config?.results_page_size && PAGE_SIZES.includes(config.results_page_size)) {
      setPageSize(config.results_page_size);
    }
  }, [config?.results_page_size]);

  const parsedCodes = useMemo(() => parseBatchCodes(codesText), [codesText]);

  const processed = useMemo(() => {
    const filtered = results.filter((item) => matchesFilter(item, filter));
    if (sort === "input") return filtered;
    const sorted = [...filtered];
    const cmpText = (a: string, b: string) => (a || "").localeCompare(b || "", "zh-CN", { sensitivity: "base" });
    const cmpDate = (a: SearchListItem, b: SearchListItem, asc: boolean) => {
      const av = a.release_date || "";
      const bv = b.release_date || "";
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return asc ? av.localeCompare(bv) : bv.localeCompare(av);
    };
    sorted.sort((a, b) => {
      if (sort === "date_desc") return cmpDate(a, b, false) || cmpText(a.code, b.code);
      if (sort === "date_asc") return cmpDate(a, b, true) || cmpText(a.code, b.code);
      if (sort === "quality_desc") return qualityScore(b) - qualityScore(a) || cmpDate(a, b, false);
      if (sort === "code_asc") return cmpText(a.code, b.code);
      return 0;
    });
    return sorted;
  }, [results, filter, sort]);

  const totalPages = Math.max(1, Math.ceil(processed.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = processed.slice((safePage - 1) * pageSize, safePage * pageSize);

  const runExactSearch = async (targetCodes?: string[]) => {
    const codes = targetCodes || parsedCodes;
    if (!codes.length) {
      toast.info("请输入至少一个番号");
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    setResults([]);
    setErrors([]);
    setSelectedCodes(new Set());
    setPage(1);
    setSort("input");

    if (codes.length === 1) {
      setProgress({ completed: 0, total: 1 });
      try {
        const qs = new URLSearchParams({ download_cover: String(downloadCover) });
        const movie = await apiJson<MovieInfo>(`/api/movie/${encodeURIComponent(codes[0])}?${qs}`, {
          signal: ctrl.signal,
        });
        movieCacheRef.current.set(movie.code, movie);
        setResults([movieToListItem(movie)]);
        setProgress({ completed: 1, total: 1 });
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          const msg = err instanceof Error ? err.message : "抓取失败";
          setErrors([{ code: codes[0], message: msg }]);
          toast.error(`${codes[0]}: ${msg}`);
        }
      } finally {
        setLoading(false);
        setProgress(null);
      }
      return;
    }

    // Multi-code SSE streaming search: items render live as they arrive!
    setProgress({ completed: 0, total: codes.length });
    const slots = new Map<number, SearchListItem>();
    const errList: BatchError[] = [];

    try {
      await streamSseJson(
        "/api/movies/batch/stream",
        { codes, download_cover: downloadCover },
        (ev) => {
          if (ev.type === "start") {
            setProgress({ completed: 0, total: Number(ev.total) || codes.length });
          } else if (ev.type === "item") {
            const movie = ev.movie as MovieInfo;
            const idx = Number(ev.index) || 0;
            movieCacheRef.current.set(movie.code, movie);
            slots.set(idx, movieToListItem(movie));
            const ordered = Array.from(slots.entries())
              .sort((a, b) => a[0] - b[0])
              .map(([, item]) => item);
            setResults(ordered);
            setProgress({ completed: Number(ev.completed) || slots.size, total: Number(ev.total) || codes.length });
          } else if (ev.type === "error_item") {
            errList.push({ code: String(ev.code || ""), message: String(ev.message || "失败") });
            setErrors([...errList]);
            setProgress({ completed: Number(ev.completed) || 0, total: Number(ev.total) || codes.length });
          }
        },
        ctrl.signal
      );
      if (errList.length && !slots.size) {
        toast.error(`全部 ${errList.length} 个番号查询失败`);
      } else if (errList.length) {
        toast.info(`完成：成功 ${slots.size} 个，失败 ${errList.length} 个`);
      } else if (slots.size) {
        toast.success(`批量查询完成，共 ${slots.size} 个番号`);
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        toast.info("已停止批量查询");
      } else {
        toast.error(err instanceof Error ? err.message : "批量查询失败");
      }
    } finally {
      setLoading(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const runFuzzySearch = async () => {
    const q = fuzzyQuery.trim().replace(/\s+/g, " ");
    if (!q) {
      toast.info("请输入搜索关键词");
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    setResults([]);
    setErrors([]);
    setSelectedCodes(new Set());
    setPage(1);
    setSort("date_desc");

    try {
      const data = await apiJson<{ query: string; results: SearchListItem[] }>(
        `/api/search/fuzzy?q=${encodeURIComponent(q)}`,
        { signal: ctrl.signal }
      );
      const list = data.results || [];
      setResults(list);
      if (!list.length) toast.info(`未找到与「${q}」相关的影片`);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        toast.error(err instanceof Error ? err.message : "模糊搜索失败");
      }
    } finally {
      setLoading(false);
    }
  };

  const ensureEntry = async (item: SearchListItem): Promise<PushEntry | null> => {
    if (item.best_magnet_link) {
      return {
        code: item.code,
        link: item.best_magnet_link,
        title: item.best_magnet_title || item.title || item.code,
        size: item.best_magnet_size || "",
      };
    }
    let movie = movieCacheRef.current.get(item.code);
    if (!movie) {
      try {
        movie = await apiJson<MovieInfo>(`/api/movie/${encodeURIComponent(item.code)}`);
        movieCacheRef.current.set(movie.code, movie);
      } catch {
        return null;
      }
    }
    const best = movie.magnets?.[0];
    if (!best?.link) return null;
    setResults((prev) =>
      prev.map((row) =>
        row.code === item.code
          ? {
              ...row,
              best_magnet_link: best.link,
              best_magnet_title: best.title,
              best_magnet_size: best.size,
              has_hd: row.has_hd || best.is_hd,
              has_ultra: row.has_ultra || best.is_uhd,
              has_subtitle: row.has_subtitle || best.has_subtitle,
            }
          : row
      )
    );
    return { code: item.code, link: best.link, title: best.title, size: best.size };
  };

  const resolveSelectedEntries = async (): Promise<PushEntry[]> => {
    const items = processed.filter((item) => selectedCodes.has(item.code));
    if (!items.length) return [];
    const out: (PushEntry | null)[] = new Array(items.length).fill(null);
    let cursor = 0;
    const workers = Math.min(6, items.length);
    await Promise.all(
      Array.from({ length: workers }, async () => {
        while (cursor < items.length) {
          const i = cursor++;
          out[i] = await ensureEntry(items[i]);
        }
      })
    );
    return out.filter((x): x is PushEntry => Boolean(x));
  };

  const handleBulkCopy = async () => {
    setBulkBusy(true);
    try {
      const entries = await resolveSelectedEntries();
      if (!entries.length) {
        toast.info("所选条目没有可复制的磁力链接");
        return;
      }
      await copyText(entries.map((e) => e.link).join("\n"));
      toast.success(`已复制 ${entries.length} 条磁力链接`);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkPush = async () => {
    setBulkBusy(true);
    try {
      const entries = await resolveSelectedEntries();
      if (!entries.length) {
        toast.info("所选条目没有可推送的磁力链接");
        return;
      }
      await pushEntries({ entries });
    } finally {
      setBulkBusy(false);
    }
  };

  const toggleSelect = (code: string) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const pushReady = Boolean(pushStatus?.ready);
  const pushLabel =
    pushStatus?.backend === "cd2" ? "推 CD2" : pushStatus?.backend === "p115" ? "推 115" : "推送";
  const allPageSelected = pageItems.length > 0 && pageItems.every((i) => selectedCodes.has(i.code));

  return (
    <div className="flex flex-col gap-5 pb-20">
      {/* Search Composer Card */}
      <section className="studio-card p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex p-1 rounded-xl border"
            style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
          >
            <button
              type="button"
              onClick={() => setMode("exact")}
              className={`btn btn-sm !rounded-lg ${mode === "exact" ? "btn-primary" : "btn-subtle"}`}
            >
              批量精准查询
            </button>
            <button
              type="button"
              onClick={() => setMode("fuzzy")}
              className={`btn btn-sm !rounded-lg ${mode === "fuzzy" ? "btn-primary" : "btn-subtle"}`}
            >
              关键词模糊搜索
            </button>
          </div>

          {mode === "exact" && parsedCodes.length > 0 && (
            <span className="font-mono-num text-xs badge badge-hd">
              已识别 {parsedCodes.length} 个番号（Ctrl + Enter 快速查询）
            </span>
          )}
        </div>

        {mode === "exact" ? (
          <div className="flex flex-col gap-2.5">
            <textarea
              className="studio-input font-mono-num text-sm resize-y min-h-[104px]"
              rows={4}
              value={codesText}
              onChange={(e) => setCodesText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  runExactSearch();
                }
              }}
              placeholder={"每行一个番号，支持逗号/分号分隔批量查询，例如：\nSSNI-730\nIPX-177\nMEYD-921"}
            />
            {parsedCodes.length > 0 && parsedCodes.length <= 24 && (
              <div className="flex flex-wrap gap-1.5">
                {parsedCodes.map((c) => (
                  <span key={c} className="font-mono-num text-[11px] badge badge-muted">
                    {c.toUpperCase()}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runFuzzySearch();
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                style={{ color: "var(--muted)" }}
              />
              <input
                type="text"
                className="studio-input !pl-10"
                value={fuzzyQuery}
                onChange={(e) => setFuzzyQuery(e.target.value)}
                placeholder="输入演员、关键词或部分番号（空格分隔），例如：三上 悠亚"
              />
            </div>
          </form>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {mode === "exact" ? (
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none" style={{ color: "var(--text-secondary)" }}>
              <input
                type="checkbox"
                checked={downloadCover}
                onChange={(e) => setDownloadCover(e.target.checked)}
                className="accent-amber-500"
              />
              下载封面到本地
            </label>
          ) : (
            <span className="text-xs" style={{ color: "var(--muted)" }}>
              点击条目从右侧滑出详情，支持多选批量推送
            </span>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {loading && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => abortRef.current?.abort()}
              >
                <X className="w-4 h-4" />
                停止
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={loading}
              onClick={() => (mode === "exact" ? runExactSearch() : runFuzzySearch())}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {loading ? "查询中..." : mode === "exact" ? "开始查询" : "开始搜索"}
            </button>
          </div>
        </div>

        {/* Live SSE Progress Bar */}
        {progress && progress.total > 1 && (
          <div className="flex flex-col gap-1.5 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: "var(--text-secondary)" }}>流式并发抓取中，已出结果可直接查看或推送</span>
              <span className="font-mono-num font-semibold" style={{ color: "var(--accent)" }}>
                {progress.completed} / {progress.total}
              </span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }}>
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${Math.max(4, Math.round((progress.completed / progress.total) * 100))}%`,
                  background: "var(--accent)",
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Errors Panel */}
      {errors.length > 0 && (
        <section
          className="rounded-2xl border p-4 flex flex-col gap-2.5"
          style={{
            background: "color-mix(in srgb, var(--danger) 7%, var(--surface))",
            borderColor: "color-mix(in srgb, var(--danger) 35%, var(--border))",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold" style={{ color: "var(--danger)" }}>
              {errors.length} 个番号查询失败
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={loading}
              onClick={() => runExactSearch(errors.map((e) => e.code))}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重试失败项
            </button>
          </div>
          <div className="flex flex-col gap-1 max-h-36 overflow-y-auto text-xs">
            {errors.map((e, i) => (
              <div key={`${e.code}-${i}`} className="flex items-baseline gap-2">
                <span className="font-mono-num font-semibold shrink-0">{e.code}</span>
                <span style={{ color: "var(--text-secondary)" }}>{e.message}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Results Toolbar + Grid/List */}
      {results.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="studio-card p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setFilter(opt.value);
                    setPage(1);
                  }}
                  className={`btn btn-sm ${filter === opt.value ? "btn-primary" : "btn-subtle"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <select
                className="studio-input !w-auto !py-1.5 text-xs"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className={`btn btn-sm ${bulkMode ? "btn-primary" : "btn-ghost"}`}
                onClick={() => {
                  setBulkMode((prev) => {
                    if (prev) setSelectedCodes(new Set());
                    return !prev;
                  });
                }}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                {bulkMode ? "退出多选" : "多选"}
              </button>

              <div
                className="inline-flex p-0.5 rounded-lg border"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
              >
                <button
                  type="button"
                  className={`btn btn-sm !p-1.5 ${viewMode === "grid" ? "btn-primary" : "btn-subtle"}`}
                  onClick={() => setViewMode("grid")}
                  title="海报网格视图"
                >
                  <Grid2x2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  className={`btn btn-sm !p-1.5 ${viewMode === "list" ? "btn-primary" : "btn-subtle"}`}
                  onClick={() => setViewMode("list")}
                  title="紧凑列表视图"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Grid or Compact List */}
          {pageItems.length ? (
            viewMode === "grid" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {pageItems.map((item) => {
                  const selected = selectedCodes.has(item.code);
                  const coverSrc = item.cover_url ? proxyCoverUrl(item.cover_url, item.source_url) : "";
                  return (
                    <article
                      key={item.code}
                      onClick={() => {
                        if (bulkMode) toggleSelect(item.code);
                        else openMovieDrawer(item.code);
                      }}
                      className="studio-card animate-in overflow-hidden flex flex-col cursor-pointer transition-all hover:border-amber-500/45"
                      style={
                        selected
                          ? {
                              borderColor: "var(--accent)",
                              boxShadow: "0 0 0 2px var(--accent-soft)",
                            }
                          : undefined
                      }
                    >
                      <div className="relative p-2.5 pb-0">
                        <PrivacyImage src={coverSrc} alt={item.code} compact />
                        {bulkMode && (
                          <span
                            className="absolute top-4 left-4 w-6 h-6 rounded-lg flex items-center justify-center shadow"
                            style={{
                              background: selected ? "var(--accent)" : "rgba(0,0,0,0.65)",
                              color: selected ? "var(--accent-ink)" : "#fff",
                            }}
                          >
                            {selected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                          </span>
                        )}
                      </div>

                      <div className="p-3.5 flex-1 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await copyText(item.code);
                              toast.success(`已复制 ${item.code}`);
                            }}
                            className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md border-0 cursor-pointer"
                            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                          >
                            {item.code}
                          </button>
                          <div className="flex items-center gap-1">
                            {item.has_ultra ? (
                              <span className="badge badge-uhd">UHD</span>
                            ) : item.has_hd ? (
                              <span className="badge badge-hd">HD</span>
                            ) : null}
                            {item.has_subtitle && <span className="badge badge-sub">字幕</span>}
                          </div>
                        </div>

                        <h3 className="m-0 text-xs font-semibold leading-relaxed line-clamp-2 min-h-[2.4em]">
                          {item.title || "未知标题"}
                        </h3>

                        <div className="flex items-center justify-between text-[11px] font-mono-num" style={{ color: "var(--muted)" }}>
                          <span>{item.release_date || "-"}</span>
                          {item.best_magnet_size && (
                            <span style={{ color: "var(--text-secondary)" }}>{item.best_magnet_size}</span>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-1.5 pt-2 mt-auto border-t"
                          style={{ borderColor: "var(--border)" }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm flex-1"
                            onClick={async () => {
                              const entry = await ensureEntry(item);
                              if (!entry) return toast.info(`${item.code} 无可用磁力`);
                              await copyText(entry.link);
                              toast.success(`已复制 ${item.code} 最佳磁力`);
                            }}
                          >
                            <Copy className="w-3 h-3" />
                            复制
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm flex-1"
                            disabled={!pushReady}
                            onClick={async () => {
                              const entry = await ensureEntry(item);
                              if (!entry) return toast.info(`${item.code} 无可用磁力`);
                              if (pushStatus?.backend === "p115") {
                                openMagnetParseModal({
                                  magnet: entry.link,
                                  code: entry.code,
                                  title: entry.title,
                                  size: entry.size,
                                  target: "p115",
                                });
                              } else {
                                await pushEntries({ entries: [entry] });
                              }
                            }}
                          >
                            <CloudUpload className="w-3 h-3" />
                            {pushLabel}
                          </button>
                          <button
                            type="button"
                            className="btn btn-subtle btn-sm !px-2"
                            title="查看详情与字幕"
                            onClick={() => openMovieDrawer(item.code)}
                          >
                            <Subtitles className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {pageItems.map((item) => {
                  const selected = selectedCodes.has(item.code);
                  const coverSrc = item.cover_url ? proxyCoverUrl(item.cover_url, item.source_url) : "";
                  return (
                    <article
                      key={item.code}
                      onClick={() => (bulkMode ? toggleSelect(item.code) : openMovieDrawer(item.code))}
                      className="studio-card p-3 flex items-center gap-3.5 cursor-pointer hover:border-amber-500/45 transition-all"
                      style={selected ? { borderColor: "var(--accent)", boxShadow: "0 0 0 2px var(--accent-soft)" } : undefined}
                    >
                      {bulkMode && (
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelect(item.code)}
                          onClick={(e) => e.stopPropagation()}
                          className="accent-amber-500 w-4 h-4 shrink-0"
                        />
                      )}
                      <div className="w-24 shrink-0">
                        <PrivacyImage src={coverSrc} alt={item.code} compact />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num text-xs font-bold" style={{ color: "var(--accent)" }}>
                            {item.code}
                          </span>
                          {item.has_ultra ? (
                            <span className="badge badge-uhd">UHD</span>
                          ) : item.has_hd ? (
                            <span className="badge badge-hd">HD</span>
                          ) : null}
                          {item.has_subtitle && <span className="badge badge-sub">字幕</span>}
                          {item.release_date && (
                            <span className="font-mono-num text-[11px]" style={{ color: "var(--muted)" }}>
                              {item.release_date}
                            </span>
                          )}
                          {item.best_magnet_size && (
                            <span className="font-mono-num text-[11px]" style={{ color: "var(--text-secondary)" }}>
                              {item.best_magnet_size}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-medium truncate mt-1">{item.title || "未知标题"}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            const entry = await ensureEntry(item);
                            if (!entry) return toast.info(`${item.code} 无可用磁力`);
                            await copyText(entry.link);
                            toast.success(`已复制 ${item.code}`);
                          }}
                        >
                          复制
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={!pushReady}
                          onClick={async () => {
                            const entry = await ensureEntry(item);
                            if (!entry) return toast.info(`${item.code} 无可用磁力`);
                            if (pushStatus?.backend === "p115") {
                              openMagnetParseModal({
                                magnet: entry.link,
                                code: entry.code,
                                title: entry.title,
                                size: entry.size,
                                target: "p115",
                              });
                            } else {
                              await pushEntries({ entries: [entry] });
                            }
                          }}
                        >
                          {pushLabel}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            <div className="studio-card py-12 text-center text-sm" style={{ color: "var(--muted)" }}>
              没有符合当前筛选条件的结果
            </div>
          )}

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs font-mono-num" style={{ color: "var(--muted)" }}>
              第 {safePage} / {totalPages} 页 · 显示 {pageItems.length} / {processed.length} 条（总 {results.length} 条）
            </span>
            <div className="flex items-center gap-2">
              <select
                className="studio-input !w-auto !py-1 text-xs"
                value={pageSize}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setPageSize(next);
                  setPage(1);
                  if (user) {
                    apiJson("/api/settings", {
                      method: "PUT",
                      body: JSON.stringify({ results_page_size: next }),
                    }).catch(() => null);
                  }
                }}
              >
                {PAGE_SIZES.map((s) => (
                  <option key={s} value={s}>
                    每页 {s} 条
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                下一页
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Floating Bulk Action Bar */}
      {(bulkMode || selectedCodes.size > 0) && (
        <div className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 w-[min(640px,calc(100vw-2rem))]">
          <div
            className="animate-in flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl border shadow-2xl backdrop-blur-xl"
            style={{
              background: "color-mix(in srgb, var(--surface) 92%, transparent)",
              borderColor: "var(--border-strong)",
            }}
          >
            <div className="flex items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={(e) => {
                    setSelectedCodes((prev) => {
                      const next = new Set(prev);
                      for (const item of pageItems) {
                        if (e.target.checked) next.add(item.code);
                        else next.delete(item.code);
                      }
                      return next;
                    });
                  }}
                  className="accent-amber-500"
                />
                全选本页
              </label>
              <span className="font-mono-num text-xs font-semibold" style={{ color: "var(--accent)" }}>
                已选 {selectedCodes.size} 项
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                disabled={!selectedCodes.size || bulkBusy}
                onClick={() => setSelectedCodes(new Set())}
              >
                <SquareX className="w-3.5 h-3.5" />
                清空
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={!selectedCodes.size || bulkBusy}
                onClick={handleBulkCopy}
              >
                <Copy className="w-3.5 h-3.5" />
                复制所选
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!selectedCodes.size || !pushReady || bulkBusy}
                onClick={handleBulkPush}
              >
                {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
                推送所选
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
