import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "fs";
import QRCode from "qrcode";
import { keccak256, encodeAbiParameters, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";

mkdirSync("dist/fonts", { recursive: true });
cpSync("public", "dist", { recursive: true });
const F = "node_modules/@fontsource";
copyFileSync(`${F}-variable/inter/files/inter-latin-wght-normal.woff2`, "dist/fonts/inter.woff2");
copyFileSync(`${F}-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2`, "dist/fonts/space-grotesk.woff2");
copyFileSync(`${F}/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2`, "dist/fonts/jbm-400.woff2");
copyFileSync(`${F}/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2`, "dist/fonts/jbm-500.woff2");

// Inline the logo, and the hero phone's QR (an example slip, rendered at build time).
const logo = readFileSync("public/icon.svg", "utf8").replace("<svg ", '<svg width="28" height="28" aria-hidden="true" ');
// A real, well-formed example slip (#2 of a chain: $0.40, $0.30, $0.30), signed by a throwaway demo key.
// Scanned by the app it decodes and its signature checks out; it pays nobody (no such tab).
const demo = privateKeyToAccount(keccak256(toBytes("SignalOut hero example key")));
const TYPE = keccak256(toBytes("SignalOut.Slip.v1"));
const PAYEE = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const hashSlip = (s) => keccak256(encodeAbiParameters(
  [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint8" }, { type: "uint16" }, { type: "uint16" }, { type: "bytes32" }, { type: "address" }],
  [TYPE, 196n, "0x0000000000000000000000000000000000000000", 1n, s.seq, s.prevTotal, s.amount, s.prevHash, PAYEE]));
let prevHash = "0x" + "00".repeat(32), prevTotal = 0, slip, sig;
for (const [seq, amount] of [[0, 40], [1, 30], [2, 30]]) {
  slip = { tabId: "1", seq, prevTotal, amount, prevHash, payee: PAYEE };
  const h = hashSlip(slip);
  sig = await demo.signMessage({ message: { raw: h } });
  prevHash = h; prevTotal += amount;
}
const qrText = "SO1." + Buffer.from(JSON.stringify([slip.tabId, slip.seq, slip.prevTotal, slip.amount, slip.prevHash, slip.payee, sig])).toString("base64url");
const heroQR = await QRCode.toString(qrText, { type: "svg", margin: 0, errorCorrectionLevel: "L" });
for (const f of ["index.html", "try.html"]) {
  writeFileSync(`dist/${f}`, readFileSync(`dist/${f}`, "utf8").replace("<!--LOGO-->", logo).replace("<!--HERO_QR-->", heroQR));
}

const common = { bundle: true, minify: true, format: "esm", target: "es2020", loader: { ".json": "json" }, legalComments: "none" };
await build({ ...common, entryPoints: ["src/site.js"], outfile: "dist/site.js" });
await build({ ...common, entryPoints: ["src/try.js"], outfile: "dist/try.js" });
await build({ ...common, entryPoints: ["src/main.js"], outfile: "dist/app.js" });
await build({ ...common, entryPoints: ["src/setup.js"], outfile: "dist/setup.js" });
await build({ ...common, entryPoints: ["src/demo.js"], outfile: "dist/demo.js" });
console.log("built dist/");
