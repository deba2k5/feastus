"use client";
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { useLenis } from "./SmoothScroll";

/** Fullscreen player. Esc or the close button dismisses it; focus returns to the opener. */
export default function VideoModal({ open, onClose, src, poster, title }: { open: boolean; onClose: () => void; src: string; poster: string; title: string }) {
  const wrap = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null), close = useRef<HTMLButtonElement>(null);
  const lenis = useLenis();
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null, v = video.current;
    lenis?.stop(); document.documentElement.style.overflow = "hidden";
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    gsap.fromTo(wrap.current, { opacity: 0 }, { opacity: 1, duration: reduce ? 0.2 : 0.5, ease: "power2.out" });
    if (!reduce) gsap.fromTo(video.current, { scale: 0.94, y: 20 }, { scale: 1, y: 0, duration: 0.8, ease: "expo.out" });
    close.current?.focus();
    v?.play().catch(() => {});
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "Tab") { e.preventDefault(); close.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); lenis?.start(); document.documentElement.style.overflow = ""; v?.pause(); opener?.focus(); };
  }, [open, lenis, onClose]);
  if (!open) return null;
  return (
    <div ref={wrap} role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[90] grid place-items-center bg-ink/92 p-3 backdrop-blur-md">
      <video ref={video} src={src} poster={poster} controls playsInline className="aspect-video max-h-[86vh] w-full max-w-[1400px] rounded-2xl bg-black object-cover" />
      <p className="mono absolute bottom-6 left-1/2 -translate-x-1/2 text-cream/55">Placeholder film made from the site artwork</p>
      <button ref={close} type="button" onClick={onClose} className="pill pill-glass absolute top-6 right-6">Close ✕</button>
    </div>
  );
}
