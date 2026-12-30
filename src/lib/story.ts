import type { PhotoStats, Song } from "./actions";

/** Instagram fits a photo whole when it's wider than a phone screen, and fills the screen otherwise. */
export const fitsWhole = (width: number, height: number) => width / height > 0.65;

/** The colours behind a photo that doesn't fill the screen, taken from the photo itself. */
export function backdrop(stats: PhotoStats | null | undefined): [string, string] {
  const [a, b] = stats?.palette ?? [];
  return a ? [a.hex, (b ?? a).hex] : ["#4a4743", "#24221f"];
}

/** How long one part of a story stays up, in milliseconds. A song holds a photo longer. A video plays through, up to Instagram's minute. */
export const holdFor = (song: Song | null, seconds?: number | null) => (seconds ? Math.min(60, seconds) * 1000 : song ? 15_000 : 5_000);
