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

function ensurePushExistModal() {
  let modal = document.getElementById("pushExistModal");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "pushExistModal";
  modal.className = "modal hidden";
  modal.innerHTML = `
    <div class="modal-card push-exist-modal-card">
      <div class="modal-header">
        <h2>本地已有同番号</h2>
        <label class="push-exist-select-all">
          <input type="checkbox" id="pushExistSelectAll" checked />
          <span>全选跳过</span>
        </label>
      </div>
      <p class="field-hint push-exist-hint">已勾选的条目将跳过推送；取消勾选将继续推送，便于按名称和体积对比后单独处理。</p>
      <div id="pushExistList" class="push-exist-list"></div>
      <div class="push-exist-footer">
        <label class="push-exist-delete-toggle">
          <input type="checkbox" id="pushExistDeleteCb" checked />
          <span>推送未跳过项时删除本地原视频</span>
        </label>
        <p id="pushExistSummary" class="push-exist-summary"></p>
        <div class="app-confirm-actions">
          <button id="pushExistCancelBtn" class="ghost-btn" type="button">取消</button>
          <button id="pushExistConfirmBtn" type="button">推送</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(modal);
  return modal;
}

function escapeConfirmHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showPushExistChoice({ groups = [], totalCount = 0 } = {}) {
  const modal = ensurePushExistModal();
  const listEl = document.getElementById("pushExistList");
  const selectAllCb = document.getElementById("pushExistSelectAll");
  const deleteCb = document.getElementById("pushExistDeleteCb");
  const summaryEl = document.getElementById("pushExistSummary");
  const cancelBtn = document.getElementById("pushExistCancelBtn");
  const confirmBtn = document.getElementById("pushExistConfirmBtn");

  const safeFormatBytes =
    typeof formatBytes === "function" ? formatBytes : (size) => (size ? `${size} B` : "0 B");

  const renderIncoming = (incomingList) => {
    const items = Array.isArray(incomingList) ? incomingList : [];
    if (!items.length) {
      return `<div class="push-exist-entry push-exist-empty">未获取到本次待推资源信息</div>`;
    }
    return items
      .map((item) => {
        const name = String(item?.title || "").trim() || "未命名资源";
        const size = String(item?.size || "").trim() || "体积未知";
        return `
          <div class="push-exist-entry">
            <div class="push-exist-entry-main">
              <span class="push-exist-name" title="${escapeConfirmHtml(name)}">${escapeConfirmHtml(name)}</span>
              <span class="push-exist-size">${escapeConfirmHtml(size)}</span>
            </div>
          </div>`;
      })
      .join("");
  };

  const renderLocalFiles = (files) =>
    (files || [])
      .map((file) => {
        const name = String(file?.name || "").trim() || "未命名文件";
        const size = safeFormatBytes(file?.size) || "0 B";
        const path = String(file?.path || "").trim();
        return `
          <div class="push-exist-entry">
            <div class="push-exist-entry-main">
              <span class="push-exist-name" title="${escapeConfirmHtml(name)}">${escapeConfirmHtml(name)}</span>
              <span class="push-exist-size">${escapeConfirmHtml(size)}</span>
            </div>
            ${path ? `<div class="push-exist-path" title="${escapeConfirmHtml(path)}">${escapeConfirmHtml(path)}</div>` : ""}
          </div>`;
      })
      .join("");

  listEl.innerHTML = groups
    .map(
      (group, index) => `
      <label class="push-exist-item is-skipped" data-index="${index}">
        <div class="push-exist-item-head">
          <input type="checkbox" class="push-exist-cb" data-index="${index}" checked />
          <span class="push-exist-code">${escapeConfirmHtml(group.code || "")}</span>
          <span class="push-exist-badge is-skip">将跳过</span>
        </div>
        <div class="push-exist-compare">
          <div class="push-exist-col push-exist-local">
            <span class="push-exist-col-label">本地已有</span>
            ${renderLocalFiles(group.files)}
          </div>
          <div class="push-exist-col push-exist-incoming">
            <span class="push-exist-col-label">本次待推</span>
            ${renderIncoming(group.incoming)}
          </div>
        </div>
      </label>`
    )
    .join("");

  selectAllCb.checked = true;
  selectAllCb.indeterminate = false;
  deleteCb.checked = true;

  const getCheckboxes = () => Array.from(listEl.querySelectorAll(".push-exist-cb"));
  const effectiveTotal = Math.max(
    Number(totalCount) || 0,
    groups.reduce((sum, group) => sum + Math.max(1, (group.incoming || []).length), 0)
  );

  const syncState = () => {
    const checkboxes = getCheckboxes();
    const deleteOn = Boolean(deleteCb.checked);
    let skippedGroupsCount = 0;
    let skippedTargetsCount = 0;
    let uncheckedGroupsCount = 0;

    checkboxes.forEach((cb) => {
      const idx = Number(cb.dataset.index);
      const group = groups[idx];
      const itemEl = cb.closest(".push-exist-item");
      const badgeEl = itemEl?.querySelector(".push-exist-badge");
      const targetUnits = Math.max(1, (group?.incoming || []).length);
      if (cb.checked) {
        skippedGroupsCount += 1;
        skippedTargetsCount += targetUnits;
        itemEl?.classList.add("is-skipped");
        itemEl?.classList.remove("is-delete", "is-keep");
        if (badgeEl) {
          badgeEl.textContent = "将跳过";
          badgeEl.className = "push-exist-badge is-skip";
        }
      } else {
        uncheckedGroupsCount += 1;
        itemEl?.classList.remove("is-skipped");
        itemEl?.classList.toggle("is-delete", deleteOn);
        itemEl?.classList.toggle("is-keep", !deleteOn);
        if (badgeEl) {
          badgeEl.textContent = deleteOn ? "删原视频并推送" : "保留原视频并推送";
          badgeEl.className = `push-exist-badge ${deleteOn ? "is-delete" : "is-keep"}`;
        }
      }
    });

    selectAllCb.checked = checkboxes.length > 0 && skippedGroupsCount === checkboxes.length;
    selectAllCb.indeterminate = skippedGroupsCount > 0 && skippedGroupsCount < checkboxes.length;

    const pushCount = Math.max(0, effectiveTotal - skippedTargetsCount);
    const deleteCount = deleteOn ? uncheckedGroupsCount : 0;
    confirmBtn.classList.toggle("danger-btn", deleteCount > 0);

    if (pushCount === 0) {
      summaryEl.textContent = `全部 ${effectiveTotal} 项均已勾选跳过，点击「推送」后不会提交任务`;
    } else if (deleteCount > 0) {
      const skipPart = skippedTargetsCount > 0 ? `，跳过 ${skippedTargetsCount} 项` : "";
      summaryEl.textContent = `将推送 ${pushCount} 项（并删除 ${deleteCount} 个本地已有番号的原视频）${skipPart}`;
    } else if (uncheckedGroupsCount > 0) {
      const skipPart = skippedTargetsCount > 0 ? `，跳过 ${skippedTargetsCount} 项` : "";
      summaryEl.textContent = `将推送 ${pushCount} 项（保留本地原视频）${skipPart}`;
    } else {
      summaryEl.textContent = `将跳过 ${skippedTargetsCount} 项本地已存在资源，推送其余 ${pushCount} 项`;
    }
  };

  syncState();
  bringModalToFront(modal);
  modal.classList.remove("hidden");

  return new Promise((resolve) => {
    const cleanup = () => {
      modal.classList.add("hidden");
      selectAllCb.removeEventListener("change", onSelectAll);
      deleteCb.removeEventListener("change", syncState);
      listEl.removeEventListener("change", onItemChange);
      cancelBtn.removeEventListener("click", onCancel);
      confirmBtn.removeEventListener("click", onConfirm);
      modal.removeEventListener("click", onBackdrop);
    };
    const onSelectAll = () => {
      getCheckboxes().forEach((cb) => {
        cb.checked = selectAllCb.checked;
      });
      syncState();
    };
    const onItemChange = (event) => {
      if (event.target.classList.contains("push-exist-cb")) {
        syncState();
      }
    };
    const onCancel = () => {
      cleanup();
      resolve({
        cancelled: true,
        skipGroups: [],
        deleteGroups: [],
        keepGroups: [],
        groups,
      });
    };
    const onConfirm = () => {
      const skipGroups = [];
      const uncheckedGroups = [];
      getCheckboxes().forEach((cb) => {
        const group = groups[Number(cb.dataset.index)];
        if (!group) return;
        if (cb.checked) skipGroups.push(group);
        else uncheckedGroups.push(group);
      });
      const deleteOriginal = Boolean(deleteCb.checked);
      cleanup();
      resolve({
        cancelled: false,
        skipGroups,
        deleteGroups: deleteOriginal ? uncheckedGroups : [],
        keepGroups: deleteOriginal ? [] : uncheckedGroups,
        groups,
      });
    };
    const onBackdrop = (event) => {
      if (event.target === modal) onCancel();
    };

    selectAllCb.addEventListener("change", onSelectAll);
    deleteCb.addEventListener("change", syncState);
    listEl.addEventListener("change", onItemChange);
    cancelBtn.addEventListener("click", onCancel);
    confirmBtn.addEventListener("click", onConfirm);
    modal.addEventListener("click", onBackdrop);
  });
}
