# bromsilber

**Develop your RAW photos on film that is simulated crystal by crystal.**

![A street at night on Nachtschicht 800T, a film without antihalation layer](docs/images/hero.jpg)

*Bromsilber* is German for silver bromide, the crystal that made photography possible. This app exposes your photo onto a virtual
emulsion made of billions of these crystals, develops it, and scans the negative or prints it in a virtual darkroom. There are no filters
and no LUTs. Grain, halation, contrast and colour come out of the simulation.

* **Runs on your device.** A web app for Android, iPhone, Windows, macOS and Linux. No account, no upload, works offline.
* **Reads RAW.** Canon CR3, DNG from Google Pixel and Samsung phones, and most other cameras (through LibRaw). JPEG, PNG and TIFF work, too, and
  HEIC in Safari: lamps, which a finished picture shows as plain white, get their brightness back, so that they glow on film as they should. Night
  photos in Ultra HDR bring it with them in their gain map, and then that is what is used.
* **211 films.** 201 are fitted to the data sheets of their makers: Portra, Ektar, Gold, Superia, Kodachrome, Velvia, Ektachrome, Tri-X, HP5, APX,
  Neopan, Optima, Centuria, Scala, Polaroid, Vision3 … CineStill's two are made from Kodak's Vision3, and 8 are our own. Each comes in
  the size it was mainly sold in: 35 mm, roll film, sheets, Super 35, Super 8, instant.
* **Find your film.** Too many to choose from? The app shows your photo on two films and asks which is better. After four to eight answers you have yours.
  Or look at it on all of them at once, like on a contact sheet.
* **Build your own film.** The emulsion lab shows the film as a cross-section to scale. Change crystals, layers, dyes and chemistry,
  and see the result at once. Films are small JSON files that you can share.
* **Zoom until you see the crystals.** The microscope shows the very crystals the picture is made of.
* **Print it.** Exact sizes for the Canon SELPHY CP1500, Epson ET-8550 and small Xiaomi printers, soft proof, contact sheets, and a printer
  calibration that needs only a scanner or a good camera.
* **Share it.** Pictures for Instagram stories and posts: the film lying over your photo, one frame on a light table, a print with a filed-out
  border, or the photo alone, with a title if you like. The watermark is just the address of this app, and it can be switched off.

![Canon R5 on Portra 400, Galaxy S23 on Velvia 50, Pixel 8 Pro on Tri-X printed on fibre paper](docs/images/films.jpg)

![The darkroom: a street at night on CineStill 800T](docs/images/app.jpg)

![The film shelf: 211 films on boards, from the classics to films we invented](docs/images/shelf.jpg)

![The film shelf as a contact sheet: a photo from a Galaxy S23 on every film](docs/images/contact-sheet.jpg)

![Find a film: the photo on two films, better like this or like this? At the end a film, and five others to choose from](docs/images/finder.jpg)

![The first page: strips of film with pictures the app has developed](docs/images/start.jpg)

![For Instagram: a story with film lying over the photo, an upright photo as one frame of film, and a print on white paper](docs/images/instagram.jpg)

## Use it

Open **https://bestora.github.io/bromsilber/** and drop a RAW file into it, or start with the sample scene.
How to install it and what your device needs: [docs/INSTALL.md](docs/INSTALL.md). Android: [docs/ANDROID.md](docs/ANDROID.md).

There is a command line, too ([packages/cli](packages/cli/README.md)). It runs from a checkout with Node 22.18 or newer:

```sh
git clone https://github.com/Bestora/bromsilber.git && cd bromsilber
npm ci
node packages/cli/src/bin.ts develop IMG_1234.CR3 --film kodak-portra-400
```

## How it works

1. The camera file is decoded to linear light and turned into a spectrum for every pixel.
2. Each layer of the film sees that light through its own spectral sensitivity. Light scatters in the emulsion, and what reaches the
   back of the film is reflected and glows around bright lights: halation.
3. Every crystal collects photons one by one. Enough of them make it developable. The characteristic curve of the film is the result of
   this, not an input.
4. Development is a reaction with diffusion: used-up developer and released inhibitors create edge effects and colour contrast.
5. Developed crystals leave dye clouds or silver. Their spectral density is scanned, or printed through an enlarger onto simulated paper.

Depending on the film, a 35 mm frame holds from 1.5 to over 300 billion crystals. The formulas are in [docs/PHYSICS.md](docs/PHYSICS.md), the sources in
[docs/research](docs/research).

![Tri-X through the microscope](docs/images/microscope.png)

![The emulsion lab](docs/images/lab.jpg)

## What to expect

This is a young project. Honest limits:

* The films reproduce published curves (typically within 0.02 density) and speeds (within half a stop), but data sheets do not contain
  everything. Crystal sizes, inhibitor strength and halation are estimates from the literature. Colour interaction between layers is still
  too weak in slide films.
* A few films have weak sources (Kentmere 400, Adox CMS 20 II, Fomapan). Rollei Superpan 200 and Retro 400S use the sheets of the Agfa aerial films
  they are made of, and colour Polaroids borrow the dyes of Fujifilm's FP-100C. Each film names its sources in the app.
* DNG files of the Pixel 6 and 7 come with unusable colour data; the app uses that of a similar sensor.
* Tested on software graphics only so far. Reports from real phones, graphics cards and printers are very welcome.

## Develop

```sh
npm install
npm run dev        # the app on http://localhost:5173
npm test
npm run typecheck
```

What changed is in [CHANGELOG.md](CHANGELOG.md). Start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [CONTRIBUTING.md](CONTRIBUTING.md). Adding a film needs a data sheet and patience,
not a compiler.

## Licence

MIT, © 2026 Dennis Rehbehn. Third-party code and data: [THIRD_PARTY.md](THIRD_PARTY.md). Film, paper and printer names belong to their owners. They only
say which published data a simulation was fitted to; there is no affiliation.
