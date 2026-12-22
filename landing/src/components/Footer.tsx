"use client";
import { useEffect, useRef } from "react";
import Logo from "./Logo";
import { REPO } from "./CtaSection";

// Deterministic sky and skyline: computed once at module load, identical on server and client.
let seed = 20261224;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const r2 = (v: number) => Math.round(v * 100) / 100;
const STARS = Array.from({ length: 150 }, (_, i) => ({
  x: r2(rnd() * 1000), y: r2(rnd() * 330), r: r2(rnd() * 1.3 + 0.35), o: r2(rnd() * 0.6 + 0.25), tw: i % 4 === 0, d: r2(rnd() * 4),
}));
type Block = { x: number; w: number; h: number; roof: "flat" | "peak" | "dome"; wins: { x: number; y: number; lit: boolean }[] };
const BLOCKS: Block[] = [];
for (let x = -10; x < 1010;) {
  const w = Math.round(40 + rnd() * 70), h = Math.round(60 + rnd() * 120);
  const roof = (["flat", "peak", "flat", "dome"] as const)[Math.floor(rnd() * 4)];
  const wins: Block["wins"] = [];
  for (let wy = 300 - h + 18; wy < 290; wy += 18) for (let wx = x + 8; wx < x + w - 12; wx += 14) if (rnd() > 0.35) wins.push({ x: wx, y: wy, lit: rnd() > 0.55 });
  BLOCKS.push({ x, w, h, roof, wins });
  x += w + Math.round(rnd() * 6);
}

function Sky() {
  return (
    <svg viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full" aria-hidden="true">
      <defs>
        <radialGradient id="glow" cx="50%" cy="100%" r="70%">
          <stop offset="0" stopColor="#ff5200" stopOpacity=".55" />
          <stop offset=".5" stopColor="#fc8019" stopOpacity=".12" />
          <stop offset="1" stopColor="#fc8019" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1000" height="300" fill="url(#glow)" />
      {STARS.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#fff4ea" opacity={s.o} className={s.tw ? "twinkle" : undefined} style={s.tw ? { animationDelay: `${s.d}s` } : undefined} />)}
      <g>
        {BLOCKS.map((b, i) => {
          const top = 300 - b.h;
          const roof = b.roof === "peak" ? <path d={`M${b.x} ${top} L${b.x + b.w / 2} ${top - 22} L${b.x + b.w} ${top} Z`} />
            : b.roof === "dome" ? <path d={`M${b.x + 6} ${top} A${b.w / 2 - 6} ${b.w / 2 - 6} 0 0 1 ${b.x + b.w - 6} ${top} Z`} /> : null;
          return (
            <g key={i} fill="#0b0c12">
              <rect x={b.x} y={top} width={b.w} height={b.h} />{roof}
              {b.wins.map((w, k) => <rect key={k} x={w.x} y={w.y} width="6" height="8" rx="1" fill={w.lit ? "#ffb347" : "#1f2130"} opacity={w.lit ? 0.9 : 1} />)}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function Clock() {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const fmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone?.replace(/_/g, " ") ?? "";
    const tick = () => { if (el.current) el.current.textContent = `${fmt.format(new Date())} · ${tz}`; };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return <span ref={el} className="mono tabular-nums text-cream/80">--:--:--</span>;
}

const COLS = [
  { h: "Product", links: [["How it works", "#how"], ["Morning to night", "#features"], ["The savings", "#compare"], ["Get started", "#start"]] },
  { h: "Project", links: [["Source on GitHub", REPO], ["Report an issue", `${REPO}/issues`], ["For sponsors", "#sponsors"], ["Back to top", "#top"]] },
];

export default function Footer() {
  return (
    <footer className="bg-cream px-3 pb-3">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-b from-[#0b0c14] via-[#141523] to-[#2a1a12] text-cream">
        <div className="relative z-10 grid grid-cols-[1.4fr_1fr_1fr] gap-10 px-[5vw] pb-[min(26vw,320px)] pt-20 max-lg:grid-cols-2 max-md:grid-cols-1">
          <div className="max-lg:col-span-2 max-md:col-span-1">
            <Logo height={88} className="!rounded-[28px] !px-6 !py-4 max-md:[&_img]:!h-16" />
            <p className="mt-6 max-w-[36ch] text-cream/65">Feed every guest. Waste nothing. Prove it.</p>
            <p className="mt-8 flex items-center gap-3"><span className="size-2 animate-pulse rounded-full bg-orange" aria-hidden="true" /><Clock /></p>
          </div>
          {COLS.map(c => (
            <nav key={c.h} aria-label={c.h}>
              <p className="mono mb-5 text-orange">{c.h}</p>
              <ul className="space-y-3">
                {c.links.map(([l, href]) => (
                  <li key={l}><a href={href} {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})} className="mono text-cream/75 transition-colors hover:text-orange">{l}</a></li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[min(40vw,420px)]"><Sky /></div>
        <p className="mono absolute bottom-4 left-[5vw] z-10 text-[10px] text-cream/45">© 2026 FeastUs · open source</p>
      </div>
    </footer>
  );
}
