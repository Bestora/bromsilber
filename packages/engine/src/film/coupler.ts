/**
 * Coupler-limited dye (docs/PHYSICS.md section 5). The developed crystals of a population make oxidised developer S, measured as the
 * density it would give with coupler to spare. The coupler coated next to them, capacity Q in the same unit, turns it into dye:
 *
 *     d(S) = Q·(1 − e^(−S/Q))
 *
 * Q = 0 stands for unlimited coupler (and for silver images): d = S.
 */

/** Q of a population from the S of all its crystals developed and the film's coupler ratio. */
export const couplerCapacity = (maxPotential: number, ratio: number): number => (ratio > 0 ? maxPotential / ratio : 0)

export const dyeAmount = (potential: number, capacity: number): number => (capacity > 0 ? -capacity * Math.expm1(-potential / capacity) : potential)

/** d'(S): how much dye one more unit of oxidised developer still makes. */
export const dyeSlope = (potential: number, capacity: number): number => (capacity > 0 ? Math.exp(-potential / capacity) : 1)
