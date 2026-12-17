import heroTruckImg from "../assets/hero-truck.jpg";
import sidebarTruckImg from "../assets/sidebar-truck.jpg";

export function SpotterBrandLogo() {
  return (
    <svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="spotterLogoGrad" x1="0" y1="0" x2="40" y2="40">
          <stop offset="0%" stopColor="#165037" />
          <stop offset="100%" stopColor="#092117" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="10" fill="url(#spotterLogoGrad)" stroke="#387d5c" strokeWidth="1" />
      <path
        d="M7 27L15.5 14.5L21 21L26.5 13L33 27H7Z"
        fill="#22c55e"
        fillOpacity="0.22"
        stroke="#86efac"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M11 29.5C15.5 24 21 24 29 19"
        stroke="#a3e635"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="29" cy="19" r="2.3" fill="#bef264" />
    </svg>
  );
}

export function HeroTruckBackdrop() {
  return (
    <div className="hero-svg-bg" aria-hidden="true">
      <img
        src={heroTruckImg}
        alt=""
        className="w-full h-full object-cover object-[52%_62%] block"
        loading="eager"
        decoding="async"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(7, 23, 16, 0.92) 0%, rgba(7, 23, 16, 0.68) 38%, rgba(7, 23, 16, 0.14) 72%, rgba(7, 23, 16, 0.25) 100%)",
        }}
      />
    </div>
  );
}

export function SidebarTruckArtwork() {
  return (
    <div className="relative w-full h-full" aria-hidden="true">
      <img
        src={sidebarTruckImg}
        alt=""
        className="w-full h-full object-cover object-center block"
        loading="eager"
        decoding="async"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(7, 23, 16, 0.06) 22%, rgba(7, 23, 16, 0.92) 100%)",
        }}
      />
    </div>
  );
}
