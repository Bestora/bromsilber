# Small Xiaomi photo printers

Research date: December 2026. Machine-readable data: `data/printers/xiaomi-*.json`.
"(est.)" marks an estimate. Bracketed numbers refer to the source list.

## 1. Models and how to tell them apart

Two different technologies share almost the same names. In particular, "Portable Photo Printer **1S**" (pocket, ZINK) and "**Instant** Photo Printer 1S" (desktop, dye sublimation) are unrelated devices.

| Model (JSON id suffix) | Model code | Technology | Paper (mm) | dpi | Link | How to recognise it |
|---|---|---|---|---|---|---|
| Mi Portable Photo Printer (`portable-photo-printer`) | XMKDDYJ01HT [15] | ZINK | 50×76 sticker | 313×400 | BLE 5.0 | Battery, **Micro-USB**, about 181 g [1] |
| Portable Photo Printer 1S (`portable-photo-printer-1s`) | MJKDDYJ02HT [3] | ZINK | 50×76 sticker | 313×512 | BT 5.2 | **USB-C**, 180 g, 124×82×22 mm, no cartridge, orange Smart Sheet [2][4] |
| Portable Photo Printer Pro (`portable-photo-printer-pro`) | KDRSHDY03HT [6] | Dye sublimation | 50×76 | 313×313 | BT 5.2 | **Ribbon cartridge**, 308 g, 142.5×86.8×26.8 mm, USB-C [5][7] |
| Mijia Photo Printer, 1st gen (`mijia-photo-printer`) | ZPDYJ01HT (third-party listing, unconfirmed [16]) | Dye sublimation | 100×148 | 300 | Wi-Fi 2.4 GHz | Mains-powered desktop unit, about 1.2 kg, 6 in only [13][18] |
| Instant Photo Printer 1S / 1S Set (`instant-photo-printer-1s`) | ZPDYJ03HT [9] | Dye sublimation | 100×148, 86×102 | 300 | Wi-Fi 2.4 GHz, hotspot | 1.2 kg, 194×124.6×83.6 mm, direct-connection button [8][9] |
| Mijia Instant Photo Printer 2 (`mijia-instant-photo-printer-2`) | unknown | Dye sublimation, YMC or YMCK | 100×180 (prints 100×148 or 2× 74×100), 86×102 | 300 | BT 5.2 | 199×126.6×85.7 mm, USB-C data port, no Wi-Fi [11][12] |

Chinese names: 小米口袋照片打印机 (first ZINK model) [19], 米家口袋照片打印机 1S and Pro [20], 米家桌面照片打印机 2 [14]. The label on the device or box settles the question. A search found no further models up to December 2026 (colour and gift-box variants aside; not exhaustive).

## 2. Technology

**ZINK** (zero ink): colourless yellow, magenta and cyan dye layers inside the paper are activated by the print head with different temperature and time combinations, in one pass [17]. There is no black layer. The Mi model and the 1S use an orange calibration sheet from each paper pack [1][4] (first model: see the overview and FAQ under [1]).

**Dye sublimation** (dye diffusion): the paper passes the head once per colour (Y, M, C) and once more for a clear protective laminate [13]. Each dot takes 256 heat levels [6][7][8], so tone is continuous and needs **no halftoning**. The Printer 2 adds a black panel with the 4-colour 6 in pack; the maker states a maximum black optical density of 2.34 [11].

## 3. Geometry

```
px        = round(mm × dpi / 25.4)
pitch     = 25.4 mm / dpi                  84.7 µm at 300 dpi, 81.2 µm at 313 dpi
M         = max(long_print / long_frame, short_print / short_frame)   (fill, no border)
film_px   = pitch / M                      film detail that one printer pixel covers
f_Nyquist = dpi / 25.4 / 2                 5.9 lp/mm at 300 dpi
```

For a 36×24 mm frame:

| Print (mm) | Export raster (px) | M | Film area per pixel | Fill crop |
|---|---|---|---|---|
| 100×148 | 1181×1748 | 4.17 | 20 µm | 1 mm at each short edge |
| 74×100 | 874×1181 | 3.08 | 27 µm | 11 mm of the long side in total |
| 86×86 | 1016×1016 | 3.58 | 24 µm | one third of the frame length |
| 50×76 | 616×937 | 2.11 | 38 µm | 0.33 mm on each long edge |

Consequence for the simulator: grain structure below these film sizes cannot survive the print. Render from the crystal model, then downsample to the printer raster with an area or Lanczos filter in linear light. Do not let the app or the OS do the resampling.

