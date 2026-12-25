"""Simulated characteristic curves over the published ones, nine films per sheet.

    plot.py <output directory> <report.json> ...
"""
import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

COLOURS = {3: ["#c62828", "#2e7d32", "#1565c0"], 1: ["#212121"]}


def draw(axes, report):
    quality = report["quality"]
    for published, simulated, colour in zip(quality["published"], quality["simulated"], COLOURS[len(quality["published"])]):
        axes.plot(quality["logH"], published, color=colour, linewidth=4, alpha=0.3)
        axes.plot(quality["logH"], simulated, color=colour, linewidth=1)
    axes.set_title(f"{report['id']}  rms {quality['rms']:.3f}", fontsize=9)
    axes.set_xlabel("log H (lux s)", fontsize=8)
    axes.set_ylabel("density", fontsize=8)
    axes.tick_params(labelsize=7)
    axes.grid(alpha=0.3)


def main(out, files):
    reports = [json.loads(Path(f).read_text()) for f in files]
    for sheet in range(0, len(reports), 9):
        figure, grid = plt.subplots(3, 3, figsize=(13, 10))
        for axes, report in zip(grid.flat, reports[sheet:sheet + 9]):
            draw(axes, report)
        for axes in grid.flat[len(reports[sheet:sheet + 9]):]:
            axes.axis("off")
        figure.suptitle("thick: published, thin: simulated")
        figure.tight_layout()
        figure.savefig(Path(out) / f"curves-{sheet // 9 + 1:02d}.png", dpi=100)
        plt.close(figure)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
