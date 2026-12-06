// Judge mode: payer and courier side by side, fully offline between them.
// The chip and the signatures are real; "collect" replays SignalOut.settle's rules in the browser.
import QRCode from "qrcode";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { t, applyI18n, wireLangSwitch } from "./i18n.js";
import { load, runPolicy } from "./chip.js";
import { TIER } from "./config.js";
import { slipHash, signSlip, recoverSlip, encodeSlipQR, encodeRequestQR } from "./chain.js";
import CHIP from "../../circuit/build/signalout-demo.json";
import { askChain, chainReady } from "./onchain.js";

const $ = (s) => document.querySelector(s);
const chip = load(Uint8Array.from(CHIP.hex.slice(2).match(/../g).map((x) => parseInt(x, 16))), CHIP.nIn, CHIP.nOut);
const fmt = (c) => `$${(c / 100).toFixed(2)}`;
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const ZERO = "0x" + "00".repeat(32);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

let S;
function fresh() {
  const dev = privateKeyToAccount(generatePrivateKey());
  S = {
    dev,
    payer: { loaded: false, seq: 0, total: 0, prevHash: ZERO, rewound: false, out: null },
    couriers: {
      A: { acct: privateKeyToAccount(generatePrivateKey()), pending: [], done: [], out: null },
      B: { acct: privateKeyToAccount(generatePrivateKey()), pending: [], done: [], out: null },
    },
    active: "A",
    request: null, // { who, amount, qr }
    chain: { open: false, spendable: TIER.offlineCap, bond: TIER.offlineCap * 2, fraud: false, recs: {}, settled: new Set(), log: [] },
    order: [], // receipt order across couriers
    collected: false,
    busy: false,
  };
}

// ---------------------------------------------------------------- actions
function loadPayer() {
  S.payer.loaded = true;
  S.chain.open = true;
  S.chain.log.push({ k: "sim.c.open" });
  render();
}

async function request(amount) {
  const c = S.couriers[S.active];
  const text = encodeRequestQR(c.acct.address, amount);
  S.request = { who: S.active, amount, qr: await QRCode.toString(text, { type: "svg", margin: 0 }) };
  c.out = null;
  S.payer.out = null;
  render();
}

async function pay() {
  if (!S.request || S.busy) return;
  S.busy = true;
  const p = S.payer, req = S.request, c = S.couriers[req.who];
  const r = runPolicy(chip, p.total, p.seq, req.amount);
  liveCheck(p.total, p.seq, req.amount, r);
  if (!r.allow) {
    const why = r.overSingle ? t("chip.why.single") : r.overCount ? t("chip.why.count") : t("chip.why.total");
    p.out = { ok: false, title: t("sim.no"), sub: why, amount: req.amount };
    S.request = null;
    S.busy = false;
    return render();
  }
  const slip = { tabId: "1", seq: p.seq, prevTotal: p.total, amount: req.amount, prevHash: p.prevHash, payee: c.acct.address };
  const { hash, sig } = await signSlip(S.dev, slip);
  p.seq = r.newCount; p.total = r.newTotal; p.prevHash = hash;
  const qr = await QRCode.toString(encodeSlipQR(slip, sig), { type: "svg", margin: 0, errorCorrectionLevel: "L" });
  p.out = { ok: true, title: t("sim.yes"), sub: `${fmt(req.amount)} → ${req.who === "A" ? t("sim.cA") : t("sim.cB")}`, qr, amount: req.amount };
  S.request = null;
  render();
  await fly();
  await receive(req.who, slip, sig, req.amount);
  S.busy = false;
  render();
}

// Ask the real chip on X Layer the same question (free eth_call); never blocks the offline flow.
function liveCheck(total, count, amount, mine) {
  if (!chainReady) return;
  askChain(total, count, amount).then((c) => {
    const v = `${fmt(amount)} → ${t(c.allow ? "chip.allow" : "chip.deny")}`;
    const same = c.allow === mine.allow && (!c.allow || c.newTotal === mine.newTotal);
    S.chain.log.push(same ? { k: "sim.live", v: { v, ms: c.ms }, live: true } : { k: "sim.liveDiff", v: { v }, alarm: true });
    render();
  }).catch(() => {});
}

