/** Original MealProof mark: a plate (ring) with a tick cut through it. */
export default function Logo({ className = "", size = 26 }: { className?: string; size?: number }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="16" cy="16" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".55" />
        <path d="M10.5 16.5l3.6 3.6 7.6-8" fill="none" stroke="#fc8019" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="font-serif text-[22px] leading-none tracking-[-0.04em]" style={{ fontVariationSettings: '"wght" 380, "SOFT" 100, "opsz" 72' }}>mealproof</span>
    </span>
  );
}
