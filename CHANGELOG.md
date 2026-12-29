# Changelog

What changes for the people using bromsilber. Versions are tags (`v0.1.0`); the web app is always the newest state of `main`.

## Unreleased

### Added

* **Find a film** without knowing any. 211 boxes are hard to choose from, so the app asks like an optician: your photo on two films, better like this, or
  like this? The two pictures always look clearly different, and a word or two say how. The better one stays, a new one takes the place of the other, and
  after four to eight answers you have a film, and five others to choose from. Names are only told at the end. It is in the Film station and on top of the
  film shelf.
* The film shelf can show your photo on every film instead of the boxes, like a contact sheet. Only what is on screen is developed, and each picture is
  what you get when you load that film.
* A dark room is now the usual surround: only pictures, film boxes and the light table shine. The grey card and the safelight are in the settings.
* The first page shows what the app does: three strips of film with pictures it has developed itself.
* Every film comes in the size it was mainly sold in: cinema film as Super 35, Verichrome Pan and Tri-X 320 as roll film, Ektapan as sheet film, films
  for Super 8 as Super 8. Another size can still be chosen, and then it stays. Roll film and sheets have no holes, on the strip and in pictures for
  Instagram.
* 144 more films, 211 in all, fitted to the data sheets of their makers:
  * Slides: Kodachrome 25 and 200, Ektachrome 64, 100 (EPN), 100 Plus, 400X, P1600, E100G, E100VS, E200 and, for lamp light, 64T, 160T and 320T;
    Elite Chrome 100, Extra Color, 200 and 400; Fujifilm Velvia 100F, Provia 400F and 400X, Sensia 100, 200 and 400, T64 and 64T; Agfachrome RSX II
    50, 100 and 200; Konica Chrome R-100 and Centuria.
  * Colour negative: Kodak Portra 160 and 400 in NC and VC, 100T, Pro 100T, Royal Gold 25 to 1000, Ektapress, Supra, Ultra Color, Elite Color, High
    Definition and Gold 100; Fujifilm Superia 100, 200, X-TRA 800 and 1600, Pro 800Z, NPZ 800 and True Definition 400; Agfacolor Optima 100, 200 and
    400, Portrait 160 and Ultra 100; Konica Centuria, VX, Impresa and Professional 160.
  * Black and white: Kodak Tri-X Pan, Tri-X 320, Plus-X 125, Verichrome Pan, Ektapan, Technical Pan, High-Speed Infrared, BW400CN, T400CN and Portra
    400BW; Agfapan APX and Scala; Fujifilm Neopan 400, 1600 and 100 Acros; Rollei Infrared, Superpan, Retro 400S, Ortho 25 and Pan 25; Bergger Pancro
    400; Foma Retropan and Fomapan R; ORWO UN 54 and N 75; Kodak's reversal films for the cinema.
  * Cinema: Kodak Vision, Vision2 and EXR, Fujifilm F and Eterna, and CineStill 800T and 50D made from Vision3.
  * Instant: Polaroid 600, 690, 669, 64T, 52, 53, 55, 664, 665, 667 and 72, two of them with their negatives.
* Film boxes have a lid and a side and stand on boards. The film shelf opens with a board of classics. Instant film and the films we invented have
  boards of their own, and the names on top lead from board to board.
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

* Small test pictures of your photo are ready two to four times as fast.
* Slides open as a scan, bright as from a lab. Before, they opened as on a light table, which looks dark and dull on a screen; that view is still there.
* Colours of all films are closer to what real film sees. A camera gives three numbers, a film layer sees every wavelength; the spectrum put in between
  is now the flattest one that has that colour, except in deep red, where film looks and the eye does not: skin, wood and earth get brighter there,
  leaves are dark. Against 36 measured plants the error went from a quarter of a stop to nothing. Greens are as lush as each film makes them, skies
  lose their turquoise tint.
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

* Text fields no longer lose what is being typed when a result comes in at the same moment: names, descriptions and edge print in the emulsion lab,
  and own paper sizes.
* Saving a very small photo with "Every crystal" takes seconds instead of minutes. Where more than 20,000 crystals lie on a pixel, they are calculated
  together, and the app says so.
* A small photo shown larger than it is took minutes, because every single crystal was drawn. It takes less than a second now.
* Gold 100 was far too grainy, and the skin of ProImage 100 too red: numbers of their data sheets were read wrongly.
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
