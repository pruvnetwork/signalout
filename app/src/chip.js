// TAP-02 evaluator: runs a TapeOut netlist exactly as the processor contract does
// (TAP-02 §3–§5). This is what lets the phone apply the on-chain rule with no signal.

export function decode(bytes, nIn) {
  const els = [];
  let p = 0;
  const u24 = () => (bytes[p++] << 16) | (bytes[p++] << 8) | bytes[p++];
  while (p < bytes.length) {
    const op = bytes[p++];
    if (op === 0x00) els.push({ op, a: u24(), b: u24() });
    else if (op === 0x01) els.push({ op, d: u24() });
    else throw new Error(`unsupported opcode 0x${op.toString(16)} (REF not used by SignalOut chips)`);
  }
  const nSig = 2 + nIn + els.length;
  els.forEach((e, i) => {
    const first = 2 + nIn + i;
    if (e.op === 0 && (e.a >= first || e.b >= first)) throw new Error("NAND: future signal");
    if (e.op === 1 && e.d >= nSig) throw new Error("LATCH d out of range");
  });
  return els;
}

export function load(bytes, nIn, nOut) {
  const els = decode(bytes, nIn);
  const nState = els.filter((e) => e.op === 1).length;
  if (els.length < nOut) throw new Error("too few signals for outputs");
  return { els, nIn, nOut, nState, gates: els.length };
}

/** One beat: (state bits, input bits) -> { newState, outputs } (arrays of 0/1). */
export function beat(c, state, inputs) {
  const s = new Uint8Array(2 + c.nIn + c.els.length);
  s[1] = 1;
  for (let i = 0; i < c.nIn; i++) s[2 + i] = inputs[i] ? 1 : 0;
  let k = 2 + c.nIn, li = 0;
  for (const e of c.els) {
    s[k++] = e.op === 0 ? 1 - (s[e.a] & s[e.b]) : state[li++] ? 1 : 0;
  }
  const newState = [];
  for (const e of c.els) if (e.op === 1) newState.push(s[e.d]);
  return { newState, outputs: Array.from(s.slice(s.length - c.nOut)), signals: s };
}

export const bits = (v, n) => Array.from({ length: n }, (_, i) => (v >> i) & 1);
export const num = (bs) => bs.reduce((a, b, i) => a + (b << i), 0);

/** SignalOut chip: amount (cents) against (total, count). */
export function runPolicy(c, total, count, amount) {
  const { newState, outputs, signals } = beat(c, [...bits(total, 16), ...bits(count, 4)], bits(amount, 16));
  return {
    signals,
    allow: outputs[0] === 1,
    overSingle: outputs[1] === 1,
    overCount: outputs[2] === 1,
    overTotal: outputs[3] === 1,
    newTotal: num(newState.slice(0, 16)),
    newCount: num(newState.slice(16, 20)),
  };
}
