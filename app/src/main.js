import QRCode from "qrcode";
import jsQR from "jsqr";
import { keccak256 } from "viem";
import { CFG, TIER, UNIT } from "./config.js";
import { t, lang, setLang } from "./i18n.js";
import { load, runPolicy } from "./chip.js";
import * as C from "./chain.js";
import CHIP from "../../circuit/build/signalout-demo.json";

const $ = (s, r = document) => r.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else if (v === false || v == null) continue;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
};
// Several test wallets in one browser (?dev&w=N) keep separate receiver state.
const W = new URLSearchParams(location.search).get("w") || "";
const CK = "courier" + W;
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("so." + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem("so." + k, JSON.stringify(v)),
};

// ------------------------------------------------------------------ chip
const CHIP_BYTES = Uint8Array.from(CHIP.hex.slice(2).match(/../g).map((x) => parseInt(x, 16)));
const CHIP_KECCAK = keccak256(CHIP_BYTES);
const chip = load(CHIP_BYTES, CHIP.nIn, CHIP.nOut);
let lastSignals = null;

function evaluate(total, count, amount) {
  const r = runPolicy(chip, total, count, amount);
  lastSignals = r.signals;
  return r;
}

async function verifyChipOnChain() {
  const bytes = await C.pub.readContract({ address: CFG.processor, abi: C.PROC_ABI, functionName: "netlist", args: [BigInt(CFG.chipId)] });
  const ok = keccak256(bytes) === CHIP_KECCAK;
  store.set("chipVerified", ok ? { at: Date.now(), hash: CHIP_KECCAK } : null);
  return ok;
}

// ------------------------------------------------------------------ signal
let online = navigator.onLine;
addEventListener("online", () => { online = true; render(); });
addEventListener("offline", () => { online = false; render(); });

function signalBadge() {
  return h("div", { class: "signal " + (online ? "on" : "off") },
    h("i", {}), online ? t("app.online") : t("app.offline"));
}

// ------------------------------------------------------------------ views
let view = sessionStorage.getItem("so.view") || "home";
const go = (v) => { view = v; sessionStorage.setItem("so.view", v); render(); };

function shell(title, ...body) {
  return h("div", { class: "wrap" },
    h("header", {},
      h("button", { class: "brand", onclick: () => go("home") }, logo(), "SignalOut"),
      h("div", { class: "hdr-r" }, signalBadge(), h("button", { class: "lang-switch", onclick: () => setLang(lang === "en" ? "zh" : "en", render) }, t("lang.switch")))),
    title ? h("h2", {}, title) : null,
    ...body);
}

function logo() {
  const d = h("span", { class: "lg" });
  d.innerHTML = LOGO;
  return d;
}
const LOGO = '<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#111613"/><rect x="7" y="18" width="3.4" height="7" rx="1.2" fill="#e9ece8"/><rect x="12.6" y="14" width="3.4" height="11" rx="1.2" fill="#e9ece8"/><rect x="18.2" y="10" width="3.4" height="15" rx="1.2" fill="#e9ece8" opacity=".28"/><circle cx="23.6" cy="9" r="3" fill="#2fe08a"/></svg>';

function render() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  const root = $("#app");
  root.replaceChildren();
  const v = { home, payer, courier, chipView }[view] || home;
  root.append(v());
}

function home() {
  return shell(null,
    h("p", { class: "tag" }, t("app.tag")),
    h("p", { class: "lede" }, t("app.lede")),
    h("div", { class: "cards" },
      h("button", { class: "card", onclick: () => go("payer") }, h("b", {}, t("app.pay")), h("span", {}, t("app.pay.d")), h("em", {}, "→")),
      h("button", { class: "card", onclick: () => go("courier") }, h("b", {}, t("app.get")), h("span", {}, t("app.get.d")), h("em", {}, "→")),
      h("button", { class: "card ghost", onclick: () => go("chipView") }, h("b", {}, t("app.chip")), h("span", {}, t("app.chip.d", { n: chip.gates })), h("em", {}, "→"))));
}

// ---------------------------------------------------------------- payer
function payerState() {
  return store.get("payer", null);
}

