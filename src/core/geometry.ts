import type { Box, Point } from "./layout";

export interface Transform extends Point {
  scale: number;
}
export const toWorld = (point: Point, view: Transform): Point => ({
  x: (point.x - view.x) / view.scale,
  y: (point.y - view.y) / view.scale,
});
export function zoomAt(
  view: Transform,
  point: Point,
  scale: number,
): Transform {
  const anchor = toWorld(point, view);
  return {
    x: point.x - anchor.x * scale,
    y: point.y - anchor.y * scale,
    scale,
  };
}
export function fit(bounds: Box, width: number, height: number): Transform {
  const margin = Math.min(width, height, 96) / 2;
  const scale = Math.min(
    1.2,
    Math.max(
      0.000001,
      Math.min(
        (width - margin) / bounds.width,
        (height - margin) / bounds.height,
      ),
    ),
  );
  return {
    x: width / 2 - (bounds.x + bounds.width / 2) * scale,
    y: height / 2 - (bounds.y + bounds.height / 2) * scale,
    scale,
  };
}
export const intersects = (a: Box, b: Box) =>
  a.x + a.width >= b.x &&
  b.x + b.width >= a.x &&
  a.y + a.height >= b.y &&
  b.y + b.height >= a.y;
