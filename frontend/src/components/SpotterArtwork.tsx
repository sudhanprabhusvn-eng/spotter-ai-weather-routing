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
    <svg
      viewBox="0 0 960 220"
      preserveAspectRatio="xMidYMid slice"
      className="hero-svg-bg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="skyGrad" x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0%" stopColor="#081c14" />
          <stop offset="38%" stopColor="#123929" />
          <stop offset="72%" stopColor="#275c47" />
          <stop offset="100%" stopColor="#4c7a6b" />
        </linearGradient>
        <radialGradient id="sunGlow" cx="62%" cy="28%" r="42%">
          <stop offset="0%" stopColor="#fef9c3" stopOpacity="0.55" />
          <stop offset="45%" stopColor="#86efac" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#0b2419" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="roadGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1c2724" />
          <stop offset="100%" stopColor="#0b1311" />
        </linearGradient>
        <linearGradient id="trailerGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#144530" />
          <stop offset="55%" stopColor="#1f6345" />
          <stop offset="100%" stopColor="#0e3122" />
        </linearGradient>
        <linearGradient id="cabGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2a7d56" />
          <stop offset="100%" stopColor="#0e3524" />
        </linearGradient>
      </defs>

      {/* Sky & Atmospheric Horizon */}
      <rect width="960" height="220" fill="url(#skyGrad)" />
      <rect width="960" height="220" fill="url(#sunGlow)" />

      {/* Distant Mountain Silhouettes */}
      <path
        d="M0 150 L140 112 L270 140 L410 98 L545 135 L690 90 L835 128 L960 102 L960 165 L0 165 Z"
        fill="#0d2a1e"
        opacity="0.7"
      />
      <path
        d="M220 158 L360 124 L485 148 L630 115 L790 144 L960 120 L960 172 L220 172 Z"
        fill="#133d2c"
        opacity="0.85"
      />

      {/* Highway Perspective Deck */}
      <path d="M0 185 L430 146 L960 156 L960 220 L0 220 Z" fill="url(#roadGrad)" />
      <path d="M295 220 L515 150" stroke="#a3e635" strokeOpacity="0.45" strokeWidth="2" strokeDasharray="10 10" />
      <path d="M495 220 L605 152" stroke="#e2e8f0" strokeOpacity="0.28" strokeWidth="1.5" strokeDasharray="14 12" />

      {/* Stylized Aerodynamic Heavy Freight Truck (Center-Right) */}
      <g transform="translate(385, 34)">
        {/* Ground shadow */}
        <ellipse cx="145" cy="135" rx="142" ry="11" fill="#040c08" opacity="0.72" />

        {/* Trailer */}
        <path
          d="M72 16 L262 28 C268 28.5 272 33 272 39 L272 108 L72 114 Z"
          fill="url(#trailerGrad)"
          stroke="#4ade80"
          strokeOpacity="0.35"
          strokeWidth="1.2"
        />
        <line x1="92" y1="42" x2="255" y2="50" stroke="#9be15d" strokeOpacity="0.55" strokeWidth="2" />
        <line x1="92" y1="96" x2="255" y2="94" stroke="#34d399" strokeOpacity="0.35" strokeWidth="1.2" />

        {/* Cab Sleeper + Hood */}
        <path
          d="M32 34 C32 24 41 18 52 18 L86 18 L86 118 L18 118 L18 82 C18 74 23 68 30 64 L32 34 Z"
          fill="url(#cabGrad)"
          stroke="#86efac"
          strokeOpacity="0.48"
          strokeWidth="1.4"
        />
        {/* Windshield */}
        <path
          d="M36 37 C36 30 42 26 50 26 L68 26 L68 58 L33 58 Z"
          fill="#091d14"
          stroke="#7dd3fc"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        {/* Chrome Grille & Headlights */}
        <rect x="20" y="76" width="22" height="30" rx="4" fill="#cbd5e1" fillOpacity="0.85" />
        <line x1="24" y1="82" x2="38" y2="82" stroke="#1e293b" strokeWidth="1.5" />
        <line x1="24" y1="88" x2="38" y2="88" stroke="#1e293b" strokeWidth="1.5" />
        <line x1="24" y1="94" x2="38" y2="94" stroke="#1e293b" strokeWidth="1.5" />
        <line x1="24" y1="100" x2="38" y2="100" stroke="#1e293b" strokeWidth="1.5" />
        <rect x="19" y="109" width="12" height="5" rx="2" fill="#fef08a" />
        <rect x="48" y="108" width="10" height="5" rx="2" fill="#fef08a" />

        {/* Wheels */}
        <circle cx="48" cy="120" r="14" fill="#0f172a" stroke="#64748b" strokeWidth="2.5" />
        <circle cx="48" cy="120" r="6" fill="#cbd5e1" />
        <circle cx="106" cy="118" r="13.5" fill="#0f172a" stroke="#64748b" strokeWidth="2.5" />
        <circle cx="106" cy="118" r="5.5" fill="#cbd5e1" />
        <circle cx="136" cy="117" r="13.5" fill="#0f172a" stroke="#64748b" strokeWidth="2.5" />
        <circle cx="136" cy="117" r="5.5" fill="#cbd5e1" />
        <circle cx="232" cy="112" r="12" fill="#0f172a" stroke="#64748b" strokeWidth="2" />
        <circle cx="232" cy="112" r="4.8" fill="#cbd5e1" />
        <circle cx="258" cy="111" r="11.5" fill="#0f172a" stroke="#64748b" strokeWidth="2" />
        <circle cx="258" cy="111" r="4.5" fill="#cbd5e1" />
      </g>

      {/* Left dark gradient vignette for crystal-clear hero text readability */}
      <linearGradient id="leftScrim" x1="0" y1="0" x2="0.6" y2="0">
        <stop offset="0%" stopColor="#071710" stopOpacity="0.94" />
        <stop offset="55%" stopColor="#071710" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#071710" stopOpacity="0.05" />
      </linearGradient>
      <rect width="960" height="220" fill="url(#leftScrim)" />
    </svg>
  );
}