function payer() {
  const st = payerState();
  const dev = C.deviceAccount();
  const body = [];
  if (!st) {
    body.push(
      h("p", {}, t("app.lockIntro", { cap: C.fmt(TIER.offlineCap), bond: C.fmt(TIER.offlineCap * 2) })),
      h("ul", { class: "rules" },
        h("li", {}, t("app.r1", { v: C.fmt(TIER.perPayment) })),
        h("li", {}, t("app.r2", { v: C.fmt(TIER.offlineCap), n: TIER.maxPayments })),
        h("li", {}, t("app.r3", { id: CFG.chipId }))),
      h("button", { class: "primary", disabled: !online, onclick: openTab }, online ? t("app.connect") : t("app.needSignal")),
      h("p", { class: "small" }, t("app.deviceKey"), ": ", h("code", {}, short(dev.address))));
  } else {
    const left = TIER.offlineCap - st.total;
    body.push(
      h("div", { class: "balance" },
        h("small", {}, t("app.balance")), h("strong", {}, C.fmt(left)),
        h("div", { class: "meter" }, h("i", { style: `width:${(st.total / TIER.offlineCap) * 100}%` })),
        h("small", {}, t("app.used", { n: st.seq, m: TIER.maxPayments, id: st.tabId }))),
      h("button", { class: "primary big", onclick: () => scan(onRequestScanned, t("app.scanReq")) }, t("app.payBtn")),
      h("div", { id: "payOut" }),
      history(st.history),
      h("details", { class: "danger" },
        h("summary", {}, t("app.hack")),
        h("p", { class: "small" }, t("app.hackNote")),
        h("button", { onclick: () => { st.seq = 0; st.total = 0; st.prevHash = ZERO; store.set("payer", st); render(); } }, t("app.rewind")),
        h("button", { onclick: () => { if (confirm(t("app.forgetQ"))) { store.set("payer", null); render(); } } }, t("app.forget"))));
  }
  return shell(t("app.pay"), ...body);
}

const ZERO = "0x" + "00".repeat(32);
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);

async function openTab(ev) {
  const btn = ev.target;
  try {
    btn.disabled = true;
    btn.textContent = t("app.connecting");
    const { address, wallet } = await C.connect();
    const need = BigInt(TIER.offlineCap) * 3n * UNIT;
    const allowance = await C.pub.readContract({ address: CFG.usdt0, abi: C.ERC20, functionName: "allowance", args: [address, CFG.signalOut] });
    if (allowance < need) {
      btn.textContent = t("app.approve");
      const tx = await wallet.writeContract({ address: CFG.usdt0, abi: C.ERC20, functionName: "approve", args: [CFG.signalOut, need] });
      await C.pub.waitForTransactionReceipt({ hash: tx });
    }
    btn.textContent = t("app.locking");
    const dev = C.deviceAccount();
    const expiry = BigInt(Math.floor(Date.now() / 1000) + 14 * 24 * 3600); // stays valid through judging
    const tx = await wallet.writeContract({ address: CFG.signalOut, abi: C.ABI, functionName: "open", args: [dev.address, expiry] });
    const rc = await C.pub.waitForTransactionReceipt({ hash: tx });
    const tabId = rc.logs.map((l) => C.decode(l)).find((x) => x != null);
    const id = tabId ?? (await C.pub.readContract({ address: CFG.signalOut, abi: C.ABI, functionName: "tabCount" }));
    await verifyChipOnChain().catch(() => {});
    store.set("payer", { tabId: String(id), seq: 0, total: 0, prevHash: ZERO, owner: address, openTx: tx, history: [] });
    render();
  } catch (e) {
    alertBox(e);
    btn.disabled = false;
    btn.textContent = t("app.connect");
  }
}

