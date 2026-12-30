const TOKEN_KEY = "javbus_token";
const USER_KEY = "javbus_user";

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getUser() {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

function setAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  sessionExpired = false;
}

function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

let sessionExpired = false;

function expireSession() {
  const hadSession = Boolean(getToken());
  clearAuth();
  if (typeof updateNavUI === "function") updateNavUI();
  if (!hadSession || sessionExpired) return;
  sessionExpired = true;
  if (typeof showToast === "function") {
    showToast("登录已过期，请重新登录", { type: "error", timeout: 6000 });
  }
  if (typeof openAuthModal === "function") openAuthModal();
}

async function ensureSession() {
  if (!getToken()) return false;
  // 打开页面先确认令牌还有效，过期了就清掉，避免显示已登录、配置却全是未配置
  try {
    const res = await authFetch("/api/auth/me");
    return res.ok;
  } catch {
    return false;
  }
}

async function authFetch(url, options = {}) {
  const headers = authHeaders(
    options.headers || { "Content-Type": "application/json" }
  );
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && getToken()) expireSession();
  return res;
}

function isLoggedIn() {
  return Boolean(getToken());
}

function ensureToastRoot() {
  let root = document.getElementById("toastStack");
  if (!root) {
    root = document.createElement("div");
    root.id = "toastStack";
    root.className = "toast-stack";
    document.body.appendChild(root);
  }
  return root;
}

function apiErrorMessage(data, fallback = "请求失败") {
  const detail = data?.detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => (typeof item === "string" ? item : item?.msg || item?.message || ""))
      .filter(Boolean);
    if (parts.length) return parts.join("；");
  }
  if (detail && typeof detail === "object") {
    if (typeof detail.msg === "string" && detail.msg.trim()) return detail.msg;
    if (typeof detail.message === "string" && detail.message.trim()) return detail.message;
  }
  if (typeof data?.message === "string" && data.message.trim()) return data.message;
  return fallback;
}

function pushFailureMessage(data, fallback = "推送失败") {
  const failed = (data?.results || [])
    .filter((row) => row && row.success === false)
    .map((row) => row.message)
    .filter(Boolean);
  if (failed.length) return failed.join("；");
  return apiErrorMessage(data, fallback);
}

let modalZIndex = 1200;
function bringModalToFront(el) {
  if (!el) return;
  modalZIndex += 10;
  el.style.zIndex = String(modalZIndex);
}

function showToast(message, { type = "error", timeout = 5200 } = {}) {
  const text = String(message || "").trim();
  if (!text) return;
  const root = ensureToastRoot();
  const toast = document.createElement("div");
  toast.className = `app-toast app-toast-${type}`;
  toast.innerHTML = `<div class="app-toast-text"></div><button class="app-toast-close" type="button" aria-label="关闭">×</button>`;
  toast.querySelector(".app-toast-text").textContent = text;
  const close = () => {
    toast.classList.add("is-leaving");
    setTimeout(() => toast.remove(), 220);
  };
  toast.querySelector(".app-toast-close").addEventListener("click", close);
  root.appendChild(toast);
  if (timeout > 0) setTimeout(close, timeout);
}

function ensureConfirmModal() {
  let modal = document.getElementById("appConfirmModal");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "appConfirmModal";
  modal.className = "modal hidden";
  modal.innerHTML = `
    <div class="modal-card app-confirm-card">
      <div class="modal-header">
        <h2 id="appConfirmTitle">请确认</h2>
      </div>
      <p id="appConfirmMessage" class="app-confirm-message"></p>
      <div class="app-confirm-actions">
        <button id="appConfirmCancelBtn" class="ghost-btn" type="button">取消</button>
        <button id="appConfirmOkBtn" type="button">确定</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  return modal;
}

function showAppConfirm({
  title = "请确认",
  message = "",
  confirmText = "确定",
  cancelText = "取消",
  danger = false,
} = {}) {
  const modal = ensureConfirmModal();
  const titleEl = document.getElementById("appConfirmTitle");
  const messageEl = document.getElementById("appConfirmMessage");
  const okBtn = document.getElementById("appConfirmOkBtn");
  const cancelBtn = document.getElementById("appConfirmCancelBtn");
  titleEl.textContent = title;
  messageEl.textContent = message;
  okBtn.textContent = confirmText;
  cancelBtn.textContent = cancelText;
  okBtn.classList.toggle("danger-btn", Boolean(danger));
  document.getElementById("appConfirmSkipBtn")?.classList.add("hidden");
  document.getElementById("appConfirmKeepBtn")?.classList.add("hidden");
  bringModalToFront(modal);
  modal.classList.remove("hidden");
  return new Promise((resolve) => {
    const finish = (value) => {
      modal.classList.add("hidden");
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      resolve(value);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onBackdrop = (event) => {
      if (event.target === modal) finish(false);
    };
    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
  });
}

function showPushExistChoice(message) {
  // 库里已有同番号时，四个选择：跳过已存在、删原片再推、只推不删、取消
  const modal = ensureConfirmModal();
  const titleEl = document.getElementById("appConfirmTitle");
  const messageEl = document.getElementById("appConfirmMessage");
  const okBtn = document.getElementById("appConfirmOkBtn");
  const cancelBtn = document.getElementById("appConfirmCancelBtn");
  let skipBtn = document.getElementById("appConfirmSkipBtn");
  if (!skipBtn) {
    skipBtn = document.createElement("button");
    skipBtn.id = "appConfirmSkipBtn";
    skipBtn.type = "button";
    skipBtn.className = "ghost-btn";
    cancelBtn.parentElement.insertBefore(skipBtn, okBtn);
  }
  let keepBtn = document.getElementById("appConfirmKeepBtn");
  if (!keepBtn) {
    keepBtn = document.createElement("button");
    keepBtn.id = "appConfirmKeepBtn";
    keepBtn.type = "button";
    keepBtn.className = "ghost-btn";
    cancelBtn.parentElement.insertBefore(keepBtn, okBtn);
  }
  titleEl.textContent = "本地已有同番号";
  messageEl.textContent = message;
  messageEl.style.whiteSpace = "pre-wrap";
  okBtn.textContent = "继续推送并删除原视频";
  keepBtn.textContent = "继续推送不删除";
  skipBtn.textContent = "跳过已存在的资源";
  cancelBtn.textContent = "取消推送";
  okBtn.classList.add("danger-btn");
  skipBtn.classList.remove("hidden");
  keepBtn.classList.remove("hidden");
  bringModalToFront(modal);
  modal.classList.remove("hidden");
  return new Promise((resolve) => {
    const finish = (value) => {
      modal.classList.add("hidden");
      skipBtn.classList.add("hidden");
      keepBtn.classList.add("hidden");
      okBtn.removeEventListener("click", onDelete);
      keepBtn.removeEventListener("click", onKeep);
      skipBtn.removeEventListener("click", onSkip);
      cancelBtn.removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      resolve(value);
    };
    const onDelete = () => finish("delete");
    const onKeep = () => finish("keep");
    const onSkip = () => finish("skip");
    const onCancel = () => finish("cancel");
    const onBackdrop = (event) => {
      if (event.target === modal) finish("cancel");
    };
    okBtn.addEventListener("click", onDelete);
    keepBtn.addEventListener("click", onKeep);
    skipBtn.addEventListener("click", onSkip);
    cancelBtn.addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
  });
}