// The courier's offline checks, the same as the app's.
async function receive(who, slip, sig, asked) {
  const c = S.couriers[who];
  const no = (m) => { c.out = { ok: false, title: t("sim.rejected"), sub: t(m) }; };
  if ((await recoverSlip(slip, sig)) !== S.dev.address) return no("sim.r.sig");
  if (slip.payee !== c.acct.address) return no("sim.r.payee");
  if (slip.amount !== asked) return no("sim.r.amt");
  if (!runPolicy(chip, slip.prevTotal, slip.seq, slip.amount).allow) return no("sim.r.chip");
  if (c.pending.some((x) => x.slip.seq === slip.seq)) return no("sim.r.dup");
  const item = { who, slip, sig, hash: slipHash(slip) };
  c.pending.push(item);
  S.order.push(item);
  c.out = { ok: true, title: t("sim.accepted"), sub: `${fmt(slip.amount)} · ${t("sim.decided")}` };
}

function rewind() {
  Object.assign(S.payer, { seq: 0, total: 0, prevHash: ZERO, rewound: true, out: { ok: null, title: t("sim.rewind"), sub: t("sim.rewound") } });
  S.active = "B";
  render();
}

// SignalOut.settle, rule for rule (contracts/src/SignalOut.sol).
function settle(item) {
  const ch = S.chain, s = item.slip, h = item.hash;
  if (ch.settled.has(h)) return;
  const r = runPolicy(chip, s.prevTotal, s.seq, s.amount);
  if (!r.allow) return;
  let fraud = contradicts(s, h, r.newTotal);
  ch.settled.add(h);
  if (!ch.recs[s.seq]) ch.recs[s.seq] = { hash: h, prevHash: s.prevHash, prevTotal: s.prevTotal, newTotal: r.newTotal };
  else fraud = true;
  if (fraud && !ch.fraud) { ch.fraud = true; ch.log.push({ k: "sim.c.fraud", v: { seq: s.seq }, alarm: true }); }
  const fromSp = Math.min(s.amount, ch.spendable);
  ch.spendable -= fromSp;
  let fromBond = 0;
  if (s.amount > fromSp) { fromBond = Math.min(s.amount - fromSp, ch.bond); ch.bond -= fromBond; }
  const who = item.who === "A" ? t("sim.cA") : t("sim.cB");
  ch.log.push(fromBond ? { k: "sim.c.bond", v: { who, amt: fmt(fromSp + fromBond), bond: fmt(fromBond) }, alarm: true } : { k: "sim.c.settle", v: { who, amt: fmt(fromSp) } });
  const c = S.couriers[item.who];
  c.pending = c.pending.filter((x) => x !== item);
  c.done.push({ ...item, fromBond });
}

function contradicts(s, h, newTotal) {
  if (s.seq === 0 && (s.prevTotal !== 0 || s.prevHash !== ZERO)) return true;
  for (const [js, o] of Object.entries(S.chain.recs)) {
    const j = +js;
    if (j === s.seq) continue;
    if (j < s.seq) {
      if (o.newTotal > s.prevTotal) return true;
      if (j + 1 === s.seq && (o.hash !== s.prevHash || o.newTotal !== s.prevTotal)) return true;
    } else {
      if (newTotal > o.prevTotal) return true;
      if (j === s.seq + 1 && (o.prevHash !== h || o.prevTotal !== newTotal)) return true;
    }
  }
  return false;
}

async function collectAll() {
  S.collected = true;
  for (const item of [...S.order]) {
    settle(item);
    render();
    await new Promise((r) => setTimeout(r, 650));
  }
  S.order = [];
  const owed = [...S.couriers.A.done, ...S.couriers.B.done];
  if (owed.length) S.chain.log.push({ k: "sim.c.done", good: true });
  render();
}

function fly() {
  const tok = $("#token");
  tok.style.setProperty("--gw", tok.parentElement.clientWidth + "px");
  tok.classList.remove("fly");
  void tok.offsetWidth;
  tok.classList.add("fly");
  return new Promise((r) => setTimeout(r, 900));
}

