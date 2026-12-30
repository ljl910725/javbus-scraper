import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  FolderSearch,
  Globe,
  Languages,
  Loader2,
  Plus,
  Save,
  Server,
  Sliders,
  Trash2,
} from "lucide-react";
import { apiJson } from "../lib/api";
import type { UserSettings } from "../lib/types";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";
import { FolderBrowserModal } from "../components/FolderBrowserModal";

type SettingsTab = "push" | "proxy" | "translate" | "ui";

const EMPTY_FORM = {
  push_backend: "cd2",
  cd2_host: "",
  cd2_auth_mode: "password",
  cd2_username: "",
  cd2_password: "",
  cd2_token: "",
  cd2_push_folders: [] as { id: string; name: string; path: string }[],
  p115_cookie: "",
  p115_folder_path: "",
  p115_folder_cid: "",
  proxy_enabled: false,
  http_proxy: "",
  https_proxy: "",
  translate_engine: "free",
  translate_target_lang: "zh-CN",
  ai_translate_base_url: "https://api.openai.com/v1",
  ai_translate_api_key: "",
  ai_translate_model: "gpt-4o-mini",
  results_page_size: 10,
};

export function SettingsPage() {
  const { user, openLoginModal, refreshAppStatus } = useApp();
  const toast = useToast();

  const [tab, setTab] = useState<SettingsTab>("push");
  const [form, setForm] = useState(EMPTY_FORM);
  const [hasSecrets, setHasSecrets] = useState({
    cd2_password: false,
    cd2_token: false,
    p115_cookie: false,
    ai_translate_api_key: false,
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingCd2, setTestingCd2] = useState(false);
  const [cd2TestMsg, setCd2TestMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const [cd2BrowseRowId, setCd2BrowseRowId] = useState<string | null>(null);
  const [p115BrowseOpen, setP115BrowseOpen] = useState(false);

  const applySettings = useCallback((s: Partial<UserSettings>) => {
    setHasSecrets({
      cd2_password: s.cd2_password === "***",
      cd2_token: s.cd2_token === "***",
      p115_cookie: s.p115_cookie === "***",
      ai_translate_api_key: s.ai_translate_api_key === "***",
    });
    const folders =
      s.cd2_push_folders && s.cd2_push_folders.length
        ? s.cd2_push_folders
        : s.cd2_offline_folder
          ? [{ id: "default", name: "默认", path: s.cd2_offline_folder }]
          : [];
    setForm({
      push_backend: s.push_backend || "cd2",
      cd2_host: s.cd2_host || "",
      cd2_auth_mode: s.cd2_auth_mode || "password",
      cd2_username: s.cd2_username || "",
      cd2_password: s.cd2_password === "***" ? "" : s.cd2_password || "",
      cd2_token: s.cd2_token === "***" ? "" : s.cd2_token || "",
      cd2_push_folders: folders,
      p115_cookie: s.p115_cookie === "***" ? "" : s.p115_cookie || "",
      p115_folder_path: s.p115_folder_path || "",
      p115_folder_cid: s.p115_folder_cid || "",
      proxy_enabled: Boolean(s.proxy_enabled),
      http_proxy: s.http_proxy || "",
      https_proxy: s.https_proxy || "",
      translate_engine: s.translate_engine || "free",
      translate_target_lang: s.translate_target_lang || "zh-CN",
      ai_translate_base_url: s.ai_translate_base_url || "https://api.openai.com/v1",
      ai_translate_api_key: s.ai_translate_api_key === "***" ? "" : s.ai_translate_api_key || "",
      ai_translate_model: s.ai_translate_model || "gpt-4o-mini",
      results_page_size: Number(s.results_page_size) || 10,
    });
  }, []);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await apiJson<{ settings: UserSettings }>("/api/settings");
      applySettings(data.settings || {});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "加载配置失败");
    } finally {
      setLoading(false);
    }
  }, [user, applySettings, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) {
    return (
      <div className="studio-card p-10 text-center flex flex-col items-center gap-3">
        <p className="m-0 text-sm" style={{ color: "var(--muted)" }}>
          请先登录后修改个人系统配置
        </p>
        <button type="button" className="btn btn-primary" onClick={openLoginModal}>
          立即登录
        </button>
      </div>
    );
  }

  const normalizeHost = (host: string) =>
    host
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, "");

  const buildPayload = () => {
    const payload: Record<string, unknown> = {
      push_backend: form.push_backend,
      cd2_host: normalizeHost(form.cd2_host),
      cd2_auth_mode: form.cd2_auth_mode,
      cd2_username: form.cd2_username,
      cd2_push_folders: form.cd2_push_folders.filter((f) => f.path.trim()),
      p115_folder_path: form.p115_folder_path.trim(),
      p115_folder_cid: form.p115_folder_cid.trim(),
      proxy_enabled: form.proxy_enabled,
      http_proxy: form.http_proxy.trim(),
      https_proxy: form.https_proxy.trim(),
      translate_engine: form.translate_engine,
      translate_target_lang: form.translate_target_lang.trim() || "zh-CN",
      ai_translate_base_url: form.ai_translate_base_url.trim(),
      ai_translate_model: form.ai_translate_model.trim(),
      results_page_size: form.results_page_size,
    };
    if (form.cd2_password) payload.cd2_password = form.cd2_password;
    if (form.cd2_token) payload.cd2_token = form.cd2_token;
    if (form.p115_cookie) payload.p115_cookie = form.p115_cookie;
    if (form.ai_translate_api_key) payload.ai_translate_api_key = form.ai_translate_api_key;
    return payload;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiJson<{ settings: UserSettings }>("/api/settings", {
        method: "PUT",
        body: JSON.stringify(buildPayload()),
      });
      applySettings(data.settings || {});
      await refreshAppStatus(true);
      toast.success("配置已保存并立即生效");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleTestCd2 = async () => {
    setTestingCd2(true);
    setCd2TestMsg(null);
    try {
      const data = await apiJson<{
        connected: boolean;
        version?: string;
        message?: string;
        push_folders?: { valid: boolean }[];
      }>("/api/cd2/test", {
        method: "POST",
        body: JSON.stringify(buildPayload()),
      });
      if (!data.connected) {
        setCd2TestMsg({ text: data.message || "连接失败", ok: false });
      } else {
        const list = data.push_folders || [];
        const valid = list.filter((f) => f.valid).length;
        setCd2TestMsg({
          text: `连接成功${data.version ? ` (v${data.version})` : ""}，${valid}/${list.length} 个目录可用`,
          ok: valid > 0 || list.length === 0,
        });
      }
    } catch (err) {
      setCd2TestMsg({ text: err instanceof Error ? err.message : "连接失败", ok: false });
    } finally {
      setTestingCd2(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-5 max-w-4xl">
      {/* Segmented Settings Nav */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap p-1 rounded-xl border gap-1"
          style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
        >
          {(
            [
              ["push", "推送服务", Server],
              ["proxy", "网络代理", Globe],
              ["translate", "翻译引擎", Languages],
              ["ui", "界面偏好", Sliders],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`btn btn-sm !rounded-lg ${tab === id ? "btn-primary" : "btn-subtle"}`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <button type="submit" className="btn btn-primary" disabled={saving || loading}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? "保存中..." : "保存配置"}
        </button>
      </div>

      {/* Push Backend Tab */}
      {tab === "push" && (
        <div className="flex flex-col gap-4">
          <section className="studio-card p-5 flex flex-col gap-4">
            <h2 className="m-0 text-sm font-bold">CloudDrive2 与主推送方式</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                默认推送方式
                <select
                  className="studio-input"
                  value={form.push_backend}
                  onChange={(e) => setForm((f) => ({ ...f, push_backend: e.target.value }))}
                >
                  <option value="cd2">CloudDrive2</option>
                  <option value="p115">115 直连</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                CD2 gRPC 地址
                <input
                  type="text"
                  className="studio-input font-mono-num"
                  value={form.cd2_host}
                  onChange={(e) => setForm((f) => ({ ...f, cd2_host: e.target.value }))}
                  placeholder="192.168.1.135:19798"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                CD2 认证方式
                <select
                  className="studio-input"
                  value={form.cd2_auth_mode}
                  onChange={(e) => setForm((f) => ({ ...f, cd2_auth_mode: e.target.value }))}
                >
                  <option value="password">用户名 + 密码</option>
                  <option value="token">API 令牌</option>
                </select>
              </label>

              {form.cd2_auth_mode === "token" ? (
                <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  CD2 API 令牌 {hasSecrets.cd2_token && <span style={{ color: "var(--emerald)" }}>（已保存，留空保持不变）</span>}
                  <input
                    type="password"
                    className="studio-input font-mono-num"
                    value={form.cd2_token}
                    onChange={(e) => setForm((f) => ({ ...f, cd2_token: e.target.value }))}
                    placeholder="填写新的 API Token"
                  />
                </label>
              ) : (
                <>
                  <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    CD2 用户名
                    <input
                      type="text"
                      className="studio-input"
                      value={form.cd2_username}
                      onChange={(e) => setForm((f) => ({ ...f, cd2_username: e.target.value }))}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    CD2 密码 {hasSecrets.cd2_password && <span style={{ color: "var(--emerald)" }}>（已保存）</span>}
                    <input
                      type="password"
                      className="studio-input"
                      value={form.cd2_password}
                      onChange={(e) => setForm((f) => ({ ...f, cd2_password: e.target.value }))}
                      placeholder="留空保持原密码"
                    />
                  </label>
                </>
              )}
            </div>

            <div className="pt-2 border-t flex flex-col gap-2.5" style={{ borderColor: "var(--border)" }}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">CD2 推送目录映射</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      cd2_push_folders: [
                        ...f.cd2_push_folders,
                        { id: `folder-${Date.now()}`, name: `目录${f.cd2_push_folders.length + 1}`, path: "" },
                      ],
                    }))
                  }
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加目录
                </button>
              </div>

              {form.cd2_push_folders.map((folder) => (
                <div key={folder.id} className="grid grid-cols-1 sm:grid-cols-[160px_1fr_auto] gap-2 items-center">
                  <input
                    type="text"
                    className="studio-input !py-1.5 text-xs"
                    value={folder.name}
                    placeholder="目录别名"
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        cd2_push_folders: f.cd2_push_folders.map((x) =>
                          x.id === folder.id ? { ...x, name: e.target.value } : x
                        ),
                      }))
                    }
                  />
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      className="studio-input !py-1.5 text-xs font-mono-num"
                      value={folder.path}
                      placeholder="/115open/电影"
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          cd2_push_folders: f.cd2_push_folders.map((x) =>
                            x.id === folder.id ? { ...x, path: e.target.value } : x
                          ),
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm shrink-0"
                      onClick={() => setCd2BrowseRowId(folder.id)}
                    >
                      <FolderSearch className="w-3.5 h-3.5" />
                      浏览
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm !p-1.5"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        cd2_push_folders: f.cd2_push_folders.filter((x) => x.id !== folder.id),
                      }))
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button type="button" className="btn btn-ghost btn-sm" disabled={testingCd2} onClick={handleTestCd2}>
                  {testingCd2 ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  测试 CD2 连接
                </button>
                {cd2TestMsg && (
                  <span className="text-xs" style={{ color: cd2TestMsg.ok ? "var(--emerald)" : "var(--danger)" }}>
                    {cd2TestMsg.text}
                  </span>
                )}
              </div>
            </div>
          </section>

          <section className="studio-card p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-sm font-bold">115 网盘直连配置</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setP115BrowseOpen(true)}>
                <FolderSearch className="w-3.5 h-3.5" />
                浏览 115 目录
              </button>
            </div>
            <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              115 Cookie {hasSecrets.p115_cookie && <span style={{ color: "var(--emerald)" }}>（已保存，留空保持不变）</span>}
              <textarea
                rows={3}
                className="studio-input font-mono-num text-xs"
                value={form.p115_cookie}
                onChange={(e) => setForm((f) => ({ ...f, p115_cookie: e.target.value }))}
                placeholder="UID=...; CID=...; SEID=..."
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                离线保存路径
                <input
                  type="text"
                  className="studio-input font-mono-num"
                  value={form.p115_folder_path}
                  onChange={(e) => setForm((f) => ({ ...f, p115_folder_path: e.target.value }))}
                  placeholder="/电影"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                目录 CID
                <input
                  type="text"
                  className="studio-input font-mono-num"
                  value={form.p115_folder_cid}
                  onChange={(e) => setForm((f) => ({ ...f, p115_folder_cid: e.target.value }))}
                  placeholder="例如 123456789"
                />
              </label>
            </div>
          </section>
        </div>
      )}

      {/* Proxy Tab */}
      {tab === "proxy" && (
        <section className="studio-card p-5 flex flex-col gap-4">
          <label className="inline-flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={form.proxy_enabled}
              onChange={(e) => setForm((f) => ({ ...f, proxy_enabled: e.target.checked }))}
              className="accent-amber-500 w-4 h-4"
            />
            启用网络代理（抓取 JavBus 与外挂字幕时使用）
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              HTTP 代理
              <input
                type="text"
                className="studio-input font-mono-num"
                value={form.http_proxy}
                onChange={(e) => setForm((f) => ({ ...f, http_proxy: e.target.value }))}
                placeholder="http://192.168.1.135:7890"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              HTTPS 代理（留空默认复用 HTTP 代理）
              <input
                type="text"
                className="studio-input font-mono-num"
                value={form.https_proxy}
                onChange={(e) => setForm((f) => ({ ...f, https_proxy: e.target.value }))}
                placeholder="http://192.168.1.135:7890"
              />
            </label>
          </div>
        </section>
      )}

      {/* Translate Tab */}
      {tab === "translate" && (
        <section className="studio-card p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            翻译引擎
            <select
              className="studio-input"
              value={form.translate_engine}
              onChange={(e) => setForm((f) => ({ ...f, translate_engine: e.target.value }))}
            >
              <option value="free">免费引擎 (MyMemory)</option>
              <option value="ai">AI 翻译（OpenAI 兼容）</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            目标语言
            <input
              type="text"
              className="studio-input font-mono-num"
              value={form.translate_target_lang}
              onChange={(e) => setForm((f) => ({ ...f, translate_target_lang: e.target.value }))}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium sm:col-span-2" style={{ color: "var(--text-secondary)" }}>
            AI API Base URL
            <input
              type="text"
              className="studio-input font-mono-num"
              value={form.ai_translate_base_url}
              onChange={(e) => setForm((f) => ({ ...f, ai_translate_base_url: e.target.value }))}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            AI API Key {hasSecrets.ai_translate_api_key && <span style={{ color: "var(--emerald)" }}>（已保存）</span>}
            <input
              type="password"
              className="studio-input font-mono-num"
              value={form.ai_translate_api_key}
              onChange={(e) => setForm((f) => ({ ...f, ai_translate_api_key: e.target.value }))}
              placeholder="留空保持原密钥"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            AI 模型名称
            <input
              type="text"
              className="studio-input font-mono-num"
              value={form.ai_translate_model}
              onChange={(e) => setForm((f) => ({ ...f, ai_translate_model: e.target.value }))}
            />
          </label>
        </section>
      )}

      {/* UI Preferences Tab */}
      {tab === "ui" && (
        <section className="studio-card p-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium max-w-xs" style={{ color: "var(--text-secondary)" }}>
            搜索结果默认每页条数
            <select
              className="studio-input"
              value={form.results_page_size}
              onChange={(e) => setForm((f) => ({ ...f, results_page_size: Number(e.target.value) }))}
            >
              {[10, 20, 30, 50, 100].map((s) => (
                <option key={s} value={s}>
                  {s} 条 / 页
                </option>
              ))}
            </select>
          </label>
          <p className="m-0 text-xs" style={{ color: "var(--muted)" }}>
            深/浅色主题与全局隐私遮罩状态已自动记忆在当前浏览器中（顶栏可随时切换，按键盘 `P` 键可秒切隐私遮罩）。
          </p>
        </section>
      )}

      <FolderBrowserModal
        open={Boolean(cd2BrowseRowId)}
        mode="cd2"
        title="浏览 CD2 离线目录"
        cd2Payload={buildPayload()}
        initialPath={
          form.cd2_push_folders.find((f) => f.id === cd2BrowseRowId)?.path || "/"
        }
        pickLabel="选为推送目录"
        onClose={() => setCd2BrowseRowId(null)}
        onSelectFolder={({ path, name }) => {
          setForm((f) => ({
            ...f,
            cd2_push_folders: f.cd2_push_folders.map((x) =>
              x.id === cd2BrowseRowId
                ? { ...x, path, name: x.name || name || path.split("/").filter(Boolean).pop() || "" }
                : x
            ),
          }));
          setCd2BrowseRowId(null);
        }}
      />

      <FolderBrowserModal
        open={p115BrowseOpen}
        mode="p115"
        title="选择 115 离线保存目录"
        initialCid={form.p115_folder_cid || "0"}
        pickLabel="选为保存目录"
        onClose={() => setP115BrowseOpen(false)}
        onSelectFolder={({ path, cid }) => {
          setForm((f) => ({
            ...f,
            p115_folder_path: path || "/",
            p115_folder_cid: cid || "0",
          }));
          setP115BrowseOpen(false);
        }}
      />
    </form>
  );
}
