// Free, read-only questions to X Layer: no wallet, no gas, no heavy client.
// askChain() runs the decision on the real TapeOut processor (processor.step via eth_call).
import { keccak256, toHex, toBytes } from "viem";
import { CFG } from "./config.js";

export const chainReady = !/^0x0{40}$/.test(CFG.processor);

const sel = (sig) => keccak256(toBytes(sig)).slice(2, 10);
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const padBytes = (hex) => { const h = hex.slice(2); return h + "0".repeat((64 - (h.length % 64)) % 64); };

async function call(data) {
  const res = await fetch(CFG.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: CFG.processor, data }, "latest"] }),
    signal: AbortSignal.timeout?.(15_000),
  });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message);
  return j.result.slice(2);
}

/** Read the dynamic `bytes` value whose offset sits in head word i of an ABI result. */
function bytesAt(r, i) {
  const off = parseInt(r.slice(i * 64, i * 64 + 64), 16) * 2;
  const len = parseInt(r.slice(off, off + 64), 16) * 2;
  return r.slice(off + 64, off + 64 + len);
}

/** The TapeOut processor's own answer for (total, count, amount). */
export async function askChain(total, count, amount) {
  const state = toHex(new Uint8Array([total & 0xff, total >> 8, count]));
  const inputs = toHex(new Uint8Array([amount & 0xff, amount >> 8]));
  const data = "0x" + sel("step(uint256,bytes,bytes)") + word(CFG.chipId) + word(0x60) + word(0xa0)
    + word(3) + padBytes(state) + word(2) + padBytes(inputs);
  const t0 = performance.now();
  const r = await call(data);
  const ns = bytesAt(r, 0), out = bytesAt(r, 1);
  const o = parseInt(out.slice(0, 2) || "0", 16);
  const b = (k) => parseInt(ns.slice(k * 2, k * 2 + 2) || "0", 16);
  return {
    allow: !!(o & 1), overSingle: !!(o & 2), overCount: !!(o & 4), overTotal: !!(o & 8),
    newTotal: b(0) | (b(1) << 8), newCount: b(2) & 0x0f, ms: Math.round(performance.now() - t0),
  };
}

/** keccak256 of the netlist bytes stored on chain. */
export async function chainNetlistHash() {
  const r = await call("0x" + sel("netlist(uint256)") + word(CFG.chipId));
  return keccak256("0x" + bytesAt(r, 0));
}
