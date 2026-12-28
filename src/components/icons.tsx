import type { SVGProps } from "react";
import type { SymbolName } from "@/lib/actions";

const P = (d: string, extra?: React.ReactNode) =>
  function Icon({ size = 22, ...p }: SVGProps<SVGSVGElement> & { size?: number }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
        <path d={d} />{extra}
      </svg>
    );
  };
export const Plus = P("M12 5v14M5 12h14");
export const Note = P("M9 17.500V6l10-2v11.500M9 17.500a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zM19 15.500a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z");
export const Play = P("M8 5.500v13l10.500-6.500z");
export const Pause = P("M9 5.500v13M15 5.500v13");
export const SoundOn = P("M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 010 6M18 6.500a7.800 7.800 0 010 11");
export const SoundOff = P("M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5");
export const Next = P("M9 5l7 7-7 7");
export const Close = P("M6 6l12 12M18 6L6 18");
export const Check = P("M5 12.5l4.5 4.5L19 7.5");
export const Back = P("M15 5l-7 7 7 7");
export const Trash = P("M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5");
export const Eye = P("M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z", <circle cx="12" cy="12" r="2.8" />);
export const Moon = P("M20 14.2A8 8 0 019.8 4 8 8 0 1020 14.2z");
export const Sun = P("M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4", <circle cx="12" cy="12" r="3.8" />);
export const Pin = P("M9 3.5h6l-1 6 3.5 3.5h-11L10 9.500zM12 13v7.500");
export const Hide = P("M4 4l16 16M9.900 5.800A9.600 9.600 0 0112 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 01-2.900 3.500M6 7.800A16 16 0 002.500 12S6 18.500 12 18.500a9 9 0 003.700-.8");
export const Grid = P("M3.500 3.500h17v17h-17zM9.200 3.500v17M14.800 3.500v17M3.500 9.200h17M3.500 14.800h17");
export const Reel = P("M4 7.500A3.500 3.500 0 017.500 4h9A3.500 3.500 0 0120 7.500v9a3.500 3.500 0 01-3.500 3.500h-9A3.500 3.500 0 014 16.500zM10 9.300v5.400l4.700-2.700z");
export const Tagged = P("M4 6h4l4-3 4 3h4v14H4z", <><circle cx="12" cy="11.500" r="2.300" /><path d="M7.800 18a4.300 4.300 0 018.400 0" /></>);
export const Stack = P("M8 8h12v12H8zM16 8V4H4v12h4");
export const Heart = P("M12 20s-7.500-4.600-7.500-10.200A4.200 4.200 0 0112 7.300a4.200 4.200 0 017.500 2.500C19.500 15.400 12 20 12 20z");
export const Bubble = P("M20 11.500a7.800 7.800 0 01-11.400 7L4 20l1.500-4.300A7.800 7.800 0 1120 11.500z");
export const Send = P("M20.500 3.500L10 14M20.500 3.500l-6.500 17-4-6.500-6.500-4z");
export const Save = P("M6 4h12v16l-6-4.500L6 20z");
export const Link = P("M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1");
export const Swap = P("M4 8.500h14.500M15 5l3.500 3.500L15 12M20 15.500H5.500M9 12l-3.500 3.500L9 19");

const glyph: Record<SymbolName, string> = {
  sun: "M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M5.600 18.400L7 17M17 7l1.400-1.400M12 8.200a3.800 3.800 0 100 7.600 3.800 3.800 0 000-7.600z",
  moon: "M20 14.200A8 8 0 019.800 4 8 8 0 1020 14.200z",
  plane: "M3 13.500l18-9-5.500 15-4-6zM11.500 13.500L21 4.500",
  heart: "M12 20s-7.500-4.600-7.500-10.200A4.200 4.200 0 0112 7.300a4.200 4.200 0 017.500 2.500C19.500 15.400 12 20 12 20z",
  camera: "M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM12 10.200a3.100 3.100 0 100 6.200 3.100 3.100 0 000-6.200z",
  music: "M9 17.500V6l10-2v11.500M9 17.500a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zM19 15.500a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0z",
  coffee: "M5 9h11v6a4 4 0 01-4 4H9a4 4 0 01-4-4zM16 10.500h1.500a2.500 2.500 0 010 5H16M8.500 3.500v2.500M12.500 3.500v2.500",
  leaf: "M5 19C5 9 11 5 20 4.500 20 14 15 19 8 18M5 19c2-4.500 5-7.500 9-9.500",
  wave: "M3 9c3-3.500 6-3.500 9 0s6 3.500 9 0M3 15.500c3-3.500 6-3.500 9 0s6 3.500 9 0",
  star: "M12 3.800l2.500 5.300 5.700.7-4.200 4 1.100 5.700L12 16.700l-5.100 2.800L8 13.800l-4.200-4 5.700-.7z",
  home: "M4 11l8-7 8 7v9h-5.500v-5.500h-5V20H4z",
  spark: "M12 3c.6 5.600 3.400 8.400 9 9-5.600.6-8.400 3.400-9 9-.6-5.600-3.400-8.400-9-9 5.600-.6 8.400-3.400 9-9z",
};
export function Glyph({ name, size = 26 }: { name: SymbolName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={glyph[name]} /></svg>
  );
}
