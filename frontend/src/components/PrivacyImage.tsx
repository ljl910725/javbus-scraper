import React, { useState } from "react";
import { Eye, EyeOff, Maximize2 } from "lucide-react";
import { useApp } from "../stores/appStore";
import type { GalleryImage } from "../lib/types";

interface PrivacyImageProps {
  src: string;
  alt: string;
  className?: string;
  aspectClass?: string;
  gallery?: GalleryImage[];
  galleryIndex?: number;
  compact?: boolean;
}

export function PrivacyImage({
  src,
  alt,
  className = "",
  aspectClass = "aspect-[1.48/1]",
  gallery,
  galleryIndex = 0,
  compact = false,
}: PrivacyImageProps) {
  const { privacyMode, openLightbox } = useApp();
  const [localReveal, setLocalReveal] = useState(false);

  const visible = !privacyMode || localReveal;

  if (!src) {
    return (
      <div
        className={`${aspectClass} ${className} flex items-center justify-center rounded-xl text-xs select-none`}
        style={{ background: "var(--surface-2)", color: "var(--muted)" }}
      >
        暂无封面
      </div>
    );
  }

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!visible) {
      setLocalReveal(true);
      return;
    }
    const list = gallery?.length ? gallery : [{ src, alt, label: alt }];
    openLightbox(list, galleryIndex);
  };

  return (
    <div
      onClick={handleClick}
      className={`group relative overflow-hidden rounded-xl cursor-pointer select-none ${aspectClass} ${className}`}
      style={{ background: "var(--surface-2)" }}
    >
      {visible ? (
        <>
          <img
            src={src}
            alt={alt}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white/90">
              <Maximize2 className="w-3 h-3" />
              {compact ? "放大" : "查看大图"}
            </span>
            {privacyMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLocalReveal(false);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-black/60 text-white hover:bg-black/80 border border-white/15 cursor-pointer"
              >
                <EyeOff className="w-3 h-3" />
                隐藏
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 px-2 text-center transition-colors group-hover:bg-white/[0.04]">
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center"
            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
          >
            <Eye className="w-4 h-4" />
          </div>
          <span className="text-[11px] font-medium" style={{ color: "var(--muted)" }}>
            隐私保护 · 点击查看
          </span>
        </div>
      )}
    </div>
  );
}
