import React, { useEffect } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { GalleryImage } from "../lib/types";

interface LightboxModalProps {
  images: GalleryImage[];
  index: number;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
}

export function LightboxModal({ images, index, onChangeIndex, onClose }: LightboxModalProps) {
  useEffect(() => {
    if (!images.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && images.length > 1) {
        onChangeIndex((index - 1 + images.length) % images.length);
      } else if (e.key === "ArrowRight" && images.length > 1) {
        onChangeIndex((index + 1) % images.length);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [images.length, index, onChangeIndex, onClose]);

  if (!images.length) return null;
  const current = images[index] || images[0];

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/90 backdrop-blur-md flex flex-col items-center justify-between p-4 sm:p-6"
      onClick={onClose}
    >
      <div className="w-full max-w-6xl flex items-center justify-between text-white/90" onClick={(e) => e.stopPropagation()}>
        <span className="font-mono-num text-xs px-2.5 py-1 rounded-full bg-white/10">
          {index + 1} / {images.length} {current.label ? `· ${current.label}` : ""}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white border-0 cursor-pointer"
          aria-label="关闭灯箱"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div
        className="relative flex-1 w-full max-w-6xl flex items-center justify-center my-3 min-h-0"
        onClick={(e) => e.stopPropagation()}
      >
        {images.length > 1 && (
          <button
            type="button"
            onClick={() => onChangeIndex((index - 1 + images.length) % images.length)}
            className="absolute left-0 sm:left-2 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/15 cursor-pointer"
            aria-label="上一张"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
        <img
          src={current.src}
          alt={current.alt}
          className="max-h-full max-w-full object-contain rounded-xl shadow-2xl"
        />
        {images.length > 1 && (
          <button
            type="button"
            onClick={() => onChangeIndex((index + 1) % images.length)}
            className="absolute right-0 sm:right-2 z-10 p-2.5 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/15 cursor-pointer"
            aria-label="下一张"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      {images.length > 1 && (
        <div
          className="w-full max-w-5xl flex items-center justify-center gap-2 overflow-x-auto pb-1"
          onClick={(e) => e.stopPropagation()}
        >
          {images.map((img, i) => (
            <button
              key={`${img.src}-${i}`}
              type="button"
              onClick={() => onChangeIndex(i)}
              className={`shrink-0 w-16 h-11 rounded-lg overflow-hidden border-2 cursor-pointer p-0 bg-black/40 transition-all ${
                i === index ? "border-amber-400 scale-105 opacity-100" : "border-transparent opacity-55 hover:opacity-90"
              }`}
            >
              <img src={img.src} alt={img.alt} className="w-full h-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
