/**
 * Public interface of @bromsilber/printing. The modules can also be imported one by one
 * (`@bromsilber/printing/layout`), which keeps Little CMS and pdf-lib out of code that does not need them.
 */

// printers
export * from './printers.ts'

// layout and compose, in this order: millimetres first, then pixels
export {
  type Border,
  type Colour,
  type ContactOptions,
  type Edge,
  type Element,
  type FilmLook,
  type FilmStrip,
  filmStrip,
  type GridOptions,
  type LayoutOptions,
  layoutPage,
  type PageLayout,
  type PictureSize,
  type PlacedPicture,
  type Rect,
  type SingleOptions,
  type Turn,
} from './layout.ts'
export * from './compose.ts'
export * from './testpage.ts'

// colour management
export * from './icc.ts'
export * from './softproof.ts'

// printer calibration
export * from './calibration/index.ts'

// output
export * from './pdf.ts'
export * from './browser-print.ts'
export * from './guides.ts'
