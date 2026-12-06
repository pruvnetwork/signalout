import {
  createPublicClient, createWalletClient, custom, http, encodeAbiParameters, keccak256, toHex, parseAbi,
  recoverMessageAddress, getAddress, defineChain, decodeEventLog,
} from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { CFG, UNIT } from "./config.js";

export const chain = defineChain({
  id: CFG.chainId,
  name: CFG.name,
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [CFG.rpc] } },
  blockExplorers: { default: { name: "OKLink", url: CFG.explorer } },
});

export const ABI = parseAbi([
  "function open(address deviceKey, uint64 expiry) returns (uint256)",
  "function settle((uint256 tabId,uint8 seq,uint16 prevTotal,uint16 amount,bytes32 prevHash,address payee) s, bytes sig)",
  "function close(uint256 tabId)",
  "function tabCount() view returns (uint256)",
  "function tabs(uint256) view returns (address owner,address deviceKey,uint64 expiry,bool fraud,address reporter,uint256 spendableLeft,uint256 bondLeft,bool closed)",
  "function cheater(address) view returns (bool)",
  "function settled(bytes32) view returns (bool)",
  "function chipHash() view returns (bytes32)",
  "function chipId() view returns (uint256)",
  "function processor() view returns (address)",
  "function offlineCapCents() view returns (uint16)",
  "event Opened(uint256 indexed tabId, address indexed owner, address deviceKey, uint256 spendable, uint256 bond, uint64 expiry)",
  "event Settled(uint256 indexed tabId, uint8 seq, address indexed payee, uint256 amount, uint256 fromBond, bytes32 slipHash)",
  "event FraudProven(uint256 indexed tabId, uint8 seq, address indexed reporter, bytes32 slipHash)",
]);
export const PROC_ABI = parseAbi(["function netlist(uint256) view returns (bytes)"]);
export const ERC20 = parseAbi([
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

export const pub = createPublicClient({ chain, transport: http(CFG.rpc, { timeout: 60_000, retryCount: 2 }) });

// ---------------------------------------------------------------- wallets
export function injected() {
  return globalThis.okxwallet || globalThis.ethereum || null;
}

// Local-fork testing only (?dev&w=N): anvil's well-known test keys, never used on mainnet.
const ANVIL_KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcaf784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
];

export async function connect() {
  // Local fork: always the test keys, never an injected (real) wallet.
  if (CFG.rpc.startsWith("http://127.0.0.1")) {
    const w = new URLSearchParams(location.search).get("w") || "0";
    const account = privateKeyToAccount(ANVIL_KEYS[Number(w)]);
    return { address: account.address, wallet: createWalletClient({ chain, transport: http(CFG.rpc, { timeout: 60_000, retryCount: 2 }), account }) };
  }
  const p = injected();
  if (!p) throw new Error("No wallet found. Open this page in OKX Wallet → Discover.");
  const [addr] = await p.request({ method: "eth_requestAccounts" });
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(CFG.chainId) }] });
  } catch (e) {
    if (e.code === 4902) {
      await p.request({ method: "wallet_addEthereumChain", params: [{
        chainId: toHex(CFG.chainId), chainName: CFG.name, rpcUrls: [CFG.rpc],
        nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, blockExplorerUrls: [CFG.explorer],
      }] });
    } else throw e;
  }
  return { address: getAddress(addr), wallet: createWalletClient({ chain, transport: custom(p), account: getAddress(addr) }) };
}

/** The phone's own signing key for offline slips. Never leaves the device. */
export function deviceAccount() {
  let pk = localStorage.getItem("so.deviceKey");
  if (!pk) {
    pk = generatePrivateKey();
    localStorage.setItem("so.deviceKey", pk);
  }
  return privateKeyToAccount(pk);
}

export function resetDeviceKey() {
  localStorage.removeItem("so.deviceKey");
}

// ------------------------------------------------------------------ slips
const TYPE = keccak256(new TextEncoder().encode("SignalOut.Slip.v1"));

export function slipHash(s) {
  return keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint8" },
      { type: "uint16" }, { type: "uint16" }, { type: "bytes32" }, { type: "address" }],
    [TYPE, BigInt(CFG.chainId), CFG.signalOut, BigInt(s.tabId), s.seq, s.prevTotal, s.amount, s.prevHash, s.payee],
  ));
}

export async function signSlip(account, s) {
  const h = slipHash(s);
  return { hash: h, sig: await account.signMessage({ message: { raw: h } }) };
}

export async function recoverSlip(s, sig) {
  return recoverMessageAddress({ message: { raw: slipHash(s) }, signature: sig });
}

// Compact QR text: "SO1." + base64url(JSON)
export function encodeSlipQR(s, sig) {
  const j = [String(s.tabId), s.seq, s.prevTotal, s.amount, s.prevHash, s.payee, sig];
  return "SO1." + btoa(JSON.stringify(j)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeSlipQR(text) {
  if (!text.startsWith("SO1.")) throw new Error("Not a SignalOut slip");
  const j = JSON.parse(atob(text.slice(4).replace(/-/g, "+").replace(/_/g, "/")));
  return { slip: { tabId: j[0], seq: j[1], prevTotal: j[2], amount: j[3], prevHash: j[4], payee: getAddress(j[5]) }, sig: j[6] };
}

export function encodeRequestQR(payee, amount) {
  return `SOREQ.${payee}.${amount}`;
}

export function decodeRequestQR(text) {
  const m = /^SOREQ\.(0x[0-9a-fA-F]{40})\.(\d+)$/.exec(text.trim());
  if (!m) throw new Error("Not a SignalOut payment request");
  return { payee: getAddress(m[1]), amount: Number(m[2]) };
}

export const toCents = (units) => Number(BigInt(units) / UNIT);
export const fmt = (cents) => `$${(cents / 100).toFixed(2)}`;
export const txUrl = (h) => `${CFG.explorer}/tx/${h}`;
export const addrUrl = (a) => `${CFG.explorer}/address/${a}`;

/** Decode a SignalOut log. full=false: return the tabId of an Opened event. */
export function decode(l, full = false) {
  try {
    const ev = decodeEventLog({ abi: ABI, data: l.data, topics: l.topics });
    if (full) return ev;
    return ev.eventName === "Opened" ? ev.args.tabId : null;
  } catch {
    return null;
  }
}
