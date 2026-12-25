# Printer research: Canon SELPHY CP1500

Machine-readable data: [`data/printers/canon-selphy-cp1500.json`](../../data/printers/canon-selphy-cp1500.json). Researched 2026-12-24. Nothing here was tested on a physical printer by this project. Values marked **(est.)** are estimates.

## 1. Engine

- Dye-sublimation thermal transfer, yellow, magenta, cyan ribbon panels plus a clear overcoat [1].
- 300 x 300 dpi, 256 gradations per colour [1]. Continuous tone: no halftone screen, so simulated grain is not broken up by dithering. Thermal spread between neighbouring heater elements softens fine detail **(est.)**; the simulator should not expect single-pixel grain to survive fully.
- Speed (glossy / semi-gloss, satin): postcard 41 / 56 s, L 35 / 47 s, card 23 / 30 s [1]. Cassette holds 18 sheets [3].
- Finishes: glossy (default), semi-gloss, satin. These are overcoat textures, not different paper [4].

## 2. Paper kits and sizes

| Kit [2] | Size | Sheet before tearing [1] | Finished [1] | Prints | Note |
|---|---|---|---|---|---|
| KP-36IP | Postcard | 100 x 177 mm | 100 x 148 mm | 36 | |
| KP-108IN | Postcard | 100 x 177 mm | 100 x 148 mm | 108 | |
| RP-54 / RP-108 / RP-1080V | Postcard | 100 x 177 mm | 100 x 148 mm | 54 / 108 / 1080 | |
| KL-36IP (also 3-pack) | L | 89 x 148 mm | 89 x 119 mm | 36 (108) | L adapter in cassette |
| KC-36IP | Card | 83 x 86 mm | 54 x 86 mm | 36 | cassette PCC-CP400 |
| KC-18IF | Card, full label | | 54 x 86 mm | 18 | cassette PCC-CP400 |
| KC-18IL | Card, 8 labels | | 22 x 17.3 mm each | 18 sheets | cassette PCC-CP400 |
| KC-18IS | Card, square label | | 54 x 54 mm | 18 | cassette PCC-CP400 |

Availability varies by region [2].

## 3. Printable area and pixels

`px = round(mm / 25.4 * 300)`. 300 dpi is the only resolution the printer advertises [7].

| Size | Borderless visible area | px | Bordered via AirPrint/IPP [7] | px | Bordered from card/USB [6] |
|---|---|---|---|---|---|
| Postcard | 100 x 148 mm | 1181 x 1748 | 95.0 x 140.6 mm (margins 2.5 side, 3.7 end) | 1122 x 1661 | 91.3 x 121.7 mm |
| L | 89 x 119 mm | 1051 x 1406 | 84.0 x 112.2 mm (2.5, 3.4) | 992 x 1325 | not published on the pages read |
| Card | 54 x 86 mm | 638 x 1016 | 49.0 x 73.2 mm (2.5, 6.4) | 579 x 865 | 49.9 x 66.6 mm |

The card/USB bordered figures have a 4:3 aspect ratio, so they are probably the size of a 4:3 camera image inside the border, not the maximum area **(est.)**.

### Borderless overscan (postcard)

The printer enlarges the image past the card and the excess is lost.

- Over USB, the Gutenprint 5.3.5 driver sends borderless postcard as a **1248 x 1872 px** grid = 105.7 x 158.5 mm on the 100 x 148 mm face; the excess lands on the tear-off tabs [8]. The author checked the loss only roughly on one ruler sheet.
- Nominal loss if centred: `(105.7 - 100) / 2 = 2.83 mm` per side, `(158.5 - 148) / 2 = 5.25 mm` per end.
- Trims measured on one CP1500 (print route not stated) [9], in mm of a 150 x 100 mm canvas: ends 4.5 and 5.5, sides 2.1 and 2.7. Assuming the canvas is scaled onto that grid (`x 1.057`, inference): ends 4.8 and 5.8, sides 2.2 and 2.9. The end total (10.6) matches the grid geometry (10.5); the side total (5.1) is close (5.7). The loss is therefore slightly off-centre and probably unit dependent.

Grid size from the data file: `grid_px = round((printMm + overscan_a + overscan_b) / 25.4 * 300)`, giving 1248 x 1872.

Recommended export **(est.)**:

