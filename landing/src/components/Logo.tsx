import Image from "next/image";
import logo from "../../public/brand/feastus-logo.png";

/** FeastUs logo. On dark backgrounds it sits on a small cream chip so its colours stay true. */
export default function Logo({ className = "", height = 30, chip = true }: { className?: string; height?: number; chip?: boolean }) {
  const img = <Image src={logo} alt="FeastUs" priority style={{ height, width: "auto" }} />;
  return chip
    ? <span className={`inline-flex items-center rounded-2xl bg-cream px-3 py-1.5 shadow-[0_8px_24px_-12px_rgba(0,0,0,.6)] ${className}`}>{img}</span>
    : <span className={`inline-flex ${className}`}>{img}</span>;
}
