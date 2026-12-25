import type { EngineClient, Photo } from '../../contracts.ts'

/** The calls the viewer makes. The playground hands in a stand-in. */
export type ViewerEngine = Pick<EngineClient, 'preview' | 'microscope' | 'original' | 'histogram'>

export type ViewerPhoto = Pick<Photo, 'id' | 'frame' | 'fileName' | 'width' | 'height' | 'thumbnailUrl' | 'developed' | 'status' | 'progress' | 'error'>

/**
 * What the `overlay` slot gets. Image coordinates are 0..1 of the frame as shown, like `LocalExposure` and the crop;
 * screen coordinates are CSS px from the top left of the overlay. `scale` is the length in CSS px of the frame's long side,
 * so `size * scale` is a `LocalExposure.size` on screen. Elements that take input need `data-viewer-own` and `pointer-events: auto`.
 */
export interface OverlayApi {
  toScreen(x: number, y: number): { x: number; y: number }
  toImage(x: number, y: number): { x: number; y: number }
  scale: number
}
