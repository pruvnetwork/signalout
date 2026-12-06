// After the mainnet run: checks the addresses on X Layer, then writes them into
// src/config.js (site + app) and README.md. Usage:
//   node fill-mainnet.mjs mainnet.json
// mainnet.json = setup.html's output, plus optional tx hashes:
//   { "processor", "transistors", "chipId", "signalOut", "tapeoutTx", "deployTx",
//     "openTx", "settleTx", "fraudTx", "video", "github", "site" }
import fs from "fs";
import { keccak256 } from "viem";

const ROOT = new URL("..", import.meta.url).pathname;
const M = JSON.parse(fs.readFileSync(process.argv[2] || "mainnet.json", "utf8"));
const RPC = process.env.RPC || "https://rpc.xlayer.tech";
const EXP = "https://www.oklink.com/xlayer";
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(a || "");
const isTx = (h) => /^0x[0-9a-fA-F]{64}$/.test(h || "");

async function call(to, data) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
const u256 = (n) => BigInt(n).toString(16).padStart(64, "0");

// ---- checks on mainnet
if (!isAddr(M.processor) || !isAddr(M.signalOut) || !(Number(M.chipId) > 0)) throw new Error("processor, signalOut and chipId are required");
const CHIP = JSON.parse(fs.readFileSync(ROOT + "circuit/build/signalout-demo.json", "utf8"));
const want = keccak256(CHIP.hex);

const sel = (sig) => keccak256(new TextEncoder().encode(sig)).slice(0, 10);
const raw = await call(M.processor, sel("netlist(uint256)") + u256(M.chipId));
const len = parseInt(raw.slice(66, 130), 16);
const nl = "0x" + raw.slice(130, 130 + len * 2);
if (keccak256(nl) !== want) throw new Error("netlist on chain does not match circuit/build/signalout-demo.json");
const pinned = await call(M.signalOut, sel("chipHash()"));
if (pinned !== want) throw new Error("SignalOut.chipHash does not match the chip");
const proc = "0x" + (await call(M.signalOut, sel("processor()"))).slice(26);
if (proc.toLowerCase() !== M.processor.toLowerCase()) throw new Error("SignalOut.processor differs");
console.log("✓ on-chain checks passed: chip bytes, pinned hash, processor");

// ---- src/config.js
const cfgPath = ROOT + "app/src/config.js";
let cfg = fs.readFileSync(cfgPath, "utf8");
const MAINNET_BLOCK = /const MAINNET = \{[\s\S]*?\n\};/;
let block = cfg.match(MAINNET_BLOCK)[0];
block = block.replace(/signalOut: "0x[0-9a-fA-F]*"/, `signalOut: "${M.signalOut}"`)
  .replace(/processor: "0x[0-9a-fA-F]*"/, `processor: "${M.processor}"`)
  .replace(/chipId: \d+/, `chipId: ${Number(M.chipId)}`);
cfg = cfg.replace(MAINNET_BLOCK, block);
const tx = { tapeout: M.tapeoutTx, deploy: M.deployTx, open: M.openTx, settle: M.settleTx, fraud: M.fraudTx };
for (const [k, h] of Object.entries(tx)) {
  if (!h) continue;
  if (!isTx(h)) throw new Error(`bad tx hash for ${k}`);
  cfg = cfg.replace(new RegExp(`\\{ key: "${k}", tx: [^,}]+`), `{ key: "${k}", tx: "${h}" `);
}
if (M.video || M.github) {
  cfg = cfg.replace(/export const LINKS = \{[^}]*\};/, `export const LINKS = { video: ${JSON.stringify(M.video || "")}, github: ${JSON.stringify(M.github || "")} };`);
}
fs.writeFileSync(cfgPath, cfg);
console.log("✓ app/src/config.js");

// ---- README.md
const rdPath = ROOT + "README.md";
let rd = fs.readFileSync(rdPath, "utf8");
const a = (x) => `[\`${x}\`](${EXP}/address/${x})`;
const t = (h) => (h ? `[\`${h.slice(0, 10)}…\`](${EXP}/tx/${h})` : "`TBD`");
const rows = {
  "SignalOut processor (TapeOut)": a(M.processor),
  "Rule chip (circuit ID)": `\`#${M.chipId}\``,
  "Tape-out transaction": t(M.tapeoutTx),
  "SignalOut contract": a(M.signalOut),
  "Load an offline balance": t(M.openTx),
  "Collect an offline payment": t(M.settleTx),
  "Double spend caught, paid from bond": t(M.fraudTx),
};
for (const [k, v] of Object.entries(rows)) rd = rd.replace(new RegExp(`\\| ${k.replace(/[()]/g, "\\$&")} \\| [^\\n]*`), `| ${k} | ${v} |`);
rd = rd.replace("Processor `TBD`, circuit `#TBD`.", `Processor ${a(M.processor)}, circuit \`#${M.chipId}\`.`);
if (M.site) rd = rd.replace("Live site: `TBD` · Simulator: `TBD/try.html`", `Live site: ${M.site} · Simulator: ${M.site.replace(/\/$/, "")}/try.html`);
if (M.video) rd = rd.replace("Video (≤ 3 min): `TBD`", `Video (≤ 3 min): ${M.video}`);
fs.writeFileSync(rdPath, rd);
console.log("✓ README.md");
console.log("Next: node build.mjs");
