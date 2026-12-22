"use client";
import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import ThinToSolidText, { type ThinToSolidHandle } from "./ThinToSolidText";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const STEPS = [
  {
    img: "/art/feat-day.jpg", tag: "09:00 · morning",
    title: "guests rsvp\nwith one link.\nno app.",
    body: "Share one link. Guests pick veg or non-veg and get a four-digit meal pass. Every RSVP updates your headcount as it arrives.",
  },
  {
    img: "/art/feat-golden.jpg", tag: "17:30 · golden hour",
    title: "order exactly\nwhat the room\nwill eat.",
    body: "MealProof adjusts for expected no-shows, adds a small buffer, and builds the order from real dishes. You pay once and the order is locked.",
  },
  {
    img: "/art/feat-night.jpg", tag: "21:00 · night",
    title: "serve, close,\nand prove\nevery plate.",
    body: "Scan passes at the counter and close the event. Sponsors get a report showing what was ordered, what was served and what was saved.",
  },
];

export default function FeaturesSection() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const heads = useRef<(ThinToSolidHandle | null)[]>([]);

  useGSAP((_c, contextSafe) => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const build = contextSafe!(() => {
        const q = gsap.utils.selector(stage.current);
        gsap.set(q(".f-img").slice(1), { opacity: 0 });
        gsap.set(q(".f-copy").slice(1), { autoAlpha: 0, y: 30 });
        gsap.set(q(".f-copy")[0], { autoAlpha: 1 });
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: section.current, start: "top top", end: "+=240%", pin: stage.current, scrub: 0.8, anticipatePin: 1,
            onUpdate: s => {
              const i = Math.min(2, Math.floor(s.progress * 3));
              q(".f-dot").forEach((d, k) => d.classList.toggle("on", k === i));
            },
          },
        });
        tl.add(heads.current[0]!.in(), 0).to({}, { duration: 0.8 });
        for (let i = 1; i < STEPS.length; i++) {
          tl.add(heads.current[i - 1]!.out(), ">")
            .to(q(".f-copy")[i - 1], { autoAlpha: 0, y: -30, duration: 0.5 }, "<")
            .to(q(".f-img")[i], { opacity: 1, duration: 1.2, ease: "power1.inOut" }, "<")
            .to(q(".f-copy")[i], { autoAlpha: 1, y: 0, duration: 0.5 }, "<+0.4")
            .add(heads.current[i]!.in(), "<")
            .to({}, { duration: 0.8 });
        }
        tl.to(q(".f-frame"), { scale: 1.08, ease: "none", duration: tl.duration() }, 0);
        tl.to(q(".f-half"), { rotate: 40, ease: "none", duration: tl.duration() }, 0);
      });
      Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise(r => setTimeout(r, 1200))]).then(() => requestAnimationFrame(() => { build(); ScrollTrigger.refresh(); }));
    });
    mm.add("(prefers-reduced-motion: reduce)", () => { stage.current?.classList.add("feat-static"); });
    return () => mm.revert();
  }, { scope: section });

  return (
    <section ref={section} id="features" aria-label="How MealProof works, from morning to night" className="relative">
      <div ref={stage} className="feat-stage relative grid h-svh grid-cols-[1fr_minmax(300px,34vw)_1fr] items-center gap-[4vw] overflow-hidden px-[5vw] max-lg:grid-cols-1 max-lg:grid-rows-[auto_1fr_auto] max-lg:gap-5 max-lg:py-24">
        {/* decorative half-circles, slowly turning */}
        <img src="/art/halfcircles.jpg" alt="" aria-hidden="true" loading="lazy" className="f-half pointer-events-none absolute -bottom-[18vw] -left-[12vw] w-[42vw] rounded-full opacity-[0.12] max-lg:hidden" />

        {/* left: the heading */}
        <div className="relative z-10 h-[3.3em] text-[min(4.4vw,8.5vh)] max-lg:text-[8.5vw]">
          {STEPS.map((s, i) => (
            <div key={i} className="f-head absolute inset-0">
              <ThinToSolidText ref={el => { heads.current[i] = el; }} mode="manual" text={s.title} className="display !text-cream" lineClassNames={["", "pl-[0.6em]", "pl-[1.2em] !text-orange"]} />
            </div>
          ))}
        </div>

        {/* centre: the day-to-night frame */}
        <div className="f-wrap relative mx-auto aspect-[9/16] h-[min(78vh,62vw)] overflow-hidden rounded-[28px] shadow-[0_40px_120px_-30px_rgba(252,128,25,.45)] max-lg:h-full max-lg:max-h-[52vh]">
          <div className="f-frame absolute inset-0 will-change-transform">
            {STEPS.map((s, i) => (
              <img key={i} src={s.img} alt="" aria-hidden="true" loading={i ? "lazy" : "eager"} className="f-img absolute inset-0 size-full object-cover" />
            ))}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-ink/60 via-transparent to-transparent" />
        </div>

        {/* right: copy, dots */}
        <div className="relative z-10 max-w-[34ch] max-lg:max-w-none">
          <div className="relative min-h-[13rem] max-lg:min-h-[9rem]">
            {STEPS.map((s, i) => (
              <div key={i} className="f-copy invisible absolute inset-0">
                <p className="mono mb-4 text-orange">{s.tag}</p>
                <p className="text-[17px] leading-relaxed text-cream/75 max-lg:text-[15px]">{s.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 flex items-center gap-6">
            <a href="#compare" className="pill pill-solid">See the savings →</a>
            <div className="flex gap-2" aria-hidden="true">
              {STEPS.map((_, i) => <span key={i} className={`f-dot ${i === 0 ? "on" : ""}`} />)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
