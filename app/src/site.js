// Landing page: language, proof table, live chip lab, reveal on scroll.
import { keccak256 } from "viem";
import QRCode from "qrcode";
import { t, applyI18n, wireLangSwitch } from "./i18n.js";
import { load, runPolicy } from "./chip.js";
import { CFG, PROOF, LINKS } from "./config.js";
import { askChain, chainReady, chainNetlistHash } from "./onchain.js";
import CHIP from "../../circuit/build/signalout-demo.json";

const $ = (s) => document.querySelector(s);
const bytes = Uint8Array.from(CHIP.hex.slice(2).match(/../g).map((x) => parseInt(x, 16)));
const chip = load(bytes, CHIP.nIn, CHIP.nOut);
const ZERO = /^0x0{40}$/;
const short = (h) => h.slice(0, 6) + "…" + h.slice(-4);
const live = !ZERO.test(CFG.processor);

// ------------------------------------------------------------ proof table
function renderProof() {
  $("#proofRows").innerHTML = PROOF.map((p) => {
    const tag = p.tx ? "a" : "div";
    const href = p.tx ? ` href="${CFG.explorer}/tx/${p.tx}" target="_blank" rel="noopener"` : "";
    return `<${tag} class="prow${p.alarm ? " alarm" : ""}"${href}>
      <span class="ic">${p.alarm ? "✕" : "✓"}</span>
      <div><b>${t("proof." + p.key)}</b>${p.alarm ? `<br><span class="badge">${t("proof.fraud.badge")}</span>` : ""}</div>
      <p>${t("proof." + p.key + ".d")}</p>
      <span class="tx${p.tx ? "" : " pending"}">${p.tx ? short(p.tx) + " ↗" : t("proof.pending")}</span>
    </${tag}>`;
  }).join("");
}

// ------------------------------------------------------------- chip lab
const gates = $("#gates");
const base = 2 + chip.nIn;
const cells = chip.els.map((e, i) => {
  const c = document.createElement("i");
  if (e.op === 1) c.className = "latch";
  c.title = `${e.op ? "LATCH" : "NAND"} #${base + i}`;
  gates.append(c);
  return c;
});
const fmt = (c) => `$${(c / 100).toFixed(2)}`;

function decide() {
  const amount = +$("#inAmt").value, total = +$("#inTot").value, count = +$("#inCnt").value;
  $("#oAmt").textContent = fmt(amount);
  $("#oTot").textContent = fmt(total);
  $("#oCnt").textContent = String(count);
  const r = runPolicy(chip, total, count, amount);
  cells.forEach((c, i) => c.classList.toggle("hi", !!r.signals[base + i]));
  const v = $("#verdict");
  v.className = "verdict-big " + (r.allow ? "yes" : "no");
  $("#vWord").textContent = t(r.allow ? "chip.allow" : "chip.deny");
  const why = r.allow ? t("chip.ok")
    : [r.overSingle && t("chip.why.single"), r.overCount && t("chip.why.count"), r.overTotal && t("chip.why.total")].filter(Boolean).join(" · ") || t("chip.why.zero");
  $("#vWhy").textContent = why;
}
let askTimer, askSeq = 0;
["#inAmt", "#inTot", "#inCnt"].forEach((s) => $(s).addEventListener("input", () => {
  decide();
  if (chainReady) { clearTimeout(askTimer); askTimer = setTimeout(ask, 700); }
}));

// The same question, answered by the TapeOut processor on X Layer (free eth_call).
async function ask() {
  const out = $("#askOut");
  if (!chainReady) { out.className = "ask-out"; out.textContent = t("chain.notyet"); return; }
  const amount = +$("#inAmt").value, total = +$("#inTot").value, count = +$("#inCnt").value;
  const mine = runPolicy(chip, total, count, amount);
  const id = ++askSeq;
  out.className = "ask-out";
  out.textContent = t("chain.asking");
  try {
    const r = await askChain(total, count, amount);
    if (id !== askSeq) return;
    const same = r.allow === mine.allow && r.overSingle === mine.overSingle && r.overCount === mine.overCount && r.overTotal === mine.overTotal
      && (!r.allow || (r.newTotal === mine.newTotal && r.newCount === mine.newCount));
    const v = t(r.allow ? "chip.allow" : "chip.deny");
    out.className = "ask-out " + (same ? "ok" : "bad");
    out.textContent = same ? "✓ " + t("chain.same", { v, ms: r.ms }) : t("chain.diff", { v });
  } catch {
    if (id === askSeq) { out.className = "ask-out bad"; out.textContent = t("chain.err"); }
  }
}
$("#askBtn").addEventListener("click", ask);

