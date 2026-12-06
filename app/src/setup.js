// One-time setup, run by the entrant in her own wallet: processor, transistors,
// chip tape-out, SignalOut contract. Every step is simulated first, then signed in the wallet.
import { parseAbi, keccak256, encodeDeployData, formatUnits, formatEther, getContractAddress, concat, toHex } from "viem";
import { CFG, SETUP_KEY } from "./config.js";
import * as C from "./chain.js";
import CHIP from "../../circuit/build/signalout-demo.json";
import ART from "../../contracts/out/SignalOut.sol/SignalOut.json";

const FACTORY = "0x1f09DAeFA827f02CBb40967cc91b259763760761";
const F_ABI = parseAbi([
  "function createCPU(string,string,string,uint256,uint256) payable returns (address,address)",
  "function deployFee() view returns (uint256)",
  "function bem() view returns (address)",
]);
const T_ABI = parseAbi([
  "function mint(uint256 id, uint256 amount) payable",
  "function protocolFee() view returns (uint256)",
  "function balanceOf(address,uint256) view returns (uint256)",
]);
const P_ABI = parseAbi([
  "function tapeout(bytes,uint32,uint32) payable returns (uint256)",
  "function TAPEOUT_FEE() view returns (uint256)",
  "function circuitInfo(uint256) view returns (uint32,uint32,uint32,uint32)",
  "function netlist(uint256) view returns (bytes)",
  "function transistors() view returns (address)",
]);
const NL = CHIP.hex;
const NL_HASH = keccak256(NL);
const NANDS = (() => { let p = 2, n = 0, l = 0; const b = NL.slice(2); while (p < b.length + 2) { const op = parseInt(b.slice(p - 2, p), 16); if (op === 0) { n++; p += 14; } else { l++; p += 8; } } return { n, l }; })();

const S = JSON.parse(localStorage.getItem(SETUP_KEY) || "{}");
const save = () => localStorage.setItem(SETUP_KEY, JSON.stringify(S));
const log = (m, cls = "") => { const d = document.createElement("div"); d.className = cls; d.innerHTML = m; document.getElementById("log").append(d); return d; };
const link = (h) => `<a target="_blank" href="${C.txUrl(h)}">${h.slice(0, 10)}…</a>`;

let me, wallet;

async function send(label, req) {
  const line = log(`${label}: simulating…`);
  const { request, result } = await C.pub.simulateContract({ account: wallet.account, ...req });
  line.textContent = `${label}: confirm in wallet…`;
  const hash = await wallet.writeContract(request);
  line.innerHTML = `${label}: waiting ${link(hash)}`;
  const rc = await C.pub.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`${label} failed`);
  line.innerHTML = `✅ ${label} ${link(hash)}`;
  return { result, hash };
}

