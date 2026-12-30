import React, { useEffect, useMemo, useState } from "react";
import {
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FolderDown,
  Languages,
  Loader2,
  Magnet,
  RefreshCw,
  Subtitles,
  X,
} from "lucide-react";
import { apiFetch, apiJson, proxyCoverUrl } from "../lib/api";
import {
  copyText,
  magnetHasSubtitle,
  magnetIsUhd,
  magnetSiteLabel,
} from "../lib/format";
import type { GalleryImage, MovieInfo, SubtitleItem } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { PrivacyImage } from "./PrivacyImage";

interface Props {
  code: string | null;
  initialMovie?: MovieInfo | null;
  onClose: () => void;
  onMovieLoaded?: (movie: MovieInfo) => void;
  onPushSuccess?: (code: string) => void;
}

export function MovieDetailDrawer({
  code,
  initialMovie,
  onClose,
  onMovieLoaded,
  onPushSuccess,
}: Props) {
  const {
    user,
    pushStatus,
    pushEntries,
    openMagnetParseModal,
    openSubtitleSaveModal,
    openLoginModal,
  } = useApp();
  const toast = useToast();

  const [movie, setMovie] = useState<MovieInfo | null>(initialMovie || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [magnetFilter, setMagnetFilter] = useState<"all" | "sub" | "uhd">("all");
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleItem[]>([]);
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState("");

  useEffect(() => {
    if (!code) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [code, onClose]);

  const loadMovie = async (targetCode: string, refresh = false) => {
    setLoading(true);
    setError("");
    try {
      const qs = refresh ? "?refresh=true" : "";
      const data = await apiJson<MovieInfo>(`/api/movie/${encodeURIComponent(targetCode)}${qs}`);
      setMovie(data);
      onMovieLoaded?.(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载影片详情失败");
    } finally {
      setLoading(false);
    }
  };

  const loadSubtitles = async (targetCode: string, refresh = false) => {
    setSubLoading(true);
    setSubError("");
    try {
      const qs = refresh ? "&refresh=true" : "";
      const data = await apiJson<{ results: SubtitleItem[] }>(
        `/api/subtitles/search?code=${encodeURIComponent(targetCode)}${qs}`
      );
      setSubtitles(data.results || []);
    } catch (err) {
      setSubError(err instanceof Error ? err.message : "搜索字幕失败");
    } finally {
      setSubLoading(false);
    }
  };

  useEffect(() => {
    if (!code) return;
    setTranslations({});
    setMagnetFilter("all");
    if (initialMovie && initialMovie.code.toUpperCase() === code.toUpperCase()) {
      setMovie(initialMovie);
      setError("");
      setLoading(false);
    } else {
      setMovie(null);
      loadMovie(code);
    }
    loadSubtitles(code);
  }, [code]);

  const gallery = useMemo<GalleryImage[]>(() => {
    if (!movie) return [];
    const list: GalleryImage[] = [];
    const coverRaw = movie.cover_path
      ? `/covers/${movie.cover_path.split(/[/\\]/).pop()}`
      : movie.cover_url;
    if (coverRaw) {
      list.push({
        src: proxyCoverUrl(coverRaw, movie.source_url),
        alt: `${movie.code} 封面`,
        label: "封面",
      });
    }
    (movie.preview_images || []).forEach((url, idx) => {
      list.push({
        src: proxyCoverUrl(url, movie.source_url),
        alt: `${movie.code} 预览 ${idx + 1}`,
        label: `预览 ${idx + 1}`,
      });
    });
    return list;
  }, [movie]);

  const filteredMagnets = useMemo(() => {
    const all = movie?.magnets || [];
    if (magnetFilter === "sub") return all.filter((m) => magnetHasSubtitle(m));
    if (magnetFilter === "uhd") return all.filter((m) => magnetIsUhd(m));
    return all;
  }, [movie, magnetFilter]);

  if (!code) return null;

  const pushLabel =
    pushStatus?.backend === "cd2" ? "推送 CD2" : pushStatus?.backend === "p115" ? "推送 115" : "推送";
  const canPrimaryPush = Boolean(pushStatus?.ready);
  const canAlt115 = Boolean(pushStatus?.p115_ready && pushStatus?.backend !== "p115");

  const handleTranslate = async (key: string, text: string) => {
    if (!text) return;
    setTranslatingKey(key);
    try {
      const res = await apiJson<{ translated: string }>("/api/translate", {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      setTranslations((prev) => ({ ...prev, [key]: res.translated }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "翻译失败");
    } finally {
      setTranslatingKey(null);
    }
  };

  const handleDownloadSubtitle = async (item: SubtitleItem) => {
    if (!user) {
      toast.error("下载字幕需要先登录");
      openLoginModal();
      return;
    }
    try {
      const params = new URLSearchParams({
        provider: item.provider,
        sub_id: item.sub_id,
        rev_id: item.rev_id || "",
        detail_url: item.detail_url,
        code: movie?.code || code,
        language_code: item.language_code || "",
      });
      const res = await apiFetch(`/api/subtitles/download?${params}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { detail?: string }).detail || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") || "";
      const utf8Match = disp.match(/filename\*=UTF-8''([^;]+)/i);
      const plainMatch = disp.match(/filename="?([^";]+)"?/i);
      const name = utf8Match
        ? decodeURIComponent(utf8Match[1])
        : plainMatch
          ? plainMatch[1]
          : `${movie?.code || code}.srt`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`已下载字幕 ${name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "字幕下载失败");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-[2px] flex justify-end"
      onClick={onClose}
    >
      <aside
        className="animate-drawer w-full max-w-[760px] h-full flex flex-col border-l shadow-2xl"
        style={{ background: "var(--surface)", borderColor: "var(--border-strong)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={async () => {
                await copyText(movie?.code || code);
                toast.success(`已复制番号 ${movie?.code || code}`);
              }}
              className="font-mono-num text-sm font-bold px-2.5 py-1 rounded-lg border-0 cursor-pointer"
              style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              title="点击复制番号"
            >
              {movie?.code || code}
            </button>
            {movie?.release_date && (
              <span className="font-mono-num text-xs" style={{ color: "var(--muted)" }}>
                {movie.release_date}
              </span>
            )}
            {movie?.runtime && (
              <span className="text-xs" style={{ color: "var(--muted)" }}>
                · {movie.runtime}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {movie?.source_url && (
              <a
                href={movie.source_url}
                target="_blank"
                rel="noreferrer"
                className="btn btn-subtle btn-sm no-underline"
                title="打开 JavBus 原页"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => loadMovie(code, true)}
              disabled={loading}
              title="强制刷新抓取"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button type="button" className="btn btn-subtle btn-sm !p-1.5" onClick={onClose} aria-label="关闭详情">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-5">
          {loading && !movie ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm" style={{ color: "var(--muted)" }}>
              <Loader2 className="w-5 h-5 animate-spin" />
              正在抓取 {code} 详情与磁力...
            </div>
          ) : error && !movie ? (
            <div
              className="p-4 rounded-xl text-sm"
              style={{ background: "var(--danger-soft)", color: "var(--danger)" }}
            >
              {error}
            </div>
          ) : movie ? (
            <>
              {/* Hero: Cover + Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-[240px_1fr] gap-4">
                <div className="flex flex-col gap-2">
                  <PrivacyImage
                    src={gallery[0]?.src || ""}
                    alt={movie.code}
                    gallery={gallery}
                    galleryIndex={0}
                  />
                  {gallery.length > 1 && (
                    <div className="grid grid-cols-4 gap-1.5">
                      {gallery.slice(1, 5).map((img, i) => (
                        <PrivacyImage
                          key={img.src}
                          src={img.src}
                          alt={img.alt}
                          aspectClass="aspect-[4/3]"
                          gallery={gallery}
                          galleryIndex={i + 1}
                          compact
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-3 min-w-0">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="m-0 text-base font-bold leading-snug">{movie.title || "未知标题"}</h2>
                      {movie.title && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm shrink-0"
                          disabled={translatingKey === "title"}
                          onClick={() => handleTranslate("title", movie.title)}
                        >
                          <Languages className="w-3.5 h-3.5" />
                          {translatingKey === "title" ? "..." : "翻译"}
                        </button>
                      )}
                    </div>
                    {translations.title && (
                      <p
                        className="m-0 mt-1.5 text-xs px-2.5 py-1.5 rounded-lg"
                        style={{ background: "var(--accent-soft)", color: "var(--text)" }}
                      >
                        {translations.title}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    {movie.actresses?.length > 0 && (
                      <div className="col-span-2">
                        <span style={{ color: "var(--muted)" }}>演员：</span>
                        <span className="font-medium">{movie.actresses.join("、")}</span>
                      </div>
                    )}
                    {movie.studio && (
                      <div>
                        <span style={{ color: "var(--muted)" }}>制作商：</span>
                        <span>{movie.studio}</span>
                      </div>
                    )}
                    {movie.director && (
                      <div>
                        <span style={{ color: "var(--muted)" }}>导演：</span>
                        <span>{movie.director}</span>
                      </div>
                    )}
                    {movie.label && (
                      <div>
                        <span style={{ color: "var(--muted)" }}>发行商：</span>
                        <span>{movie.label}</span>
                      </div>
                    )}
                  </div>

                  {movie.genres?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {movie.genres.map((g) => (
                        <span key={g} className="badge badge-muted">
                          {g}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Magnets Section */}
              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Magnet className="w-4 h-4" style={{ color: "var(--accent)" }} />
                    <h3 className="m-0 text-sm font-bold">磁力链接（{movie.magnets?.length || 0}）</h3>
                    <div className="flex items-center gap-1 ml-1">
                      {(
                        [
                          ["all", "全部"],
                          ["sub", "仅中字"],
                          ["uhd", "仅 4K"],
                        ] as const
                      ).map(([val, text]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setMagnetFilter(val)}
                          className={`btn btn-sm !py-1 !px-2 text-[11px] ${
                            magnetFilter === val ? "btn-primary" : "btn-subtle"
                          }`}
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                  </div>
                  {movie.magnets?.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!canPrimaryPush}
                        onClick={() => {
                          const best = movie.magnets[0];
                          if (pushStatus?.backend === "p115") {
                            openMagnetParseModal({
                              magnet: best.link,
                              code: movie.code,
                              title: best.title,
                              size: best.size,
                              target: "p115",
                              onSuccess: () => onPushSuccess?.(movie.code),
                            });
                          } else {
                            pushEntries({
                              entries: [{ code: movie.code, link: best.link, title: best.title, size: best.size }],
                              onSuccess: () => onPushSuccess?.(movie.code),
                            });
                          }
                        }}
                      >
                        <CloudUpload className="w-3.5 h-3.5" />
                        推送最佳
                      </button>
                      {canAlt115 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            const best = movie.magnets[0];
                            openMagnetParseModal({
                              magnet: best.link,
                              code: movie.code,
                              title: best.title,
                              size: best.size,
                              target: "p115",
                              onSuccess: () => onPushSuccess?.(movie.code),
                            });
                          }}
                        >
                          115 选文件
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {filteredMagnets.length ? (
                  <div className="flex flex-col gap-2">
                    {filteredMagnets.map((m, idx) => {
                      const uhd = magnetIsUhd(m);
                      const sub = magnetHasSubtitle(m);
                      const site = magnetSiteLabel(m.site);
                      return (
                        <div
                          key={`${m.link}-${idx}`}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border"
                          style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium break-all leading-snug">{m.title}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              {site && <span className="badge badge-muted">{site}</span>}
                              {uhd ? (
                                <span className="badge badge-uhd">UHD</span>
                              ) : m.is_hd ? (
                                <span className="badge badge-hd">HD</span>
                              ) : null}
                              {sub && <span className="badge badge-sub">字幕</span>}
                              {m.size && (
                                <span className="font-mono-num text-xs font-semibold ml-1" style={{ color: "var(--accent)" }}>
                                  {m.size}
                                </span>
                              )}
                              {m.date && (
                                <span className="font-mono-num text-[11px]" style={{ color: "var(--muted)" }}>
                                  {m.date}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={async () => {
                                await copyText(m.link);
                                toast.success("已复制磁力链接");
                              }}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={!canPrimaryPush}
                              onClick={() => {
                                if (pushStatus?.backend === "p115") {
                                  openMagnetParseModal({
                                    magnet: m.link,
                                    code: movie.code,
                                    title: m.title,
                                    size: m.size,
                                    target: "p115",
                                    onSuccess: () => onPushSuccess?.(movie.code),
                                  });
                                } else {
                                  pushEntries({
                                    entries: [{ code: movie.code, link: m.link, title: m.title, size: m.size }],
                                    onSuccess: () => onPushSuccess?.(movie.code),
                                  });
                                }
                              }}
                            >
                              {pushLabel}
                            </button>
                            {canAlt115 && (
                              <button
                                type="button"
                                className="btn btn-subtle btn-sm"
                                onClick={() =>
                                  openMagnetParseModal({
                                    magnet: m.link,
                                    code: movie.code,
                                    title: m.title,
                                    size: m.size,
                                    target: "p115",
                                    onSuccess: () => onPushSuccess?.(movie.code),
                                  })
                                }
                              >
                                115
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs py-4 text-center rounded-xl border m-0" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>
                    暂无符合条件的磁力链接
                  </p>
                )}
              </section>

              {/* Subtitles Section */}
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Subtitles className="w-4 h-4" style={{ color: "var(--emerald)" }} />
                    <h3 className="m-0 text-sm font-bold">外挂字幕（{subtitles.length}）</h3>
                  </div>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    disabled={subLoading}
                    onClick={() => loadSubtitles(movie.code, true)}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${subLoading ? "animate-spin" : ""}`} />
                    刷新
                  </button>
                </div>

                {subLoading ? (
                  <div className="flex items-center gap-2 text-xs py-3" style={{ color: "var(--muted)" }}>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    正在检索 AVSubtitles 与 SubtitleCat...
                  </div>
                ) : subError ? (
                  <p className="text-xs m-0" style={{ color: "var(--danger)" }}>
                    {subError}
                  </p>
                ) : subtitles.length ? (
                  <div className="flex flex-col gap-2">
                    {subtitles.map((sub, i) => (
                      <div
                        key={`${sub.provider}-${sub.sub_id}-${i}`}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border"
                        style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="badge badge-sub">{sub.language || sub.language_code || "字幕"}</span>
                            <span className="text-xs font-medium truncate">{sub.title || movie.code}</span>
                          </div>
                          <div className="text-[11px] mt-0.5" style={{ color: "var(--muted)" }}>
                            {sub.provider === "avsubtitles" ? "AVSubtitles" : "SubtitleCat"}
                            {sub.uploader ? ` · ${sub.uploader}` : ""}
                            {sub.downloads ? ` · ${sub.downloads} 次下载` : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleDownloadSubtitle(sub)}
                          >
                            <Download className="w-3.5 h-3.5" />
                            下载
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              if (!user) {
                                toast.error("保存字幕需要先登录");
                                openLoginModal();
                                return;
                              }
                              openSubtitleSaveModal({ code: movie.code, item: sub });
                            }}
                          >
                            <FolderDown className="w-3.5 h-3.5" />
                            存到 NAS
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs py-4 text-center rounded-xl border m-0" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>
                    未找到外挂字幕
                  </p>
                )}
              </section>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
