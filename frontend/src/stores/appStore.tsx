import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  apiJson,
  clearStoredAuth,
  getStoredUser,
  getToken,
  setOnUnauthorized,
  setStoredAuth,
} from "../lib/api";
import {
  attachIncomingToGroups,
  filterSkippedEntries,
  normalizePushEntries,
} from "../lib/format";
import type {
  ConfigResponse,
  DashboardSummary,
  GalleryImage,
  LibraryGroup,
  MovieInfo,
  PageRoute,
  PushEntry,
  PushExistDecision,
  PushFolderInfo,
  PushResponse,
  PushStatusResponse,
  User,
} from "../lib/types";
import { useToast } from "./toastStore";
import { ConfirmDialog, type ConfirmOptions } from "../components/ConfirmDialog";
import { LoginModal } from "../components/LoginModal";
import { LightboxModal } from "../components/LightboxModal";
import { PushExistCompareModal } from "../components/PushExistCompareModal";
import { PushFolderSelectModal } from "../components/PushFolderSelectModal";
import { MagnetParseModal, type MagnetParseModalRequest } from "../components/MagnetParseModal";
import { SubtitleSaveModal, type SubtitleSaveRequest } from "../components/SubtitleSaveModal";
import { MovieDetailDrawer } from "../components/MovieDetailDrawer";

const ROUTE_PATHS: Record<PageRoute, string> = {
  search: "/",
  push: "/push",
  history: "/history",
  nosub: "/nosub",
  library: "/library",
  duplicates: "/duplicates",
  cleanup: "/cleanup",
  settings: "/settings",
};

function routeFromLocation(): PageRoute {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  for (const [key, routePath] of Object.entries(ROUTE_PATHS)) {
    if (routePath === path) return key as PageRoute;
  }
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "dup") return "duplicates";
  if (hash === "p115") return "push";
  if (hash in ROUTE_PATHS) return hash as PageRoute;
  return "search";
}

export interface BackgroundTaskBanner {
  id: string;
  label: string;
  detail: string;
  route: PageRoute;
}

export interface PushEntriesOptions {
  entries: Partial<PushEntry>[];
  target?: "cd2" | "p115";
  skipConfirm?: boolean;
  onSuccess?: (res: PushResponse) => void | Promise<void>;
}

interface AppContextValue {
  user: User | null;
  config: ConfigResponse | null;
  pushStatus: PushStatusResponse | null;
  summary: DashboardSummary | null;
  subtitleSaveDir: string;
  setSubtitleSaveDir: (dir: string) => void;
  route: PageRoute;
  navigate: (route: PageRoute) => void;
  privacyMode: boolean;
  togglePrivacyMode: () => void;
  theme: "dark" | "light";
  toggleTheme: () => void;
  bgTask: BackgroundTaskBanner | null;
  setBgTask: (task: BackgroundTaskBanner | null) => void;
  openLoginModal: () => void;
  logout: () => void;
  refreshAppStatus: (force?: boolean) => Promise<void>;
  refreshSummary: () => Promise<void>;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  openPushExistModal: (req: { groups: LibraryGroup[]; totalCount: number }) => Promise<PushExistDecision>;
  openMagnetParseModal: (req: MagnetParseModalRequest) => void;
  openSubtitleSaveModal: (req: SubtitleSaveRequest) => void;
  openMovieDrawer: (code: string, opts?: { initialMovie?: MovieInfo | null; onPushSuccess?: (code: string) => void }) => void;
  openLightbox: (images: GalleryImage[], startIndex?: number) => void;
  pushEntries: (opts: PushEntriesOptions) => Promise<boolean>;
  movieCacheRef: React.MutableRefObject<Map<string, MovieInfo>>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();

