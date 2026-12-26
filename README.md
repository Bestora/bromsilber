# bromsilber

**Develop your RAW photos on film that is simulated crystal by crystal.**

![A street at night on Nachtschicht 800T, a film without antihalation layer](docs/images/hero.jpg)

*Bromsilber* is German for silver bromide, the crystal that made photography possible. This app exposes your photo onto a virtual
emulsion made of billions of these crystals, develops it, and scans the negative or prints it in a virtual darkroom. There are no filters
and no LUTs. Grain, halation, contrast and colour come out of the simulation.

* **Runs on your device.** A web app for Android, iPhone, Windows, macOS and Linux. No account, no upload, works offline.
* **Reads RAW.** Canon CR3, DNG from Google Pixel and Samsung phones, and most other cameras (through LibRaw). JPEG and HEIC work, too: lamps,
  which a finished picture shows as plain white, get their brightness back, so that they glow on film as they should.
* **67 films.** 59 are fitted to the data sheets of their makers (Portra, Ektar, Gold, Velvia, Provia, Tri-X, HP5, Vision3 …), 8 are our own.
* **Build your own film.** The emulsion lab shows the film as a cross-section to scale. Change crystals, layers, dyes and chemistry,
  and see the result at once. Films are small JSON files that you can share.
* **Zoom until you see the crystals.** The microscope shows the very crystals the picture is made of.
* **Print it.** Exact sizes for the Canon SELPHY CP1500, Epson ET-8550 and small Xiaomi printers, soft proof, contact sheets, and a printer
  calibration that needs only a scanner or a good camera.
* **Share it.** Pictures for Instagram stories and posts: the film lying over your photo, one frame on a light table, a print with a filed-out
  border, or the photo alone, with a title if you like. The watermark is just the address of this app, and it can be switched off.

![Canon R5 on Portra 400, Galaxy S23 on Velvia 50, Pixel 8 Pro on Tri-X printed on fibre paper](docs/images/films.jpg)

![The darkroom: a night scene on Nachtschicht 800T](docs/images/app.jpg)

![For Instagram: a story with film lying over the photo, an upright photo as one frame of film, and a print on white paper](docs/images/instagram.jpg)

## Use it

Open **https://bestora.github.io/bromsilber/** and drop a RAW file into it, or start with the sample scene.
How to install it and what your device needs: [docs/INSTALL.md](docs/INSTALL.md). Android: [docs/ANDROID.md](docs/ANDROID.md).

There is a command line, too ([packages/cli](packages/cli/README.md)):

```sh
npx bromsilber develop IMG_1234.CR3 --film kodak-portra-400
```

## How it works

1. The camera file is decoded to linear light and turned into a spectrum for every pixel.
2. Each layer of the film sees that light through its own spectral sensitivity. Light scatters in the emulsion, and what reaches the
   back of the film is reflected and glows around bright lights: halation.
3. Every crystal collects photons one by one. Enough of them make it developable. The characteristic curve of the film is the result of
   this, not an input.
4. Development is a reaction with diffusion: used-up developer and released inhibitors create edge effects and colour contrast.
5. Developed crystals leave dye clouds or silver. Their spectral density is scanned, or printed through an enlarger onto simulated paper.

A 35 mm frame holds 5 to 100 billion crystals, depending on the film. The formulas are in [docs/PHYSICS.md](docs/PHYSICS.md), the sources in
[docs/research](docs/research).

![Tri-X through the microscope](docs/images/microscope.png)

![The emulsion lab](docs/images/lab.png)

## What to expect

This is a young project. Honest limits:

* The films reproduce published curves (typically within 0.02 density) and speeds (within half a stop), but data sheets do not contain
  everything. Crystal sizes, inhibitor strength and halation are estimates from the literature. Colour interaction between layers is still
  too weak in slide films.
* A few films have weak sources (Kentmere 400, Adox CMS 20 II, Fomapan).
* DNG files of the Pixel 6 and 7 come with unusable colour data; their colours turn out pale for now.
* Tested on software graphics only so far. Reports from real phones, graphics cards and printers are very welcome.

## Develop

```sh
npm install
npm run dev        # the app on http://localhost:5173
npm test
npm run typecheck
```

Start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [CONTRIBUTING.md](CONTRIBUTING.md). Adding a film needs a data sheet and patience,
not a compiler.

## Licence

MIT, © 2026 Dennis Rehbehn. Third-party code and data: [THIRD_PARTY.md](THIRD_PARTY.md). Film, paper and printer names belong to their owners. They only
say which published data a simulation was fitted to; there is no affiliation.
