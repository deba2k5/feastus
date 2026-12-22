import Logo from "./Logo";

export default function Nav() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 flex items-center justify-between px-8 pt-7 text-cream max-md:px-6 max-md:pt-6">
      <a href="#top" aria-label="FeastUs home" className="text-cream"><Logo height={42} className="!px-3.5 !py-2" /></a>
      <nav className="flex items-center gap-7" aria-label="Main">
        <a href="#how" className="mono text-cream/80 transition-colors hover:text-orange max-md:hidden">How it works</a>
        <a href="#sponsors" className="mono text-cream/80 transition-colors hover:text-orange max-md:hidden">For sponsors</a>
        <button type="button" aria-label="Open menu" className="pill-glass grid size-11 place-items-center rounded-full border transition-transform hover:scale-105">
          <span className="flex w-4 flex-col gap-[5px]" aria-hidden="true"><i className="block h-px bg-cream" /><i className="block h-px w-2.5 bg-cream" /></span>
        </button>
      </nav>
    </header>
  );
}
