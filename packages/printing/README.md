# @bromsilber/printing

Print photos at the right size and colour: a printer database, page layout, ICC colour management, printer calibration
and PDF output. Runs in the browser (window and worker) and in Node; nothing leaves the device.

Lengths are millimetres. Pictures are `OutputImage`s from `@bromsilber/engine`. Everything below can be imported from
`@bromsilber/printing` or from its module (`@bromsilber/printing/layout`).

**Nothing has been tried on real hardware yet.** The overscan of borderless printing is mostly estimated, and the
calibration has only been tested against simulated prints. `printTestPage` below is the first thing to print.

## Printers

Canon SELPHY CP1500, Epson ET-8550 and the Xiaomi photo printers, from `data/printers`; anything else is described by hand.

```ts
import { customMedium, medium, PRINTERS } from '@bromsilber/printing'

const names = PRINTERS.map((p) => p.name)
const postcard = medium('canon-selphy-cp1500', 'postcard') // 100 × 148 mm, 1181 × 1748 px, borderless
const lab = customMedium({ widthMm: 130, heightMm: 180, marginMm: 3, surface: 'luster' })
```

## Layout

Geometry only: a single print with borders or a film rebate, several small prints on a sheet, or a contact sheet. By
default the layout makes up for the trim of borderless printing. `warnings` says what gets cut or looks soft.

```ts
const layout = layoutPage({ medium: postcard, pictures: [photo], border: { style: 'white', mm: 6 } })
const sheet = layoutPage({ layout: 'grid', medium: medium('epson-et-8550', 'a4-glossy'), pictures: [photo], cell: { widthMm: 90, heightMm: 130 } })
const contacts = layoutPage({ layout: 'contact', medium: lab, pictures: [photo, photo], film: { format: '35mm', name: 'MY FILM' } })
```

## Compose

Renders a layout into the printer's pixels, mixing in linear light. The page keeps the pictures' colour space.

```ts
const page = composePage(layout, [photo], { sharpen: true })
for (const { y, image } of composeStrips(layout, [photo])) console.log(y, image.height) // large pages in pieces
const test = renderTestPage(postcard, 'SELPHY') // rulers, trim gauges and patches: print it as it is
```

## ICC

Little CMS as WebAssembly. In Vite, pass `openCms({ wasmUrl })` with the URL of `lcms.wasm`.

```ts
const cms = await openCms()
const toAdobe = cms.transform({ from: cms.readProfile(builtInProfiles.srgb), to: cms.readProfile(builtInProfiles['adobe-rgb']) })
const converted = toAdobe.apply(page.data)
toAdobe.close()
```

## Soft proof

What a print will look like with a printer profile, and which colours it cannot make.

```ts
const image = cms.readProfile(builtInProfiles.srgb)
const printerProfile = cms.readProfile(profileBytes) // the .icc of your paper
const proofed = softProof(cms, { image, printer: printerProfile, display: image })
const onScreen = proofed.apply(page.data)
const { outOfGamut } = gamutMask(cms, page.data, { image, printer: printerProfile }) // 0..1
proofed.close()
cms.dispose()
```

## Calibration

Without a profile: print a chart, photograph or scan it, and get a correction table (sRGB in, sRGB out). Fitting takes
several seconds, so do it in a worker.

```ts
const chart = createChart(postcard)
const printThis = renderChartPage(chart, 0) // send unchanged, with every enhancement off
const reading = detectChart(scanOfThePrint, chart)
const calibration = fitPrinter(samplesFromReading(chart, reading), { printer: 'canon-selphy-cp1500', medium: postcard.id, method: 'scanner' })
const corrected = applyCalibration(page, calibration)
```

## PDF

The page is the paper, the picture sits on it at its exact size with its profile. Pixels are not resampled.

```ts
const pdf = await makePdf([{ ...postcard, image: page, icc: builtInProfiles.srgb }], { title: 'Holiday' })
```

## Browser print

Opens the print dialog with the paper size set. The dialog has the last word, so the guides say what to check.

```ts
async function printTestPage(png: Blob) {
  await printPage(png, postcard)
}
```

## Guides

Step by step instructions per printer and system, in English and German.

```ts
const steps = printGuide('canon-selphy-cp1500', 'android', 'de')?.steps
```