async function run() {
  const btn = document.getElementById("go");
  btn.disabled = true;
  try {
    ({ address: me, wallet } = await C.connect());
    const bem = await C.pub.readContract({ address: FACTORY, abi: F_ABI, functionName: "bem" });
    const [okb, bemBal, usd] = await Promise.all([
      C.pub.getBalance({ address: me }),
      C.pub.readContract({ address: bem, abi: C.ERC20, functionName: "balanceOf", args: [me] }),
      C.pub.readContract({ address: CFG.usdt0, abi: C.ERC20, functionName: "balanceOf", args: [me] }),
    ]);
    log(`Wallet ${me}<br>OKB ${formatEther(okb)} · BEM ${formatUnits(bemBal, 8)} · USD₮0 ${formatUnits(usd, 6)}`);

    // 1. processor
    if (!S.circuits) {
      const fee = await C.pub.readContract({ address: FACTORY, abi: F_ABI, functionName: "deployFee" });
      if (bemBal < fee + 2_000_000n) throw new Error(`Need at least ${formatUnits(fee + 2_000_000n, 8)} BEM`);
      await send("Approve BEM for the factory", { address: bem, abi: C.ERC20, functionName: "approve", args: [FACTORY, fee] });
      const { result } = await send("Create the SignalOut processor", {
        address: FACTORY, abi: F_ABI, functionName: "createCPU",
        args: ["SignalOut", "SOUT", "SignalOut: payments that work when the signal is out. Offline payment rule chips.", 210000n, 0n],
      });
      [S.transistors, S.circuits] = result;
      save();
    }
    log(`Processor ${S.circuits}`);

    // 2. transistors (spent by the tape-out, so skip once the chip exists)
    if (!S.chipId) {
    const have = await Promise.all([0n, 1n].map((id) => C.pub.readContract({ address: S.transistors, abi: T_ABI, functionName: "balanceOf", args: [me, id] })));
    if (have[0] < BigInt(NANDS.n) || have[1] < BigInt(NANDS.l)) {
      const pf = await C.pub.readContract({ address: S.transistors, abi: T_ABI, functionName: "protocolFee" });
      await send("Approve BEM for transistors", { address: bem, abi: C.ERC20, functionName: "approve", args: [S.transistors, pf * 2n] });
      if (have[0] < BigInt(NANDS.n)) await send(`Mint ${NANDS.n} NAND`, { address: S.transistors, abi: T_ABI, functionName: "mint", args: [0n, BigInt(NANDS.n) - have[0]] });
      if (have[1] < BigInt(NANDS.l)) await send(`Mint ${NANDS.l} LATCH`, { address: S.transistors, abi: T_ABI, functionName: "mint", args: [1n, BigInt(NANDS.l) - have[1]] });
    }
    }

    // 3. tape-out
    if (!S.chipId) {
      const fee = await C.pub.readContract({ address: S.circuits, abi: P_ABI, functionName: "TAPEOUT_FEE" });
      const { result, hash } = await send("Tape out the rule chip", { address: S.circuits, abi: P_ABI, functionName: "tapeout", args: [NL, 16, 4], value: fee });
      S.chipId = String(result);
      S.tapeoutTx = hash;
      save();
    }
    const onChain = await C.pub.readContract({ address: S.circuits, abi: P_ABI, functionName: "netlist", args: [BigInt(S.chipId)] });
    if (keccak256(onChain) !== NL_HASH) throw new Error("Chip on chain differs from the local netlist");
    log(`Chip #${S.chipId}: on-chain bytes identical (${NL_HASH.slice(0, 18)}…)`);

    // 4. SignalOut, deployed through the standard CREATE2 deployer (0x4e59…956C).
    // Smart-account wallets (OKX gasless mode) cannot sign a plain contract creation,
    // but they can call a contract; the address is fixed by the salt and the bytecode.
    if (!S.signalOut) {
      const DEPLOYER = "0x4e59b44847b379578588920cA78FbF26c0B4956C";
      const salt = keccak256(toHex("SignalOut v1"));
      const initCode = encodeDeployData({
        abi: ART.abi, bytecode: ART.bytecode.object,
        args: [S.circuits, BigInt(S.chipId), NL_HASH, CHIP.offline_cap, CFG.usdt0, 10_000n],
      });
      const addr = getContractAddress({ opcode: "CREATE2", from: DEPLOYER, salt, bytecode: initCode });
      const line = log(`Deploy SignalOut at ${addr}: simulating…`);
      const existing = await C.pub.getCode({ address: addr });
      if (!existing || existing === "0x") {
        const data = concat([salt, initCode]);
        await C.pub.call({ account: me, to: DEPLOYER, data });
        line.textContent = "Deploy SignalOut: confirm in wallet…";
        const hash = await wallet.sendTransaction({ to: DEPLOYER, data, chain: wallet.chain });
        line.innerHTML = `Deploy SignalOut: waiting ${link(hash)}`;
        await C.pub.waitForTransactionReceipt({ hash });
        S.deployTx = hash;
      }
      const code = await C.pub.getCode({ address: addr });
      if (!code || code === "0x") throw new Error("SignalOut was not deployed");
      S.signalOut = addr;
      save();
      line.innerHTML = `✅ SignalOut ${addr}${S.deployTx ? " " + link(S.deployTx) : ""}`;
    }
    const out = { processor: S.circuits, transistors: S.transistors, chipId: S.chipId, signalOut: S.signalOut, tapeoutTx: S.tapeoutTx, deployTx: S.deployTx };
    log(`<b>Done.</b> Send this to Claude:<textarea readonly>${JSON.stringify(out, null, 1)}</textarea>`, "done");
  } catch (e) {
    console.error(e);
    log(`⛔ ${e.shortMessage || e.message}`, "err");
  }
  btn.disabled = false;
}

document.getElementById("go").onclick = run;
document.getElementById("net").textContent = `${CFG.name} · chain ${CFG.chainId}`;
document.getElementById("chip").textContent = `${NANDS.n} NAND + ${NANDS.l} LATCH · ${NL_HASH.slice(0, 18)}…`;
if (S.circuits) log(`Resuming: processor ${S.circuits}${S.chipId ? `, chip #${S.chipId}` : ""}${S.signalOut ? `, SignalOut ${S.signalOut}` : ""}`);