async function onRequestScanned(text) {
  const st = payerState();
  const out = $("#payOut");
  let req;
  try { req = C.decodeRequestQR(text); } catch (e) { return alertBox(e); }
  const r = evaluate(st.total, st.seq, req.amount);
  if (!r.allow) {
    const why = r.overSingle ? t("app.no.single", { v: C.fmt(TIER.perPayment) })
      : r.overCount ? t("app.no.count", { n: TIER.maxPayments })
        : t("app.no.total", { v: C.fmt(TIER.offlineCap) });
    out.replaceChildren(verdict(false, t("app.chipNo", { why }), `${C.fmt(req.amount)} → ${short(req.payee)}`));
    flash(false, t("sim.no"), `${C.fmt(req.amount)}: ${why}`);
    return;
  }
  const slip = { tabId: st.tabId, seq: st.seq, prevTotal: st.total, amount: req.amount, prevHash: st.prevHash, payee: req.payee };
  const { hash, sig } = await C.signSlip(C.deviceAccount(), slip);
  st.seq = r.newCount;
  st.total = r.newTotal;
  st.prevHash = hash;
  st.history.unshift({ seq: slip.seq, amount: slip.amount, payee: slip.payee, hash, at: Date.now() });
  store.set("payer", st);
  const qr = C.encodeSlipQR(slip, sig);
  const canvas = h("canvas", { class: "qr" });
  await QRCode.toCanvas(canvas, qr, { margin: 1, width: 280, errorCorrectionLevel: "L" });
  render();
  flash(true, t("app.chipYes"), C.fmt(req.amount));
  $("#payOut").replaceChildren(verdict(true, t("app.chipYes"), `${C.fmt(req.amount)} → ${short(req.payee)}`), canvas,
    h("p", { class: "small center" }, t("app.show")), h("textarea", { readonly: "", class: "code" }, qr));
}

// Full-screen result: readable from a metre away (and on video). Tap or wait to see the QR beneath.
function flash(ok, title, sub) {
  try { navigator.vibrate?.(ok ? [35, 45, 35] : [140, 70, 140]); } catch {}
  document.querySelector(".flash")?.remove();
  const el = h("div", { class: "flash " + (ok ? "yes" : "no"), role: "alert", onclick: () => el.remove() },
    h("div", { class: "fx-mark" }, ok ? "✓" : "✕"),
    h("div", { class: "fx-title" }, title),
    h("div", { class: "fx-sub" + (String(sub).length > 14 ? " long" : "") }, sub),
    h("div", { class: "fx-tap" }, t("app.tap")));
  document.body.append(el);
  setTimeout(() => el.classList.add("out"), ok ? 1900 : 2600);
  setTimeout(() => el.remove(), ok ? 2300 : 3000);
}

function verdict(ok, title, sub) {
  return h("div", { class: "verdict " + (ok ? "yes" : "no") }, h("span", { class: "mk" }, ok ? "✓" : "✕"),
    h("div", {}, h("b", {}, title), h("span", {}, sub), h("small", {}, online ? t("app.decided") : t("app.decidedOff"))));
}

function history(items) {
  if (!items?.length) return null;
  return h("div", { class: "hist" }, h("h3", {}, t("app.history")),
    ...items.map((i) => h("div", { class: "row" }, h("span", {}, `#${i.seq}`), h("span", {}, short(i.payee)), h("b", {}, C.fmt(i.amount)))));
}

// -------------------------------------------------------------- courier
function courierState() {
  return store.get(CK, { me: null, tabs: {}, pending: [], syncedAt: 0 });
}

function courier() {
  const st = courierState();
  const pending = st.pending.filter((p) => !p.tx);
  const done = st.pending.filter((p) => p.tx);
  const body = [];
  if (!st.me) {
    body.push(h("p", {}, t("app.courierIntro")),
      h("button", { class: "primary", disabled: !online, onclick: () => courierSync(true) }, online ? t("app.sync") : t("app.needSig")));
    return shell(t("app.get"), ...body);
  }
  body.push(
    h("p", { class: "small" }, t("app.paidTo"), " ", h("code", {}, short(st.me)), ` · ${t("app.synced")} `,
      st.syncedAt ? new Date(st.syncedAt).toLocaleTimeString() : t("app.never"), ` · ${t("app.tabs", { n: Object.keys(st.tabs).length })}`),
    h("div", { class: "ask" },
      h("input", { id: "amt", type: "number", step: "0.01", min: "0.01", placeholder: t("app.amount"), inputmode: "decimal" }),
      h("button", { class: "primary", onclick: showRequest }, t("app.request"))),
    h("div", { id: "reqOut" }),
    h("button", { class: "primary big", onclick: () => scan(onSlipScanned, t("app.scanSlip")) }, t("app.scanPay")),
    h("div", { id: "rcvOut" }),
    h("div", { class: "hist" }, h("h3", {}, t("app.toCollect", { n: pending.length })),
      ...pending.map((p) => h("div", { class: "row" }, h("span", {}, `tab ${p.slip.tabId} · #${p.slip.seq}`), h("b", {}, C.fmt(p.slip.amount))))),
    h("button", { class: "primary", disabled: !online || !pending.length, onclick: collect },
      online ? t("app.collect", { v: C.fmt(pending.reduce((a, p) => a + p.slip.amount, 0)) }) : t("app.collectLater")),
    done.length ? h("div", { class: "hist" }, h("h3", {}, t("app.collected")),
      ...done.map((p) => h("div", { class: "row" + (p.fromBond ? " bond" : "") },
        h("span", {}, `tab ${p.slip.tabId} · #${p.slip.seq}`),
        h("a", { href: C.txUrl(p.tx), target: "_blank" }, p.fraud ? t("app.fraud") + " ↗" : "tx ↗"),
        h("b", {}, C.fmt(p.slip.amount) + (p.fromBond ? ` · ${t("app.bond")}` : ""))))) : null,
    h("button", { class: "link", disabled: !online, onclick: () => courierSync(false) }, t("app.syncNow")));
  return shell(t("app.get"), ...body);
}

