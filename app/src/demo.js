// Mainnet demo run, in the entrant's own wallet: load a tab, collect three honest
// offline slips, then a double-spent slip that the chain catches and pays from the bond.
// The phone's device key and the slips are made here; the wallet only signs 6 transactions.
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { CFG, IS_DEV } from "./config.js";
import * as C from "./chain.js";

const KEY = IS_DEV ? "so.demo.dev" : "so.demo.mainnet";
const S = JSON.parse(localStorage.getItem(KEY) || "{}");
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const log = (m, cls = "") => { const d = document.createElement("div"); d.className = cls; d.innerHTML = m; document.getElementById("log").append(d); return d; };
const link = (h) => `<a target="_blank" href="${C.txUrl(h)}">${h.slice(0, 10)}…</a>`;
const ZERO = "0x" + "00".repeat(32);
const NEED = 3_000_000n; // $1 spendable + $2 bond, USD₮0 (6 decimals)

let wallet;
async function send(label, req) {
  const line = log(`${label}: checking…`);
  const { request, result } = await C.pub.simulateContract({ account: wallet.account, ...req });
  line.textContent = `${label}: confirm in wallet…`;
  const hash = await wallet.writeContract(request);
  line.innerHTML = `${label}: waiting ${link(hash)}`;
  const rc = await C.pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`${label} failed`);
  line.innerHTML = `✅ ${label} ${link(hash)}`;
  return { result, hash, rc };
}

async function run() {
  const btn = document.getElementById("go");
  btn.disabled = true;
  try {
    const c = await C.connect();
    wallet = c.wallet;
    const me = c.address;
    if (S.owner && S.owner !== me) throw new Error(`This run was started with ${S.owner}. Switch back to that account.`);
    S.owner = me;
    if (!S.devicePk) S.devicePk = generatePrivateKey();
    save();
    const dev = privateKeyToAccount(S.devicePk);
    log(`Wallet ${me} · phone key ${dev.address.slice(0, 10)}…`);

    // 1-2. load the tab
    if (!S.tabId) {
      const bal = await C.pub.readContract({ address: CFG.usdt0, abi: C.ERC20, functionName: "balanceOf", args: [me] });
      if (bal < NEED) throw new Error(`Needs 3.00 USD₮0, wallet has ${(Number(bal) / 1e6).toFixed(4)}`);
      const allowance = await C.pub.readContract({ address: CFG.usdt0, abi: C.ERC20, functionName: "allowance", args: [me, CFG.signalOut] });
      if (allowance < NEED) await send("1/6 Allow SignalOut to take 3.00 USD₮0", { address: CFG.usdt0, abi: C.ERC20, functionName: "approve", args: [CFG.signalOut, NEED] });
      const expiry = BigInt(Math.floor(Date.now() / 1000) + 14 * 24 * 3600);
      const r = await send("2/6 Load the offline balance ($1.00 + $2.00 bond)", { address: CFG.signalOut, abi: C.ABI, functionName: "open", args: [dev.address, expiry] });
      S.tabId = String(r.result);
      S.openTx = r.hash;
      save();
    } else log(`Tab #${S.tabId} already loaded`);

    // offline: the phone signs three honest slips, then a rewound one (same counter, same money again)
    const slips = [];
    let prevHash = ZERO, prevTotal = 0;
    for (const [seq, amount] of [[0, 30], [1, 40], [2, 30]]) {
      const s = { tabId: S.tabId, seq, prevTotal, amount, prevHash, payee: me };
      const { hash, sig } = await C.signSlip(dev, s);
      slips.push({ s, sig, label: `${seq + 3}/6 Collect offline payment #${seq + 1} ($${(amount / 100).toFixed(2)})` });
      prevHash = hash; prevTotal += amount;
    }
    const f = { tabId: S.tabId, seq: 0, prevTotal: 0, amount: 40, prevHash: ZERO, payee: me };
    const fs = await C.signSlip(dev, f);
    slips.push({ s: f, sig: fs.sig, label: "6/6 Collect the double-spent payment ($0.40): chain catches it", fraud: true });

    S.settled = S.settled || [];
    for (let i = 0; i < slips.length; i++) {
      if (S.settled[i]) { log(`✅ ${slips[i].label} ${link(S.settled[i])}`); continue; }
      const { s, sig } = slips[i];
      const r = await send(slips[i].label, { address: CFG.signalOut, abi: C.ABI, functionName: "settle", args: [{ ...s, tabId: BigInt(s.tabId) }, sig] });
      S.settled[i] = r.hash;
      save();
      if (slips[i].fraud) {
        const ev = r.rc.logs.map((l) => C.decode(l, true)).filter(Boolean).map((e) => e.eventName);
        log(ev.includes("FraudProven") ? "🚨 FraudProven: double spend caught on X Layer, paid from the bond" : "⚠️ no FraudProven event", "done");
      }
    }
    const out = { openTx: S.openTx, settleTx: S.settled[0], fraudTx: S.settled[3], tabId: S.tabId };
    log(`<b>Done.</b> Send this to Claude:<textarea readonly>${JSON.stringify(out, null, 1)}</textarea>`, "done");
  } catch (e) {
    log(`⛔ ${e.shortMessage || e.message}`, "err");
    btn.disabled = false;
  }
}
document.getElementById("net").textContent = CFG.name;
document.getElementById("go").onclick = run;
