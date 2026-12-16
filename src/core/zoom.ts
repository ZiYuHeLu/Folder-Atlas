import type { Transform } from "./geometry";
export const modes = [
  "overview",
  "branches",
  "titles",
  "summary",
  "reading",
] as const;
export type Mode = (typeof modes)[number];
// A small dead band keeps trackpad jitter from repeatedly changing text layers.
export function modeAt(scale: number, last?: Mode): Mode {
  const thresholds = [0.3, 0.6, 1.08, 1.5];
  let index = last ? modes.indexOf(last) : 0;
  while (index < 4 && scale >= thresholds[index]) index++;
  while (index > 0 && scale < thresholds[index - 1] - (last ? 0.025 : 0))
    index--;
  return modes[index];
}
export function interpolate(a: Transform, b: Transform, t: number): Transform {
  if (t <= 0) return a;
  if (t >= 1) return b;
  // Linear interpolation of all three values keeps the pointer anchor invariant.
  const k = 1 - (1 - t) ** 3;
  return {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    scale: a.scale + (b.scale - a.scale) * k,
  };
}
export function excerpt(text: string) {
  const lines = text
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/, "")
    .slice(0, 6000)
    .replace(/```[\s\S]*?```/g, "")
    .split(/\r?\n/);
  return lines
    .filter((line) => !/^\s*(?:#{1,6}\s|!\[|%%|<!--)/.test(line))
    .join(" ")
    .replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 540);
}
