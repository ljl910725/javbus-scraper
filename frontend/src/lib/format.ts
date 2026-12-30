import type { LibraryGroup, MagnetLink, MovieInfo, PushEntry, SearchListItem } from "./types";

const MAGNET_LINK_RE = /magnet:\?xt=urn:btih:[a-zA-Z0-9]+[^\s"'<>]*/gi;
const ED2K_LINK_RE = /ed2k:\/\/\|file\|[^|\r\n]+\|\d+\|[0-9A-Fa-f]{32}\|[^\s"'<>]*/gi;
const OFFLINE_LINK_RE = new RegExp(`${MAGNET_LINK_RE.source}|${ED2K_LINK_RE.source}`, "gi");

export const VIDEO_EXTENSIONS = [
  ".mp4", ".mkv", ".avi", ".wmv", ".mov", ".flv", ".webm", ".m4v", ".ts",
  ".mpg", ".mpeg", ".iso", ".rmvb", ".rm", ".vob", ".m2ts", ".asf",
];

export function formatBytes(size: number | string | null | undefined): string {
  const value = Number(size);
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value < 1024 ** 4) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  return `${(value / 1024 ** 4).toFixed(2)} TB`;
}

export function parseSizeToBytes(size: string | number | null | undefined): number {
  if (typeof size === "number") return Number.isFinite(size) ? size : 0;
  const raw = String(size || "").trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  const match = raw.match(/(\d+(?:\.\d+)?)\s*([KMGT]B)/i);
  if (!match) return 0;
  const units: Record<string, number> = {
    KB: 1024,
    MB: 1024 ** 2,
    GB: 1024 ** 3,
    TB: 1024 ** 4,
  };
  return Number(match[1]) * (units[match[2].toUpperCase()] || 0);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  return String(value).replace("T", " ").slice(0, 19);
}

export function parseBatchCodes(text: string): string[] {
  const tokens = String(text || "")
    .split(/[\r\n,，;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokens) {
    const key = token.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(token);
    }
  }
  return out;
}

export function extractOfflineLinks(text: string): string[] {
  const source = String(text || "");
  const seen = new Set<string>();
  const links: string[] = [];
  const matcher = new RegExp(OFFLINE_LINK_RE.source, "gi");
  let match = matcher.exec(source);
  while (match) {
    const link = match[0].replace(/[.,;]+$/, "");
    const key = link.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      links.push(link);
    }
    match = matcher.exec(source);
  }
  if (!links.length) {
    const raw = source.trim().replace(/[.,;]+$/, "");
    if (/^magnet:\?xt=urn:btih:/i.test(raw) || /^ed2k:\/\/\|file\|/i.test(raw)) {
      links.push(raw);
    }
  }
  return links;
}

export function shortOfflineLink(link: string): string {
  const text = String(link || "").trim();
  const ed2k = text.match(/^ed2k:\/\/\|file\|([^|]+)\|/i);
  if (ed2k) {
    try {
      return decodeURIComponent(ed2k[1]);
    } catch {
      return ed2k[1];
    }
  }
  const hash = text.match(/xt=urn:btih:([a-zA-Z0-9]+)/i);
  if (hash) {
    const val = hash[1].toUpperCase();
    return val.length > 16 ? `${val.slice(0, 16)}...` : val;
  }
  return text.length > 72 ? `${text.slice(0, 72)}...` : text;
}

export function parseLinkMeta(link: string): { title: string; size: string } {
  const text = String(link || "").trim();
  if (!text) return { title: "", size: "" };
  const ed2k = text.match(/^ed2k:\/\/\|file\|([^|]+)\|(\d+)\|/i);
  if (ed2k) {
    let name = ed2k[1];
    try {
      name = decodeURIComponent(name);
    } catch {
      /* keep raw */
    }
    const bytes = Number(ed2k[2]);
    return {
      title: name || shortOfflineLink(text),
      size: Number.isFinite(bytes) && bytes > 0 ? formatBytes(bytes) : "",
    };
  }
  if (/^magnet:/i.test(text)) {
    let title = "";
    let size = "";
    try {
      const idx = text.indexOf("?");
      if (idx >= 0) {
        const params = new URLSearchParams(text.slice(idx + 1));
        title = (params.get("dn") || "").trim();
        const xl = Number(params.get("xl") || 0);
        if (Number.isFinite(xl) && xl > 0) size = formatBytes(xl);
      }
    } catch {
      /* ignore */
    }
    return { title: title || shortOfflineLink(text), size };
  }
  return { title: shortOfflineLink(text), size: "" };
}

export function magnetHasSubtitle(magnet?: Partial<MagnetLink> | null): boolean {
  return Boolean(
    magnet?.has_subtitle ||
      /字幕|中字|中文|chs|cht|chinese|自提征用|(?:^|[-_\s])c(?:$|[-_\s])/i.test(magnet?.title || "")
  );
}

