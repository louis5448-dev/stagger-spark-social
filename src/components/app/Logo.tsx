import logoIcon from "@/assets/staggerly-logo.png.asset.json";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`staggerly-logo inline-flex items-center gap-2.5 ${className}`}>
      <span className="staggerly-logo-icon size-[34px] shrink-0" aria-hidden="true">
        <img src={logoIcon.url} width={34} height={34} className="size-[34px] object-contain" alt="" />
        <span className="staggerly-logo-color" style={{ maskImage: `url(${logoIcon.url})` }} />
      </span>
      <span className="flex flex-col gap-1">
        <span className="staggerly-wordmark font-logo text-[22px] font-semibold leading-none tracking-normal">Staggerly<span>.</span></span>
        <span className="text-[9px] font-medium uppercase leading-none tracking-normal opacity-75">Paced delivery</span>
      </span>
    </span>
  );
}
