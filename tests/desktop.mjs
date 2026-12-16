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
  await p.reload();
  await p.locator('[aria-label="Open Folder Atlas"]').click();
  await p.locator(".fa-brand").click();
  await p.locator(".prompt-input").last().fill("Computer Science");
  await p
    .locator(".suggestion-item")
    .getByText("Computer Science", { exact: true })
    .first()
    .or(p.locator(".suggestion-item").filter({ hasText: /^Computer Science$/ }))
    .first()
    .click();
  const n = (path) =>
    p.locator(
      '.fa-node[data-path="Computer Science' + (path ? "/" + path : "") + '"]',
    );
  const key = (k) => p.keyboard.press(k);
  const fit = async () => p.locator('.fa-tools [title="适配画布"]').click();
  const input = async (name) => {
    await p.locator(".fa-editor").fill(name);
    await key("Enter");
  };
  const file = (path) => join(qa.Vault, "Computer Science", path);
  const tag = String(Date.now()),
    a = "QA-" + tag;
  const doc = "AI/" + a + ".md";
  const locate = async (q) => {
    await key("Control+f");
    await p.locator(".fa-search input").fill(q);
    await key("Enter");
  };
  await locate("Overview");
  await n("Overview.md").waitFor();
  await fit();
  writeFileSync(file(doc), "# " + tag, { flag: "wx" });
  await p.waitForTimeout(1000);
  await locate(a);
  await n(doc).waitFor();
  await n(doc).click();
  await key("F2");
  await input(a + "x");
  await n("AI/" + a + "x.md").waitFor();
  await key("Control+z");
  await n(doc).waitFor();
  assert.equal(readFileSync(file(doc), "utf8"), "# " + tag);
  await fit();
  await n(doc).dragTo(n("Software"));
  await n("Software/" + a + ".md").waitFor();
  await key("Control+z");
  await n(doc).waitFor();
  await fit();
  await n("AI/笔记 2.md").dragTo(n("Software"));
  await p.waitForTimeout(200);
  assert.equal(readFileSync(file("AI/笔记 2.md"), "utf8"), "# AI");
  assert.equal(readFileSync(file("Software/笔记 2.md"), "utf8"), "# Software");
  await key("Control+f");
  await p.locator(".fa-search input").fill("bj");
  const matches = await p.locator(".fa-results small").allTextContents();
  for (const name of ["AI", "Software"])
    assert.ok(matches.includes("Computer Science/" + name + "/笔记 2.md"));
  await key("Escape");
  await fit();
  await n(doc).click();
  await key("Shift+Tab");
  await input(a + "folder");
  await n("AI/" + a + "folder").waitFor();
  await key("Delete");
  await p.getByText("取消", { exact: true }).last().click();
  assert.ok(existsSync(file("AI/" + a + "folder")));
  await n("AI/" + a + "folder").click({ button: "right" });
  await p.getByText("删除…", { exact: true }).last().click();
  await p.getByText("确认删除", { exact: true }).last().click();
  await n("AI/" + a + "folder").waitFor({ state: "detached" });
  assert.equal(existsSync(file("AI/" + a + "folder")), false);
  assert.equal(existsSync(file("vault-branch-canvas.index.json")), false);
  assert.deepEqual(faults, []);
  console.log("Desktop round trip passed");
} finally {
  await browser.close();
}