export function magnetIsUhd(magnet?: Partial<MagnetLink> | null): boolean {
  return Boolean(
    magnet?.is_uhd ||
      /超清|4k|uhd|2160p/i.test(magnet?.title || "") ||
      parseSizeToBytes(magnet?.size) >= 10 * 1024 ** 3
  );
}

export function movieToListItem(movie: MovieInfo): SearchListItem {
  const magnets = movie.magnets || [];
  const best = magnets[0];
  return {
    code: movie.code,
    title: movie.title,
    cover_url: movie.cover_path
      ? `/covers/${movie.cover_path.split(/[/\\]/).pop()}`
      : movie.cover_url,
    source_url: movie.source_url,
    release_date: movie.release_date,
    has_hd: magnets.some((m) => m.is_hd || magnetIsUhd(m)),
    has_ultra: magnets.some((m) => magnetIsUhd(m)),
    has_subtitle: magnets.some((m) => magnetHasSubtitle(m)),
    best_magnet_link: best?.link || "",
    best_magnet_title: best?.title || "",
    best_magnet_size: best?.size || "",
  };
}

export function buildMatchedLibrarySets(groups: LibraryGroup[]) {
  const codes = new Set<string>();
  const links = new Set<string>();
  for (const group of groups || []) {
    const primary = String(group.code || "").trim().toUpperCase();
    if (primary) codes.add(primary);
    for (const c of group.codes || []) {
      const norm = String(c || "").trim().toUpperCase();
      if (norm) codes.add(norm);
    }
    for (const l of group.links || []) {
      const norm = String(l || "").trim().toLowerCase();
      if (norm) links.add(norm);
    }
  }
  return { codes, links };
}

export function normalizePushEntries(params: {
  magnets?: string[];
  code?: string | null;
  items?: Partial<PushEntry>[];
  title?: string;
  size?: string;
}): PushEntry[] {
  const { magnets = [], code = null, items = [], title = "", size = "" } = params;
  if (items.length) {
    return items.map((entry) => {
      const link = String(entry.link || "").trim();
      const meta = link ? parseLinkMeta(link) : { title: "", size: "" };
      return {
        code: String(entry.code || "").trim(),
        link,
        title: String(entry.title || "").trim() || meta.title || String(entry.code || "").trim(),
        size: String(entry.size || "").trim() || meta.size,
      };
    });
  }
  if (magnets.length) {
    return magnets.map((link) => {
      const raw = String(link || "").trim();
      const meta = parseLinkMeta(raw);
      return {
        code: String(code || "").trim(),
        link: raw,
        title: (magnets.length === 1 && String(title || "").trim()) || meta.title || String(code || "").trim(),
        size: (magnets.length === 1 && String(size || "").trim()) || meta.size,
      };
    });
  }
  if (code) {
    return [{ code: String(code).trim(), link: "", title: title.trim() || String(code).trim(), size: size.trim() }];
  }
  return [];
}

export function attachIncomingToGroups(groups: LibraryGroup[], entries: PushEntry[]): LibraryGroup[] {
  return (groups || []).map((group) => {
    const { codes, links } = buildMatchedLibrarySets([group]);
    let matched = entries.filter((entry) => {
      const l = entry.link.trim().toLowerCase();
      const c = entry.code.trim().toUpperCase();
      return (l && links.has(l)) || (c && codes.has(c));
    });
    if (!matched.length && groups.length === 1 && entries.length === 1) {
      matched = entries;
    }
    return { ...group, incoming: matched };
  });
}

export function filterSkippedEntries(
  entries: PushEntry[],
  skipGroups: LibraryGroup[]
): { remaining: PushEntry[]; skippedCount: number } {
  if (!skipGroups.length) return { remaining: entries, skippedCount: 0 };
  const { codes, links } = buildMatchedLibrarySets(skipGroups);
  const remaining: PushEntry[] = [];
  let skippedCount = 0;
  for (const entry of entries) {
    const l = entry.link.trim().toLowerCase();
    const c = entry.code.trim().toUpperCase();
    if ((l && links.has(l)) || (c && codes.has(c))) {
      skippedCount += 1;
    } else {
      remaining.push(entry);
    }
  }
  return { remaining, skippedCount };
}

export function magnetSiteLabel(site: string): string {
  const labels: Record<string, string> = { javbus: "JavBus", sehuatang: "色花堂" };
  return (site || "")
    .split("/")
    .map((p) => labels[p.trim().toLowerCase()] || p.trim())
    .filter(Boolean)
    .join(" / ");
}

export function subtitleFilenameFromVideo(filename: string): string {
  const name = (filename || "").trim();
  if (!name) return "subtitle.srt";
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem}.srt`;
}

export async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below */
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  textarea.remove();
  return ok;
}
