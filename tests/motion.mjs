// Use only with the disposable instance returned by setup-desktop.ps1.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
const qa = JSON.parse(
  readFileSync(process.argv[2], "utf8").replace(/^\uFEFF/, ""),
);
assert.match(
  relative(tmpdir(), resolve(qa.Vault)),
  /^vault-branch-canvas-qa-[\da-f-]+[\\/]Vault$/i,
);
assert.ok(
  existsSync(join(qa.Vault, ".obsidian/vault-branch-canvas-qa.marker")),
);
assert.ok(Number.isInteger(qa.DebugPort));
const browser = await chromium.connectOverCDP(
  "http://127.0.0.1:" + qa.DebugPort,
);
try {
  const p = browser
    .contexts()[0]
    .pages()
    .find((x) => x.url().startsWith("app://obsidian.md/index.html"));
  assert.ok(p);
  p.setDefaultTimeout(4500);
  const faults = [];
  p.on("pageerror", (e) => faults.push(String(e)));

  const wait = (ms = 350) => p.waitForTimeout(ms),
    key = (k) => p.keyboard.press(k),
    click = (t) => p.getByText(t, { exact: true }).last().click();
  const pick = async (name) => {
    await p.locator(".fa-brand").click();
    await p.locator(".prompt-input").last().fill(name);
    await p
      .locator(".suggestion-item")
      .filter({ hasText: new RegExp("^" + name + "$") })
      .first()
      .click();
    await wait();
  };
  const snap = async (name) => {
    await p.mouse.move(520, 680);
    await wait();
    await p.screenshot({ path: "../" + name + ".png" });
  };
  const menu = async (name) => {
    await p.locator('.fa-top [title="更多操作"]').click();
    await click(name);
    await wait();
  };
  const zoom = async (title) => {
    await p.locator('.fa-tools [title="' + title + '"]').click();
    await wait(380);
  };
  const node = (name) => p.locator('.fa-node[aria-label="' + name + '"]');
  const status = async () =>
    console.log(
      await p.evaluate(() => [
        document.title,
        document.body.innerText.slice(-340),
        document.querySelector(".fa-canvas")?.dataset.mode,
      ]),
    );

  await p.setViewportSize({ width: 1480, height: 880 });
  await p.reload();
  await p.locator('[aria-label="Open Folder Atlas"]').click();
  await pick("Perf 100");
  await menu("全部折叠");
  const root = node("Perf 100");
  await root.click();
  const opened = await p.evaluate(
    () => document.querySelectorAll(".fa-node").length,
  );
  assert.ok(opened > 1);
  await wait(350);
  await root.click();
  await wait(45);
  await root.click();
  await wait(350);
  assert.equal(await p.locator(".fa-exit").count(), 0);
  assert.equal(await root.getAttribute("aria-expanded"), "true");
  await p.emulateMedia({ reducedMotion: "reduce" });
  await zoom("适配画布");
  await root.click();
  assert.equal(await p.locator(".fa-moving,.fa-exit").count(), 0);
  await p.emulateMedia({ reducedMotion: "no-preference" });
  const pan = async (stage) => {
    const result = await p.evaluate(async () => {
      const el = document.querySelector(".fa-canvas");
      const world = el.querySelector(".fa-world");
      const node = el.querySelector(".fa-layer");
      const stamp = () => new DOMMatrix(getComputedStyle(world).transform);
      const start = stamp();
      let changes = 0;
      const obs = new MutationObserver((list) => (changes += list.length));
      obs.observe(node, { attributes: true, childList: true, subtree: true });
      const intervals = [],
        work = [];
      let last = performance.now();
      for (let i = 0; i < 132; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const now = performance.now();
        el.dispatchEvent(
          new WheelEvent("wheel", {
            deltaX: i % 44 < 22 ? 2 : -2,
            clientX: 710,
            clientY: 390,
            cancelable: true,
          }),
        );
        if (i >= 12) {
          intervals.push(now - last);
          work.push(performance.now() - now);
        }
        last = now;
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
      obs.disconnect();
      const end = stamp();
      const stats = (a) => {
        a.sort((x, y) => x - y);
        return [a[60], a[114]].map((n) => +n.toFixed(3));
      };
      return {
        mode: el.dataset.mode,
        background: getComputedStyle(el).backgroundImage,
        drift: end.e - start.e,
        count: node.childElementCount,
        changes,
        frameMs: stats(intervals),
        wheelMs: stats(work),
        workTotalMs: Math.round(work.reduce((a, b) => a + b)),
      };
    });
    console.log(stage, JSON.stringify(result));
    assert.ok(Math.abs(result.drift) < 0.1);
    assert.equal(result.background, "none");
    assert.ok(result.count > 0);
    assert.ok(
      result.changes < 120,
      "small pans should reuse the visible nodes",
    );
  };
  await pick("Perf 5000");
  await menu("展开所有分支");
  await wait(480);
  const canvas = p.locator(".fa-canvas");
  assert.equal(await canvas.getAttribute("data-mode"), "overview");
  await pan("overview");
  await key("Control+f");
  await p.locator(".fa-search input").fill("Note 4999");
  await key("Enter");
  await wait(500);
  assert.equal(
    await p.locator(".fa-node.selected .fa-name").textContent(),
    "Note 4999",
  );
  await pan("detail");
  const metrics = await p.evaluate(async () => {
    const board = document.querySelector(".fa-canvas"),
      durations = [];
    for (let i = 0; i < 6; i++) {
      let last = performance.now();
      board.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: i % 2 ? 90 : -90,
          clientX: 920,
          clientY: 390,
        }),
      );
      do {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        durations.push(now - last);
        last = now;
      } while (board.classList.contains("fa-moving") && durations.length < 350);
    }
    durations.sort((a, b) => a - b);
    return {
      frames: durations.length,
      median: durations[Math.floor(durations.length * 0.5)],
      p95: durations[Math.floor(durations.length * 0.95)],
    };
  });
  console.log("Zoom frame intervals (ms)", metrics);
  await zoom("放大");
  await zoom("放大");
  assert.equal(await canvas.getAttribute("data-mode"), "summary");
  await zoom("放大");
  await zoom("放大");
  assert.equal(await canvas.getAttribute("data-mode"), "reading");
  await p.locator(".fa-preview.reading").waitFor({ state: "visible" });
  // A burst must make progress before input stops and keep the pointer anchored.
  const burst = await p.evaluate(async () => {
    const board = document.querySelector(".fa-canvas");
    const world = board.querySelector(".fa-world");
    const read = () => new DOMMatrix(getComputedStyle(world).transform);
    const bounds = board.getBoundingClientRect();
    const cx = Math.floor(bounds.left + bounds.width * 0.48);
    const cy = Math.floor(bounds.top + bounds.height * 0.49);
    const before = read();
    const next = () => new Promise((r) => requestAnimationFrame(r));
    const fire = () =>
      board.dispatchEvent(
        new WheelEvent("wheel", {
          clientX: cx,
          clientY: cy,
          deltaY: -5,
          cancelable: true,
        }),
      );
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 4; j++) fire();
      await next();
    }
    const mid = read();
    for (let i = 0; i < 90 && board.classList.contains("fa-moving"); i++)
      await next();
    const end = read();
    const error = (pos, a, b) =>
      Math.abs((pos - a) / before.a - (pos - b) / end.a);
    return {
      progress: mid.a > before.a,
      ratio: end.a / before.a,
      drift: Math.max(
        error(cx - bounds.left, before.e, end.e),
        error(cy - bounds.top, before.f, end.f),
      ),
    };
  });
  console.log("Continuous zoom", burst);
  assert.ok(burst.progress && Math.abs(burst.ratio - Math.exp(0.24)) < 0.001);
  assert.ok(burst.drift < 0.5);
  await p.locator(".fa-preview.reading").waitFor({ state: "visible" });
  const rect = await canvas.boundingBox();
  await p.mouse.move(rect.x + 15, rect.y + 15);
  await p.mouse.wheel(0, 12);
  await p.mouse.click(rect.x + 15, rect.y + 15);
  await p.locator(".fa-preview.reading").waitFor({ state: "visible" });
  await zoom("还原到 100%");
  assert.equal(await canvas.getAttribute("data-mode"), "titles");
  assert.equal(await p.locator(".fa-preview").isVisible(), false);
  assert.deepEqual(faults, []);
  console.log("Motion and scale round trip passed");
} finally {
  await browser.close();
}
