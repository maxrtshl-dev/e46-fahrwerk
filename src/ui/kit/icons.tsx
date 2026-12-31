// Symbole im Stil der Systemsymbole: 24er Raster, runde Enden, eine Strichstärke.
import type { ReactNode } from "react";

const paths: Record<string, ReactNode> = {
  hoehe: (
    <>
      <path d="M4 20h16" />
      <path d="M12 4v12M8.5 7.5 12 4l3.5 3.5M8.5 12.5 12 16l3.5-3.5" />
    </>
  ),
  felge: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 10V3.6M13.9 11.4l6-2M13.2 13.6l3.8 5.2M10.8 13.6 7 18.8M10.1 11.4l-6-2" />
    </>
  ),
  reifen: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <circle cx="12" cy="12" r="5" />
      <path d="M12 3.2v2M12 18.8v2M3.2 12h2M18.8 12h2M5.8 5.8l1.4 1.4M16.8 16.8l1.4 1.4M18.2 5.8l-1.4 1.4M7.2 16.8l-1.4 1.4" />
    </>
  ),
  sturz: (
    <>
      <path d="M4 20h16" />
      <path d="M12 20V5" strokeDasharray="1.5 2.6" />
      <rect x="9.6" y="5" width="6" height="14.5" rx="2.4" transform="rotate(-12 12.6 19)" />
    </>
  ),
  pruefen: (
    <>
      <path d="M12 3.4 19 6v5.4c0 4.5-3 7.6-7 9.2-4-1.6-7-4.7-7-9.2V6z" />
      <path d="m8.8 12 2.3 2.3 4.2-4.6" />
    </>
  ),
  schnitt: (
    <>
      <path d="M5 20V9.500A5.500 5.500 0 0 1 10.500 4H20" />
      <rect x="9.500" y="8.500" width="8.500" height="11.500" rx="2.200" />
      <path d="M9.500 13.500H18" />
    </>
  ),
  mehr: (
    <>
      <circle cx="5.5" cy="12" r="1.1" fill="currentColor" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.1" fill="currentColor" />
    </>
  ),
  ansicht: (
    <>
      <path d="M4 8.5A2.5 2.5 0 0 1 6.500 6H8l1.300-1.800h5.400L16 6h1.500A2.500 2.500 0 0 1 20 8.500v8A2.500 2.500 0 0 1 17.500 19h-11A2.500 2.500 0 0 1 4 16.500z" />
      <circle cx="12" cy="12.400" r="3.400" />
    </>
  ),
  masse: (
    <>
      <path d="M3.500 15.500 15.500 3.500l5 5-12 12z" />
      <path d="m7 12 2 2M9.700 9.300l1.500 1.500M12.300 6.700l2 2" />
    </>
  ),
  zu: <path d="m6.500 6.500 11 11M17.500 6.500l-11 11" />,
  weiter: <path d="m9.500 5.500 6.500 6.500-6.500 6.500" />,
  haken: <path d="m5.500 12.500 4.300 4.300 8.700-9.600" />,
  minus: <path d="M6 12h12" />,
  plus: <path d="M6 12h12M12 6v12" />,
  kette: (
    <>
      <path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1" />
    </>
  ),
  bild: (
    <>
      <rect x="3.500" y="5" width="17" height="14" rx="2.500" />
      <circle cx="8.500" cy="10" r="1.500" />
      <path d="m4 17 5-4.500 3.500 3 3-2.500 4.500 4" />
    </>
  ),
  technik: (
    <>
      <path d="M4 19V5M4 19h16" />
      <path d="M7.500 15c2.500 0 3-7 5.500-7s2.500 4 6 4" />
    </>
  ),
  daten: (
    <>
      <path d="M5 6h14M5 12h14M5 18h9" />
    </>
  ),
  wuerfel: (
    <>
      <path d="m12 3.500 7.500 4.200v8.600L12 20.500l-7.500-4.200V7.700z" />
      <path d="m4.700 7.800 7.300 4.200 7.300-4.200M12 12v8.300" />
    </>
  ),
  varianten: (
    <>
      <rect x="4" y="8" width="16" height="11.500" rx="2.500" />
      <path d="M6.500 5.500h11M8.500 3.500h7" />
    </>
  ),
  laden: (
    <>
      <path d="M12 4v11M8 11l4 4 4-4" />
      <path d="M5 19.500h14" />
    </>
  ),
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, weight = 1.7 }: { name: IconName; size?: number; weight?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