export function SidebarTruckArtwork() {
  return (
    <svg viewBox="0 0 220 130" className="w-full h-full object-cover" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sideSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1e4d3b" />
          <stop offset="65%" stopColor="#123225" />
          <stop offset="100%" stopColor="#07140e" />
        </linearGradient>
      </defs>
      <rect width="220" height="130" fill="url(#sideSky)" />
      <circle cx="165" cy="30" r="28" fill="#fde047" fillOpacity="0.18" />
      <path d="M0 78 L60 52 L130 68 L195 45 L220 58 L220 96 L0 96 Z" fill="#0d261b" />
      <path d="M25 130 L125 82 L220 95 L220 130 Z" fill="#0c1512" />
      <line x1="88" y1="128" x2="148" y2="90" stroke="#facc15" strokeOpacity="0.5" strokeWidth="1.8" strokeDasharray="6 6" />
      {/* Mini Amber Freight Truck */}
      <g transform="translate(86, 56) scale(0.45)">
        <rect x="44" y="12" width="110" height="58" rx="4" fill="#d97706" stroke="#fde68a" strokeWidth="1.5" />
        <path d="M12 24 C12 18 18 14 24 14 L46 14 L46 72 L4 72 L4 46 C4 41 8 38 12 36 Z" fill="#f59e0b" />
        <rect x="16" y="20" width="20" height="16" rx="2" fill="#0f172a" />
        <circle cx="22" cy="74" r="9" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
        <circle cx="64" cy="74" r="9" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
        <circle cx="132" cy="72" r="8" fill="#0f172a" stroke="#cbd5e1" strokeWidth="2" />
      </g>
      <rect width="220" height="130" fill="url(#sideFade)" />
      <defs>
        <linearGradient id="sideFade" x1="0" y1="0.35" x2="0" y2="1">
          <stop offset="0%" stopColor="#071710" stopOpacity="0" />
          <stop offset="100%" stopColor="#071710" stopOpacity="0.92" />
        </linearGradient>
      </defs>
    </svg>
  );
}