The ZINK raster is anisotropic (about 616×1197 at 313×400 and 616×1532 at 313×512, est.). The apps take ordinary images, so export square pixels. Xiaomi asks for more than 960×640 on the ZINK 1S [4] and at least 1040×1560 on the Pro [7]. Both are above 616×937, so hand the app 1232×1874 (twice the raster; est., the app's resampling is undocumented). This is the one exception to "do not let the app resample".

## 4. Borderless and overscan

- All models are treated as borderless at the finished size (partly inferred; the ZINK 1S app offers an explicit "no border" option [4]). The 6 in paper of the 1st gen has perforated strips that are torn off [13] (1S presumably the same, est.); the Printer 2 sheet is 100×180 mm for a 100×148 mm picture [11]. The Pro sheet also has a perforated part [7].
- **Xiaomi publishes no overscan figure.** Every `overscanMm` value in the JSON is an estimate.
- Only hard clue: the 1S Windows driver defines the 6 in page as 4×6 in = 1200×1800 px at 300 dpi [10]. That is 1.6 % wider and 3.0 % longer than 100×148 mm. If that raster is printed 1:1 on the sheet, 0.8 mm per long edge and 2.2 mm per short edge are lost (est.). The head has 1280 elements [8], 108 mm at 300 dpi, so it can bleed past the 100 mm paper.
- The 3 in driver page is 900×900 px (76.2 mm) [10], while the successor states 86×86 mm printable on the same paper size [11]. Unresolved.

Calibration (do this once per printer and per transfer path, because app and AirPrint may crop differently):

1. Export a test image of exactly the raster of that path (`pxWidth × pxHeight`; 1200×1800 for the Windows driver) with labelled ticks every 0.5 mm from all four edges.
2. Print it and read the first visible tick on each side: that is `o_left, o_right, o_top, o_bottom`.
3. To keep a whole frame or border visible, place it inside the rectangle inset by `round(o × dpi / 25.4)` pixels per side and fill the rest with the border colour.

## 5. Colour

- No ICC profiles and no measured gamut volumes are published for any of these printers. Phones work in sRGB and the printer converts internally; differences between screen and print are expected by the maker [7][11].
- Send **sRGB JPEG**. PNG is also accepted; HEIF/HEIC on the ZINK 1S and the Printer 2. Do not rely on Display P3 being honoured (est.).
- Ranking (est.): maximum density Printer 2 with YMCK > three-colour dye sublimation > ZINK; colour gamut dye sublimation > ZINK. Saturated blues and greens and deep shadows are the critical areas. Xiaomi rates dye sublimation image quality above ZINK [7].
- For a soft proof: print a patch chart through the same path used later, measure it (spectrophotometer, or a calibrated scanner as a weaker substitute) and fit a 3D LUT. Keep one LUT per printer, paper and transfer path.

## 6. Getting images to the printer

| Model | Android | iOS | Windows / macOS / Linux |
|---|---|---|---|
| ZINK (both), Pro | Xiaomi Home over Bluetooth [1][2][5] | same | none |
| Printer 2 | Xiaomi Home 10.9+ [11][12] | same, iOS 11+ | none documented |
| 1st gen | Mi Home [13], WeChat mini program [18] | Mi Home or AirPrint [13][18] | wireless/AirPrint from PC [18] |
| 1S | Xiaomi Home, Mopria system print [9] | Xiaomi Home or AirPrint [9] | Windows: driver [9][10]. macOS/Linux: AirPrint/IPP (est.) |

- A web app cannot drive the Bluetooth models directly: no public protocol was found. Offer the file through the Web Share API (`navigator.share({files})`) or a download, then share it from the gallery to Xiaomi Home. Sharing from the gallery to Xiaomi Home is documented for the Pro and the Printer 2 [7][12]; for the ZINK models it is assumed.
- 1S on Windows: print a 1200×1800 file at actual size with the 1181×1748 picture centred; "fill" scaling would enlarge a 1181×1748 file by 3 % [10].
- 1S: the app is required once to join the Wi-Fi. The hotspot (hold the direct-connection button 3 s) works without a router but has no internet. The maker recommends the app for 3 in paper; Android system printing cannot print 3 in [8][9].
- Linux check for the 1S (untested): `avahi-browse -rt _ipp._tcp`, then `ipptool -tv <uri> get-printer-attributes.test`. The reply gives the real media names, margins and accepted formats; record them in the JSON.

## 7. Enhancement and sharpening to switch off

| Model | What the app can change | Setting |
|---|---|---|
| ZINK 1S | border styles, filters, brightness, sharpen, contrast, saturation, vignette, watermark [4] | no border, no filter, no watermark, all sliders at zero |
| Mi Portable | filters, templates [1] | none |
| Pro | filters, borders, templates, **watermark on by default** [6][7] | remove all, including the watermark |
| 1st gen, 1S | filters (8 on the 1S), crop, rotate [8][13] | no filter |
| Printer 2 | LUT filters, templates, watermark format, textured laminate [11] | none, glossy |

No documented automatic enhancement or sharpening was found for any model. This does not prove that the app or firmware applies none. Verify with a test image containing a grey ramp and fine line pairs.

## Recommended defaults

| Value | Default | Unit | Range | Source |
|---|---|---|---|---|
| Resolution, desktop dye sublimation | 300 | dpi | fixed | [8][11][13] |
| Resolution, pocket models (export) | 313 | dpi | head 313; ZINK feed 400 or 512 | [1][2][5] |
| Raster 6 in | 1181×1748 | px | up to 1200×1800 via Windows driver | [8][10] |
| Device raster 2×3 in | 616×937 | px | feed axis up to 1532 (ZINK) | derived from [2][5] |
| File for the app, 2×3 in | 1232×1874 | px | at least 1040×1560 (Pro), above 960×640 (ZINK 1S) | [4][7]; 2× factor est. |
| Raster square 3 in | 1016×1016 | px | 900×900 (driver) to 1016×1016 | [10][11] |
| Overscan 1S 6 in, long / short edges | 0.8 / 2.2 | mm | 0 to 3 (est.) | derived from [10] |
| Overscan, all other media | 1.0 (1st gen: 1.0 / 1.5) | mm | 0.5 to 2 (est.) | estimate |
| Safe margin for text and frame lines | 3 | mm | 2 to 4 (est.) | estimate |
| File | sRGB JPEG, quality 95 (est.) | | 90 to 100, or PNG (est.) | formats [1][5][12] |
| Extra output sharpening | off | | unsharp amount 0 to 0.5, radius 0.6 px (est.) | estimate; sharpening alters simulated grain |

## Open points

- Overscan, IPP media names and gamut need measurements on real hardware.
- The 1st gen model code comes from a single third-party listing; no code was found for the Printer 2.
- 3 in printable area of the 1S; unseparated 6 in sheet length of the 1st gen and 1S.
- Printer 2 desktop use: Chinese press mentions PCs [14], the Xiaomi FAQ describes Bluetooth to phones only [12].

## Sources

1. Xiaomi, Mi Portable Photo Printer specs: https://www.mi.com/uk/product/mi-portable-photo-printer/specs/ , overview: https://www.mi.com/uk/product/mi-portable-photo-printer/ , FAQ: https://www.mi.com/global/support/faq/details/KA-04791/
2. Xiaomi Global, Portable Photo Printer 1S specs: https://www.mi.com/global/product/xiaomi-portable-photo-printer-1s/specs/
3. Xiaomi Taiwan, Portable Photo Printer 1S specs: https://www.mi.com/tw/product/xiaomi-portable-photo-printer-1s/specs/
4. Xiaomi UK, FAQ Portable Photo Printer 1S: https://www.mi.com/uk/support/faq/details/KA-561578/
5. Xiaomi Global, Portable Photo Printer Pro specs: https://www.mi.com/global/product/xiaomi-portable-photo-printer-pro/specs/
6. Xiaomi Taiwan, Portable Photo Printer Pro specs: https://www.mi.com/tw/product/xiaomi-portable-photo-printer-pro/specs/ and overview (watermark): https://www.mi.com/global/product/xiaomi-portable-photo-printer-pro/
7. Xiaomi Global, FAQ Portable Photo Printer Pro: https://www.mi.com/global/support/faq/details/KA-587780/
8. Xiaomi Global, Instant Photo Printer 1S Set specs and overview: https://www.mi.com/global/product/xiaomi-instant-photo-printer-1s-set/specs/ , https://www.mi.com/global/product/xiaomi-instant-photo-printer-1s-set/
9. User manual 1S Set: https://m.media-amazon.com/images/I/D1uBeSrlapL.pdf ; model code also at https://www.mi.com/tw/product/xiaomi-instant-photo-printer-1s-set/specs/
10. Xiaomi Windows driver (URL from the manual; GPD file read statically, installer not executed): http://i01.appmifile.com/webfile/globalweb/drivers/Xiaomi_Photo_Printer_1S.zip
11. Xiaomi Global, Mijia Instant Photo Printer 2 specs and overview: https://www.mi.com/global/product/mijia-instant-photo-printer-2/specs/ , https://www.mi.com/global/product/mijia-instant-photo-printer-2/
12. Xiaomi Indonesia, FAQ Printer 2: https://www.mi.co.id/id/support/faq/details/KA-746055/
13. China-Gadgets hands-on, first generation: https://www.china-gadgets.de/xiaomi-mijia-foto-drucker
14. IT之家, launch of the Desktop Photo Printer 2: https://www.ithome.com/0/981/832.htm
15. Xiaomi Taiwan, Mi Portable Photo Printer specs (model code): https://www.mi.com/tw/mi-pocket-photo-printer/specs/
16. e-catalog listing (search excerpt only): https://e-catalog.co.uk/XIAOMI-MIJIA-PHOTO-PRINTER.htm
17. IEEE Spectrum, how ZINK works: https://spectrum.ieee.org/amp/zink-inkless-printing-with-colorless-color-2650252309
18. Xiaomi China, Mijia Photo Printer specs: https://www.mi.com/photoprinter/specs
19. Xiaomi China, pocket photo printer: https://www.mi.com/pocketphoto/specs
20. IT之家, Pocket Photo Printer Pro launch (also names the 1S): https://www.ithome.com/0/861/106.htm
