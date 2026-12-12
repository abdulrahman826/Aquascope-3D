"""Generates tests/fixtures/canonical-corpus.json from the PYTHON implementation; Vitest checks the TYPESCRIPT one against it.
  py -3.12 -I tools/corpus/make_corpus.py"""
import json, random, struct, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "extract-interim"))
from canonical import Rejected, _num, encode, parse  # noqa: E402

rng = random.Random(20261212)
B = 2**53
def rand_double():
    while True:
        x = struct.unpack("<d", rng.getrandbits(64).to_bytes(8, "little"))[0]
        if x == x and abs(x) != float("inf"):
            return x
nums = [rand_double() for _ in range(20000)]
nums += [rng.uniform(-1, 1) * 10 ** rng.randint(-30, 30) for _ in range(20000)]
nums += [round(rng.uniform(0, 200), rng.randint(0, 6)) for _ in range(5000)]
bounds = [B - 1, -(B - 1), float(B - 1), B, -B, float(B), 2.0**53 + 2, 9007199254740990.5, 1e21, 1e20, 999999999999999.9,
          1e-7, 1e-6, 9.999999999999999e-7, 1.0000000000000001e-6, 5e-324, -5e-324, 2.2250738585072014e-308,
          -0.0, 0.0, 0.1 + 0.2, 123456789.125, 4.595538448216504, 0.00014236125302854397]
nums += bounds
expected = []
for n in nums:
    try:
        expected.append(_num(n))
    except Rejected:
        expected.append(None)
def rand_str():
    pool = ['a', 'Z', ' ', '"', '\\', '/', '\x00', '\x1f', '\x7f', '\b', '\f', '\n', '\r', '\t', 'é', 'Ω', '😀', ' ', '﻿']
    return "".join(rng.choice(pool) for _ in range(rng.randint(0, 12)))
def rand_doc(d=0):
    r = rng.random()
    if d > 3 or r < 0.3:
        return rng.choice([None, True, False, rng.randint(-B + 1, B - 1), rng.uniform(-1, 1) * 10 ** rng.randint(-300, 15), rand_str()])
    if r < 0.6:
        return [rand_doc(d + 1) for _ in range(rng.randint(0, 4))]
    return {"".join(rng.choice("abcXYZ_-:0 ~") for _ in range(rng.randint(1, 5))): rand_doc(d + 1) for _ in range(rng.randint(0, 5))}
docs = [encode(rand_doc()) for _ in range(3000)]
for d in docs:
    assert encode(parse(d)) == d
reject = {
    "duplicate key": b'{"a":1,"a":2}', "nested duplicate": b'{"x":{"k":1,"k":1}}', "escaped duplicate": b'{"a":1,"\\u0061":1}',
    "duplicate key same value": b'{"a":1,"a":1}', "2^53": b'{"n":9007199254740992}', "-2^53": b'{"n":-9007199254740992}',
    "2^53 as float": b'{"n":9007199254740992.5}', "1e+21": b'{"n":1e+21}', "1.0": b'{"n":1.0}', "1E-7": b'{"n":1E-7}',
    "1e-07": b'{"n":1e-07}', "0.0000001": b'{"n":0.0000001}', "leading zero": b'{"n":01}', "-0": b'{"n":-0}', "huge": b'{"n":1e400}',
    "NaN": b'{"n":NaN}', "plus sign": b'{"n":+1}', "upper escape": b'{"s":"\\u001F"}', "escaped slash": b'{"s":"\\/"}',
    "escaped e-acute": b'{"s":"\\u00e9"}', "unicode-escaped newline": b'{"s":"\\u000a"}', "lone surrogate": b'{"s":"\\ud800"}',
    "bad utf8": b'{"s":"\xc3"}', "BOM": b'\xef\xbb\xbf{}', "trailing newline": b'{}\n', "space": b'{ }', "unsorted": b'{"b":1,"a":1}',
    "non-ascii key": '{"é":1}'.encode(), "trailing comma": b'{"a":1,}', "empty": b'', "two docs": b'{}{}'}
for name, b in reject.items():
    try:
        parse(b)
        raise SystemExit(f"python accepted {name}")
    except Rejected:
        pass
out = {"numbers": nums, "expected": expected, "docs": [d.hex() for d in docs], "reject": {k: v.hex() for k, v in reject.items()}}
p = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "canonical-corpus.json"
p.write_text(json.dumps(out, allow_nan=False), encoding="utf-8")
print(f"wrote {p.name}: {len(nums)} numbers ({expected.count(None)} rejected), {len(docs)} docs, {len(reject)} malformed inputs; python self-check passed")