- Card / USB flash drive route: 1248 x 1872 JPEG, picture composed for the central 1181 x 1748, image content bled into the margin. A 2:3 file should fill that grid; this is an inference from [8] and [9], not a test. Canon warns that computer-edited images may not display or print correctly [5], and [9] can copy camera Exif data into its files for printers that reject them: test a generated JPEG first.
- AirPrint / Mopria / app route: page 100 x 148 mm (1181 x 1748); keep important content at least 4 mm from the sides and 6 mm from the ends until a calibration print is measured. The OS print path may scale once more; the printer's IPP `print-scaling` default is `auto` (also `fill`, `fit`, `none`) [7].
- Provide a calibration target (ruler lines 1 to 7 mm from each edge) and store four per-user trim values.

L and card overscan are **not verified**; the data file scales them from the postcard.

## 4. Colour behaviour

- The IPP interface accepts `image/urf`, `image/jpeg`, `image/pwg-raster`; URF raster is sRGB or grey 8-bit, PWG raster is listed as `rgb_8`; rendering intents `relative`, `relative-bpc` [7]. No PDF. **Work in sRGB and gamut-map in the app.**
- No colour-management-off mode is documented; assume any profile sits on top of Canon's internal tables **(est.)**.
- No Canon-published ICC profile was found. Two third-party profiles exist; neither should be bundled with this project without permission. farbenwerk [10] (CP1500) is free for own prints, allows redistribution or software integration only by agreement, and is meant for computer printing, not phones. The Zygomatic sample [11] was measured on a CP1200; its author calls CP models up to the CP1300 identical (the CP1500 is not covered) and its readme grants rights only for purchased profiles.
- Image Optimize adjusts brightness and contrast per image [4]. A content-dependent correction cannot be profiled or predicted, and it would undo the simulated tone curve. Recommendation: **off**. Sources disagree: farbenwerk says off, also for computer prints [10]; Zygomatic Color got better results with it on for its CP1200 profile [11].

### Figures derived from the two profiles (est.)

Method: this project evaluated the profiles' device-to-Lab tables (LittleCMS, D50, colorimetric intents). Gamut volume is the volume of the closed Lab surface of the device RGB cube; coverage is a Monte Carlo point-in-solid test with about 7,000 points inside sRGB (sRGB volume 833,000). Gamut figures are media-relative (paper white mapped to white); with absolute colorimetry the volume ratio is about 0.56 and coverage about 50 to 52 %. These are model values from third-party fits (165 patches for [10]), not measurements by this project.

| Quantity | farbenwerk, CP1500 [10] | Zygomatic, CP1200 [11] |
|---|---|---|
| Paper white, absolute L\*, a\*, b\* | 94.9, 1, -3 | 95.3, 0, -1 |
| Black, absolute L\*, a\*, b\* | 11.8, -4, -13 | 13.3 to 13.5, -1, -2 |
| Visual density of black, `D = -log10(((L*+16)/116)^3)` | 1.86 | 1.78 to 1.79 |
| Gamut volume / sRGB | 0.64 | 0.62 |
| Share of sRGB reproducible | 56 to 57 % | 57 to 58 % |
| Share of printer gamut outside sRGB | 11 to 12 % | 7 to 9 % |

Printed grey without any profile, media-relative L\* (sRGB reference in the last row):

| input code | 0 | 32 | 64 | 96 | 128 | 160 | 192 | 224 | 255 |
|---|---|---|---|---|---|---|---|---|---|
| farbenwerk | 13.3 | 18.8 | 33.3 | 47.8 | 62.0 | 76.1 | 87.5 | 97.3 | 100 |
| Zygomatic | 14.9 | 18.0 | 29.8 | 44.3 | 58.8 | 69.8 | 80.0 | 89.8 | 100 |
| sRGB | 0 | 12.3 | 27.1 | 40.7 | 53.6 | 65.9 | 77.7 | 89.2 | 100 |

Reading: midtones print lighter than sRGB and the deepest shadows compress into a black of about L\* 13 to 15 (media-relative). For a soft proof without a user profile, use the mean of the two curves and mark the preview as approximate. Largest gamut losses are saturated blue, then magenta and green; yellow nearly fits.

## 5. Connecting and printing

| Route | Android | Notes |
|---|---|---|
| SELPHY Photo Layout (Wi-Fi) | yes (Android 13 to 17, iOS 17, 18, 26) | JPEG, PNG, HEIF; "Photos" prints the unmodified photo [12]; connect via the QR code on the printer [17] |
| Mopria Print Service (Wi-Fi) | yes [13] | has a Borderless toggle (2022 user report [7]) |
| AirPrint | iOS, iPadOS, macOS [14] | printing only from apps that show print options |
| USB-C cable | computers and PictBridge cameras [15] | not a documented phone path; Windows 10 needs 22H2+ [6]; IPP-over-USB via Linux `ipp-usb` fails [8] |
| SD card (mini/micro with adapter) | via card | Exif JPEG only [5] |
| USB-C flash drive | via drive | FAT/exFAT, Exif JPEG, long side up to 35,000 px [1][5] |

