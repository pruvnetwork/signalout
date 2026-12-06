import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, colorScheme: "dark" });
const p = await ctx.newPage();
// site: hero, chip lab with live chain check, proof table
await p.goto("https://signalout.vercel.app/", { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
await p.screenshot({ path: "public/shots/site-hero.png" });
await p.locator("#chip").scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
await p.screenshot({ path: "public/shots/site-chip.png" });
await p.locator("#askBtn").click(); await p.waitForTimeout(3500);
console.log(await p.locator("#askOut").innerText());
await p.locator("#askBtn").scrollIntoViewIfNeeded();
await p.screenshot({ path: "public/shots/site-ask.png" });
await p.locator("#proof").scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
await p.screenshot({ path: "public/shots/site-proof.png" });
// OKLink: the double-spend transaction on mainnet
await p.goto("https://www.oklink.com/xlayer/tx/0x466ad705c7c5b258c39cde5d87736735ce00820b79226e9c5afa4441cf1f0fb3", { waitUntil: "domcontentloaded" });
await p.waitForTimeout(9000);
console.log((await p.title()), (await p.locator("body").innerText()).slice(0, 400).replace(/\n+/g, " | "));
await p.screenshot({ path: "public/shots/oklink-fraud.png" });
await p.goto("https://www.oklink.com/xlayer/tx/0x466ad705c7c5b258c39cde5d87736735ce00820b79226e9c5afa4441cf1f0fb3/log", { waitUntil: "domcontentloaded" });
await p.waitForTimeout(8000);
await p.screenshot({ path: "public/shots/oklink-fraud-log.png" });
await b.close();