function facts() {
  $("#fHash").textContent = keccak256(bytes);
  if (live) {
    $("#fProc").innerHTML = `<a href="${CFG.explorer}/address/${CFG.processor}" target="_blank" rel="noopener">${short(CFG.processor)} ↗</a>`;
    $("#fId").textContent = "#" + CFG.chipId;
    const mine = keccak256(bytes);
    chainNetlistHash().then((h) => { if (h === mine) $("#fHash").textContent = `${mine} · ${t("chain.bytes")}`; }).catch(() => {});
  } else {
    $("#fProc").textContent = t("proof.pending");
    $("#fId").textContent = t("proof.pending");
  }
}

// ------------------------------------------------------ hero phone loop
// request → chip runs (the real chip, 150 sampled gates) → yes + QR → courier accepted
(function heroLoop() {
  const panes = [...document.querySelectorAll("#hstage .hs")];
  const dots = [...document.querySelectorAll(".hdots i")];
  const mini = $("#miniGates");
  const pick = Array.from({ length: 150 }, (_, i) => Math.floor((i * chip.els.length) / 150));
  const minis = pick.map((g) => { const e = document.createElement("i"); if (chip.els[g].op === 1) e.className = "l"; mini.append(e); return e; });
  const show = (k) => { panes.forEach((p, i) => p.classList.toggle("on", i === k)); dots.forEach((d, i) => d.classList.toggle("on", i === k)); };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return show(2);
  const steps = [[0, 2400], [1, 1800], [2, 3800], [3, 2200]];
  let k = 0, timer;
  const run = () => {
    const [pane, ms] = steps[k];
    show(pane);
    if (pane === 1) {
      // replay the decision with growing amounts so the gates visibly settle
      let f = 0;
      const tick = setInterval(() => {
        const r = runPolicy(chip, 40, 1, Math.min(30, 2 + f * 4));
        minis.forEach((e, i) => e.classList.toggle("hi", !!r.signals[base + pick[i]]));
        if (++f > 8) clearInterval(tick);
      }, 170);
    }
    k = (k + 1) % steps.length;
    timer = setTimeout(run, ms);
  };
  // only animate while the hero is on screen
  new IntersectionObserver(([e]) => { clearTimeout(timer); if (e.isIntersecting) run(); }).observe($("#hstage"));
})();

// -------------------------------------------------------- verify yourself
function commands() {
  const proc = live ? CFG.processor : "<PROCESSOR>";
  const id = live ? CFG.chipId : "<CIRCUIT_ID>";
  const rpc = "https://rpc.xlayer.tech";
  $("#cmd1").textContent = `cast call ${proc} "step(uint256,bytes,bytes)(bytes,bytes)" ${id} 0x280001 0x1e00 --rpc-url ${rpc}`;
  $("#cmd2").textContent = `cast keccak $(cast call ${proc} "netlist(uint256)(bytes)" ${id} --rpc-url ${rpc})`;
}
document.querySelectorAll(".copy").forEach((b) => b.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("#" + b.dataset.copy).textContent); } catch {}
  b.textContent = t("v.copied");
  setTimeout(() => { b.textContent = t("v.copy"); }, 1600);
}));

// --------------------------------------------------------- open on phone
QRCode.toString(new URL("app.html", location.href).href.split("?")[0], { type: "svg", margin: 0 })
  .then((svg) => { $("#phoneQR").innerHTML = svg; }).catch(() => {});

// ---------------------------------------------------------------- links
if (LINKS.video) { $("#videoLink").href = LINKS.video; $("#jVideo").href = LINKS.video; } else $("#videoLink").href = "try.html";
if (LINKS.github) $("#ghLink").href = LINKS.github; else $("#ghLink").remove();

// --------------------------------------------------------------- reveal
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
document.querySelectorAll(".rv").forEach((e, i) => { e.style.transitionDelay = `${(i % 4) * 70}ms`; io.observe(e); });

function all() { applyI18n(); renderProof(); decide(); facts(); commands(); if (!chainReady) { $("#askBtn").disabled = true; $("#askOut").textContent = t("chain.notyet"); } }
wireLangSwitch(all);
all();
