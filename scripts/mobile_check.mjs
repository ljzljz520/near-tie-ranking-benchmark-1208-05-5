/* Find elements causing horizontal overflow at narrow viewport. */
import { createRequire } from "module";
import fs from "fs";
const require = createRequire("/tmp/pw-verify/node_modules/");
const { chromium } = require("playwright");
const SHOT = "/tmp/ui-shots2";
fs.mkdirSync(SHOT, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://127.0.0.1:8080/", { waitUntil: "domcontentloaded" });
await page.waitForSelector("#case-list .case-item", { timeout: 15000 });
await new Promise((r) => setTimeout(r, 2500));

const offenders = await page.evaluate(() => {
  const cw = document.documentElement.clientWidth;
  const out = [];
  document.querySelectorAll("*").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    if (r.right > cw + 1 || r.left < -1) {
      const cs = getComputedStyle(el);
      out.push({
        tag: el.tagName.toLowerCase(),
        id: el.id || "",
        cls: (el.className && typeof el.className === "string") ? el.className.slice(0, 80) : "",
        left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width),
        minW: cs.minWidth, disp: cs.display, overflowX: cs.overflowX,
        text: (el.textContent || "").trim().slice(0, 40).replace(/\n/g, " "),
      });
    }
  });
  return { cw, sw: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth, out };
});
console.log("VIEWPORT", offenders.cw, "docScroll", offenders.sw, "bodyScroll", offenders.bodySW, "offenderCount", offenders.out.length);
const tableFamily = new Set(["table", "thead", "tbody", "tr", "th", "td"]);
for (const o of offenders.out.filter((o) => !tableFamily.has(o.tag))) console.log("NON-TABLE", JSON.stringify(o));
console.log("TABLE-LEVEL", JSON.stringify(offenders.out.filter((o) => o.tag === "table").map((o) => ({ id: o.id, cls: o.cls, w: o.w, right: o.right }))));
await page.screenshot({ path: `${SHOT}/29-mobile-top.png` });
await page.screenshot({ path: `${SHOT}/30-mobile-full.png`, fullPage: true });
console.log("PAGEERRORS", errors.length ? errors : "none");
await browser.close();
