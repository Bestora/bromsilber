/** Curve as [x, y] pairs, strictly increasing in x. */
export type Points = [number, number][]
export type Vec3 = [number, number, number]
/** One value per lane (0 = red-sensitive, 1 = green-sensitive, 2 = blue-sensitive, 3 = optional fourth emulsion). */
export type Vec4 = [number, number, number, number]
/** Row-major 3×3 matrix. */
export type Mat3 = [number, number, number, number, number, number, number, number, number]
export type Xy = [number, number]

export const LANES = 4
/** Crystal populations per lane (fast, medium, slow). */
export const POPULATIONS_PER_LANE = 3
