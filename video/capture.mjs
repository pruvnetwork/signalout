// Records the real phone app (app.html) on the local X Layer fork, as two phones,
// with the network really cut for the offline part. Saves phone-sized screenshots.
import { chromium } from "playwright-core";
const BASE = "http://localhost:8080/app.html?dev&w=";
const OUT = "public/shots/";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const phone = async (w) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log(`[w${w}] pageerror`, e.message));
  await p.goto(BASE + w);
  await p.waitForTimeout(1200);
  return { ctx, p };
};
const shot = async (p, name, wait = 250) => { await p.waitForTimeout(wait); await p.screenshot({ path: OUT + name + ".png" }); console.log("shot", name); };
const click = (p, text) => p.getByText(text, { exact: false }).first().click();
const noFlash = async (p) => { await p.waitForTimeout(400); await p.evaluate(() => document.querySelectorAll(".flash").forEach((e) => e.remove())); };
const freezeFlash = (p) => p.addStyleTag({ content: ".flash{animation:none!important;opacity:1!important}.flash.out{opacity:1!important}.fx-mark{animation:none!important}" });

const P = await phone(0), K = await phone(1), B = await phone(2);
await shot(P.p, "p-home");
// payer loads a balance (online)
await click(P.p, "I pay"); await shot(P.p, "p-intro");
await click(P.p, "Connect wallet & load");
await P.p.getByText("Offline balance").waitFor({ timeout: 90000 });
await shot(P.p, "p-loaded", 600);
// couriers connect and sync (online)
for (const [X, n] of [[K, "k"], [B, "b"]]) {
  await click(X.p, "I get paid"); await shot(X.p, `${n}-intro`);
  await click(X.p, "Connect & sync");
  await X.p.locator("#amt").waitFor({ timeout: 90000 });
  await shot(X.p, `${n}-synced`, 600);
}
// signal gone
for (const X of [P, K, B]) await X.ctx.setOffline(true);
await P.p.evaluate(() => dispatchEvent(new Event("offline")));
for (const X of [K, B]) await X.p.evaluate(() => dispatchEvent(new Event("offline")));
await shot(P.p, "p-offline", 500); await shot(K.p, "k-offline", 300);
for (const X of [P, K, B]) await freezeFlash(X.p);

async function pay(C, n, amount, tag) {
  await C.p.fill("#amt", amount);
  await click(C.p, "Request");
  await C.p.locator("#reqOut canvas").waitFor();
  await shot(C.p, `${n}-req-${tag}`, 400);
  const req = await C.p.locator("#reqOut textarea").inputValue();
  await P.p.getByRole("button", { name: "Pay", exact: true }).click();
  await P.p.locator(".modal textarea").fill(req);
  await click(P.p, "Use pasted");
  await P.p.locator(".flash").waitFor();
  await shot(P.p, `p-flash-${tag}`, 300);
  await noFlash(P.p);
  const ok = await P.p.locator("#payOut textarea").count();
  await shot(P.p, `p-after-${tag}`, 300);
  if (!ok) return false;
  const slip = await P.p.locator("#payOut textarea").inputValue();
  await click(C.p, "Scan payment");
  await C.p.locator(".modal textarea").fill(slip);
  await click(C.p, "Use pasted");
  await C.p.locator(".flash").waitFor();
  await shot(C.p, `${n}-flash-${tag}`, 300);
  await noFlash(C.p);
  await shot(C.p, `${n}-after-${tag}`, 300);
  return true;
}
await pay(K, "k", "0.30", "030");
await pay(K, "k", "0.45", "045");     // over the per-payment limit: refused
await pay(K, "k", "0.40", "040");
await pay(K, "k", "0.30", "030b");    // balance now used up
// hacked phone: rewind the counter and pay a second courier
await P.p.locator("details.danger summary").click();
await P.p.getByText("Rewind counter").scrollIntoViewIfNeeded();
await shot(P.p, "p-hack", 300);
console.log("rewind box", JSON.stringify(await P.p.getByText("Rewind counter").boundingBox()));
await click(P.p, "Rewind counter");
await P.p.evaluate(() => scrollTo(0, 0));
await shot(P.p, "p-rewound", 400);
await pay(B, "b", "0.40", "fraud");
// back online: collect
for (const X of [P, K, B]) await X.ctx.setOffline(false);
for (const X of [P, K, B]) await X.p.evaluate(() => dispatchEvent(new Event("online")));
await shot(K.p, "k-online", 400);
await K.p.getByRole("button", { name: /Collect \$/ }).click();
await K.p.getByText("Collected").waitFor({ timeout: 120000 });
await shot(K.p, "k-collected", 600);
await B.p.getByRole("button", { name: /Collect \$/ }).click();
await B.p.getByText("Collected").waitFor({ timeout: 120000 });
await shot(B.p, "b-collected", 600);
await browser.close();