// ---------------------------------------------------------------- render
function step() {
  const p = S.payer;
  if (!p.loaded) return 1;
  if (S.collected) return 5;
  if (p.rewound) return S.couriers.B.pending.length ? 5 : 4;
  if (p.total >= 70 || S.couriers.A.pending.length >= 2) return 4;
  return S.request ? 3 : (S.couriers.A.pending.length ? 3 : 2);
}

function verdict(o) {
  if (!o) return "";
  const cls = o.ok === true ? "yes" : o.ok === false ? "no" : "warn";
  const mark = o.ok === true ? "✓" : o.ok === false ? "✕" : "!";
  return `<div class="sv ${cls}"><span class="mk">${mark}</span><div><b>${esc(o.title)}</b><small>${esc(o.sub)}</small></div></div>`;
}

function payerScreen() {
  const p = S.payer;
  if (!p.loaded) {
    return `<div class="sbar"><span>09:41</span><span class="pill-on"><i></i>${t("app.online").toUpperCase()}</span></div>
      <div class="ph-role">${t("sim.payer")}</div>
      <div class="ph-big">${fmt(0)}</div><div class="ph-sub">${t("sim.balance")}</div>
      <button class="btn btn-sig ph-btn" data-act="load">${t("sim.load")}</button>
      <p class="ph-note">${t("sim.loadNote")}</p>`;
  }
  const left = TIER.offlineCap - p.total;
  const req = S.request;
  return `<div class="sbar"><span>09:41</span><span class="pill-off"><i></i>${t("phone.nosignal")}</span></div>
    <div class="ph-role">${t("sim.payer")}</div>
    <div class="ph-big">${fmt(left)}</div><div class="ph-sub">${t("sim.balance")} · ${t("sim.payments", { n: p.seq })}</div>
    <div class="meter"><i style="width:${(p.total / TIER.offlineCap) * 100}%"></i></div>
    ${req ? `<div class="ph-req"><span>${req.who === "A" ? t("sim.cA") : t("sim.cB")}</span><b>${fmt(req.amount)}</b></div>
      <button class="btn btn-sig ph-btn" data-act="pay" ${S.busy ? "disabled" : ""}>${t("sim.payBtn", { amt: fmt(req.amount) })}</button>`
      : `<p class="ph-wait">${t("sim.waiting")}</p>`}
    ${verdict(p.out)}
    ${p.out?.qr ? `<div class="ph-qr">${p.out.qr}</div>` : ""}
    <div class="ph-foot">${p.seq > 0 && !p.rewound ? `<button class="hack" data-act="rewind">${t("sim.rewind")}</button>` : ""}</div>`;
}

function courierScreen() {
  const c = S.couriers[S.active];
  const online = S.collected;
  const chips = [10, 30, 40, 45].map((a) => `<button class="chipbtn" data-act="req" data-amt="${a}" ${!S.payer.loaded || S.busy || online ? "disabled" : ""}>${fmt(a)}</button>`).join("");
  const reqMine = S.request && S.request.who === S.active;
  const pend = c.pending.reduce((a, x) => a + x.slip.amount, 0);
  const rows = [...c.pending.map((x) => ({ x, st: "p" })), ...c.done.map((x) => ({ x, st: "d" }))]
    .map(({ x, st }) => `<div class="li${x.fromBond ? " bond" : ""}"><span>#${x.slip.seq}${S.payer.rewound && S.active === "B" ? "′" : ""}</span><span>${st === "p" ? t("sim.toCollect") : t("sim.collected")}</span><b>${fmt(x.slip.amount)}${x.fromBond ? ` · ${t("app.bond")}` : ""}</b></div>`).join("");
  return `<div class="sbar"><span>09:41</span>${online ? `<span class="pill-on"><i></i>${t("app.online").toUpperCase()}</span>` : `<span class="pill-off"><i></i>${t("phone.nosignal")}</span>`}</div>
    <div class="seg">${["A", "B"].map((k) => `<button data-act="who" data-who="${k}" class="${S.active === k ? "on" : ""}">${t(k === "A" ? "sim.cA" : "sim.cB")}</button>`).join("")}</div>
    <div class="ph-big">${fmt(pend + c.done.reduce((a, x) => a + x.slip.amount, 0))}</div><div class="ph-sub">${short(c.acct.address)}</div>
    <div class="ph-label">${t("sim.request")}</div>
    <div class="chips">${chips}</div>
    ${reqMine ? `<div class="ph-qr small">${S.request.qr}</div><p class="ph-note">${t("sim.requesting", { amt: fmt(S.request.amount) })}</p>` : ""}
    ${verdict(c.out)}
    <div class="list">${rows}</div>`;
}

