"use client";
import { useEffect, useSyncExternalStore } from "react";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

// The one Lenis instance, shared through a tiny external store.
let current: Lenis | null = null;
const subs = new Set<() => void>();
const publish = (l: Lenis | null) => { current = l; subs.forEach(f => f()); };
export const useLenis = () => useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb); }; }, () => current, () => null);

/** Lenis smooth scrolling driven by GSAP's ticker, so ScrollTrigger and Lenis share one clock. */
export default function SmoothScroll({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return; // native scrolling only
    const l = new Lenis({ lerp: 0.075, wheelMultiplier: 0.9, smoothWheel: true });
    l.on("scroll", ScrollTrigger.update);
    const tick = (t: number) => l.raf(t * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    publish(l);
    return () => { gsap.ticker.remove(tick); l.destroy(); publish(null); };
  }, []);
  return <>{children}</>;
}