  const [user, setUser] = useState<User | null>(() => (getToken() ? getStoredUser<User>() : null));
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [pushStatus, setPushStatus] = useState<PushStatusResponse | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [subtitleSaveDir, setSubtitleSaveDir] = useState("");
  const [route, setRoute] = useState<PageRoute>(() => routeFromLocation());
  const [privacyMode, setPrivacyMode] = useState<boolean>(() => {
    const saved = localStorage.getItem("javbus_privacy_mode");
    return saved === null ? true : saved === "true";
  });
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    return localStorage.getItem("javbus_theme") === "light" ? "light" : "dark";
  });
  const [bgTask, setBgTask] = useState<BackgroundTaskBanner | null>(null);

  // Modals & Drawer state
  const [loginOpen, setLoginOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (v: boolean) => void;
  } | null>(null);
  const [pushExistState, setPushExistState] = useState<{
    request: { groups: LibraryGroup[]; totalCount: number };
    resolve: (d: PushExistDecision) => void;
  } | null>(null);
  const [folderSelectState, setFolderSelectState] = useState<{
    folders: PushFolderInfo[];
    resolve: (id: string | null) => void;
  } | null>(null);
  const [magnetParseReq, setMagnetParseReq] = useState<MagnetParseModalRequest | null>(null);
  const [subtitleSaveReq, setSubtitleSaveReq] = useState<SubtitleSaveRequest | null>(null);
  const [drawerState, setDrawerState] = useState<{
    code: string;
    initialMovie?: MovieInfo | null;
    onPushSuccess?: (code: string) => void;
  } | null>(null);
  const [lightboxState, setLightboxState] = useState<{ images: GalleryImage[]; index: number }>({
    images: [],
    index: 0,
  });

  const movieCacheRef = useRef<Map<string, MovieInfo>>(new Map());

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("javbus_theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("javbus_privacy_mode", String(privacyMode));
  }, [privacyMode]);

  // Global keyboard shortcut: "P" toggles privacy mode when not typing in an input
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key.toLowerCase() === "p" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setPrivacyMode((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const navigate = useCallback((next: PageRoute) => {
    setRoute(next);
    const targetPath = ROUTE_PATHS[next] || "/";
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, "", targetPath);
    }
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(routeFromLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const refreshSummary = useCallback(async () => {
    if (!getToken()) {
      setSummary(null);
      return;
    }
    try {
      const data = await apiJson<DashboardSummary>("/api/dashboard/summary");
      setSummary(data);
    } catch {
      /* ignore transient */
    }
  }, []);

  const refreshAppStatus = useCallback(
    async (force = false) => {
      try {
        const qs = force ? "?refresh=true" : "";
        const [cfg, push] = await Promise.all([
          apiJson<ConfigResponse>("/api/config"),
          apiJson<PushStatusResponse>(`/api/push/status${qs}`),
        ]);
        setConfig(cfg);
        setPushStatus(push);
        if (getToken()) {
          apiJson<{ settings?: { subtitle_save_dir?: string } }>("/api/settings")
            .then((s) => setSubtitleSaveDir(s.settings?.subtitle_save_dir || ""))
            .catch(() => null);
          refreshSummary();
        }
      } catch {
        /* handled by 401 listener or kept */
      }
    },
    [refreshSummary]
  );

  // Boot session check & handle ?code=XXX&view=detail deep links
  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
      setSummary(null);
      toast.error("登录已过期，请重新登录");
      setLoginOpen(true);
    });

    (async () => {
      if (getToken()) {
        try {
          const me = await apiJson<{ user: User }>("/api/auth/me");
          if (me.user) {
            setUser(me.user);
            setStoredAuth(getToken()!, me.user);
          }
        } catch {
          clearStoredAuth();
          setUser(null);
        }
      }
      await refreshAppStatus();
      const params = new URLSearchParams(window.location.search);
      const deepCode = (params.get("code") || "").trim();
      if (deepCode && params.get("view") === "detail") {
        window.history.replaceState(null, "", "/");
        setDrawerState({ code: deepCode });
      }
    })();

    return () => setOnUnauthorized(null);
  }, [refreshAppStatus, toast]);

  const logout = useCallback(() => {
    clearStoredAuth();
    setUser(null);
    setSummary(null);
    toast.info("已退出登录");
    refreshAppStatus(true);
  }, [refreshAppStatus, toast]);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const openPushExistModal = useCallback(
    (request: { groups: LibraryGroup[]; totalCount: number }): Promise<PushExistDecision> => {
      return new Promise((resolve) => {
        setPushExistState({ request, resolve });
      });
    },
    []
  );

  const choosePushFolder = useCallback((folders: PushFolderInfo[]): Promise<string | null> => {
    return new Promise((resolve) => {
      setFolderSelectState({ folders, resolve });
    });
  }, []);

  const pushEntries = useCallback(
    async ({ entries: rawEntries, target, onSuccess }: PushEntriesOptions): Promise<boolean> => {
      const entries = normalizePushEntries({ items: rawEntries });
      if (!entries.length) {
        toast.error("没有可推送的链接");
        return false;
      }
      if (!pushStatus?.ready && target !== "p115") {
        toast.error("推送未就绪，请先登录并在系统配置中设置 CD2 或 115");
        return false;
      }

      const activeTarget = target || (pushStatus?.backend === "p115" ? "p115" : "cd2");
      let pushFolderId: string | null = null;
      if (activeTarget === "cd2") {
        const validFolders = (pushStatus?.push_folders || []).filter((f) => f.valid);
        if (!validFolders.length) {
          toast.error("未配置可用 CD2 推送目录，请先在系统配置中添加");
          return false;
        }
        if (validFolders.length === 1) {
          pushFolderId = validFolders[0].id;
        } else {
          pushFolderId = await choosePushFolder(validFolders);
          if (!pushFolderId) return false;
        }
      }

      // Check local library duplicates
      let decision: PushExistDecision = {
        cancelled: false,
        skipGroups: [],
        deleteGroups: [],
        keepGroups: [],
        groups: [],
      };
      if (getToken()) {
        try {
          const lookup = await apiJson<{ groups: LibraryGroup[] }>("/api/library/lookup", {
            method: "POST",
            body: JSON.stringify({
              codes: [],
              links: [],
              items: entries.map((e) => ({ code: e.code, link: e.link })),
            }),
          });
          if (lookup.groups?.length) {
            const enriched = attachIncomingToGroups(lookup.groups, entries);
            decision = await openPushExistModal({
              groups: enriched,
              totalCount: entries.length,
            });
          }
        } catch {
          /* lookup errors should not block push */
        }
      }

      if (decision.cancelled) return false;

      const { remaining, skippedCount } = filterSkippedEntries(entries, decision.skipGroups);
      if (!remaining.length) {
        const singleCode = entries.length === 1 && entries[0].code ? `（${entries[0].code}）` : "";
        toast.success(
          singleCode
            ? `已跳过本地已存在的资源${singleCode}`
            : `已跳过 ${skippedCount || entries.length} 条本地已存在的资源，无需推送`
        );
        return false;
      }

      try {
        let data: PushResponse;
        const magnets = remaining.map((e) => e.link).filter(Boolean);
        const singleCode = remaining.length === 1 ? remaining[0].code || null : null;

        if (activeTarget === "p115" && magnets.length > 1) {
          data = await apiJson<PushResponse>("/api/p115/magnet/push-batch", {
            method: "POST",
            body: JSON.stringify({
              magnets,
              codes: remaining.map((e) => e.code || ""),
            }),
          });
        } else {
          data = await apiJson<PushResponse>("/api/push", {
            method: "POST",
            body: JSON.stringify({
              magnets,
              code: singleCode,
              push_best: !magnets.length && Boolean(singleCode),
              push_folder_id: pushFolderId,
            }),
          });
        }

        const results = data.results || [];
        const failedLinks = new Set(
          results.filter((r) => !r.success).map((r) => String(r.link || "").toLowerCase())
        );
        const anyFailed = results.some((r) => !r.success);

        // Delete original local files only for unchecked groups whose push succeeded
        if (decision.deleteGroups.length) {
          for (const group of decision.deleteGroups) {
            const gLinks = group.links || [];
            if (gLinks.some((l) => failedLinks.has(l.toLowerCase()))) continue;
            if (!gLinks.length && singleCode && anyFailed) continue;
            for (const file of group.files || []) {
              await apiJson("/api/duplicates/delete", {
                method: "POST",
                body: JSON.stringify({ path: file.path }),
              }).catch(() => null);
            }
          }
        }

        const okCount = results.filter((r) => r.success).length;
        const failCount = results.length - okCount;
        const folder = (pushStatus?.push_folders || []).find((f) => f.id === pushFolderId);
        const folderHint = folder ? ` → ${folder.name}` : "";
        const skipSuffix = skippedCount > 0 ? `（已跳过 ${skippedCount} 条本地已存在）` : "";
        const backendLabel = (data.backend || activeTarget) === "cd2" ? "CD2" : "115";

        if (failCount === 0) {
          toast.success(`${backendLabel}${folderHint} 已推送 ${okCount || remaining.length} 条${skipSuffix}`);
          refreshSummary();
          await onSuccess?.(data);
          return true;
        }
        const errReasons = results
          .filter((r) => !r.success)
          .slice(0, 3)
          .map((r) => r.message || "失败")
          .join("；");
        toast.error(
          `${backendLabel}${folderHint} 成功 ${okCount} 条，失败 ${failCount} 条${skipSuffix}${errReasons ? `：${errReasons}` : ""}`
        );
        refreshSummary();
        return false;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "推送失败");
        return false;
      }
    },
    [pushStatus, choosePushFolder, openPushExistModal, refreshSummary, toast]
  );

  const value: AppContextValue = {
    user,
    config,
    pushStatus,
    summary,
    subtitleSaveDir,
    setSubtitleSaveDir,
    route,
    navigate,
    privacyMode,
    togglePrivacyMode: () => setPrivacyMode((p) => !p),
    theme,
    toggleTheme: () => setTheme((t) => (t === "dark" ? "light" : "dark")),
    bgTask,
    setBgTask,
    openLoginModal: () => setLoginOpen(true),
    logout,
    refreshAppStatus,
    refreshSummary,
    confirm,
    openPushExistModal,
    openMagnetParseModal: (req) => setMagnetParseReq(req),
    openSubtitleSaveModal: (req) => setSubtitleSaveReq(req),
    openMovieDrawer: (code, opts) =>
      setDrawerState({
        code,
        initialMovie: opts?.initialMovie ?? movieCacheRef.current.get(code) ?? null,
        onPushSuccess: opts?.onPushSuccess,
      }),
    openLightbox: (images, startIndex = 0) => setLightboxState({ images, index: startIndex }),
    pushEntries,
    movieCacheRef,
  };

  return (
    <AppContext.Provider value={value}>
      {children}

      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={(token, loggedInUser) => {
          setStoredAuth(token, loggedInUser);
          setUser(loggedInUser);
          toast.success(`欢迎回来，${loggedInUser.username}`);
          refreshAppStatus(true);
        }}
      />

      <ConfirmDialog
        options={confirmState?.options ?? null}
        onResolve={(accepted) => {
          confirmState?.resolve(accepted);
          setConfirmState(null);
        }}
      />

      <PushExistCompareModal
        request={pushExistState?.request ?? null}
        onResolve={(decision) => {
          pushExistState?.resolve(decision);
          setPushExistState(null);
        }}
      />

      <PushFolderSelectModal
        folders={folderSelectState?.folders ?? null}
        onSelect={(folderId) => {
          folderSelectState?.resolve(folderId);
          setFolderSelectState(null);
        }}
      />

      <MagnetParseModal request={magnetParseReq} onClose={() => setMagnetParseReq(null)} />

      <SubtitleSaveModal request={subtitleSaveReq} onClose={() => setSubtitleSaveReq(null)} />

      <MovieDetailDrawer
        code={drawerState?.code ?? null}
        initialMovie={drawerState?.initialMovie}
        onClose={() => setDrawerState(null)}
        onMovieLoaded={(m) => movieCacheRef.current.set(m.code, m)}
        onPushSuccess={drawerState?.onPushSuccess}
      />

      <LightboxModal
        images={lightboxState.images}
        index={lightboxState.index}
        onChangeIndex={(index) => setLightboxState((prev) => ({ ...prev, index }))}
        onClose={() => setLightboxState({ images: [], index: 0 })}
      />
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
