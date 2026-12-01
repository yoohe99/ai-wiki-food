import type { SVGProps } from "react";

// 사이드바 전용 선 굵기 통일 아이콘. 도형(원·선·사각형)만으로 그려서
// 어떤 화면 배율에서도 또렷하게 보이고, 서로 다른 그림체가 섞이지 않게 한다.
type IconProps = SVGProps<SVGSVGElement>;

function base(props: IconProps) {
  return {
    viewBox: "0 0 24 24",
    fill: "none" as const,
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...props,
  };
}

export function DashboardIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.4" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.4" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.4" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.4" />
    </svg>
  );
}

export function ProjectsIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3.5 7.2a1.7 1.7 0 0 1 1.7-1.7h3.6l1.8 1.8h8.2a1.7 1.7 0 0 1 1.7 1.7v8.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7Z" />
    </svg>
  );
}

export function LibraryIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3.5" y="4" width="17" height="16" rx="1.8" />
      <line x1="7.2" y1="8.2" x2="16.8" y2="8.2" />
      <line x1="7.2" y1="12" x2="16.8" y2="12" />
      <line x1="7.2" y1="15.8" x2="13.2" y2="15.8" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="10.3" cy="10.3" r="6.3" />
      <line x1="15.1" y1="15.1" x2="20" y2="20" />
    </svg>
  );
}

export function TimelineIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <line x1="3.5" y1="12" x2="20.5" y2="12" />
      <circle cx="7" cy="12" r="1.7" fill="currentColor" stroke="none" />
      <circle cx="13" cy="12" r="1.7" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function AnalysisIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <line x1="5.5" y1="19" x2="5.5" y2="11" />
      <line x1="12" y1="19" x2="12" y2="5" />
      <line x1="18.5" y1="19" x2="18.5" y2="14" />
    </svg>
  );
}

export function WriteIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4.5 19.5l0.9-3.9L14.9 6.2l3 3L8.4 18.6l-3.9 0.9Z" />
      <line x1="13.3" y1="7.8" x2="16.3" y2="10.8" />
    </svg>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.3" />
      <line x1="12" y1="7.3" x2="12" y2="12" />
      <line x1="12" y1="12" x2="15.3" y2="14" />
    </svg>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="3.1" />
      <line x1="12" y1="3" x2="12" y2="5.4" />
      <line x1="12" y1="18.6" x2="12" y2="21" />
      <line x1="3" y1="12" x2="5.4" y2="12" />
      <line x1="18.6" y1="12" x2="21" y2="12" />
      <line x1="5.7" y1="5.7" x2="7.3" y2="7.3" />
      <line x1="16.7" y1="16.7" x2="18.3" y2="18.3" />
      <line x1="5.7" y1="18.3" x2="7.3" y2="16.7" />
      <line x1="16.7" y1="7.3" x2="18.3" y2="5.7" />
    </svg>
  );
}

export function TransferIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 7.5h12.5M13.5 4l3.5 3.5-3.5 3.5" />
      <path d="M20 16.5H7.5M10.5 13l-3.5 3.5 3.5 3.5" />
    </svg>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <svg {...base(props)} strokeWidth={1.8}>
      <line x1="3.75" y1="6.75" x2="20.25" y2="6.75" />
      <line x1="3.75" y1="12" x2="20.25" y2="12" />
      <line x1="3.75" y1="17.25" x2="20.25" y2="17.25" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg {...base(props)} strokeWidth={1.8}>
      <line x1="6" y1="6" x2="18" y2="18" />
      <line x1="18" y1="6" x2="6" y2="18" />
    </svg>
  );
}
