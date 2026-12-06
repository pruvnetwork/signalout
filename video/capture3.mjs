import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const ctx = await b.newContext({ locale: "en-US", viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
const H = "0x466ad705c7c5b258c39cde5d87736735ce00820b79226e9c5afa4441cf1f0fb3";
let ok = false;
for (let i = 0; i < 8 && !ok; i++) {
  await p.goto(`https://www.oklink.com/x-layer/tx/${H}`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(8000);
  ok = /Success/.test(await p.locator("body").innerText());
  console.log("try", i, ok);
}
if (ok) {
  await p.addStyleTag({ content: "[class*=cookie],[class*=Cookie],[id*=cookie],[class*=okui-dialog]{display:none!important}" });
  await p.screenshot({ path: "public/shots/oklink-fraud.png" });
  const tab = p.getByText(/^Event logs/).first();
  if (await tab.count()) { await tab.click(); await p.waitForTimeout(4000); }
  await p.screenshot({ path: "public/shots/oklink-fraud-log.png" });
  const txt = (await p.locator("body").innerText());
  console.log(/FraudProven/.test(txt), /Settled/.test(txt));
}
await b.close();
