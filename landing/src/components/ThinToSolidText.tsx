"use client";
import { useImperativeHandle, useRef, type CSSProperties, type ElementType, type Ref } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export type ThinToSolidHandle = {
  /** Thin hairlines -> solid ink, left to right; lines fill almost in parallel. */
  in: (opts?: { delay?: number }) => gsap.core.Timeline;
  /** Solid -> hairlines -> gone. */
  out: (opts?: { delay?: number }) => gsap.core.Timeline;
  /** Letter spans grouped by line, for custom scroll work (e.g. scrubbing). */
  lines: () => HTMLElement[][];
  root: () => HTMLElement | null;
};

type Props = {
  text: string;                       // use "\n" for line breaks
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  /** "load": play once on mount. "scroll": in on enter, out on leave (both directions). "manual": you drive it via the ref. */
  mode?: "load" | "scroll" | "manual";
  delay?: number;
  letterStagger?: number;             // 0.03–0.05 s
  duration?: number;                  // 0.8–1.2 s
  lineOffset?: number;                // how far behind each next line starts
  start?: string;                     // ScrollTrigger start for "scroll"
  end?: string;
  /** Render without its own accessible name (the parent already has an aria-label). */
  decorative?: boolean;
  lineClassNames?: string[];          // per-line classes, e.g. different indents
  ref?: Ref<ThinToSolidHandle>;
};

const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function ThinToSolidText({
  text, as: Tag = "h2", className = "", style, mode = "scroll", delay = 0, letterStagger = 0.04, duration = 1,
  lineOffset = 0.06, start = "top 82%", end = "bottom 12%", decorative = false, lineClassNames, ref,
}: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const lines = text.split("\n");

  const getLines = () => {
    const root = rootRef.current; if (!root) return [];
    return [...root.querySelectorAll<HTMLElement>(".tts-line")].map(l => [...l.querySelectorAll<HTMLElement>(".tts-char")]);
  };

  // Reserve each letter's final (wght 400) width, in em so it survives viewport-based font sizes.
  const reserve = () => {
    const root = rootRef.current; if (!root) return;
    const chars = [...root.querySelectorAll<HTMLElement>(".tts-char")];
    const saved = chars.map(c => c.style.getPropertyValue("--w"));
    chars.forEach(c => { c.style.width = ""; c.style.setProperty("--w", "400"); });
    const fs = parseFloat(getComputedStyle(root).fontSize) || 16;
    const widths = chars.map(c => c.getBoundingClientRect().width / fs);
    chars.forEach((c, i) => { c.style.width = `${widths[i]}em`; if (saved[i]) c.style.setProperty("--w", saved[i]); else c.style.removeProperty("--w"); });
  };

  const build = (dir: "in" | "out", d = 0) => {
    const tl = gsap.timeline({ delay: d });
    const root = rootRef.current; if (!root) return tl;
    if (reduced()) { // simple fade only
      tl.to(root.querySelectorAll(".tts-char"), { opacity: dir === "in" ? 1 : 0, "--w": 400, duration: 0.5, ease: "none" });
      return tl;
    }
    getLines().forEach((chars, i) => {
      if (dir === "in") tl.fromTo(chars, { opacity: 0, "--w": 100 }, { opacity: 1, "--w": 400, duration, ease: "power2.out", stagger: letterStagger, overwrite: mode === "scroll" ? "auto" : false }, i * lineOffset);
      else tl.to(chars, { opacity: 0, "--w": 100, duration: duration * 0.75, ease: "power2.in", stagger: letterStagger * 0.6, overwrite: mode === "scroll" ? "auto" : false }, i * lineOffset * 0.5);
    });
    return tl;
  };

  useImperativeHandle(ref, () => ({ in: o => build("in", o?.delay), out: o => build("out", o?.delay), lines: getLines, root: () => rootRef.current }));

  useGSAP((_ctx, contextSafe) => {
    const root = rootRef.current; if (!root || !contextSafe) return;
    let cancelled = false;
    const chars = root.querySelectorAll<HTMLElement>(".tts-char");
    if (reduced() && mode !== "scroll") { gsap.set(chars, { opacity: 1, "--w": 400 }); root.removeAttribute("data-hidden"); return; }
    gsap.set(chars, { opacity: 0, "--w": 100 });
    root.removeAttribute("data-hidden");
    // Runs after fonts load; contextSafe keeps the ScrollTrigger inside this context so unmount cleans it up.
    const ready = contextSafe(() => {
      if (cancelled) return;
      reserve();
      if (mode === "load") build("in", delay);
      if (mode === "scroll") {
        let tl: gsap.core.Timeline | null = null;
        const play = (dir: "in" | "out") => { tl?.kill(); tl = build(dir); };
        ScrollTrigger.create({ trigger: root, start, end, onEnter: () => play("in"), onEnterBack: () => play("in"), onLeave: () => play("out"), onLeaveBack: () => play("out") });
      }
    });
    // Don't wait on a slow font forever; re-measure widths if it arrives later.
    const fontsReady = document.fonts?.ready ?? Promise.resolve();
    Promise.race([fontsReady, new Promise(r => setTimeout(r, 1200))]).then(ready);
    fontsReady.then(() => { if (!cancelled) reserve(); });
    const onResize = () => reserve();
    window.addEventListener("resize", onResize);
    return () => { cancelled = true; window.removeEventListener("resize", onResize); };
  }, { scope: rootRef });

  const label = text.replace(/\n/g, " ");
  return (
    <Tag ref={rootRef} className={`tts ${className}`} style={style} data-hidden="" {...(decorative ? { "aria-hidden": true } : { "aria-label": label })}>
      {lines.map((line, li) => (
        <span key={li} className={`tts-line ${lineClassNames?.[li] ?? ""}`} aria-hidden="true">
          {line.split(" ").map((word, wi, arr) => (
            <span key={wi}>
              <span className="tts-word">{[...word].map((ch, ci) => <span key={ci} className="tts-char">{ch}</span>)}</span>
              {wi < arr.length - 1 ? " " : null}
            </span>
          ))}
        </span>
      ))}
    </Tag>
  );
}
