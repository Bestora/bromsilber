/** Own stroke set on a 20 px grid, 1.5 px lines. `fill` paths are painted solid. */
export interface Icon {
  d: string
  fill?: string
}

const star = 'M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z'

export const ICONS = {
  /* stations */
  film: { d: 'M3.5 5.5h9v11.5h-9zM5.5 5.5V3h5v2.5M12.5 8h4.5v8h-2l-.8-2h-1.7M6 8.5v5.5' },
  exposure: { d: 'M3 3h14v14H3zM17 3L3 17M5 6.75h4M7 4.75v4M11 13.5h4' },
  developer: { d: 'M2.5 8.5h15l-2 8h-11zM4.6 12c1.4-1.2 2.7-1.2 4 0s2.7 1.2 4 0c1-.9 1.9-1.1 2.8-.6M10 2.5v3.5' },
  enlarger: { d: 'M2.5 17.5h15M15.5 17.5V3M15.5 6h-3M6.5 3.5h6v5h-6zM7.5 8.5l-1 3h6l-1-3M7 14l-1.5 3.5M12 14l1.5 3.5' },
  paper: { d: 'M4 2.5h12v15H4zM6.5 5h7v8.5h-7z' },
  /* places and tools */
  roll: { d: 'M2 4.5h16v11H2zM2 7.5h16M2 12.5h16M5 6h.01M8.33 6h.01M11.66 6h.01M15 6h.01M5 14h.01M8.33 14h.01M11.66 14h.01M15 14h.01M10 7.5v5' },
  flask: { d: 'M7.5 2.5h5M8.5 2.5v5.5l-4.7 8a1 1 0 0 0 .9 1.5h10.6a1 1 0 0 0 .9-1.5l-4.7-8V2.5M6 12.5h8' },
  microscope: { d: 'M4 17.5h12M7 14.5h6M10 17.5v-3M9.7 3l3.2 1.8-3 5.3-3.2-1.8zM11.5 4l1-1.8M12.6 6.4c2 .9 3.1 2.6 2.9 4.6-.2 1.8-1.4 3.1-2.5 3.5' },
  compare: { d: 'M3 4h14v12H3zM10 1.5v17', fill: 'M3 4h7v12H3z' },
  crop: { d: 'M5.5 1.5v13h13M1.5 5.5h13v13' },
  rotate: { d: 'M15.8 8.2A6 6 0 1 0 16 11M16.2 3.8v4.7h-4.7' },
  drop: { d: 'M10 2.5c3 4 5.2 6.6 5.2 9.6a5.2 5.2 0 0 1-10.4 0c0-3 2.2-5.6 5.2-9.6z' },
  moon: { d: 'M16.5 12.6A6.8 6.8 0 0 1 7.4 3.5a6.8 6.8 0 1 0 9.1 9.1z' },
  /* actions */
  undo: { d: 'M7 3.5L3 7.5l4 4M3 7.5h9a4.75 4.75 0 0 1 0 9.5H8' },
  redo: { d: 'M13 3.5l4 4-4 4M17 7.5H8a4.75 4.75 0 0 0 0 9.5h4' },
  reset: { d: 'M4.2 8.2A6 6 0 1 1 4 11M3.8 3.8v4.7h4.7' },
  share: { d: 'M6.5 8h-2v9.5h11V8h-2M10 13V2.5M6.5 6L10 2.5 13.5 6' },
  download: { d: 'M10 2.5v11M6 9.5l4 4 4-4M3.5 17.5h13' },
  upload: { d: 'M10 13.5v-11M6 6.5l4-4 4 4M3.5 17.5h13' },
  printer: { d: 'M6 7V2.5h8V7M6 14.5H2.5V7h15v7.5H14M6 11.5h8v6H6zM14.5 9.5h.5' },
  plus: { d: 'M10 3.5v13M3.5 10h13' },
  minus: { d: 'M3.5 10h13' },
  trash: { d: 'M3 5.5h14M7.5 5.5v-3h5v3M5 5.5l.8 12h8.4l.8-12M8.3 8.5v6M11.7 8.5v6' },
  star: { d: star },
  'star-filled': { d: star, fill: star },
  settings: { d: 'M2.5 6h8M15.5 6h2M2.5 14h2M9.5 14h8M10.5 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M4.5 14a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0' },
  close: { d: 'M4.5 4.5l11 11M15.5 4.5l-11 11' },
  check: { d: 'M3.5 10.5l4.5 4.5 8.5-10' },
  'chevron-left': { d: 'M12.5 4L6.5 10l6 6' },
  'chevron-right': { d: 'M7.5 4l6 6-6 6' },
  'chevron-up': { d: 'M4 12.5l6-6 6 6' },
  'chevron-down': { d: 'M4 7.5l6 6 6-6' },
  warning: { d: 'M10 2.5l8 14.5H2zM10 8v4.2M10 14.6v.2' },
  info: { d: 'M2.5 10a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0M10 9v5M10 6.2v.2' },
  play: { d: 'M6 3.5l10.5 6.5L6 16.5z', fill: 'M6 3.5l10.5 6.5L6 16.5z' },
  pause: { d: 'M7 3.5v13M13 3.5v13' },
} satisfies Record<string, Icon>

/** Other words people reach for: station names and object names. */
const ALIASES = {
  expose: 'exposure',
  develop: 'developer',
  tray: 'developer',
  print: 'enlarger',
  lab: 'flask',
  'lab-flask': 'flask',
} satisfies Record<string, keyof typeof ICONS>

export type IconName = keyof typeof ICONS | keyof typeof ALIASES

export function icon(name: IconName): Icon {
  return (ICONS as Record<string, Icon>)[(ALIASES as Record<string, string>)[name] ?? name]
}
