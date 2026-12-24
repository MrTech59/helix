interface HelixCoreEmblemProps {
  size?: number;
  className?: string;
  glowIntensity?: number;
}

export function HelixCoreEmblem({
  size = 96,
  className = '',
  glowIntensity = 0.5,
}: HelixCoreEmblemProps) {
  const clampedGlow = Math.max(0.2, Math.min(1, glowIntensity));

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Ambient pulsing halo */}
      <div
        className="pointer-events-none absolute -inset-6 rounded-full transition-opacity duration-300"
        style={{
          background:
            'radial-gradient(circle, rgba(0,217,255,0.42) 0%, rgba(59,130,246,0.2) 45%, transparent 72%)',
          opacity: clampedGlow,
          filter: 'blur(12px)',
        }}
        aria-hidden="true"
      />

      {/* Rotating halo ring */}
      <svg
        viewBox="0 0 120 120"
        className="pointer-events-none absolute -inset-3 h-[calc(100%+24px)] w-[calc(100%+24px)] animate-helix-spin-slow"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="60"
          cy="60"
          r="56"
          stroke="url(#helix-ring-grad)"
          strokeWidth="1.25"
          strokeDasharray="10 8"
          strokeOpacity="0.65"
        />
        <defs>
          <linearGradient id="helix-ring-grad" x1="0" y1="0" x2="120" y2="120">
            <stop offset="0%" stopColor="#00d9ff" />
            <stop offset="50%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
      </svg>

      {/* Main Helix double-helix emblem */}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        width={size}
        height={size}
        fill="none"
        className="relative z-10 drop-shadow-[0_0_24px_rgba(0,217,255,0.45)]"
        aria-label="Helix Core"
      >
        <defs>
          <linearGradient id="helix-core-bg" x1="0" y1="0" x2="64" y2="64">
            <stop offset="0%" stopColor="#101829" />
            <stop offset="100%" stopColor="#090d16" />
          </linearGradient>
          <linearGradient id="helix-strand-a" x1="20" y1="14" x2="44" y2="50">
            <stop offset="0%" stopColor="#60a5fa" />
            <stop offset="100%" stopColor="#3b82f6" />
          </linearGradient>
          <linearGradient id="helix-strand-b" x1="44" y1="14" x2="20" y2="50">
            <stop offset="0%" stopColor="#00d9ff" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="url(#helix-core-bg)" />
        <rect
          x="1.5"
          y="1.5"
          width="61"
          height="61"
          rx="14.5"
          stroke="#38bdf8"
          strokeOpacity="0.5"
          strokeWidth="1.75"
        />
        <path
          d="M20 16C20 26 44 26 44 36C44 46 20 46 20 50"
          stroke="url(#helix-strand-a)"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <path
          d="M44 14C44 24 20 24 20 34C20 44 44 44 44 48"
          stroke="url(#helix-strand-b)"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <circle cx="20" cy="16" r="3.5" fill="#93c5fd" />
        <circle cx="44" cy="48" r="3.5" fill="#00d9ff" />
      </svg>
    </div>
  );
}
