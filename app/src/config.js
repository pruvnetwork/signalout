// Filled in by contracts/script/deploy output. `?dev` in the URL switches to the local fork.
const MAINNET = {
  name: "X Layer",
  chainId: 196,
  rpc: "https://rpc.xlayer.tech",
  explorer: "https://www.oklink.com/xlayer",
  signalOut: "0xd88634BaD2119BCC51675Ea85DE15370649A1Ac1",
  processor: "0xFeAc623d23146f6b423d7dBF4F757D0699EF66Ba",
  chipId: 1,
  usdt0: "0x779Ded0c9e1022225f8E0630b35a9b54bE713736",
};

const DEV = {
  ...MAINNET,
  name: "X Layer (local fork)",
  rpc: "http://127.0.0.1:8546",
};

function devFromSetup() {
  try {
    const s = JSON.parse(localStorage.getItem("so.setup") || "{}");
    return s.signalOut ? { signalOut: s.signalOut, processor: s.circuits, chipId: Number(s.chipId) } : {};
  } catch { return {}; }
}

export const IS_DEV = new URLSearchParams(location.search).has("dev");
export const CFG = IS_DEV ? { ...DEV, ...devFromSetup() } : MAINNET;
// setup.html progress, kept apart per network so a fork run is never resumed on mainnet
export const SETUP_KEY = IS_DEV ? "so.setup" : "so.setup.mainnet";

// The demo tier etched into chip #chipId (circuit/gen.py). Cents of USD₮0.
export const TIER = { perPayment: 40, offlineCap: 100, maxPayments: 5 };
export const UNIT = 10_000n; // token units (6 decimals) per cent

// Filled in after the mainnet run: tx hashes shown in the site's Proof table.
export const PROOF = [
  { key: "tapeout", tx: "0xead20fe1ace2b99578fc295148ba0c5465d98f07e34b60dbe28dc6ee352fc866" , },
  { key: "deploy", tx: "0xd7b70bc157cd01572a0d8c0df385ba16e91fc4bf522ca00896b0f5c2c39d7690" , },
  { key: "open", tx: "0x2d0dd69765661d9d0830ab211cb5aee201861b1d5de40e6677b5102bab236314" },
  { key: "settle", tx: "0x8aff87398c346ca111474dce652c587e93c742df6ed6808cc5ab2d0b7e2d37a3" },
  { key: "fraud", tx: "0x466ad705c7c5b258c39cde5d87736735ce00820b79226e9c5afa4441cf1f0fb3" , alarm: true },
];
export const LINKS = { video: "https://youtu.be/gwzFY9Kbj9A", github: "https://github.com/pruvnetwork/signalout" };
