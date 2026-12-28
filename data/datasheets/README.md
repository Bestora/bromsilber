# Datasheet format (`datasheet/1`)

One JSON file per film, paper or print film: `data/datasheets/<id>.json`. It holds *measurements published by the
manufacturer*, digitised as faithfully as possible. No modelling happens here; the crystal model is fitted to these files later.

```jsonc
{
  "schema": "datasheet/1",
  "id": "kodak-portra-400",               // kebab-case, equals the file name
  "name": "Kodak Portra 400",
  "manufacturer": "Kodak",
  "kind": "color-negative",               // color-negative | color-reversal | bw-negative | bw-reversal | color-paper | bw-paper | print-film
  "process": "C-41",                      // C-41 | ECN-2 | E-6 | K-14 | RA-4 | ECP-2 | BW | instant
  "iso": 400,                             // null for papers
  "years": [2010, null],                  // introduced, discontinued (null = still made / unknown)
  "balanceKelvin": 5500,                  // illuminant the emulsion is balanced for
  "densitometry": "status-M",             // status-M | status-A | visual
  "curves": {                             // characteristic curves. x = log10 exposure in lux·seconds, y = density INCLUDING base+fog
    "red": [[-3.4, 0.22], [-3.2, 0.24]],  // colour: red, green, blue. black & white: only "visual"
    "green": [], "blue": []
  },
  "curvesNote": "exposure axis absolute | relative (shifted so that ...)",
  "curveFamily": [                        // optional: other development times, push/pull, paper grades
    { "label": "Push 1", "process": "C-41", "minutes": 3.75, "celsius": 37.8, "curves": { } }
  ],
  "spectralSensitivity": {                // x = nm, y = log10 sensitivity (reciprocal of erg/cm² for the stated density)
    "red": [], "green": [], "blue": []    // black & white: only "pan"
  },
  "dyeDensity": {                         // x = nm, y = spectral density. Leave out what the datasheet does not show
    "cyan": [], "magenta": [], "yellow": [], "midscale": [], "dmin": []
  },
  "mtf": { "red": [[2.5, 104]], "green": [], "blue": [] },   // cycles/mm, response in percent. one curve only: "visual"
  "granularity": {
    "rms": 3.7,                           // diffuse RMS granularity x1000, 48 µm aperture, at density 1.0 (null if unknown)
    "printGrainIndex": null,              // free text or number as printed
    "rmsVsLogH": { "red": [] },           // optional: x = log10 H, y = sigma_D (not multiplied by 1000)
    "note": ""
  },
  "reciprocity": [ { "seconds": 1, "stops": 0, "filter": null } ],      // exposure correction from the datasheet
  "developers": [ { "name": "D-76", "dilution": "stock", "celsius": 20, "minutes": 6.75, "iso": 400, "contrastIndex": 0.56 } ],
  "physical": {
    "baseMaterial": "acetate", "baseThicknessUm": 127,
    "antihalation": "undercoat",          // undercoat | remjet | dyed-base | none | unknown
    "emulsionThicknessUm": null,          // dry thickness of all layers if published
    "resolvingPower": { "tocLow": null, "tocHigh": null }              // line pairs/mm at 1.6:1 and 1000:1
  },
  "character": "one or two plain sentences on what the film looks like and what it is used for",
  "sources": [ { "title": "", "url": "", "usedFor": ["curves", "spectralSensitivity"] } ],
  "quality": {                            // per block: vector | raster | dataset | estimated | missing
    "curves": "vector", "spectralSensitivity": "vector", "dyeDensity": "dataset", "mtf": "raster",
    "granularity": "datasheet", "notes": ""
  }
}
```

Rules

* Points are `[x, y]`, strictly increasing in x, 15 to 60 points per curve, denser where the curve bends.
* Every number must be traceable to a source listed in `sources`. If something is not published, leave it out (or `null`)
  and say so in `quality`. Estimates are allowed only when marked `estimated` with the reasoning in `quality.notes`.
* Do not copy anything from GPL projects (spektrafilm / agx-emulsion, Negs, Filmulator, darktable, RawTherapee, G'MIC).
  Allowed: manufacturer datasheets, papers, and the MIT-licensed dataset of `spectral_film_lut` (already converted, see below).
* Files whose `sources` mention `spectral_film_lut` were converted from that dataset (MIT, © 2026 Jan Lohse).
* Check a file with `node tools/datasheets/validate.mjs <id>` and look at it with `python3 tools/datasheets/plot.py <id> out.png` (needs `matplotlib`).
