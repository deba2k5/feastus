"use client";
import { useImperativeHandle, useRef, type Ref } from "react";
import gsap from "gsap";

export type GrowPillHandle = { in: () => gsap.core.Timeline; out: () => gsap.core.Timeline; root: () => HTMLElement | null };

/**
 * A pill button that enters as a small circle, stretches into a pill, then fades its label in.
 * The stretch is a clip-path reveal on the background so the label never reflows.
 */
export default function GrowPill({ href, children, variant = "solid", className = "", ref }: {
  href: string; children: React.ReactNode; variant?: "solid" | "glass"; className?: string; ref?: Ref<GrowPillHandle>;
}) {
  const root = useRef<HTMLAnchorElement>(null);
  const q = (s: string) => root.current?.querySelector<HTMLElement>(s) ?? null;
  const circle = "inset(0 calc(50% - 23px) 0 calc(50% - 23px) round 999px)";
  useImperativeHandle(ref, () => ({
    root: () => root.current,
    in: () => gsap.timeline()
      .fromTo(root.current, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(2)" })
      .fromTo(q(".gp-bg"), { clipPath: circle }, { clipPath: "inset(0 0 0 0 round 999px)", duration: 0.7, ease: "expo.inOut" }, 0.25)
      .fromTo(q(".gp-label"), { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.45, ease: "power2.out" }, 0.75),
    out: () => gsap.timeline()
      .to(q(".gp-label"), { opacity: 0, duration: 0.25 })
      .to(q(".gp-bg"), { clipPath: circle, duration: 0.5, ease: "expo.inOut" }, 0.1)
      .to(root.current, { opacity: 0, scale: 0.6, duration: 0.35, ease: "power2.in" }, 0.45),
  }));
  return (
    <a ref={root} href={href} className={`relative inline-grid h-[46px] place-items-center px-6 ${className}`}>
      <span aria-hidden="true" className={`gp-bg absolute inset-0 rounded-full ${variant === "solid" ? "bg-orange" : "border border-cream/30 bg-cream/10 backdrop-blur-xl"}`} />
      <span className={`gp-label mono relative flex items-center gap-2 whitespace-nowrap ${variant === "solid" ? "text-ink" : "text-cream"}`}>{children}</span>
    </a>
  );
}
