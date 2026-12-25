#!/usr/bin/env python3
"""Check data/spectra/{observer,illuminants,densitometry}.json.

Usage:  python3 tools/spectra/check_tables.py [--cie-dir DIR]

--cie-dir: folder with the original CIE CSV downloads (file names as published
on https://files.cie.co.at/Publications-datasets/); the JSON values are then
compared with them.  Needs numpy only.  Exit code 1 if any check fails.

The ISO 5-3 values below are transcribed from ANSI/ISO 5-3:1995 Tables 2-4
(https://law.resource.org/pub/us/cfr/ibr/001/aimm.it2.18.1996.pdf).
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parents[2] / "data" / "spectra"
GRID = np.arange(380, 731, 5)


def _run(first_nm, values):
    return {first_nm + 10 * i: v for i, v in enumerate(values)}


# log10 spectral products, peak = 5.000.  (table, slope below, slope above) per nm;
# "slope above" is the (negative) slope used past the last tabulated wavelength.
ISO_STATUS = {
    "status_m": {
        "b": (_run(410, [2.103, 4.111, 4.632, 4.871, 5.000, 4.955, 4.743, 4.343,
                         3.743, 2.990, 1.852]), 0.250, -0.220),
        "g": (_run(470, [1.152, 2.207, 3.156, 3.804, 4.272, 4.626, 4.872, 5.000,
                         4.995, 4.818, 4.458, 3.915, 3.172, 2.239, 1.070]), 0.106, -0.120),
        "r": (_run(620, [2.109, 4.479, 5.000, 4.899, 4.578, 4.252, 3.875, 3.491,
                         3.099, 2.687, 2.269, 1.859, 1.449, 1.054, 0.654, 0.254]), 0.260, -0.040),
    },
    "status_a": {
        "b": (_run(420, [3.602, 4.819, 5.000, 4.912, 4.620, 4.040, 2.989, 1.566,
                         0.165]), 0.380, -0.140),
        "g": (_run(500, [1.650, 3.822, 4.782, 5.000, 4.906, 4.644, 4.221, 3.609,
                         2.766, 1.579]), 0.220, -0.170),
        "r": (_run(600, [2.568, 4.638, 5.000, 4.871, 4.604, 4.286, 3.900, 3.551,
                         3.165, 2.776, 2.383, 1.970, 1.551, 1.141, 0.741, 0.341]), 0.270, -0.040),
    },
}
ISO_VISUAL = _run(410, [
    1.322, 1.914, 2.447, 2.811, 3.090, 3.346, 3.582, 3.818, 4.041, 4.276, 4.513,
    4.702, 4.825, 4.905, 4.957, 4.989, 5.000, 4.989, 4.956, 4.902, 4.827, 4.731,
    4.593, 4.433, 4.238, 4.013, 3.749, 3.490, 3.188, 2.901, 2.622, 2.334, 2.041,
    1.732, 1.431, 1.146])
# peak wavelengths of the ISO 10 nm tables
PEAKS = {"status_m": {"r": 640, "g": 540, "b": 450},
         "status_a": {"r": 620, "g": 530, "b": 440}}

# CIE 1931 2 degree chromaticities as published (full range), CIE 015:2018, via
# https://en.wikipedia.org/wiki/Standard_illuminant
PUBLISHED_XY = {
    "A": (0.44758, 0.40745), "D50": (0.34567, 0.35850), "D55": (0.33242, 0.34743),
    "D65": (0.31272, 0.32903), "E": (0.33333, 0.33333), "F2": (0.37208, 0.37529),
    "F11": (0.38052, 0.37713), "LED-B3": (0.3756, 0.3723),
}
# allowed |dx|,|dy| caused by the 380..730 / 5 nm grid
XY_TOL = 3e-4


def status_log(table, lo, hi, nm):
    """log10 spectral product on a 10 nm lattice, tails continued by the ISO slopes."""
    first, last = min(table), max(table)
    out = []
    for w in nm:
        if w < first:
            out.append(table[first] - lo * (first - w))
        elif w > last:
            out.append(table[last] + hi * (w - last))
        else:
            out.append(table[w])
    return np.array(out)


def lagrange_midpoints(y10):
    """4-point Lagrange midpoints of y10[1:-1]; returns the 5 nm sequence."""
    mid = (-y10[:-3] + 9 * y10[1:-2] + 9 * y10[2:-1] - y10[3:]) / 16
    out = np.empty(2 * len(mid) + 1)
    out[::2] = y10[1:-1]
    out[1::2] = mid
    return out


def derive_densitometry(obs, ill):
    """Linear weights on GRID, each channel summing to 1.

    Status M/A are built on 340..790 nm first; the weight that falls outside the
    grid is added to the end sample (assumes T(lambda) stays at its end value).
    """
    nm10 = list(range(330, 801, 10))
    nm5 = np.arange(340, 791, 5)
    res = {}
    for status, channels in ISO_STATUS.items():
        res[status] = {}
        for ch, (table, lo, hi) in channels.items():
            lin = 10.0 ** (lagrange_midpoints(status_log(table, lo, hi, nm10)) - 5)
            w = lin[(nm5 >= GRID[0]) & (nm5 <= GRID[-1])].copy()
            w[0] += lin[nm5 < GRID[0]].sum()
            w[-1] += lin[nm5 > GRID[-1]].sum()
            res[status][ch] = w / w.sum()
    vis = np.array(obs["v"]) * np.array(ill["A"])
    res["visual"] = vis / vis.sum()
    return res


def xyz(obs, spd):
    spd = np.array(spd)
    v = np.array([np.dot(spd, obs[k]) for k in "xyz"])
    return v / v[1]


FAILS = []


def check(ok, msg):
    print(("ok    " if ok else "FAIL  ") + msg)
    if not ok:
        FAILS.append(msg)


def compare_cie(folder, obs, ill):
    def col(name, c):
        t = np.genfromtxt(Path(folder) / f"{name}.csv", delimiter=",")
        d = {int(r[0]): r[c] for r in t}
        return np.array([d[w] for w in GRID])

    pairs = [(obs["x"], "CIE_xyz_1931_2deg", 1), (obs["y"], "CIE_xyz_1931_2deg", 2),
             (obs["z"], "CIE_xyz_1931_2deg", 3), (obs["v"], "CIE_sle_photopic", 1),
             (ill["A"], "CIE_std_illum_A_1nm", 1), (ill["D50"], "CIE_std_illum_D50", 1),
             (ill["D55"], "CIE_illum_D55", 1), (ill["D65"], "CIE_std_illum_D65", 1),
             (ill["F2"], "CIE_illum_FLs", 2), (ill["F11"], "CIE_illum_FLs", 11),
             (ill["LED-B3"], "CIE_illum_LEDs", 3), (ill["S0"], "CIE_illum_Dxx_comp", 1),
             (ill["S1"], "CIE_illum_Dxx_comp", 2), (ill["S2"], "CIE_illum_Dxx_comp", 3)]
    worst = max(np.abs(np.array(a) - col(n, c)).max() for a, n, c in pairs)
    check(worst < 1e-12, f"JSON equals CIE CSV files (max abs diff {worst:.1e})")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cie-dir")
    args = ap.parse_args()
    obs, ill, den = (json.loads((DATA / f"{n}.json").read_text())
                     for n in ("observer", "illuminants", "densitometry"))

    for name, d in (("observer", obs), ("illuminants", ill), ("densitometry", den)):
        check(d["nm"] == GRID.tolist(), f"{name}: grid 380..730 step 5 ({len(d['nm'])} points)")
    for k in ("x", "y", "z", "v"):
        check(len(obs[k]) == len(GRID) and min(obs[k]) >= 0, f"observer {k}: length, non-negative")

    sums = {k: sum(obs[k]) for k in "xyz"}
    print("      sum xbar, ybar, zbar (5 nm): " + ", ".join(f"{sums[k]:.6f}" for k in "xyz"))
    check(abs(sums["y"] * 5 - 106.857) < 0.01,
          f"integral of ybar = {sums['y'] * 5:.4f} nm (CIE 360..830: 106.857)")
    check(np.allclose(obs["y"], obs["v"], atol=0, rtol=1e-12), "ybar == V(lambda)")
    peak = int(GRID[int(np.argmax(obs["v"]))])
    check(peak == 555, f"V(lambda) peak at {peak} nm")

    print("\n      illuminant     X        Y       Z        x       y      dx        dy  (Y = 100)")
    for name, ref in PUBLISHED_XY.items():
        X, Y, Z = xyz(obs, ill[name]) * 100
        x, y = X / (X + Y + Z), Y / (X + Y + Z)
        print(f"      {name:8s} {X:9.4f} {Y:8.4f} {Z:8.4f}  {x:.4f}  {y:.4f}  "
              f"{x - ref[0]:+.5f}  {y - ref[1]:+.5f}")
        check(abs(x - ref[0]) < XY_TOL and abs(y - ref[1]) < XY_TOL,
              f"{name}: white point within {XY_TOL} of published")

    # daylight model: x_D(T), M1, M2 rebuild D50/D55/D65 from S0..S2
    print()
    for name, nominal in (("D50", 5000), ("D55", 5500), ("D65", 6500)):
        T = nominal * 1.4388 / 1.4380
        xd = -4.6070e9 / T**3 + 2.9678e6 / T**2 + 0.09911e3 / T + 0.244063
        yd = -3 * xd**2 + 2.87 * xd - 0.275
        M = 0.0241 + 0.2562 * xd - 0.7341 * yd
        m1 = round((-1.3515 - 1.7703 * xd + 5.9114 * yd) / M, 3)
        m2 = round((0.0300 - 31.4424 * xd + 30.0717 * yd) / M, 3)
        s = np.array(ill["S0"]) + m1 * np.array(ill["S1"]) + m2 * np.array(ill["S2"])
        err = np.abs(s - ill[name]).max()
        check(err < 1e-3, f"{name} from S0,S1,S2 (M1={m1}, M2={m2}): max diff {err:.5f}")
    wl = GRID.astype(float)
    a = 100 * (560 / wl) ** 5 * np.expm1(1.435e7 / (2848 * 560)) / np.expm1(1.435e7 / (2848 * wl))
    err = np.abs(a - ill["A"]).max()
    check(err < 1e-3, f"A from Planck formula: max diff {err:.5f}")

    print()
    W = derive_densitometry(obs, ill)
    for status in ISO_STATUS:
        for ch in "rgb":
            w = np.array(den[status][ch])
            peak = int(GRID[w.argmax()])
            mean = float(np.dot(GRID, w))
            half = GRID[w >= w.max() / 2]
            check(np.allclose(w, W[status][ch], rtol=1e-7, atol=1e-12) and abs(w.sum() - 1) < 1e-7
                  and abs(peak - PEAKS[status][ch]) <= 5,  # cubic may peak between 10 nm samples
                  f"{status} {ch}: peak {peak} nm, mean {mean:.1f} nm, "
                  f"half-max {half[0]}..{half[-1]} nm, sum {w.sum():.8f}")
    w = np.array(den["visual"])
    check(np.allclose(w, W["visual"], rtol=1e-7, atol=1e-12) and abs(w.sum() - 1) < 1e-7,
          f"visual: peak {int(GRID[w.argmax()])} nm, sum {w.sum():.8f}")
    # independent check of the transcription and of V(lambda)*A against ISO Table 2
    idx = {int(n): i for i, n in enumerate(GRID)}
    prod = np.array(obs["v"]) * np.array(ill["A"])
    pk = prod[idx[570]]
    diff = max(abs(np.log10(prod[idx[n]] / pk) + 5 - v) for n, v in ISO_VISUAL.items() if n in idx)
    check(diff < 2e-3, f"visual: log10(V*A) matches ISO 5-3 Table 2 (max diff {diff:.4f})")

    if args.cie_dir:
        compare_cie(args.cie_dir, obs, ill)

    print(f"\n{len(FAILS)} failed")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
