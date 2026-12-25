"""Plot one datasheet JSON: python -I tools/datasheets/plot.py <id> out.png"""
import json, sys, os
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../data/datasheets")
d = json.load(open(os.path.join(root, sys.argv[1] + ".json")))
col = dict(red="tab:red", green="tab:green", blue="tab:blue", visual="k", pan="k", cyan="c", magenta="m", yellow="gold", midscale="0.5", dmin="tab:orange")
fig, ax = plt.subplots(2, 2, figsize=(13, 9))
def draw(a, cs, title, xl, yl):
    for k, c in (cs or {}).items():
        if c: a.plot([p[0] for p in c], [p[1] for p in c], ".-", ms=3, lw=1.2, color=col.get(k, "k"), label=k)
    a.set_title(title); a.set_xlabel(xl); a.set_ylabel(yl); a.grid(alpha=.3)
    if a.get_legend_handles_labels()[0]: a.legend(fontsize=8)
draw(ax[0,0], d.get("curves"), "characteristic curves", "log10 H (lux s)", "density")
if d.get("iso"):
    import math; ax[0,0].axvline(math.log10(8.125/d["iso"]), color="0.6", ls="--")
draw(ax[0,1], d.get("spectralSensitivity"), "spectral sensitivity", "nm", "log10 S")
draw(ax[1,0], d.get("dyeDensity"), "dye density", "nm", "density")
draw(ax[1,1], d.get("mtf"), "MTF", "cycles/mm", "%")
if d.get("mtf"): ax[1,1].set_xscale("log"); ax[1,1].set_yscale("log")
fig.suptitle(f'{d["name"]}  ISO {d.get("iso")}  {d["kind"]}  {d["process"]}  rms {(d.get("granularity") or {}).get("rms")}'); fig.tight_layout(); fig.savefig(sys.argv[2], dpi=80)
