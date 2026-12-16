import type { Layout } from "../core/layout";
import { parentOf } from "../core/tree";
import type { Transform } from "../core/geometry";
import { interpolate } from "../core/zoom";

type Pose = { x: number; y: number; opacity: number };
export class Motion {
  private win: Window;
  private frame = 0;
  private reduced: MediaQueryList;
  private animations = new Map<HTMLElement, Animation>();
  private exits = new Set<HTMLElement>();
  private flight?: {
    from: Transform;
    to: Transform;
    display: (view: Transform) => void;
    start: number;
    duration: number;
    lastFrame?: number;
  };
  get target() {
    return this.flight?.to;
  }
  enabled = true;
  constructor(private canvas: HTMLElement) {
    this.win = canvas.ownerDocument.defaultView!;
    this.reduced = this.win.matchMedia("(prefers-reduced-motion: reduce)");
  }
  get allowed() {
    return this.enabled && !this.reduced.matches;
  }
  cancelCamera() {
    if (!this.target && !this.frame) return;
    this.win.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.flight = undefined;
    this.canvas.removeClass("fa-moving");
  }
  move(
    from: Transform,
    to: Transform,
    display: (t: Transform) => void,
    duration = 215,
  ) {
    if (
      !this.allowed ||
      !duration ||
      (from.scale === to.scale &&
        Math.abs(to.x - from.x) + Math.abs(to.y - from.y) < 0.25)
    ) {
      this.cancelCamera();
      display(to);
      return;
    }
    // Keep one outstanding frame. A wheel burst can update the destination
    // many times between paints, but must never reset progress to zero.
    const previous = this.flight;
    const start =
      previous?.lastFrame ?? previous?.start ?? this.win.performance.now();
    this.flight = { from, to, display, start, duration };
    if (previous) return;
    this.canvas.addClass("fa-moving");
    this.frame = this.win.requestAnimationFrame(this.tick);
  }
  private tick = (now: number) => {
    const flight = this.flight;
    if (!flight) return;
    const { from, to, start, duration, display } = flight;
    const t = this.allowed
      ? Math.min(1, Math.max(0, (now - start) / duration))
      : 1;
    if (t >= 1) {
      this.cancelCamera();
      display(to);
      return;
    }
    flight.lastFrame = now;
    this.frame = this.win.requestAnimationFrame(this.tick);
    display(interpolate(from, to, t));
  };
  stop() {
    this.cancelCamera();
    for (const anim of this.animations.values()) anim.cancel();
    this.animations.clear();
    for (const el of this.exits) el.remove();
    this.exits.clear();
  }
  private animate(el: HTMLElement, frames: Keyframe[], exit = false) {
    this.animations.get(el)?.cancel();
    const anim = el.animate(frames, {
      duration: exit ? 145 : 205,
      easing: "cubic-bezier(.2,.74,.24,1)",
    });
    this.animations.set(el, anim);
    if (exit) this.exits.add(el);
    anim.onfinish = () => {
      if (this.animations.get(el) !== anim) return;
      this.animations.delete(el);
      if (exit) {
        el.remove();
        this.exits.delete(el);
      }
    };
  }
  // Batch geometry reads before modifying the tree. Coordinates include any in-flight animation.
  capture(elements: Map<string, HTMLElement>, camera: Transform) {
    const before = new Map<string, Pose>();
    if (!this.allowed || elements.size > 180) return before;
    const bounds = this.canvas.getBoundingClientRect();
    for (const [path, div] of elements) {
      const r = div.getBoundingClientRect();
      before.set(path, {
        x: (r.left - bounds.left - camera.x) / camera.scale,
        y: (r.top - bounds.top - camera.y) / camera.scale,
        opacity: this.animations.has(div)
          ? Number(this.win.getComputedStyle(div).opacity)
          : 1,
      });
    }
    return before;
  }
  transition(
    before: Map<string, Pose>,
    elements: Map<string, HTMLElement>,
    old: Layout,
    next: Layout,
    offset: Pose,
    removed: Map<string, HTMLElement>,
  ) {
    if (!this.allowed || !before.size) return;
    const source = (path: string, map: Layout) => {
      let p = path;
      while (p !== map.nodes[0].node.path && p !== "/") {
        p = parentOf(p);
        const b = map.byPath.get(p);
        if (b) return { x: b.x + b.width - 10, y: b.y + b.height / 2 - 18 };
      }
    };
    for (const [p, div] of elements) {
      const to = next.byPath.get(p)!;
      const prev = before.get(p);
      const origin = prev ?? source(p, old);
      if (!origin) continue;
      const x = origin.x - to.x + offset.x,
        y = origin.y - to.y + offset.y;
      this.animations.get(div)?.cancel();
      this.animations.delete(div);
      if (Math.abs(x) + Math.abs(y) < 0.4 && prev?.opacity === 1) continue;
      this.animate(div, [
        { translate: x + "px " + y + "px", opacity: prev?.opacity ?? 0 },
        { translate: "0px 0px", opacity: 1 },
      ]);
    }
    for (const [p, div] of removed) {
      const from = before.get(p),
        to = source(p, next);
      if (!from || !to || next.byPath.has(p)) continue;
      const ghost = div.cloneNode(true) as HTMLElement;
      ghost.className = div.className.replace("fa-node", "fa-exit");
      ghost.removeAttribute("data-path");
      ghost.setAttribute("aria-hidden", "true");
      ghost.inert = true;
      ghost.setCssStyles({
        transform:
          "translate(" +
          (from.x + offset.x) +
          "px," +
          (from.y + offset.y) +
          "px)",
      });
      this.canvas.querySelector(".fa-layer")!.append(ghost);
      this.animate(
        ghost,
        [
          { opacity: from.opacity, translate: "0px 0px" },
          {
            opacity: 0,
            translate:
              to.x -
              from.x -
              offset.x +
              "px " +
              (to.y - from.y - offset.y) +
              "px",
          },
        ],
        true,
      );
    }
  }
}
