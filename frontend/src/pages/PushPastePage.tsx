import React, { useMemo, useState } from "react";
import { CloudUpload, FileSearch, Link2, Loader2, Trash2 } from "lucide-react";
import { extractOfflineLinks, parseLinkMeta } from "../lib/format";
import { useApp } from "../stores/appStore";
import { useToast } from "../stores/toastStore";

export function PushPastePage() {
  const { user, pushStatus, openLoginModal, openMagnetParseModal, pushEntries, confirm } = useApp();
  const toast = useToast();

  const [rawText, setRawText] = useState("");
  const [pushingAll, setPushingAll] = useState(false);

  const links = useMemo(() => extractOfflineLinks(rawText), [rawText]);
  const parsedItems = useMemo(
    () => links.map((link) => ({ link, ...parseLinkMeta(link) })),
    [links]
  );

  const target: "cd2" | "p115" =
    pushStatus?.backend === "p115" ? "p115" : pushStatus?.backend === "cd2" ? "cd2" : pushStatus?.p115_ready ? "p115" : "cd2";
  const label = target === "cd2" ? "CD2" : "115";

  const handlePushAll = async () => {
    if (!links.length) {
      toast.info("没有识别到 magnet 或 ed2k 链接");
      return;
    }
    if (!user) {
      toast.error("推送需要先登录");
      openLoginModal();
      return;
    }
    const ok = await confirm({
      title: `整条推送到 ${label}`,
      message: `确定将识别到的 ${links.length} 条链接推送到 ${label}？\n${
        target === "cd2" ? "CD2 将整条离线下载。" : "将整条提交至 115 离线下载（不弹出单文件选择）。"
      }`,
      confirmText: "继续",
    });
    if (!ok) return;

    setPushingAll(true);
    try {
      await pushEntries({
        entries: parsedItems.map((item) => ({
          code: "",
          link: item.link,
          title: item.title,
          size: item.size,
        })),
        target,
      });
    } finally {
      setPushingAll(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <section className="studio-card p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <h2 className="m-0 text-sm font-bold">粘贴离线链接</h2>
          </div>
          {rawText && (
            <button type="button" className="btn btn-subtle btn-sm" onClick={() => setRawText("")}>
              <Trash2 className="w-3.5 h-3.5" />
              清空
            </button>
          )}
        </div>
        <p className="m-0 text-xs" style={{ color: "var(--muted)" }}>
          支持直接粘贴网页或论坛整段文字，自动去重提取其中的 magnet / ed2k 链接。单条可先解析文件列表，批量可一键推送并自动检查本地重复片库。
        </p>
        <textarea
          className="studio-input font-mono-num text-xs resize-y min-h-[240px]"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={"magnet:?xt=urn:btih:xxxxxxxx\ned2k://|file|SSNI-730-C.mp4|5368709120|HASH|/\n也可直接粘贴整段含链接的文本..."}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="font-mono-num text-xs badge badge-muted">已提取 {links.length} 条链接</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!links.length}
              onClick={() => {
                if (!user) {
                  toast.error("解析链接需要先登录");
                  openLoginModal();
                  return;
                }
                const first = parsedItems[0];
                openMagnetParseModal({
                  magnet: first.link,
                  title: first.title,
                  size: first.size,
                  target,
                });
              }}
            >
              <FileSearch className="w-4 h-4" />
              解析第 1 条
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!links.length || pushingAll}
              onClick={handlePushAll}
            >
              {pushingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
              全部推送到 {label}
            </button>
          </div>
        </div>
      </section>

      <section className="studio-card p-5 flex flex-col gap-3">
        <h2 className="m-0 text-sm font-bold">识别清单（{parsedItems.length}）</h2>
        {parsedItems.length ? (
          <div className="flex flex-col gap-2 max-h-[480px] overflow-y-auto pr-1">
            {parsedItems.map((item, idx) => (
              <div
                key={item.link}
                className="rounded-xl border p-3 flex flex-col gap-1.5"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-num text-[11px] badge badge-muted">#{idx + 1}</span>
                    <span className="text-xs font-semibold truncate" title={item.title}>
                      {item.title}
                    </span>
                    {item.size && (
                      <span className="font-mono-num text-xs font-semibold shrink-0" style={{ color: "var(--accent)" }}>
                        {item.size}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm shrink-0"
                    onClick={() => {
                      if (!user) {
                        toast.error("解析链接需要先登录");
                        openLoginModal();
                        return;
                      }
                      openMagnetParseModal({
                        magnet: item.link,
                        title: item.title,
                        size: item.size,
                        target,
                      });
                    }}
                  >
                    解析
                  </button>
                </div>
                <div className="font-mono-num text-[11px] truncate" style={{ color: "var(--muted)" }}>
                  {item.link}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center py-16 text-xs" style={{ color: "var(--muted)" }}>
            在左侧粘贴链接后，这里会实时列出识别结果
          </div>
        )}
      </section>
    </div>
  );
}