function chainPanel() {
  const ch = S.chain;
  const log = ch.log.length ? ch.log.map((e) => `<div class="cl${e.alarm ? " alarm" : ""}${e.good ? " good" : ""}${e.live ? " live" : ""}">${esc(t(e.k, e.v || {}))}</div>`).join("") : `<div class="cl muted">${t("sim.chainEmpty")}</div>`;
  return `<div class="cp-head"><span>${t("sim.chain")}</span><span class="mono">${ch.open ? `spendable ${fmt(ch.spendable)} · bond ${fmt(ch.bond)}${ch.fraud ? " · FRAUD" : ""}` : "—"}</span></div>${log}`;
}

function render() {
  const n = step();
  document.querySelectorAll(".guide li").forEach((li, i) => { li.classList.toggle("on", i + 1 === n); li.classList.toggle("done", i + 1 < n); });
  $("#payer").innerHTML = payerScreen();
  $("#courier").innerHTML = courierScreen();
  $("#chainPanel").innerHTML = chainPanel();
  const anyPending = S.couriers.A.pending.length + S.couriers.B.pending.length > 0;
  $("#collect").disabled = !anyPending || S.collected;
  $("#collect").classList.toggle("pulse", n === 5 && anyPending && !S.collected);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const a = b.dataset.act;
  if (a === "load") loadPayer();
  else if (a === "pay") pay();
  else if (a === "req") request(+b.dataset.amt);
  else if (a === "who") { S.active = b.dataset.who; render(); }
  else if (a === "rewind") rewind();
});
$("#collect").onclick = collectAll;
$("#reset").onclick = () => { stopAuto(); fresh(); render(); };

// ------------------------------------------------------------- auto-play
let autoRun = 0;
function stopAuto() {
  autoRun++;
  $("#caption").classList.remove("on");
  $("#autoLabel").textContent = t("sim.auto");
}
async function autoPlay() {
  if ($("#autoBtn").dataset.running === "1") { $("#autoBtn").dataset.running = "0"; return stopAuto(); }
  const run = ++autoRun;
  $("#autoBtn").dataset.running = "1";
  $("#autoLabel").textContent = t("sim.autoStop");
  const W = (ms) => new Promise((r) => setTimeout(r, ms));
  const ok = () => run === autoRun;
  const cap = (n) => { const e = $("#caption"); e.innerHTML = `<b>${n}/8</b>${esc(t("cap." + n))}`; e.classList.add("on"); };
  const steps = [
    async () => { fresh(); render(); cap(1); await W(1200); loadPayer(); await W(2200); },
    async () => { cap(2); S.active = "A"; await request(30); await W(2200); },
    async () => { cap(3); await pay(); await W(2600); },
    async () => { cap(4); await request(45); await W(1200); await pay(); await W(2600); },
    async () => { cap(5); await request(40); await W(700); await pay(); await W(900); await request(30); await W(700); await pay(); await W(1600); },
    async () => { cap(6); await W(900); rewind(); await W(1400); await request(40); await W(900); await pay(); await W(2400); },
    async () => { cap(7); $(".sim-bottom").scrollIntoView({ behavior: "smooth", block: "center" }); await W(900); await collectAll(); await W(2600); },
    async () => { cap(8); },
  ];
  $(".stage").scrollIntoView({ behavior: "smooth", block: "center" });
  for (const s of steps) { if (!ok()) return; await s(); }
  $("#autoBtn").dataset.running = "0";
  $("#autoLabel").textContent = t("sim.auto");
}
$("#autoBtn").onclick = autoPlay;

fresh();
wireLangSwitch(render);
applyI18n();
render();