async function courierSync(connectWallet) {
  try {
    const st = courierState();
    // Re-read the wallet each sync, so switching accounts (courier A → B) switches the payee.
    st.me = (await C.connect()).address;
    const n = Number(await C.pub.readContract({ address: CFG.signalOut, abi: C.ABI, functionName: "tabCount" }));
    const tabs = {};
    for (let i = 1; i <= n; i++) {
      const t = await C.pub.readContract({ address: CFG.signalOut, abi: C.ABI, functionName: "tabs", args: [BigInt(i)] });
      if (!t[7]) tabs[i] = { deviceKey: t[1], expiry: Number(t[2]), fraud: t[3] };
    }
    st.tabs = tabs;
    st.syncedAt = Date.now();
    store.set(CK, st);
    await verifyChipOnChain().catch(() => {});
    render();
  } catch (e) { alertBox(e); }
}

async function showRequest() {
  const st = courierState();
  const cents = Math.round(parseFloat($("#amt").value) * 100);
  if (!(cents > 0)) return;
  const canvas = h("canvas", { class: "qr" });
  const text = C.encodeRequestQR(st.me, cents);
  await QRCode.toCanvas(canvas, text, { margin: 1, width: 240 });
  st.request = { amount: cents, at: Date.now() };
  store.set(CK, st);
  $("#reqOut").replaceChildren(h("p", { class: "small center" }, t("app.reqShow", { v: C.fmt(cents) })), canvas,
    h("textarea", { readonly: "", class: "code" }, text));
}

async function onSlipScanned(text) {
  const st = courierState();
  const out = $("#rcvOut");
  try {
    const { slip, sig } = C.decodeSlipQR(text);
    const tab = st.tabs[slip.tabId];
    const fail = (m) => { out.replaceChildren(verdict(false, t("app.rejected"), m)); flash(false, t("app.rejected"), m); };
    if (!tab) return fail(t("app.r.unknown"));
    if (tab.fraud) return fail(t("app.r.fraud"));
    if (Date.now() / 1000 > tab.expiry) return fail(t("app.r.expired"));
    if ((await C.recoverSlip(slip, sig)) !== tab.deviceKey) return fail(t("app.r.sig"));
    if (slip.payee !== st.me) return fail(t("app.r.payee"));
    if (st.request && slip.amount !== st.request.amount) return fail(t("app.r.amt", { a: C.fmt(slip.amount), b: C.fmt(st.request.amount) }));
    const r = evaluate(slip.prevTotal, slip.seq, slip.amount);
    if (!r.allow) return fail(t("app.r.chip"));
    const hash = C.slipHash(slip);
    if (st.pending.some((p) => p.hash === hash)) return fail(t("app.r.dup"));
    if (st.pending.some((p) => p.slip.tabId === slip.tabId && p.slip.seq === slip.seq && p.slip.payee === slip.payee)) return fail(t("app.r.seq"));
    st.pending.push({ slip, sig, hash, at: Date.now() });
    st.request = null;
    store.set(CK, st);
    render();
    $("#rcvOut").replaceChildren(verdict(true, t("app.accepted"), t("app.acceptedSub", { v: C.fmt(slip.amount) })));
    flash(true, t("app.accepted"), C.fmt(slip.amount));
  } catch (e) { alertBox(e); }
}

