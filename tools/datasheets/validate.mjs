// Validates data/datasheets/*.json. Usage: node tools/datasheets/validate.mjs [id ...]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/datasheets');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
const KINDS = ['color-negative','color-reversal','bw-negative','bw-reversal','color-paper','bw-paper','print-film'];
let bad = 0;
for (const id of ids) {
  const err = [], warn = []; let d;
  try { d = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8')); } catch (e) { console.log(`✗ ${id}: ${e.message}`); bad++; continue; }
  const need = (c, m) => { if (!c) err.push(m); };
  const curve = (c, name, [x0, x1], [y0, y1], min = 5) => {
    if (!Array.isArray(c)) return err.push(`${name}: not an array`);
    if (c.length < min) err.push(`${name}: only ${c.length} points`);
    c.forEach((p, i) => {
      if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)) return err.push(`${name}[${i}]: not a finite [x,y]`);
      if (i && !(p[0] > c[i - 1][0])) err.push(`${name}[${i}]: x not increasing (${c[i - 1][0]} → ${p[0]})`);
      if (p[0] < x0 || p[0] > x1) err.push(`${name}[${i}]: x=${p[0]} outside [${x0}, ${x1}]`);
      if (p[1] < y0 || p[1] > y1) err.push(`${name}[${i}]: y=${p[1]} outside [${y0}, ${y1}]`);
    });
  };
  need(d.schema === 'datasheet/1', 'schema'); need(d.id === id, 'id must equal file name'); need(d.name, 'name'); need(KINDS.includes(d.kind), 'kind');
  const bw = d.kind?.startsWith('bw'), camera = !['color-paper','bw-paper','print-film'].includes(d.kind);
  need(!camera || d.iso > 0, 'iso'); need(['status-M','status-A','visual'].includes(d.densitometry), 'densitometry');
  const chans = bw ? ['visual'] : ['red','green','blue'];
  const checkCurves = (cs, n) => chans.forEach(c => { if (!cs?.[c]) return err.push(`${n}.${c} missing`); curve(cs[c], `${n}.${c}`, [-6, 6], [0, 5.5], 8);
    const y = cs[c].map(p => p[1]); const up = y.at(-1) > y[0]; const rev = d.kind.includes('reversal');
    if (up === rev && !(d.kind.endsWith('paper'))) err.push(`${n}.${c}: slope has the wrong sign for ${d.kind}`);
    if (Math.max(...y) - Math.min(...y) < 0.8) warn.push(`${n}.${c}: density range below 0.8`); });
  checkCurves(d.curves, 'curves'); (d.curveFamily ?? []).forEach((f, i) => { if (f.curves) for (const [k, c] of Object.entries(f.curves)) curve(c, `curveFamily[${i}].${k}`, [-6, 6], [0, 5.5], 6); });
  const ss = d.spectralSensitivity; if (ss) (bw ? ['pan'] : chans).forEach(c => ss[c] ? curve(ss[c], `spectralSensitivity.${c}`, [240, 950], [-4, 5], 8) : err.push(`spectralSensitivity.${c} missing`)); else warn.push('no spectralSensitivity');
  for (const [k, c] of Object.entries(d.dyeDensity ?? {})) curve(c, `dyeDensity.${k}`, [340, 950], [-0.1, 4.5], 8);
  if (!bw && !d.dyeDensity) err.push('dyeDensity missing');
  // Makers print wrong axes, too: Kodak's E-4040 puts the orange mask of four Portras at 630 nm, and their greens came out brown.
  if (d.process === 'C-41' || d.process === 'ECN-2') {
    const { dmin, midscale } = d.dyeDensity ?? {}, at = (c, x) => { const i = c.findIndex(p => p[0] >= x); if (i < 1) return NaN; const [[a, u], [b, v]] = [c[i - 1], c[i]]; return u + ((v - u) * (x - a)) / (b - a); };
    if (!bw && dmin && at(dmin, 540) - at(dmin, 660) > 0.2) {
      const half = (at(dmin, 540) + at(dmin, 660)) / 2; let x = 540; while (x < 660 && at(dmin, x) > half) x++;
      if (x < 560 || x > 605) err.push(`dyeDensity.dmin: the mask falls off at ${x} nm instead of near 580 nm: wrong wavelength axis`);
    }
    if (!bw && midscale) { let x = 570; for (let i = 570; i <= 690; i++) if (at(midscale, i) < at(midscale, x)) x = i; if (x < 585 || x > 625) err.push(`dyeDensity.midscale: lowest at ${x} nm instead of near 605 nm: wrong wavelength axis`); }
  }
  for (const [k, c] of Object.entries(d.mtf ?? {})) curve(c, `mtf.${k}`, [0.5, 700], [0.5, 200], 4);
  if (d.granularity?.rms != null && (d.granularity.rms < 1 || d.granularity.rms > 60)) err.push('granularity.rms out of range');
  need(d.sources?.length, 'sources'); need(d.quality, 'quality');
  if (camera && !bw && d.curves?.green) { const mid = Math.log10(8.125 / d.iso), g = d.curves.green; if (mid < g[0][0] || mid > g.at(-1)[0]) err.push(`mid grey log H ${mid.toFixed(2)} lies outside the green curve: exposure axis is probably relative`); }
  if (err.length) bad++;
  console.log(`${err.length ? '✗' : '✓'} ${id}${err.length ? '\n   ' + err.slice(0, 12).join('\n   ') : ''}${warn.length ? '\n   (warning) ' + warn.join('; ') : ''}`);
}
process.exit(bad ? 1 : 0);
