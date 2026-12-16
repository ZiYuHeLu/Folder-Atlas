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
      .filter({ hasText: name })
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
  await pick("Perf 5000");
  await menu("展开所有分支");
  await wait(480);
  const canvas = p.locator(".fa-canvas");
  assert.equal(await canvas.getAttribute("data-mode"), "overview");
  await key("Control+f");
  await p.locator(".fa-search input").fill("Note 4999");
  await key("Enter");
  await wait(500);
  assert.equal(
    await p.locator(".fa-node.selected .fa-name").textContent(),
    "Note 4999",
  );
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
  await zoom("还原到 100%");
  assert.equal(await canvas.getAttribute("data-mode"), "titles");
  assert.equal(await p.locator(".fa-preview").isVisible(), false);
  assert.deepEqual(faults, []);
  console.log("Motion and scale round trip passed");
} finally {
  await browser.close();
}
