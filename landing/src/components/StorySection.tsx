"use client";
import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import ThinToSolidText, { type ThinToSolidHandle } from "./ThinToSolidText";
import GrowPill, { type GrowPillHandle } from "./GrowPill";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const BEATS = [
  "every event\nfeeds people blind.",
  "order too much\nor too little.",
  "what if there was\nanother way?",
];

/** Barely visible circle of fine radiating lines, partly off the right edge. */
function RadiantCircle() {
  const n = 180;
  return (
    <svg viewBox="-500 -500 1000 1000" className="radiant pointer-events-none absolute will-change-transform top-1/2 -right-[22vw] size-[min(110vw,130vh)] -translate-y-1/2 text-orange opacity-[0.09]" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2, r0 = i % 3 === 0 ? 150 : 210;
        const r = (v: number) => Math.round(v * 100) / 100; // same string on server and client
        return <line key={i} x1={r(Math.cos(a) * r0)} y1={r(Math.sin(a) * r0)} x2={r(Math.cos(a) * 495)} y2={r(Math.sin(a) * 495)} stroke="currentColor" strokeWidth={i % 6 === 0 ? 1.4 : 0.6} />;
      })}
      <circle r="495" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle r="150" fill="none" stroke="currentColor" strokeWidth="0.8" />
    </svg>
  );
}

export default function StorySection() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const beats = useRef<(ThinToSolidHandle | null)[]>([]);
  const meet = useRef<ThinToSolidHandle>(null);
  const brand = useRef<ThinToSolidHandle>(null);
  const pill = useRef<GrowPillHandle>(null);

  useGSAP((_c, contextSafe) => {
    const mm = gsap.matchMedia();
    // Full experience: pin the stage and scrub through one message at a time.
    mm.add({ big: "(min-width: 768px) and (prefers-reduced-motion: no-preference)", small: "(max-width: 767px) and (prefers-reduced-motion: no-preference)" }, ctx => {
      const small = !!ctx.conditions?.small;
      const build = contextSafe!(() => {
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: { trigger: section.current, start: "top top", end: small ? "+=220%" : "+=320%", pin: stage.current, scrub: 0.8, anticipatePin: 1 },
        });
        gsap.set(pill.current!.root(), { opacity: 0 });
        tl.set(stage.current!.querySelectorAll(".beat"), { visibility: "visible" });
        BEATS.forEach((_, i) => {
          const h = beats.current[i]; if (!h) return;
          tl.add(h.in(), i === 0 ? 0.1 : ">+0.15").to({}, { duration: 0.6 }).add(h.out(), ">");
        });
        tl.add(meet.current!.in(), ">+0.1").add(brand.current!.in(), "<+0.15").add(pill.current!.in(), "<+0.5");
        tl.to(".radiant", { rotate: 24, ease: "none", duration: tl.duration() }, 0);
        tl.to({}, { duration: 0.8 }); // hold the final beat before unpinning
      });
      // Letter widths must be reserved before timelines read them.
      Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise(r => setTimeout(r, 1200))]).then(() => requestAnimationFrame(() => { build(); ScrollTrigger.refresh(); }));
    });
    // Reduced motion: no pinning; every beat is already a normal block with its own simple fade.
    mm.add("(prefers-reduced-motion: reduce)", () => {
      stage.current?.classList.add("story-static");
    });
    return () => mm.revert();
  }, { scope: section });

  return (
    <section ref={section} id="how" aria-label="Why MealProof" className="relative">
      <div ref={stage} className="story-stage relative h-svh overflow-hidden">
        <RadiantCircle />
        {BEATS.map((t, i) => (
          <div key={i} className="beat invisible absolute inset-0 grid place-items-center px-6">
            <ThinToSolidText ref={el => { beats.current[i] = el; }} mode="manual" text={t} className="display text-center text-[min(6.6vw,13vh)] max-md:text-[11vw]" />
          </div>
        ))}
        <div className="beat invisible absolute inset-0 flex items-center justify-center gap-[6vw] px-6 max-md:flex-col max-md:gap-8">
          <ThinToSolidText ref={meet} mode="manual" as="span" text="meet" className="display text-[10vw] max-md:text-[20vw]" />
          <GrowPill ref={pill} href="#features" className="max-md:order-last">See how it works <span aria-hidden="true">→</span></GrowPill>
          <ThinToSolidText ref={brand} mode="manual" as="span" text="mealproof" className="display text-[10vw] max-md:text-[20vw]" />
        </div>
      </div>
    </section>
  );
}
