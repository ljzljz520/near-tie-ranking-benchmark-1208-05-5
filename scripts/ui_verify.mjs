/* UI smoke / screenshot verification for the bench (run with node).
 * Playwright is installed in an isolated directory; require it via createRequire.
 */
import { createRequire } from "module";
import fs from "fs";

const require = createRequire("/tmp/pw-verify/node_modules/");
const { chromium } = require("playwright");

const SHOT = "/tmp/ui-shots";
fs.mkdirSync(SHOT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:8080/";
const errors = [];

const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on("console", (m) => { if (m.type() === "error") errors.push("console.error: " + m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForSelector("#case-list .case-item", { timeout: 15000 });
await page.waitForFunction(
  () => (document.querySelector("#progress-text")?.textContent || "").includes("完成"),
  { timeout: 20000 }
);
await page.waitForSelector(".perf-hero .qps-num", { timeout: 25000 });
await sleep(1000);

const assertions = await page.evaluate(() => {
  const txt = document.body.innerText;
  return {
    cupName: txt.includes("南宋龙泉窑粉青釉莲瓣纹瓷盏") && txt.includes("梅子青"),
    gap0003: txt.includes("0.000300000000"),
    accession: txt.includes("ZJM.POR.900000"),
    concurrencyControl: !!document.querySelector("#inp-conc"),
    swapButton: !!document.querySelector("#btn-swap"),
    audit100: txt.includes("100/100"),
    auditTie10: txt.includes("10/10"),
    qpsHero: document.querySelector(".perf-hero .qps-num")?.textContent,
    compareOptions: document.querySelectorAll("#cmp-b option").length,
    historyItems: document.querySelectorAll("#run-history .run-link").length,
    svgCount: document.querySelectorAll(".art-svg").length,
  };
});
console.log("ASSERTIONS", JSON.stringify(assertions, null, 2));

await page.screenshot({ path: `${SHOT}/01-overview.png` });
await page.locator("#duel").screenshot({ path: `${SHOT}/02-cup-duel.png` });
await page.locator(".score-card").screenshot({ path: `${SHOT}/03-scores.png` });
await page.locator(".boards").screenshot({ path: `${SHOT}/04-boards.png` });
await page.locator(".audit-card").screenshot({ path: `${SHOT}/05-audit.png` });
await page.locator(".perf-card").screenshot({ path: `${SHOT}/06-perf.png` });

// Tie case flow
await page.click('#filter-btns button[data-filter="tie"]');
await sleep(300);
await page.locator("#case-list .case-item").first().click();
await page.waitForFunction(
  () => (document.querySelector("#verdict")?.textContent || "").includes("完全等分"),
  { timeout: 8000 }
);
await sleep(600);
await page.locator("#duel").screenshot({ path: `${SHOT}/07-tie-duel.png` });
const tieText = await page.locator("#verdict").innerText();
console.log("TIE VERDICT:", tieText.slice(0, 260));

// Back to cup, then exercise live swap with a large batch
await page.click('#filter-btns button[data-filter="cup"]');
await sleep(300);
await page.locator("#case-list .case-item").first().click();
await sleep(400);
await page.selectOption("#sel-batch", "2048");
await page.click("#btn-run");
await page.waitForSelector("#btn-swap:not([disabled])", { timeout: 8000 });
await page.click("#btn-swap");
await page.waitForTimeout(500);
await page.screenshot({ path: `${SHOT}/08-swap-toast.png` });
const toast = await page.locator("#swap-toast").innerText().catch(() => "");
console.log("SWAP TOAST:", toast.slice(0, 300));
await page.waitForFunction(
  () => (document.querySelector("#progress-text")?.textContent || "").includes("完成"),
  { timeout: 25000 }
);
await sleep(800);
await page.locator(".compare-card").screenshot({ path: `${SHOT}/09-compare.png` });
await page.screenshot({ path: `${SHOT}/10-full.png`, fullPage: true });

// Concurrency change + run at 1 worker
await page.fill("#inp-conc", "1");
await page.dispatchEvent("#inp-conc", "input");
await page.click("#btn-run");
await page.waitForFunction(
  () => (document.querySelector("#progress-text")?.textContent || "").includes("完成"),
  { timeout: 20000 }
);
await sleep(500);
const concLabel = await page.locator("#lbl-conc").innerText();
console.log("CONC LABEL:", concLabel);

// Mobile layout
await page.setViewportSize({ width: 420, height: 900 });
await sleep(600);
await page.screenshot({ path: `${SHOT}/11-mobile.png` });

console.log("CONSOLE/PAGE ERRORS:", errors.length ? JSON.stringify(errors, null, 2) : "none");
await browser.close();
console.log("SHOTS", fs.readdirSync(SHOT).join(", "));