Wi-Fi is 2.4 GHz 802.11b/g, direct or via router [1]. Card and USB-drive printing is the only route where Canon documents that the printer's print settings apply [4], which makes it the reproducible reference path.

Web app: do not rely on `window.print()` for colour or geometry (browser scaling and margins are outside the app's control, untested **(est.)**). Offer a file download or the Web Share sheet with an exactly sized sRGB JPEG.

## 6. Settings to switch off

Setup > Print settings [4]: Image Optimize **Off** (default On), Brightness 0, Color Adjustment 0, Filter Off, Smooth Skin Off, Correct Red-Eye Off, Date Off, File Number Off, Page Layout 1-up. Setup > Printer Setup > Keep Print Settings **On** (set per item), otherwise settings reset at power off [16][4].

## Recommended defaults

| Value | Default | Unit | Range / alternatives | Source |
|---|---|---|---|---|
| Resolution | 300 | dpi | only value | [1][7] |
| Colour space of output file | sRGB, 8-bit | | | [7] |
| File type (card/USB route) | JPEG with Exif | | | [5] |
| Postcard finished size | 100 x 148 | mm | | [1] |
| Postcard visible pixels | 1181 x 1748 | px | computed | [1][7] |
| Postcard borderless USB grid | 1248 x 1872 | px | Gutenprint driver | [8] |
| Overscan, sides (each) | 2.83 **(est.)** | mm | 2.2 to 2.9 | [8][9] |
| Overscan, ends (each) | 5.25 **(est.)** | mm | 4.8 to 5.8 | [8][9] |
| Safe margin sides / ends | 4 / 6 **(est.)** | mm | until calibrated | derived from [8][9] |
| Paper white | L\* 95 **(est.)** | CIELAB | 94.9 to 95.4 | [10][11] |
| Black point | L\* 12.5 **(est.)** | CIELAB | 11.8 to 13.5 | [10][11] |
| Image Optimize | Off | | On/Off | [4][10][11] |
| Print finish | Glossy | | semi-gloss, satin | [4] |

## Open points

- Test on a real unit: borderless scaling per route, whether Image Optimize affects Wi-Fi jobs, embedded ICC handling on card/USB, L and card overscan.
- IPP attributes come from firmware 1.0.1.0 [7]; newer firmware may differ. The same printer answers a `media-col-database` request with an internal error [7].

## Sources

Canon manual = CP1500 Advanced User Guide.

1. Canon manual, Specifications: https://cam.start.canon/en/P001/manual/html/UG-07_Reference_0070.html
2. Canon manual, Ink and Paper: https://cam.start.canon/en/P001/manual/html/UG-00_Before_0040.html
3. Canon manual, Loading the Paper Cassette: https://cam.start.canon/en/P001/manual/html/UG-01_Preparations_0030.html
4. Canon manual, Print Settings: https://cam.start.canon/en/P001/manual/html/UG-06_Set-up_0020.html
5. Canon manual, Compatible Cards: https://cam.start.canon/en/P001/manual/html/UG-02_Print_Card_0020.html
6. Canon India specification: https://in.canon/en/consumer/selphy-cp1500/specification
7. OpenPrinting cups-filters issue 492, attribute dumps: https://github.com/OpenPrinting/cups-filters/issues/492
8. awkent01/selphy-cp1500-pi (README; tested on a CP1500): https://github.com/awkent01/selphy-cp1500-pi
9. osrim/selphy, CLI documentation (MIT): https://github.com/osrim/selphy/blob/HEAD/docs/cli.md
10. farbenwerk ICC profile: https://www.farbenwerk.com/en/blogs/news/canon-selphy-cp1500-icc-profile
11. Zygomatic Color sample profile: https://zm-color.com/post/2020/05/13/for-canon-selphy-cp-series-sample-icc-profile/
12. Canon SELPHY Photo Layout: https://app.ssw.imaging-saas.canon/app/en/spl.html
13. Canon manual, Mopria: https://cam.start.canon/en/P001/manual/html/UG-03_Print_Wi-Fi_0040.html
14. Canon manual, AirPrint: https://cam.start.canon/en/P001/manual/html/UG-03_Print_Wi-Fi_0030.html
15. Canon manual, USB connection: https://cam.start.canon/en/P001/manual/html/UG-05_Print_USB_0010.html
16. Canon manual, Printer Setup: https://cam.start.canon/en/P001/manual/html/UG-06_Set-up_0030.html
17. Canon manual, Using SELPHY Photo Layout: https://cam.start.canon/en/P001/manual/html/UG-01_Preparations_0050.html
