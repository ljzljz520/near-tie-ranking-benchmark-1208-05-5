/* Round-2 UI verification: CJK-font screenshots, deterministic live swap
 * success path (1 worker + 4096 jobs -> long in-flight window), scan chart.
 */
import { createRequire } from "module";
import fs from "fs";

const require = createRequire("/tmp/pw-verify/node_modules/");
const { chromium } = require("playwright");

const SHOT = "/tmp/ui-shots2";
fs.mkdirSync(SHOT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:8080/";
const errors = [];
const badResponses = [];

const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--font-render-hinting=none"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on("console", (m) => { if (m.type() === "error") errors.push("console.error: " + m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("response", (r) => {
  if (r.url().includes("/api/") && r.status() >= 400) badResponses.push(`${r.status()} ${r.request().method()} ${r.url()}`);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wf = (fn, timeout = 15000) => page.waitForFunction(fn, undefined, { timeout });
const toastText = () => page.evaluate(() => document.querySelector("#swap-toast")?.textContent || "");

await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector("#case-list .case-item", { timeout: 15000 });
await wf(() => (document.querySelector("#progress-text")?.textContent || "").includes("完成"), 20000);
await page.waitForSelector(".perf-hero .qps-num", { timeout: 30000 });
await sleep(800);

// ---- CJK visual set -------------------------------------------------------
await page.screenshot({ path: `${SHOT}/20-main-cn.png` });
await page.click('#filter-btns button[data-filter="tie"]');
await sleep(300);
await page.locator("#case-list .case-item").first().click();
await wf(() => (document.querySelector("#verdict")?.textContent || "").includes("完全等分"), 8000);
await sleep(500);
await page.locator("#duel").screenshot({ path: `${SHOT}/21-tie-duel-cn.png` });
await page.screenshot({ path: `${SHOT}/22-tie-page-cn.png` });

await page.click('#filter-btns button[data-filter="cup"]');
await sleep(300);
await page.locator("#case-list .case-item").first().click();
await sleep(500);
await page.locator("#duel").screenshot({ path: `${SHOT}/23-cup-duel-cn.png` });

// ---- Deterministic live swap: 1 concurrency, 4096 batch ------------------
await page.evaluate(() => {
  const el = document.querySelector("#inp-conc");
  el.value = "1";
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
await page.selectOption("#sel-batch", "4096");
console.log("conc label:", await page.locator("#lbl-conc").innerText());

let swapOk = false;
try {
  await page.click("#btn-run");
  // The swap button stays disabled until the run id is attached (see startRun).
  await page.locator("#btn-swap").click({ timeout: 15000 });
  await wf(() => {
    const t = document.querySelector("#swap-toast")?.textContent || "";
    return t.includes("已交换") && t.includes("第 1 次");
  }, 10000);
  const toast1 = await toastText();
  console.log("TOAST1:", toast1);
  await sleep(700);
  await page.locator("#btn-swap").click({ timeout: 10000 });
  await wf(() => (document.querySelector("#swap-toast")?.textContent || "").includes("第 2 次"), 10000);
  console.log("TOAST2:", await toastText());
  swapOk = true;
  await sleep(300);
  await page.screenshot({ path: `${SHOT}/24-swap-toast-cn.png` });
} catch (e) {
  console.log("SWAP PHASE ERROR:", e.message);
  console.log("TOAST NOW:", JSON.stringify(await toastText()));
  await page.screenshot({ path: `${SHOT}/24-swap-failure.png` });
}

await wf(() => (document.querySelector("#progress-text")?.textContent || "").startsWith("完成"), 120000);
console.log("FINAL PROGRESS:", await page.locator("#progress-text").innerText());
await sleep(600);
await page.screenshot({ path: `${SHOT}/25-run-done-cn.png` });
await page.locator(".compare-card").screenshot({ path: `${SHOT}/26-compare-cn.png` });

// ---- Verify swap evidence through the same API the UI uses ---------------
const evidence = await page.evaluate(async () => {
  const list = await (await fetch("/api/runs")).json();
  const rid = list.runs[0].run_id;
  const snap = await (await fetch(`/api/runs/${rid}`)).json();
  const proc = snap.processed || [];
  const checks = (snap.events || []).map((ev) => {
    const hit = proc.find((p) => p.jid === ev.head_after);
    return {
      seq: ev.seq, cursor: ev.cursor, head_before: ev.head_before,
      tail_before: ev.tail_before, head_after: ev.head_after,
      claimed_pos: hit ? hit.claim_pos : null,
      worker: hit ? hit.worker : null,
      verified: !!hit && hit.claim_pos === ev.cursor,
    };
  });
  return {
    rid, params: snap.params, state: snap.state, summary: snap.summary,
    eventCount: (snap.events || []).length, checks, processedCount: proc.length,
  };
});
console.log("SWAP OK (UI toast):", swapOk);
console.log("SWAP EVIDENCE:", JSON.stringify(evidence, null, 2));

// ---- Concurrency scan chart ----------------------------------------------
await page.click("#btn-scan");
await page.waitForSelector(".qps-bar-row", { timeout: 10000 });
await wf(() => document.querySelectorAll(".qps-bar-row").length === 4, 90000);
await sleep(500);
const scanRows = await page.evaluate(() =>
  [...document.querySelectorAll(".qps-bar-row")].map((r) => ({
    label: r.querySelector(".qb-label")?.textContent,
    val: r.querySelector(".qb-val")?.textContent,
  }))
);
console.log("SCAN ROWS:", JSON.stringify(scanRows));
await page.locator(".perf-card").screenshot({ path: `${SHOT}/27-scan-cn.png` });

// ---- Mobile stacking with CJK --------------------------------------------
await page.setViewportSize({ width: 420, height: 900 });
await sleep(500);
await page.evaluate(() => document.querySelector("#duel")?.scrollIntoView({ block: "start" }));
await sleep(400);
await page.screenshot({ path: `${SHOT}/28-mobile-duel-cn.png` });
const overflow = await page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
}));
console.log("MOBILE OVERFLOW:", JSON.stringify(overflow));

console.log("BAD API RESPONSES:", badResponses.length ? JSON.stringify(badResponses) : "none");
console.log("CONSOLE/PAGE ERRORS:", errors.length ? JSON.stringify(errors, null, 2) : "none");
await browser.close();
console.log("SHOTS", fs.readdirSync(SHOT).join(", "));
