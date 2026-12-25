"""Convert the MIT-licensed film data of `spectral_film_lut` (© 2026 Jan Lohse) into datasheet/1 JSON.

The source files are only parsed, never executed: literals (numbers, strings, lists, dicts) are read from the syntax tree
and everything else is ignored.

Usage: python -I tools/datasheets/convert_mit.py <path to spectral_film_lut/src/spectral_film_lut/data>
"""
import ast
import json
import math
import os
import re
import sys

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../data/datasheets")
RGB = ["red", "green", "blue"]
DYES = ["cyan", "magenta", "yellow"]
FOLDERS = {
    "bw_negative_film": "bw-negative",
    "bw_print_film": "bw-paper",
    "negative_film": "color-negative",
    "print_film": "color-paper",
    "reversal_film": "color-reversal",
    "reversal_print": "color-paper",
}


class NotLiteral(Exception):
    pass


def literal(node, names):
    """Value of a literal expression. Names may refer to literals assigned earlier in the same file."""
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, (ast.List, ast.Tuple)):
        return [literal(e, names) for e in node.elts]
    if isinstance(node, ast.Dict):
        return {literal(k, names): literal(v, names) for k, v in zip(node.keys, node.values)}
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        return -literal(node.operand, names)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mult):
        a, b = literal(node.left, names), literal(node.right, names)
        return a * b
    if isinstance(node, ast.Name) and node.id in names:
        return names[node.id]
    if isinstance(node, ast.Subscript):
        return literal(node.value, names)[literal(node.slice, names)]
    raise NotLiteral(ast.dump(node)[:80])


def film_records(path):
    tree = ast.parse(open(path, encoding="utf8").read())
    names = {}
    for stmt in tree.body:
        if not isinstance(stmt, ast.Assign) or not isinstance(stmt.targets[0], ast.Name):
            continue
        value = stmt.value
        if isinstance(value, ast.Call) and getattr(value.func, "id", "") == "FilmData":
            record = {}
            for kw in value.keywords:
                try:
                    record[kw.arg] = literal(kw.value, names)
                except (NotLiteral, KeyError, IndexError, TypeError):
                    record.setdefault("_unread", []).append(kw.arg)
            yield record
        else:
            try:
                names[stmt.targets[0].id] = literal(value, names)
            except (NotLiteral, KeyError, IndexError, TypeError):
                pass


def points(d, fx=1.0, fy=1.0, nonneg=True, digits=4):
    rows = sorted((round(float(x) * fx, digits), round(float(y) * fy, 4)) for x, y in d.items())
    out = []
    for x, y in rows:
        if not out or x > out[-1][0]:
            out.append([x, max(0.0, y) if nonneg else y])
    return out


def convert(rec, kind0, folder):
    get = rec.get
    kind = "print-film" if folder == "print_film" and get("medium") == "cine" else kind0
    bw = kind.startswith("bw")
    chans = ["visual"] if bw else RGB
    curves = get("sensiometric_curve")
    if not curves or len(curves) != len(chans):
        return None
    base = get("exposure_base") or 10
    fx = math.log10(base)
    paper = kind in ("color-paper", "bw-paper", "print-film")
    process = {"color-reversal": "E-6", "color-paper": "RA-4", "print-film": "ECP-2", "bw-negative": "BW", "bw-paper": "BW"}.get(
        kind, "ECN-2" if get("medium") == "cine" else "C-41"
    )
    sheet = {
        "schema": "datasheet/1",
        "id": re.sub(r"[^a-z0-9]+", "-", rec["name"].lower()).strip("-"),
        "name": rec["name"],
        "manufacturer": get("manufacturer"),
        "kind": kind,
        "process": process,
        "iso": None if paper else get("iso"),
        "years": [get("year"), None],
        "balanceKelvin": get("exposure_kelvin") or 5500,
        "densitometry": {"status_m": "status-M", "status_a": "status-A"}.get(get("density_measure"), "visual"),
        "curves": {c: points(s, fx) for c, s in zip(chans, curves)},
        "curvesNote": f"converted from dataset, exposure base {base}, not verified",
    }
    if get("log_sensitivity"):
        sheet["spectralSensitivity"] = {
            c: points(s, nonneg=False, digits=2) for c, s in zip(["pan"] if bw else RGB, get("log_sensitivity"))
        }
    dyes = {}
    if get("spectral_density") and not bw:
        dyes.update({c: points(s) for c, s in zip(DYES, get("spectral_density"))})
    if get("d_ref_sd"):
        dyes["midscale"] = points(get("d_ref_sd"))
    if get("d_min_sd"):
        dyes["dmin"] = points(get("d_min_sd"))
    if dyes:
        sheet["dyeDensity"] = dyes
    if get("mtf"):
        mtf = get("mtf")
        sheet["mtf"] = {c: points(s, fy=100) for c, s in zip(RGB if len(mtf) == 3 else ["visual"], mtf)}
    sheet["granularity"] = {"rms": round(float(get("rms")), 3) if get("rms") else None, "printGrainIndex": None, "note": "dataset"}
    sheet["sources"] = [
        {
            "title": "spectral_film_lut dataset (MIT, © 2026 Jan Lohse), digitised from manufacturer datasheets",
            "url": "https://github.com/JanLohse/spectral_film_lut",
            "usedFor": ["curves", "spectralSensitivity", "dyeDensity", "mtf", "granularity"],
        }
    ]
    sheet["quality"] = {
        "curves": "dataset",
        "spectralSensitivity": "dataset" if get("log_sensitivity") else "missing",
        "dyeDensity": "dataset" if dyes else "missing",
        "mtf": "dataset" if get("mtf") else "missing",
        "granularity": "dataset" if get("rms") else "missing",
        "notes": get("comment") or "",
    }
    return sheet


count = 0
for folder, kind in FOLDERS.items():
    for file in sorted(os.listdir(os.path.join(SRC, folder))):
        if not file.endswith(".py") or file.startswith("__"):
            continue
        for rec in film_records(os.path.join(SRC, folder, file)):
            sheet = convert(rec, kind, folder)
            if sheet is None:
                print("skipped", file, "unread:", rec.get("_unread"))
                continue
            with open(os.path.join(OUT, sheet["id"] + ".json"), "w", encoding="utf8") as fh:
                json.dump(sheet, fh, separators=(", ", ": "), ensure_ascii=False)
            count += 1
print(count, "files written")
