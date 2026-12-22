"use client";
import { useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import ThinToSolidText from "./ThinToSolidText";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Illustrative model only (placeholder data): food wasted per 100 guests over a series of events. */
const SERIES = { 5: 5, 7: 7, 10: 10 } as const;
type N = keyof typeof SERIES;
const W = 520, H = 220;

function model(n: number) {
  // Guessing: wastes ~32% each time, noisy. MealProof: starts ~14%, learns towards ~5%.
  const guess = Array.from({ length: n }, (_, i) => 30 + 6 * Math.sin(i * 1.9 + 1) + 3 * Math.cos(i * 3.1));
  const proof = Array.from({ length: n }, (_, i) => 5 + 9 * Math.exp(-i / (n / 3.2)));
  return { guess, proof };
}

function pathOf(vals: number[]) {
  const max = 40, step = W / (vals.length - 1);
  const pts = vals.map((v, i) => [i * step, H - (v / max) * H] as const);
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], cx = (x0 + x1) / 2;
    d += ` C${cx.toFixed(1)} ${y0.toFixed(1)} ${cx.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return d;
}

function stats(n: number) {
  const { guess, proof } = model(n);
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  const plates = Math.round(sum(guess.map((g, i) => (g - proof[i]) * 3))); // per 300-guest event
  return { plates, rupees: plates * 140, kg: Math.round(plates * 0.42) };
}

export default function CompareSection() {
  const section = useRef<HTMLElement>(null);
  const [n, setN] = useState<N>(7);
  const shown = useRef(stats(7));

  const animateTo = (next: N) => {
    const { guess, proof } = model(SERIES[next]);
    const q = gsap.utils.selector(section.current);
    // redraw: paths retract, swap, draw in again
    q<SVGPathElement>(".c-line").forEach((p, k) => {
      gsap.timeline()
        .to(p, { strokeDashoffset: 1, duration: 0.35, ease: "power2.in" })
        .add(() => { p.setAttribute("d", pathOf(k ? proof : guess)); })
        .to(p, { strokeDashoffset: 0, duration: 1.1, ease: "power3.out" });
    });
    const target = stats(SERIES[next]);
    gsap.to(shown.current, {
      plates: target.plates, rupees: target.rupees, kg: target.kg, duration: 1.2, ease: "power3.out",
      onUpdate: () => {
        const s = shown.current;
        q(".c-plates")[0].textContent = Math.round(s.plates).toLocaleString("en-IN");
        q(".c-rupees")[0].textContent = "₹" + Math.round(s.rupees).toLocaleString("en-IN");
        q(".c-kg")[0].textContent = Math.round(s.kg).toLocaleString("en-IN") + " kg";
      },
    });
    setN(next);
  };

  useGSAP(() => {
    const q = gsap.utils.selector(section.current);
    const lines = q<SVGPathElement>(".c-line");
    gsap.set(lines, { strokeDasharray: 1, strokeDashoffset: 1 });
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { gsap.set(lines, { strokeDashoffset: 0 }); return; }
    const zero = { plates: 0, rupees: 0, kg: 0 };
    const target = stats(7);
    gsap.timeline({ scrollTrigger: { trigger: q(".c-card")[0], start: "top 75%", once: true } })
      .fromTo(q(".c-card"), { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9, ease: "power3.out" })
      .to(lines, { strokeDashoffset: 0, duration: 1.6, ease: "power3.out", stagger: 0.2 }, 0.3)
      .fromTo(zero, { plates: 0 }, {
        plates: target.plates, rupees: target.rupees, kg: target.kg, duration: 1.6, ease: "power3.out",
        onUpdate: () => {
          q(".c-plates")[0].textContent = Math.round(zero.plates).toLocaleString("en-IN");
          q(".c-rupees")[0].textContent = "₹" + Math.round(zero.rupees).toLocaleString("en-IN");
          q(".c-kg")[0].textContent = Math.round(zero.kg).toLocaleString("en-IN") + " kg";
        },
      }, 0.3);
    gsap.fromTo(q(".c-video"), { yPercent: -8 }, { yPercent: 8, ease: "none", scrollTrigger: { trigger: section.current, start: "top bottom", end: "bottom top", scrub: true } });
  }, { scope: section });

  const init = model(7), s0 = stats(7);
  return (
    <section ref={section} id="compare" aria-label="MealProof versus guessing" className="relative px-3 py-3">
      <div className="relative overflow-hidden rounded-2xl">
        <div className="c-video absolute -inset-y-[10%] inset-x-0">
          <video className="size-full object-cover" src="/art/clouds.mp4" poster="/art/clouds-poster.jpg" autoPlay muted loop playsInline preload="none" aria-hidden="true" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-r from-ink/85 via-ink/45 to-ink/10 max-lg:bg-ink/60" />

        <div className="relative grid min-h-[92svh] grid-cols-2 items-center gap-10 px-[5vw] py-24 max-lg:grid-cols-1">
          <div>
            <ThinToSolidText mode="scroll" text={"guessing\nvs proof."} className="display !text-cream text-[min(7vw,14vh)] max-lg:text-[14vw]" lineClassNames={["", "pl-[0.5em] !text-orange"]} />
            <p className="mt-8 max-w-[38ch] text-[17px] leading-relaxed text-cream/80">
              Most events order by gut feel and throw away about a third of the food. MealProof learns from every RSVP and every plate served, so each event wastes less than the one before.
            </p>
            <a href="#start" className="pill pill-solid mt-8">Plan your next event →</a>
          </div>

          <div className="c-card pill-glass justify-self-end rounded-[28px] border p-7 max-lg:justify-self-stretch" style={{ maxWidth: 600 }}>
            <div className="mb-6 flex items-center justify-between gap-4">
              <p className="mono text-cream/70">Food wasted per event</p>
              <div role="radiogroup" aria-label="Number of events" className="flex rounded-full bg-ink/40 p-1">
                {(Object.keys(SERIES) as unknown as N[]).map(k => (
                  <button key={k} type="button" role="radio" aria-checked={n == k}
                    onClick={() => Number(k) !== n && animateTo(Number(k) as N)}
                    className={`mono rounded-full px-3.5 py-1.5 transition-colors ${n == k ? "bg-orange text-ink" : "text-cream/70 hover:text-cream"}`}>
                    {k} events
                  </button>
                ))}
              </div>
            </div>

            <svg viewBox={`0 -10 ${W} ${H + 20}`} className="w-full overflow-visible" role="img" aria-label="Line chart: guessing stays near 30 percent waste; MealProof falls towards 5 percent">
              {[0, 10, 20, 30, 40].map(v => (
                <g key={v}>
                  <line x1="0" x2={W} y1={H - (v / 40) * H} y2={H - (v / 40) * H} stroke="rgb(255 244 234 / .1)" strokeDasharray="2 6" />
                  <text x={W + 8} y={H - (v / 40) * H + 4} fill="rgb(255 244 234 / .45)" fontSize="11" fontFamily="var(--font-mono)">{v}%</text>
                </g>
              ))}
              <path className="c-line" d={pathOf(init.guess)} pathLength={1} fill="none" stroke="#ffb347" strokeOpacity=".7" strokeWidth="2.5" strokeDasharray="1" />
              <path className="c-line" d={pathOf(init.proof)} pathLength={1} fill="none" stroke="#fc8019" strokeWidth="4" strokeLinecap="round" strokeDasharray="1" />
            </svg>
            <div className="mono mt-3 flex gap-6 text-cream/70">
              <span className="flex items-center gap-2"><i className="block h-[3px] w-5 rounded bg-amber/70" />Guessing</span>
              <span className="flex items-center gap-2"><i className="block h-[3px] w-5 rounded bg-orange" />MealProof</span>
            </div>

            <div className="mt-7 grid grid-cols-3 gap-4 border-t border-cream/15 pt-6">
              {[["Plates saved", "c-plates", s0.plates.toLocaleString("en-IN")], ["Money saved", "c-rupees", "₹" + s0.rupees.toLocaleString("en-IN")], ["Food saved", "c-kg", s0.kg + " kg"]].map(([l, c, v]) => (
                <div key={c}>
                  <p className={`${c} font-serif text-[clamp(22px,2.4vw,36px)] font-semibold tabular-nums text-cream`} aria-live="polite">{v}</p>
                  <p className="mono mt-1 text-cream/55">{l}</p>
                </div>
              ))}
            </div>
            <p className="mono mt-5 text-[10px] text-cream/40">Illustrative model, not customer data. Assumes 300 guests and ₹140 a plate.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
