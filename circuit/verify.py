"""Checks the SignalOut netlist bytes against the policy, two independent ways.

1. TapeOut's own TAP-02 reference evaluator (reference.py): well-formedness,
   plus boundary and random cases, beat by beat.
2. Exhaustive: every amount (2^16) x every count (2^4) x every total (2^16)
   = 2^36 cases, bit-sliced with numpy over a decoder of the raw bytes.
"""
from __future__ import annotations

import json
import random
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

import importlib.util
_spec = importlib.util.spec_from_file_location("tap02_reference", Path(__file__).parent / "reference.py")
ref = importlib.util.module_from_spec(_spec)
sys.modules["tap02_reference"] = ref
_spec.loader.exec_module(ref)

HERE = Path(__file__).parent
INFO = json.loads((HERE / "build/signalout-demo.json").read_text())
NET = bytes.fromhex(INFO["hex"][2:])
PER, CAP, MAXC = INFO["per_payment_max"], INFO["offline_cap"], INFO["max_payments"]
N_IN, N_OUT, N_STATE = INFO["nIn"], INFO["nOut"], INFO["nState"]


def policy(amount: int, total: int, count: int):
    over_single = not (1 <= amount <= PER)
    over_count = count >= MAXC
    over_total = total + amount > CAP
    allow = not (over_single or over_count or over_total)
    nt, nc = (total + amount, count + 1) if allow else (total, count)
    return [int(allow), int(over_single), int(over_count), int(over_total)], nt, nc


def bits(v: int, n: int) -> list[int]:
    return [(v >> i) & 1 for i in range(n)]


def num(bs: list[int]) -> int:
    return sum(b << i for i, b in enumerate(bs))


def check_reference() -> int:
    c = ref.load(NET, N_IN, N_OUT)
    assert c.n_state == N_STATE, c.n_state
    n = 0

    def one(a, t, k):
        nonlocal n
        ns, outs = ref.beat(c, bits(t, 16) + bits(k, 4), bits(a, 16))
        exp_out, nt, nc = policy(a, t, k)
        assert outs == exp_out, (a, t, k, outs, exp_out)
        assert num(ns[:16]) == nt and num(ns[16:]) == nc, (a, t, k, ns)
        # bytes as a contract sees them
        assert ref.pack(ns) == ref.pack(bits(nt, 16) + bits(nc, 4))
        n += 1

    edges_a = [0, 1, 2, PER - 1, PER, PER + 1, CAP, CAP + 1, 65535, 32768]
    edges_t = [0, 1, CAP - PER, CAP - 1, CAP, CAP + 1, 65535 - PER, 65535]
    for a in edges_a:
        for t in edges_t:
            for k in range(16):
                one(a, t, k)
    rnd = random.Random(7)
    for _ in range(20000):
        one(rnd.randrange(65536), rnd.randrange(65536), rnd.randrange(16))
    # a whole offline session from zero state, as the phone runs it
    state = [0] * N_STATE
    for a in [150, 180, 250, 190, 90, 10, 0]:
        state, outs = ref.beat(c, state, bits(a, 16))
    return n


# ---------------- exhaustive, bit-sliced ----------------
LANES = 1 << 20  # lane = count * 65536 + amount
WORDS = LANES // 64


def lane_bits():
    lane = np.arange(LANES, dtype=np.uint32)
    amount, count = lane & 0xFFFF, lane >> 16
    pk = lambda m: np.packbits(m.astype(np.uint8), bitorder="little").view(np.uint64)  # noqa: E731
    return [pk((amount >> i) & 1) for i in range(16)], [pk((count >> i) & 1) for i in range(4)], amount, count, pk


def decode_records():
    recs, p = [], 0
    while p < len(NET):
        op = NET[p]
        if op == 0:
            recs.append((0, int.from_bytes(NET[p + 1:p + 4], "big"), int.from_bytes(NET[p + 4:p + 7], "big")))
            p += 7
        elif op == 1:
            recs.append((1, int.from_bytes(NET[p + 1:p + 4], "big"), 0))
            p += 4
        else:
            raise SystemExit("unexpected opcode")
    return recs


def run_totals(totals: range) -> int:
    recs = decode_records()
    a_bits, c_bits, amount, count, pk = lane_bits()
    ZERO = np.zeros(WORDS, np.uint64)
    ONE = ~ZERO
    checked = 0
    for t in totals:
        s = [ZERO, ONE] + a_bits
        latch_i = 0
        latches = []
        for op, x, y in recs:
            if op == 0:
                s.append(~(s[x] & s[y]))
            else:
                v = (t >> latch_i) & 1 if latch_i < 16 else None
                s.append((ONE if v else ZERO) if latch_i < 16 else c_bits[latch_i - 16])
                latches.append(x)
                latch_i += 1
        outs = s[-N_OUT:]
        # expected, vectorised
        over_single = (amount < 1) | (amount > PER)
        over_count = count >= MAXC
        over_total = (t + amount.astype(np.int64)) > CAP
        allow = ~(over_single | over_count | over_total)
        for got, exp in zip(outs, [allow, over_single, over_count, over_total]):
            if not np.array_equal(got, pk(exp)):
                raise SystemExit(f"output mismatch at total={t}")
        nt = np.where(allow, t + amount.astype(np.int64), t)
        nc = np.where(allow, count + 1, count)
        for i, d in enumerate(latches):
            exp = ((nt >> i) & 1) if i < 16 else ((nc >> (i - 16)) & 1)
            if not np.array_equal(s[d], pk(exp)):
                raise SystemExit(f"state bit {i} mismatch at total={t}")
        checked += LANES
    return checked


def main():
    t0 = time.time()
    n = check_reference()
    print(f"reference.py (TAP-02 official evaluator): well-formed, {n} cases OK  [{time.time()-t0:.1f}s]")
    if "--quick" in sys.argv:
        return
    t0 = time.time()
    chunks = [range(i, min(i + 1024, 65536)) for i in range(0, 65536, 1024)]
    total = 0
    with ProcessPoolExecutor() as ex:
        for k, c in enumerate(ex.map(run_totals, chunks), 1):
            total += c
            if k % 8 == 0:
                print(f"  {k}/{len(chunks)} chunks, {total:,} cases  [{time.time()-t0:.0f}s]", flush=True)
    assert total == 1 << 36
    print(f"EXHAUSTIVE: all {total:,} (amount, total, count) cases match the policy  [{time.time()-t0:.0f}s]")


if __name__ == "__main__":
    main()
