"use client";
import { useCallback, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import ThinToSolidText, { type ThinToSolidHandle } from "./ThinToSolidText";
import VideoModal from "./VideoModal";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const WORDS = ["feed", "every", "guest"];

export default function Hero() {
  const section = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const dissolve = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const words = useRef<(ThinToSolidHandle | null)[]>([]);
  const [story, setStory] = useState(false);
  const closeStory = useCallback(() => setStory(false), []);

  useGSAP((_c, contextSafe) => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const q = gsap.utils.selector(section);

    // Intro: frame settles, words fill with ink one after another, then the small UI fades up line by line.
    const intro = gsap.timeline({ defaults: { ease: "power2.out" } });
    if (!reduce) intro.fromTo(frame.current, { scale: 1.06 }, { scale: 1, duration: 2.2, ease: "expo.out" }, 0);
    intro.fromTo(q(".hero-media"), { opacity: 0 }, { opacity: 1, duration: 1.4 }, 0);
    const start = contextSafe!(() => {
      WORDS.forEach((_, i) => { const tl = words.current[i]?.in(); if (tl) intro.add(tl, 0.35 + i * 0.22); });
      intro.fromTo(q("[data-fade]"), { opacity: 0, y: reduce ? 0 : 14 }, { opacity: 1, y: 0, duration: 0.9, stagger: 0.1 }, 0.9);
      if (reduce) return;
      // Scroll: hero lifts away, its lower edge dissolves into the page, the headline thins back to hairlines.
      intro.eventCallback("onComplete", contextSafe!(() => {
        const st = { trigger: section.current, start: "top top", end: "bottom top", scrub: true };
        gsap.timeline({ scrollTrigger: st })
          .to(frame.current, { yPercent: -12, ease: "none" }, 0)
          .to(content.current, { yPercent: -22, ease: "none" }, 0)
          .fromTo(dissolve.current, { opacity: 0 }, { opacity: 1, ease: "power1.out", duration: 0.55 }, 0)
          .to(q(".tts-char"), { "--w": 100, opacity: 0.15, ease: "none", stagger: 0.01 }, 0)
          .to(q("[data-fade]"), { opacity: 0, ease: "none" }, 0);
      }));
    });
    Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise(r => setTimeout(r, 1200))]).then(() => requestAnimationFrame(start));

    // The scroll cue line draws downward on a slow loop.
    if (!reduce) gsap.fromTo(q(".scroll-line i"), { scaleY: 0, transformOrigin: "top" }, { scaleY: 1, duration: 1.6, ease: "power2.inOut", repeat: -1, repeatDelay: 0.4, yoyo: true });
  }, { scope: section });

  return (
    <section ref={section} id="top" className="relative h-svh min-h-[640px] overflow-hidden">
      {/* Inset rounded media frame */}
      <div ref={frame} className="absolute inset-3 overflow-hidden rounded-2xl will-change-transform">
        <video className="hero-media absolute inset-0 size-full object-cover object-[50%_70%] opacity-0" src="/art/hero.mp4" poster="/art/hero-poster.jpg" autoPlay muted loop playsInline preload="auto" aria-hidden="true" />
        <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_42%,rgb(22_23_31/0.38),rgb(22_23_31/0.86))]" />
        <div className="absolute inset-0 bg-gradient-to-b from-ink/55 via-transparent to-ink/60" />
      </div>
      {/* Lower-edge dissolve sits outside the clipped frame so the frame's rounded edge melts into the page too */}
      <div ref={dissolve} className="pointer-events-none absolute inset-x-0 -bottom-px h-[80%] bg-gradient-to-t from-ink from-20% via-ink/85 to-transparent opacity-0" />

      <div ref={content} className="absolute inset-3 will-change-transform">
        {/* Scattered headline: one accessible name, three decorative positioned words */}
        <h1 aria-label="Feed every guest" className="display pointer-events-none absolute inset-0 text-[min(9vw,17vh)] max-md:text-[min(15vw,11vh)]">
          <ThinToSolidText ref={el => { words.current[0] = el; }} as="span" decorative mode="manual" text="feed" className="absolute top-[13%] left-[5%] max-md:top-[14%] max-md:left-[6%]" />
          <ThinToSolidText ref={el => { words.current[1] = el; }} as="span" decorative mode="manual" text="every" className="absolute top-[33%] right-[5%] max-md:top-[28%] max-md:right-[6%]" />
          <ThinToSolidText ref={el => { words.current[2] = el; }} as="span" decorative mode="manual" text="guest" className="absolute bottom-[13%] left-1/2 -translate-x-1/2 max-md:bottom-[27%]" />
        </h1>

        {/* Centre story card */}
        <button type="button" onClick={() => setStory(true)} data-fade aria-label="Play our story"
          className="group absolute top-[45%] left-1/2 z-10 w-[clamp(220px,min(24vw,42vh),440px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl ring-1 ring-cream/20 max-md:top-[50%] max-md:w-[58vw]">
          <video className="aspect-video w-full object-cover transition-transform duration-[1.2s] ease-out-soft group-hover:scale-[1.06]" src="/art/story.mp4" poster="/art/story-poster.jpg" autoPlay muted loop playsInline preload="none" aria-hidden="true" />
          <span className="absolute inset-0 bg-ink/25 transition-colors group-hover:bg-ink/10" />
          <span className="mono absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-ink/55 px-3 py-1.5 text-cream backdrop-blur-md">Our story <span className="text-orange">▶</span></span>
        </button>

        {/* Intro paragraph, bottom right */}
        <p data-fade className="absolute right-[3%] bottom-[5%] max-w-[300px] text-[15.5px] leading-[1.5] text-cream/85 max-md:right-[6%] max-md:bottom-[15%] max-md:max-w-[62vw] max-md:text-[14px]">
          MealProof plans event food from real RSVPs, prices it live, serves it with a four-digit pass — and shows your sponsor where every rupee went.
        </p>

        {/* Scroll cue, bottom left */}
        <div data-fade className="absolute bottom-[5%] left-[3%] flex items-center gap-3 max-md:left-[6%]">
          <span className="scroll-line relative h-14 w-px overflow-hidden bg-cream/20"><i className="absolute inset-0 block bg-orange" /></span>
          <span className="mono text-cream/70">Scroll</span>
        </div>

        {/* Glass CTA, bottom centre */}
        <div className="absolute bottom-[3.5%] left-1/2 z-10 -translate-x-1/2 max-md:bottom-[4%]">
          <a href="#how" data-fade className="pill pill-glass">Plan your event <span aria-hidden="true">→</span></a>
        </div>
      </div>

      <VideoModal open={story} onClose={closeStory} src="/art/story.mp4" poster="/art/story-poster.jpg" title="Our story" />
    </section>
  );
}
