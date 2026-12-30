import React, { useState } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  CopyCheck,
  Database,
  Eye,
  EyeOff,
  History,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Subtitles,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { PageRoute } from "../lib/types";
import { useApp } from "../stores/appStore";

interface NavItem {
  id: PageRoute;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  group: "core" | "library" | "system";
}

const NAV_ITEMS: NavItem[] = [
  { id: "search", label: "搜索番号", shortLabel: "搜索", icon: Search, group: "core" },
  { id: "push", label: "快捷推送", shortLabel: "推送", icon: CloudUpload, group: "core" },
  { id: "history", label: "推送历史", shortLabel: "历史", icon: History, group: "core" },
  { id: "nosub", label: "排查无字幕", shortLabel: "无字幕", icon: Subtitles, group: "library" },
  { id: "library", label: "本地片库", shortLabel: "片库", icon: Database, group: "library" },
  { id: "duplicates", label: "筛选相同文件", shortLabel: "去重", icon: CopyCheck, group: "library" },
  { id: "cleanup", label: "清理垃圾", shortLabel: "清理", icon: Trash2, group: "library" },
  { id: "settings", label: "系统配置", shortLabel: "配置", icon: Settings, group: "system" },
];

const PAGE_TITLES: Record<PageRoute, { title: string; subtitle: string }> = {
  search: { title: "搜索番号", subtitle: "流式批量精准查询、关键词模糊检索与一键推送" },
  push: { title: "快捷推送", subtitle: "提取 magnet / ed2k 链接、解析文件列表并离线推送" },
  history: { title: "推送历史", subtitle: "检索推送记录、查看失败原因并一键重试" },
  nosub: { title: "排查无字幕", subtitle: "扫描无中字视频、一键查找替换与忽略清单管理" },
  library: { title: "本地片库", subtitle: "管理监控目录、高速索引本地番号并清理重复视频" },
  duplicates: { title: "筛选相同文件", subtitle: "跨目录识别同番号多文件，对比体积安全清理" },
  cleanup: { title: "清理垃圾", subtitle: "按自定义规则预览并清理网页、文本、小视频与空目录" },
  settings: { title: "系统配置", subtitle: "配置 CD2、115、网络代理、翻译引擎与界面偏好" },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    config,
    pushStatus,
    summary,
    route,
    navigate,
    privacyMode,
    togglePrivacyMode,
    theme,
    toggleTheme,
    bgTask,
    openLoginModal,
    logout,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const badgeCount = (id: PageRoute): number | null => {
    if (!summary) return null;
    if (id === "library" && summary.library_videos > 0) return summary.library_videos;
    if (id === "nosub" && summary.ignored_pending > 0) return summary.ignored_pending;
    if (id === "history" && summary.push_failed > 0) return summary.push_failed;
    return null;
  };

  const renderNavGroup = (group: "core" | "library" | "system", heading: string, compact = false) => (
    <div className="flex flex-col gap-1">
      {!compact && (
        <div
          className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--muted)" }}
        >
          {heading}
        </div>
      )}
      {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
        const Icon = item.icon;
        const active = route === item.id;
        const count = badgeCount(item.id);
        return (
          <button
            key={item.id}
            type="button"
            title={compact ? item.label : undefined}
            onClick={() => {
              navigate(item.id);
              setMobileMenuOpen(false);
            }}
            className={`group flex items-center gap-2.5 w-full rounded-xl border text-left cursor-pointer transition-all ${
              compact ? "justify-center px-2 py-2.5" : "px-3 py-2"
            }`}
            style={{
              background: active ? "var(--accent-soft)" : "transparent",
              borderColor: active ? "color-mix(in srgb, var(--accent) 35%, transparent)" : "transparent",
              color: active ? "var(--accent)" : "var(--text-secondary)",
            }}
          >
            <Icon className="w-4 h-4 shrink-0" />
            {!compact && (
              <>
                <span className="text-[13px] font-semibold flex-1 truncate">{item.label}</span>
                {count !== null && (
                  <span
                    className={`font-mono-num text-[11px] px-1.5 py-0.5 rounded-md ${
                      item.id === "history" ? "badge-danger" : "badge-muted"
                    }`}
                  >
                    {count > 999 ? "999+" : count}
                  </span>
                )}
              </>
            )}
          </button>
        );
      })}
    </div>
  );

  const pushReady = Boolean(pushStatus?.ready);
  const pushText =
    pushStatus?.backend === "cd2"
      ? pushReady
        ? `CD2 在线`
        : "CD2 未就绪"
      : pushStatus?.backend === "p115"
        ? pushReady
          ? `115 已登录`
          : "115 未登录"
        : "未配置推送";

  const pageMeta = PAGE_TITLES[route];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? "w-[72px]" : "w-[244px]"
        }`}
        style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
      >
        <div
          className={`flex items-center border-b px-3.5 h-16 shrink-0 ${
            collapsed ? "justify-center" : "justify-between"
          }`}
          style={{ borderColor: "var(--border)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {collapsed ? (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                title="展开侧边栏"
                aria-label="展开侧边栏"
                className="group w-9 h-9 rounded-xl flex items-center justify-center font-mono-num text-xs font-bold shrink-0 border cursor-pointer transition-colors hover:border-amber-400"
                style={{
                  background: "var(--accent-soft)",
                  borderColor: "color-mix(in srgb, var(--accent) 40%, transparent)",
                  color: "var(--accent)",
                }}
              >
                <span className="group-hover:hidden">JB</span>
                <ChevronRight className="w-4 h-4 hidden group-hover:block" />
              </button>
            ) : (
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center font-mono-num text-xs font-bold shrink-0 border"
                style={{
                  background: "var(--accent-soft)",
                  borderColor: "color-mix(in srgb, var(--accent) 40%, transparent)",
                  color: "var(--accent)",
                }}
              >
                JB
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight truncate">JavBus Studio</div>
                <div className="text-[11px] truncate" style={{ color: "var(--muted)" }}>
                  媒体检索工作台
                </div>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="btn btn-subtle btn-sm !p-1"
              title="折叠侧边栏"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 flex flex-col gap-3">
          {renderNavGroup("core", "工作台", collapsed)}
          {renderNavGroup("library", "片库维护", collapsed)}
          {renderNavGroup("system", "系统", collapsed)}
        </nav>

        <div className="p-2.5 border-t flex flex-col gap-2" style={{ borderColor: "var(--border)" }}>
          {!collapsed && (
            <div
              className="px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2"
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              <span className="inline-flex items-center gap-1.5 font-medium truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: pushReady ? "var(--emerald)" : "var(--danger)" }}
                />
                {pushText}
              </span>
              <span className="text-[11px]" style={{ color: "var(--muted)" }}>
                {config?.proxy_enabled ? "代理开" : "直连"}
              </span>
            </div>
          )}

          {user ? (
            <div
              className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border ${
                collapsed ? "justify-center" : "justify-between"
              }`}
              style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            >
              {!collapsed && (
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{user.username}</div>
                  <div className="text-[11px] truncate" style={{ color: "var(--muted)" }}>
                    已登录
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={logout}
                className="btn btn-subtle btn-sm !p-1.5"
                title="退出登录"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={openLoginModal}
              className="btn btn-primary w-full"
              title="登录"
            >
              <LogIn className="w-4 h-4" />
              {!collapsed && "登录账号"}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
        {/* Top Utility Header */}
        <header
          className="sticky top-0 z-30 h-16 px-4 lg:px-7 border-b flex items-center justify-between gap-3 backdrop-blur-md"
          style={{
            background: "color-mix(in srgb, var(--bg) 86%, transparent)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              className="lg:hidden btn btn-ghost btn-sm !p-2"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开菜单"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="m-0 text-base font-bold leading-tight truncate">{pageMeta.title}</h1>
              <p className="m-0 text-xs hidden sm:block truncate" style={{ color: "var(--muted)" }}>
                {pageMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {bgTask && (
              <button
                type="button"
                onClick={() => navigate(bgTask.route)}
                className="btn btn-sm border animate-pulse"
                style={{
                  background: "var(--accent-soft)",
                  borderColor: "color-mix(in srgb, var(--accent) 45%, transparent)",
                  color: "var(--accent)",
                }}
              >
                <Activity className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{bgTask.label}</span>
                <span className="font-mono-num text-[11px]">{bgTask.detail}</span>
              </button>
            )}

            <button
              type="button"
              onClick={togglePrivacyMode}
              className={`btn btn-sm ${privacyMode ? "btn-ghost" : "btn-primary"}`}
              title="切换全局隐私遮罩（快捷键 P）"
            >
              {privacyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{privacyMode ? "隐私遮罩：开" : "隐私遮罩：关"}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="btn btn-ghost btn-sm !p-2"
              title={theme === "dark" ? "切换到浅色模式" : "切换到深色模式"}
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {!user && (
              <button type="button" onClick={openLoginModal} className="lg:hidden btn btn-primary btn-sm">
                登录
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 lg:px-7 py-5">{children}</main>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 max-w-[82vw] h-full p-4 flex flex-col gap-3 border-r"
            style={{ background: "var(--bg-elevated)", borderColor: "var(--border-strong)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: "var(--border)" }}>
              <span className="font-bold text-sm">JavBus Studio</span>
              <button type="button" className="btn btn-subtle btn-sm !p-1" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto flex flex-col gap-3">
              {renderNavGroup("core", "工作台")}
              {renderNavGroup("library", "片库维护")}
              {renderNavGroup("system", "系统")}
            </div>
            {user ? (
              <button type="button" onClick={logout} className="btn btn-ghost w-full">
                <LogOut className="w-4 h-4" />
                退出 {user.username}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openLoginModal();
                }}
                className="btn btn-primary w-full"
              >
                <LogIn className="w-4 h-4" />
                登录账号
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 border-t grid grid-cols-5 backdrop-blur-md"
        style={{
          background: "color-mix(in srgb, var(--bg-elevated) 92%, transparent)",
          borderColor: "var(--border)",
        }}
      >
        {(["search", "nosub", "library", "push", "settings"] as PageRoute[]).map((id) => {
          const item = NAV_ITEMS.find((n) => n.id === id)!;
          const Icon = item.icon;
          const active = route === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              className="flex flex-col items-center justify-center gap-0.5 bg-transparent border-0 cursor-pointer"
              style={{ color: active ? "var(--accent)" : "var(--muted)" }}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-medium">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
