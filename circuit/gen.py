"""SignalOut offline-payment rule chip: builds the TAP-02 netlist.

The chip decides, for one offline payment, whether it is allowed, and keeps
the running offline totals in its own LATCH state:

  inputs  (16): amount, in cents, bit i = input i (LSB first)
  state   (20): total spent offline (16 bits), then payment count (4 bits)
  outputs  (4): allow, over_single, over_count, over_total

  allow = 1 <= amount <= PER_PAYMENT_MAX
          and count < MAX_PAYMENTS
          and total + amount <= OFFLINE_CAP
  if allow: total += amount, count += 1   (else the state is unchanged)

The limits are constants etched into the netlist: one chip = one policy tier.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

AMOUNT_BITS = 16
TOTAL_BITS = 16
COUNT_BITS = 4

# Demo tier, amounts in cents of USD₮0.
TIERS = {
    "demo": {"per_payment_max": 40, "offline_cap": 100, "max_payments": 5},
}


class Builder:
    def __init__(self, n_in: int):
        self.n_in = n_in
        self.records: list[tuple] = []  # ("N", a, b) or ("L", d)
        self.next = 2 + n_in
        self.cache: dict[tuple[int, int], int] = {}

    def _emit(self, rec: tuple) -> int:
        self.records.append(rec)
        s = self.next
        self.next += 1
        return s

    def nand_raw(self, a: int, b: int) -> int:
        return self._emit(("N", a, b))

    def nand(self, a: int, b: int) -> int:
        if a == 0 or b == 0:
            return 1
        if a == 1 and b == 1:
            return 0
        if a == 1:
            a = b
        if b == 1:
            b = a
        key = (min(a, b), max(a, b))
        if key not in self.cache:
            self.cache[key] = self.nand_raw(*key)
        return self.cache[key]

    def not_(self, a: int) -> int:
        return self.nand(a, a)

    def and_(self, a: int, b: int) -> int:
        return self.not_(self.nand(a, b))

    def or_(self, a: int, b: int) -> int:
        return self.nand(self.not_(a), self.not_(b))

    def xor(self, a: int, b: int) -> int:
        if a in (0, 1) and b in (0, 1):
            return a ^ b
        if a == 0:
            return b
        if b == 0:
            return a
        if a == 1:
            return self.not_(b)
        if b == 1:
            return self.not_(a)
        t = self.nand(a, b)
        return self.nand(self.nand(a, t), self.nand(b, t))

    def latch(self) -> int:
        return self._emit(["L", None])

    def set_latch(self, sig: int, d: int) -> None:
        rec = self.records[sig - 2 - self.n_in]
        assert rec[0] == "L"
        rec[1] = d

    # --- arithmetic -------------------------------------------------------
    def add(self, xs: list[int], ys: list[int], cin: int = 0) -> tuple[list[int], int]:
        out, c = [], cin
        for a, b in zip(xs, ys):
            p = self.xor(a, b)
            out.append(self.xor(p, c))
            c = self.or_(self.and_(a, b), self.and_(c, p))
        return out, c

    def gt_const(self, xs: list[int], k: int) -> int:
        """1 iff the unsigned number xs (LSB first) is greater than constant k."""
        if k >= (1 << len(xs)):
            return 0
        gt = 0
        for i, x in enumerate(xs):  # LSB to MSB
            if (k >> i) & 1:
                gt = self.and_(x, gt)
            else:
                gt = self.or_(x, gt)
        return gt

    def any_(self, xs: list[int]) -> int:
        acc = 0
        for x in xs:
            acc = self.or_(acc, x)
        return acc

    def mux(self, sel: int, if1: int, if0: int) -> int:
        return self.nand(self.nand(if1, sel), self.nand(if0, self.not_(sel)))


def build(per_payment_max: int, offline_cap: int, max_payments: int) -> tuple[bytes, int, int]:
    assert 0 < per_payment_max <= offline_cap < (1 << TOTAL_BITS)
    assert 0 < max_payments < (1 << COUNT_BITS)
    b = Builder(AMOUNT_BITS)
    amount = [2 + i for i in range(AMOUNT_BITS)]
    total = [b.latch() for _ in range(TOTAL_BITS)]
    count = [b.latch() for _ in range(COUNT_BITS)]

    nonzero = b.any_(amount)
    over_single = b.or_(b.not_(nonzero), b.gt_const(amount, per_payment_max))
    over_count = b.gt_const(count, max_payments - 1)
    s, carry = b.add(total, amount)
    over_total = b.or_(carry, b.gt_const(s, offline_cap))
    allow = b.not_(b.or_(b.or_(over_single, over_count), over_total))

    inc, _ = b.add(count, [1] + [0] * (COUNT_BITS - 1))
    for q, new in zip(total, s):
        b.set_latch(q, b.mux(allow, new, q))
    for q, new in zip(count, inc):
        b.set_latch(q, b.mux(allow, new, q))

    # Outputs must be the last nOut signals: fresh buffers at the very end.
    outs = [allow, over_single, over_count, over_total]
    inv = [b.not_(o) for o in outs]
    for n in inv:
        b.nand_raw(n, n)

    raw = bytearray()
    for rec in b.records:
        if rec[0] == "N":
            raw += bytes([0x00]) + rec[1].to_bytes(3, "big") + rec[2].to_bytes(3, "big")
        else:
            assert rec[1] is not None
            raw += bytes([0x01]) + rec[1].to_bytes(3, "big")
    return bytes(raw), AMOUNT_BITS, len(outs)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tier", default="demo", choices=sorted(TIERS))
    ap.add_argument("--out", default="build")
    a = ap.parse_args()
    tier = TIERS[a.tier]
    netlist, n_in, n_out = build(**tier)
    out = Path(a.out)
    out.mkdir(exist_ok=True)
    (out / f"signalout-{a.tier}.netlist").write_bytes(netlist)
    info = {
        "tier": a.tier,
        **tier,
        "nIn": n_in,
        "nOut": n_out,
        "nState": TOTAL_BITS + COUNT_BITS,
        "bytes": len(netlist),
        "sha256": hashlib.sha256(netlist).hexdigest(),
        "keccak_note": "keccak256 is computed by the deploy script",
        "hex": "0x" + netlist.hex(),
    }
    (out / f"signalout-{a.tier}.json").write_text(json.dumps(info, indent=2))
    print(json.dumps({k: v for k, v in info.items() if k != "hex"}, indent=2))


if __name__ == "__main__":
    main()
