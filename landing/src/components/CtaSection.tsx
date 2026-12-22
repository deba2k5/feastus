"use client";
import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import ThinToSolidText from "./ThinToSolidText";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export const REPO = "https://github.com/deba2k5/mealproof";

export default function CtaSection() {
  const section = useRef<HTMLElement>(null);

  useGSAP(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const q = gsap.utils.selector(section.current);
    const st = (end = "bottom top") => ({ trigger: section.current, start: "top bottom", end, scrub: true, refreshPriority: -1 });
    gsap.fromTo(q(".cta-panel"), { yPercent: 10 }, { yPercent: 0, ease: "none", scrollTrigger: st("top 35%") });
    gsap.fromTo(q(".cta-squiggle"), { rotate: -7, y: 70 }, { rotate: 4, y: -50, ease: "none", scrollTrigger: st() });
    gsap.fromTo(q(".cta-choose"), { rotate: 10, y: 120 }, { rotate: -4, y: -30, ease: "none", scrollTrigger: st() });
    gsap.from(q(".cta-card"), { y: 50, opacity: 0, duration: 0.9, stagger: 0.12, ease: "power3.out", scrollTrigger: { trigger: q(".cta-cards")[0], start: "top 85%", once: true, refreshPriority: -1 } });
  }, { scope: section });

  return (
    <section ref={section} id="start" aria-label="Get started" className="relative z-10 -mt-[4vh]">
      <div className="cta-panel relative overflow-hidden rounded-t-[44px] bg-cream px-[5vw] pb-28 pt-28 text-slate max-md:rounded-t-[28px] max-md:pt-20">
        <div className="grid grid-cols-[1.25fr_1fr] items-center gap-[5vw] max-lg:grid-cols-1">
          <div>
            <p className="mono mb-6 text-flame">Free and open source</p>
            <ThinToSolidText mode="scroll" start="top 80%" text={"your next event\ncan waste\nalmost nothing."}
              className="display !text-slate text-[min(6.4vw,12.5vh)] max-lg:text-[12vw]"
              lineClassNames={["", "pl-[0.9em]", "pl-[0.35em] !text-orange"]} />
            <p className="mt-8 max-w-[44ch] text-[18px] leading-relaxed text-slate/75">
              Set up an event in two minutes, share one link and let MealProof build the order. Your sponsors get proof of every plate.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <a href={REPO} target="_blank" rel="noreferrer" className="pill bg-ink text-cream hover:bg-slate">Get MealProof on GitHub →</a>
              <a href="#how" className="mono text-slate/70 underline decoration-orange decoration-2 underline-offset-4 hover:text-slate">Watch how it works</a>
            </div>
          </div>

          <div className="relative mx-auto aspect-square w-full max-w-[520px]" aria-hidden="true">
            <div className="cta-squiggle absolute inset-[6%] overflow-hidden rounded-[36px] shadow-[0_30px_80px_-30px_rgba(255,82,0,.55)] will-change-transform">
              <img src="/art/squiggle.jpg" alt="" loading="lazy" className="size-full object-cover" />
            </div>
            <div className="cta-choose absolute -bottom-[4%] -left-[6%] w-[46%] overflow-hidden rounded-[24px] border-[6px] border-cream shadow-[0_24px_60px_-20px_rgba(22,23,31,.5)] will-change-transform">
              <img src="/art/choose-you.jpg" alt="" loading="lazy" className="block w-full" />
            </div>
          </div>
        </div>

        <div className="cta-cards mt-24 grid grid-cols-3 gap-5 max-lg:grid-cols-1">
          {[
            { k: "For organisers", t: "Headcount you can trust", b: "Live RSVPs, adjustment for no-shows and diets, and one locked order. No spreadsheets." },
            { k: "For sponsors", t: "Proof, not promises", b: "A report of what was ordered, served and saved, ready to share after the event.", id: "sponsors" },
            { k: "For guests", t: "One link, one pass", b: "Pick a meal and show a four-digit pass at the counter. There is no app to install." },
          ].map(c => (
            <article key={c.k} id={c.id} className="cta-card scroll-mt-24 rounded-[28px] border border-slate/10 bg-paper p-8 transition-transform duration-500 hover:-translate-y-1">
              <p className="mono text-flame">{c.k}</p>
              <h3 className="mt-4 font-serif text-[28px] font-semibold leading-tight tracking-tight">{c.t}</h3>
              <p className="mt-3 text-[15.5px] leading-relaxed text-slate/70">{c.b}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
