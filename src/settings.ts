import { defaultSpacing, type Spacing } from "./core/layout";
import type { Transform } from "./core/geometry";
import { within } from "./core/tree";
export type SavedView = {
  base: string;
  focus: string;
  selected: string;
  expanded: string[];
  camera?: Transform;
};
export type Preferences = {
  root: string | null;
  focusPath: string | null;
  spacing: Spacing;
  views: SavedView[];
  dots: boolean;
  motion: boolean;
  columns: boolean;
  semantic: boolean;
  theme: "auto" | "light" | "dark";
};
export function preferences(data: unknown): Preferences {
  const raw = (data ?? {}) as Partial<Preferences>;
  const path = (p: unknown): p is string =>
    typeof p === "string" &&
    !!p &&
    (p === "/" ||
      p
        .split("/")
        .every((s) => s && s !== "." && s !== ".." && !s.includes("\\")));
  const views: SavedView[] = [];
  for (const v of Array.isArray(raw.views) ? raw.views : []) {
    if (
      !path(v?.base) ||
      !path(v.focus) ||
      !path(v.selected) ||
      !within(v.base, v.focus) ||
      !within(v.focus, v.selected)
    )
      continue;
    const c = v.camera;
    views.push({
      base: v.base,
      focus: v.focus,
      selected: v.selected,
      expanded: Array.isArray(v.expanded)
        ? v.expanded.filter((p: unknown) => path(p) && within(v.base, p))
        : [],
      camera:
        c &&
        [c.x, c.y, c.scale].every(Number.isFinite) &&
        c.scale > 0 &&
        c.scale <= 4
          ? c
          : undefined,
    });
  }
  const safe = (s: number | undefined, d: number, min: number, max: number) =>
    typeof s === "number" && Number.isFinite(s)
      ? Math.min(max, Math.max(min, s))
      : d;
  const s = raw.spacing,
    old = !raw.views && s?.level === 56 && s.branch === 18 && s.sibling === 10;
  return {
    root: path(raw.root) ? raw.root : null,
    focusPath: path(raw.focusPath) ? raw.focusPath : null,
    views,
    spacing: old
      ? { ...defaultSpacing }
      : {
          sibling: safe(s?.sibling, 15, 4, 42),
          branch: safe(s?.branch, 32, 8, 70),
          level: safe(s?.level, 104, 30, 180),
        },
    motion: raw.motion !== false,
    columns: raw.columns !== false,
    semantic: raw.semantic !== false,
    dots: raw.dots !== false,
    theme: raw.theme === "dark" || raw.theme === "light" ? raw.theme : "auto",
  };
}
