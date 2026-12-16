import type { Scene } from "./scene";

export interface Actions {
  select: (path: string, multi: boolean) => void;
  add: (path: string, b: HTMLElement) => void;
  open: (path: string) => void;
  drop: (from: string, to: string) => void;
  canDrop: (from: string, to: string) => boolean;
  peek: (path: string) => void;
  context: (path: string, e: MouseEvent) => void;
}
export function gesture(scene: Scene, actions: Actions) {
  const el = scene.canvas,
    win = el.ownerDocument.defaultView!;
  const ghost = scene.host.createDiv("fa-ghost");
  ghost.hidden = true;
  const find = (t: EventTarget | null) =>
    (t as Element | null)?.closest<HTMLElement>(".fa-node");
  let drag:
    | {
        id: number;
        path?: string;
        name: string;
        x: number;
        y: number;
        px: number;
        py: number;
        active: boolean;
      }
    | undefined;
  let last: { path: string; time: number } | undefined,
    target: HTMLElement | undefined,
    timer = 0,
    frame = 0;
  const reset = () => {
    const id = drag?.id;
    drag = undefined;
    if (id !== undefined && el.hasPointerCapture(id))
      el.releasePointerCapture(id);
    win.clearTimeout(timer);
    win.cancelAnimationFrame(frame);
    frame = 0;
    target?.removeClass("drop");
    target = undefined;
    ghost.hidden = true;
    el.removeClass("panning");
  };
  const destination = (x: number, y: number) => {
    const b = find(el.ownerDocument.elementFromPoint(x, y)),
      path = b?.dataset.path;
    return drag?.path &&
      b &&
      el.contains(b) &&
      path &&
      actions.canDrop(drag.path, path)
      ? b
      : undefined;
  };
  const tick = () => {
    frame = 0;
    if (!drag?.active) return;
    if (!drag.path) {
      const dx = drag.px - drag.x,
        dy = drag.py - drag.y;
      drag.x = drag.px;
      drag.y = drag.py;
      if (dx || dy) scene.pan(dx, dy);
      return;
    }
    const r = el.getBoundingClientRect(),
      { px, py } = drag;
    const host = scene.host.getBoundingClientRect();
    ghost.setCssStyles({
      transform: `translate(${px - host.left + 14}px,${py - host.top + 12}px)`,
    });
    const dx = px < r.left + 30 ? 8 : px > r.right - 30 ? -8 : 0,
      dy = py < r.top + 30 ? 8 : py > r.bottom - 30 ? -8 : 0;
    if (
      (dx || dy) &&
      px >= r.left &&
      px <= r.right &&
      py >= r.top &&
      py <= r.bottom
    ) {
      scene.pan(dx, dy);
      frame = win.requestAnimationFrame(tick);
    }
    const next = destination(px, py);
    if (target !== next) {
      target?.removeClass("drop");
      target = next;
      target?.addClass("drop");
      win.clearTimeout(timer);
      if (next?.getAttribute("aria-expanded") === "false")
        timer = win.setTimeout(() => {
          if (target === next) actions.peek(next.dataset.path!);
        }, 550);
    }
  };
  el.onpointerdown = (e) => {
    if (
      !e.isPrimary ||
      e.button !== 0 ||
      drag ||
      (e.target as Element).closest("button,input")
    )
      return;
    scene.pauseForPointer();
    const hit = find(e.target);
    el.focus({ preventScroll: true });
    drag = {
      id: e.pointerId,
      path: hit?.dataset.path,
      name: hit?.querySelector(".fa-name")?.textContent ?? "",
      x: e.clientX,
      y: e.clientY,
      px: e.clientX,
      py: e.clientY,
      active: false,
    };
    el.setPointerCapture(e.pointerId);
  };
  el.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6)
      return;
    if (!drag.active) {
      last = undefined;
      drag.active = true;
      if (drag.path) {
        ghost.hidden = false;
        ghost.setText(drag.name);
      } else el.addClass("panning");
    }
    drag.px = e.clientX;
    drag.py = e.clientY;
    if (!frame) frame = win.requestAnimationFrame(tick);
  };
  el.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    const { path, active } = drag;
    if (active && !path && (e.clientX !== drag.x || e.clientY !== drag.y))
      scene.pan(e.clientX - drag.x, e.clientY - drag.y);
    const drop =
      active && path
        ? destination(e.clientX, e.clientY)?.dataset.path
        : undefined;
    reset();
    if (!path) {
      last = undefined;
      return;
    }
    if (active) {
      if (drop) actions.drop(path, drop);
      return;
    }
    if (
      last?.path === path &&
      e.timeStamp - last.time < 410 &&
      !e.ctrlKey &&
      !e.metaKey
    ) {
      last = undefined;
      actions.open(path);
      return;
    }
    last = e.ctrlKey || e.metaKey ? undefined : { path, time: e.timeStamp };
    actions.select(path, e.ctrlKey || e.metaKey);
  };
  el.onpointercancel = (e) => {
    if (drag?.id === e.pointerId) reset();
  };
  el.onlostpointercapture = (e) => {
    if (e.pointerId === drag?.id) reset();
  };
  el.onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>(".fa-add"),
      path = find(e.target)?.dataset.path;
    if (b && path) actions.add(path, b);
  };
  el.oncontextmenu = (e) => {
    const p = find(e.target)?.dataset.path;
    if (p) {
      e.preventDefault();
      actions.context(p, e);
    }
  };
  el.onwheel = (e) => {
    e.preventDefault();
    const unit =
      e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
    const dy = e.deltaY * unit;
    if (!e.ctrlKey && (e.shiftKey || e.deltaX)) {
      scene.pan(-(e.deltaX * unit || dy), e.shiftKey ? 0 : -dy);
      return;
    }
    if (!dy) return;
    const r = el.getBoundingClientRect();
    scene.zoom(Math.exp(-dy * (e.ctrlKey ? 0.008 : 0.002)), {
      x: e.clientX - r.left,
      y: e.clientY - r.top,
    });
  };
  return () => {
    const active = !!drag;
    reset();
    return active;
  };
}
