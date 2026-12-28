# bromsilber on the command line

Develops RAW photos on simulated film in Node, with the same physics as the app. It runs from a checkout of the repository, without a build step:

```sh
npm install                                    # once, at the root of the repository
node packages/cli/src/bin.ts help
```

Below, `bromsilber` stands for `node packages/cli/src/bin.ts`. The package is not on npm: do not fetch something of that name from there.

It needs Node 22.18 or newer and a graphics device that WebGPU can use (Vulkan, Metal or Direct3D 12; without a GPU, Mesa's lavapipe
works, slowly).

Input: camera RAW files, DNG, TIFF and PNG. JPEG, WebP, AVIF and HEIC cannot be read here, because Node has no decoder for them.
Output: TIFF (16 or 8 bit), PNG (16 or 8 bit) or JPEG (8 bit), with colour profile and Exif data.

## Develop

```sh
# A scan on a minilab, full resolution, 16 bit TIFF
bromsilber develop IMG_0001.CR3 --film kodak-portra-400

# A quick look first
bromsilber develop IMG_0001.CR3 --film kodak-portra-400 --fast --size 1200 --type jpeg

# A whole folder, one stop over, pushed one stop, as JPEG into another folder
bromsilber develop *.CR3 --film kodak-portra-800 --ev +1 --push 1 --size 3000 --type jpeg --out developed

# Black and white: Rodinal, printed in the darkroom on grade 3
bromsilber develop IMG_0001.CR3 --film kodak-tri-x-400 --developer rodinal-1-50 --print ilford-multigrade-fb-classic --grade 3

# A slide on the light table (what slide film does by default) or in the projector
bromsilber develop IMG_0001.CR3 --film fuji-velvia-50 --view projection

# A film from the emulsion lab
bromsilber develop IMG_0001.CR3 --film my.film.json --format 6x6
```

The paths of the written files go to standard output, everything else to standard error. Existing files are never overwritten: a
second run writes `IMG_0001 Kodak Portra 400 2.tif`.

**Exposure.** The photo is metered for the film, as in the app. `--ev` is counted from that reading.

**Film format.** The whole picture, cropped or not, fills the negative. `--format` decides how large that negative is and therefore how
large the grain looks: `35mm` is the default, `6x7` is finer, `super-8` much coarser.

**Time.** A full development simulates every crystal of the frame: about 28 thousand million for Portra 400 on 35 mm, whatever the size
of the output. How long that takes depends on the graphics device; on a software rasteriser a large picture takes hours.
`bromsilber bench` measures this computer. `--fast` computes at the output size instead, like the preview of the app: grain is
drawn statistically where an output pixel holds more than 2000 crystals, and the result has 8 bit. A picture that is not larger than
the output size is developed at its own size, with statistical grain throughout. `--size` without `--fast` develops at full
resolution and then averages down.

Ctrl-C stops at once; no half-written file is left.

## Recipes

A recipe is a JSON file with everything decided for a photo. `--save-recipe` writes the one that was used next to the picture; run again,
it makes the same picture, crystal for crystal (size and file type are options of the run and not part of it).

A recipe written by hand only needs the entries it changes; options override it.

```json
{
  "filmId": "kodak-portra-400",
  "frame": { "format": "645", "crop": { "x": 0.1, "y": 0, "width": 0.8, "height": 1 } },
  "exposure": { "white": "film", "vignetteStops": 0.5 },
  "output": { "mode": "scan", "scannerId": "drum", "contrast": 1.1 }
}
```

```sh
bromsilber develop IMG_0001.CR3 --recipe portra.recipe.json --push 1
```

All entries are described in [`types/recipe.ts`](../engine/src/types/recipe.ts). A saved recipe holds the exposure that was used, so
applying it to other photos gives them the same exposure; delete `exposure.ev` to have each one metered.

## Microscope

```sh
# 60 µm around the middle of the picture: grains or dye clouds after processing
bromsilber microscope IMG_0001.CR3 --film kodak-tri-x-400 --at 0.5,0.5 --width 60

# The emulsion before development, crystals that will develop are dark
bromsilber microscope IMG_0001.CR3 --film kodak-portra-400 --width 20 --show crystals --size 2000
```

## Look things up

```sh
bromsilber films                  # also: papers, scanners, developers, printers; --json for scripts
bromsilber info IMG_0001.CR3      # what the decoder reads from the file
bromsilber film check my.film.json
bromsilber bench
```

`film check` says whether a film could exist and what a laboratory would measure on it: speed, contrast, granularity, silver, crystals.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | done |
| 1 | something failed: a photo of the run, or a film that cannot exist |
| 2 | wrong usage |
| 3 | no graphics device |
| 130 | interrupted |
