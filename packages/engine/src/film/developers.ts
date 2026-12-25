/**
 * Black-and-white developers (data/developers). All numbers are relative to D-76 stock.
 *
 * - activity: D-76 development time / this developer's time for the same contrast, median over the films in data/datasheets
 *   for which both times are published (two-bath: 3 + 3 min of Diafine; Pyrocat-HD: docs/research/development.md section 3).
 * - times: minutes at 20 °C and box speed as published, by film id.
 * - thresholdShift: photons, chosen so that the simulated speed changes like the published exposure index: in a typical
 *   emulsion −1 photon is +0.55 stops and +1 photon is −0.4 stops. Perceptol −2/3 stop and Microphen +1/3 (Ilford data sheets),
 *   Xtol +1/4, Rodinal −1/3, two-bath +2/3 (estimates).
 * - solvent, exhaustion, acutance, fog: estimates from the chemistry. More sulphite dissolves more silver; dilute and two-bath
 *   developers run out locally (compensation) and leave inhibitor in place longer (edge effects).
 */
import d76 from '../../../../data/developers/d-76.json' with { type: 'json' }
import d76Diluted from '../../../../data/developers/d-76-1-1.json' with { type: 'json' }
import hc110 from '../../../../data/developers/hc-110-b.json' with { type: 'json' }
import microphen from '../../../../data/developers/microphen.json' with { type: 'json' }
import perceptol from '../../../../data/developers/perceptol.json' with { type: 'json' }
import pyrocat from '../../../../data/developers/pyrocat-hd.json' with { type: 'json' }
import rodinal25 from '../../../../data/developers/rodinal-1-25.json' with { type: 'json' }
import rodinal50 from '../../../../data/developers/rodinal-1-50.json' with { type: 'json' }
import twoBath from '../../../../data/developers/two-bath.json' with { type: 'json' }
import xtol from '../../../../data/developers/xtol.json' with { type: 'json' }
import type { Developer } from '../types/recipe.ts'

export const developers = [d76, d76Diluted, xtol, hc110, rodinal25, rodinal50, perceptol, microphen, twoBath, pyrocat] as Developer[]

export const developer = (id: string): Developer | undefined => developers.find(d => d.id === id)
