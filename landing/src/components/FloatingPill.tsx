"use client";
import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { REPO } from "./CtaSection";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Glass pill fixed at the bottom: appears after the hero, hides once the light CTA panel arrives. */
export default function FloatingPill() {
  const el = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    const show = (v: boolean) => gsap.to(el.current, { autoAlpha: v ? 1 : 0, y: v ? 0 : 24, duration: 0.45, ease: v ? "power3.out" : "power2.in", overwrite: true });
    gsap.set(el.current, { autoAlpha: 0, y: 24 });
    ScrollTrigger.create({
      trigger: "#how", start: "top 50%", endTrigger: "#start", end: "top 90%", refreshPriority: -2,
      onToggle: s => show(s.isActive),
    });
    // Dark nav while it sits over the light CTA panel.
    ScrollTrigger.create({ trigger: "#start", start: "top 60px", endTrigger: "footer", end: "top 60px", refreshPriority: -2, toggleClass: { targets: "header", className: "nav-light" } });
  });
  return (
    <div ref={el} className="invisible fixed bottom-6 left-1/2 z-40 -translate-x-1/2">
      <div className="pill-glass flex items-center rounded-full border p-1.5 shadow-[0_20px_60px_-20px_rgba(0,0,0,.6)]">
        <a href="#start" className="pill pill-solid !h-10">Plan an event</a>
        <span className="mx-1 h-5 w-px bg-cream/25" aria-hidden="true" />
        <a href={REPO} target="_blank" rel="noreferrer" className="pill !h-10 text-cream hover:text-orange">GitHub ↗</a>
      </div>
    </div>
  );
}