async function collect(ev) {
  const st = courierState();
  const btn = ev.target;
  btn.disabled = true;
  try {
    const { wallet } = await C.connect();
    for (const p of st.pending.filter((x) => !x.tx)) {
      btn.textContent = t("app.collecting", { t: p.slip.tabId, s: p.slip.seq });
      const args = [{ ...p.slip, tabId: BigInt(p.slip.tabId) }, p.sig];
      const tx = await wallet.writeContract({ address: CFG.signalOut, abi: C.ABI, functionName: "settle", args });
      const rc = await C.pub.waitForTransactionReceipt({ hash: tx });
      p.tx = tx;
      for (const l of rc.logs) {
        const ev2 = C.decode(l, true);
        if (ev2?.eventName === "Settled") p.fromBond = Number(ev2.args.fromBond / UNIT);
        if (ev2?.eventName === "FraudProven") p.fraud = true;
      }
      store.set(CK, st);
    }
  } catch (e) { alertBox(e); }
  render();
}

// ------------------------------------------------------------------ chip
function chipView() {
  const v = store.get("chipVerified", null);
  const cells = h("div", { class: "gates" });
  const sig = lastSignals || evaluate(0, 0, 25).signals;
  const base = 2 + chip.nIn;
  for (let i = 0; i < chip.els.length; i++) {
    const e = chip.els[i];
    cells.append(h("i", { class: (sig[base + i] ? "hi" : "") + (e.op === 1 ? " latch" : ""), title: `${e.op ? "LATCH" : "NAND"} #${base + i}` }));
  }
  return shell(t("app.chipTitle"),
    h("p", {}, t("app.chipP", { n: chip.gates - chip.nState, l: chip.nState, id: CFG.chipId })),
    cells,
    h("p", { class: "small" }, t("app.chipLit")),
    h("dl", { class: "facts" },
      h("dt", {}, t("chip.f.hash")), h("dd", {}, h("code", {}, CHIP_KECCAK)),
      h("dt", {}, t("app.onChain")), h("dd", {}, v?.hash === CHIP_KECCAK ? t("app.identical", { t: new Date(v.at).toLocaleString() }) : t("app.notChecked")),
      h("dt", {}, t("chip.f.proc")), h("dd", {}, h("a", { href: C.addrUrl(CFG.processor), target: "_blank" }, short(CFG.processor) + " ↗")),
      h("dt", {}, t("app.rule")), h("dd", {}, t("how.rule.v")),
      h("dt", {}, t("app.proof")), h("dd", {}, t("app.proofV"))),
    h("button", { disabled: !online, onclick: async () => { try { await verifyChipOnChain(); render(); } catch (e) { alertBox(e); } } }, t("app.compare")));
}

// ------------------------------------------------------------------ scanner
let stopScan = null;

function scan(onText, title) {
  const video = h("video", { playsinline: "", muted: "" });
  const paste = h("textarea", { placeholder: t("app.paste") });
  const close = () => { stopScan?.(); modal.remove(); };
  const modal = h("div", { class: "modal" },
    h("div", { class: "sheet" }, h("h3", {}, title), video, paste,
      h("div", { class: "row2" },
        h("button", { onclick: () => { const t = paste.value.trim(); if (t) { close(); onText(t); } } }, t("app.usePaste")),
        h("button", { onclick: close }, t("app.cancel")))));
  document.body.append(modal);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" } }).then((stream) => {
    video.srcObject = stream;
    video.play();
    let alive = true;
    stopScan = () => { alive = false; stream.getTracks().forEach((t) => t.stop()); };
    const tick = () => {
      if (!alive) return;
      if (video.readyState >= 2) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0);
        const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (code?.data) { close(); onText(code.data); return; }
      }
      requestAnimationFrame(tick);
    };
    tick();
  }).catch(() => { video.replaceWith(h("p", { class: "small" }, t("app.noCam"))); });
}

function alertBox(e) {
  console.error(e);
  const m = (e?.shortMessage || e?.message || String(e)).slice(0, 300);
  const box = h("div", { class: "toast" }, m);
  document.body.append(box);
  setTimeout(() => box.remove(), 6000);
}

if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
render();
