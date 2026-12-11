import React, { useId } from 'react';

interface AppLogoProps {
  size?: number;
  className?: string;
}

export const AppLogo: React.FC<AppLogoProps> = ({ size = 40, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `pl-bg-${uid}`;
  const pId = `pl-p-${uid}`;
  const bar1Id = `pl-b1-${uid}`;
  const bar2Id = `pl-b2-${uid}`;
  const badgeId = `pl-badge-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
        <linearGradient id={pId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
        <linearGradient id={bar1Id} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#60a5fa" />
        </linearGradient>
        <linearGradient id={bar2Id} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#3b82f6" />
        </linearGradient>
        <linearGradient id={badgeId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>

      <rect
        x="16"
        y="16"
        width="480"
        height="480"
        rx="108"
        fill={`url(#${bgId})`}
        stroke="#334155"
        strokeWidth="6"
      />

      <g opacity="0.09" stroke="#ffffff" strokeWidth="2">
        <line x1="128" y1="40" x2="128" y2="472" />
        <line x1="256" y1="40" x2="256" y2="472" />
        <line x1="384" y1="40" x2="384" y2="472" />
        <line x1="40" y1="128" x2="472" y2="128" />
        <line x1="40" y1="256" x2="472" y2="256" />
        <line x1="40" y1="384" x2="472" y2="384" />
      </g>

      <rect x="120" y="104" width="46" height="304" rx="23" fill={`url(#${pId})`} />
      <rect x="180" y="104" width="150" height="42" rx="21" fill={`url(#${bar1Id})`} />
      <path
        d="M 290 104 C 365 104 365 240 290 240 L 180 240"
        fill="none"
        stroke={`url(#${bar2Id})`}
        strokeWidth="42"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="180" y="272" width="115" height="34" rx="17" fill="#475569" />
      <rect x="180" y="330" width="70" height="34" rx="17" fill="#334155" />

      <circle
        cx="370"
        cy="358"
        r="68"
        fill={`url(#${badgeId})`}
        stroke="#1e293b"
        strokeWidth="10"
      />
      <path
        d="M 342 358 L 364 380 L 400 338"
        fill="none"
        stroke="#ffffff"
        strokeWidth="14"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
