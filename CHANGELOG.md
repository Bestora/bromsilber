# Changelog

What changes for the people using bromsilber. Versions are tags (`v0.1.0`); the web app is always the newest state of `main`.

## Unreleased

### Added

* Classic films, fitted to the data sheets of their makers. Colour negative: Kodak Gold 100, Fujifilm
  Superia 100, 200, X-TRA 800 and 1600, Pro 800Z, Agfa Ultra 100, Konica Centuria Super 100 and 400 and Impresa 50. Slides: Kodachrome 25
  and 200, Ektachrome 64, E100G, E100VS and E200, Fujifilm Provia 400X and Sensia 100, Agfachrome RSX II 100. Black and white: Kodak Tri-X
  Pan, Plus-X 125, Technical Pan and High-Speed Infrared, Agfapan APX 25, 100 and 400, Fujifilm Neopan 400, 1600 and 100 Acros, ORWO UN 54.
  Cinema: Kodak Vision 500T 5279, Vision 250D 5246, EXR 50D 5245, Plus-X 5231, and CineStill 800T and 50D made from Vision3. Instant:
  Polaroid 600, 669, 667, 664 and 55 with its negative.
* The film shelf opens with a board of classics. Instant film and the films we invented have boards of their own.
* The edge of the film carries what is on real film: the maker's lettering, frame numbers, and the DX barcode on colour and black and white
  negatives. In the app and in the pictures for Instagram.
* Pictures for Instagram stories and posts: film lying over your photo, one frame on a light table, a print with the edge of a filed-out
  carrier, or the photo alone, with a title if you like. Drag the photo to choose the crop. The watermark is the address of the app and can
  be switched off.
* Lamps in finished pictures (JPEG, and HEIC in Safari) get their brightness back, so that they glow on film. The Expose station has a
  control for it. Night photos in Ultra HDR bring that light with them, and it is used.
* The About dialog shows the licences and notices of everything that ships with the app.
* A shared link to the app now shows a picture and a description.

### Changed

* The lab scan keeps the contrast of each film. Before, every colour negative came out with the same grey scale.
* Slides follow the current film model: more colour, no blue cast. Grain follows the published granularity of each film, and a small preview
  is no grainier than the large picture.
* Black and white film: silver per crystal goes with its size, so grain no longer grows too fast with density.
* Prints: the black of glossy paper is as deep as the densitometer read it, and a film goes on its maker's material. A cinema film leads
  to a cinema print.
* Pixel 6 and 7: their files name sRGB as the colours of the sensor. The app now uses those of a similar sensor, so colours are no longer
  pale.
* Finished pictures are no longer metered: they keep the exposure they came with.

### Fixed

* Eleven ways to lose photos, edits or queued work: reloads during an import, a second tab, a closed database, sharing into the app.
* Memory: the app keeps about half as much on the graphics processor, and says so when it runs out instead of showing a black picture.
* Damaged files no longer hang or crash the app. Grey ICC profiles are read.
* ET-8550: thick art board keeps clear of the part the printer cannot reach. SELPHY guide for Windows 11.
* Phones held sideways, iPhones and narrow screens: nothing hides behind notch, home indicator or edge.

### Security

* The page carries the content security policy of the desktop program: it loads and contacts nothing but the app's own files.

## 0.1.0

The first version.

* Film simulated crystal by crystal: exposure, halation, development with its edge effects, dye clouds and silver.
* 67 films, 59 of them fitted to data sheets; papers and print films; scanners and developers.
* RAW files (CR3, DNG and most others through LibRaw), JPEG, and HEIC in Safari.
* Darkroom, microscope, light table and an emulsion lab to build your own film.
* Printing at exact sizes, soft proof, contact sheets and printer calibration.
* Web app for phones and computers that works offline, desktop program for Windows, macOS and Linux, and a command line.
