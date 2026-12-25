<script setup lang="ts">
/**
 * The scrolling surface with every picture on it, as strips of film or as prints. Only the rows near the screen exist, so 500 photos
 * scroll as smoothly as five. Works as a grid with the keyboard: arrows move, Space marks, Enter opens.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Photo } from '../../contracts.ts'
import { useLibrary } from '../../stores/library.ts'
import FilmBase from './FilmBase.vue'
import PhotoFrame from './PhotoFrame.vue'
import { aspectOf, neighbour, PERFORATED, positionOf, printLayout, stripLayout, totalHeight, visibleRows, type Move, type Row } from './layout.ts'
import { frameNames, range, toggle } from './selection.ts'
import type { TableMode } from './table.ts'

export type TableCommand = 'delete' | 'duplicate' | 'copy' | 'paste'

const props = defineProps<{
  photos: Photo[]
  mode: TableMode
  selected: Set<string>
  /** Selection mode: a tap marks instead of opening. */
  selecting: boolean
  currentId?: string
}>()

const emit = defineEmits<{
  open: [id: string]
  select: [selected: Set<string>]
  command: [command: TableCommand, focused: string]
  notes: [id: string]
}>()

/** Where the person was, kept by the parent. */
const scroll = defineModel<number>('scroll', { required: true })

const { t } = useI18n()
const library = useLibrary()

/* ---- size of the table ---- */
const surface = ref<HTMLElement>()
const size = ref({ width: 0, height: 0 })
const coarse = ref(false)
const pointer = globalThis.matchMedia?.('(pointer: coarse)')
const pointerChanged = () => (coarse.value = pointer?.matches ?? false)
pointerChanged()

const narrow = computed(() => size.value.width < 600)
const pad = computed(() => (narrow.value ? 12 : 28))

/* ---- what lies where ---- */
const names = computed(() => frameNames(props.photos))
const byId = computed(() => new Map(props.photos.map(p => [p.id, p])))
const order = computed(() => props.photos.map(p => p.id))

/** Border of a print. */
const BORDER = 5

const rows = computed<Row[]>(() => {
  const width = size.value.width - 2 * pad.value
  if (width <= 0) return []
  if (props.mode === 'strips')
    return stripLayout(
      props.photos.map(p => ({ id: p.id, filmId: p.recipe.filmId, format: p.recipe.frame.format })),
      { width, coarse: coarse.value, space: narrow.value ? 14 : 22 },
    )
  return printLayout(
    props.photos.map(p => ({ id: p.id, aspect: aspectOf(p) })),
    { width: width - 2 * BORDER, target: narrow.value ? 128 : 196, space: narrow.value ? 18 : 26, caption: 30 },
  )
})

const height = computed(() => totalHeight(rows.value) + 2 * pad.value)

const OVERSCAN = 600
const focused = ref<string>()
/** The frame Tab reaches: the last one focused, else the open one, else the first. */
const tabStop = computed(() => [focused.value, props.currentId].find(id => id && byId.value.has(id)) ?? order.value[0])

const shown = computed(() => {
  const [from, to] = visibleRows(rows.value, scroll.value - pad.value - OVERSCAN, scroll.value + size.value.height + OVERSCAN)
  const indexes = Array.from({ length: to - from }, (_, i) => from + i)
  // The row with the keyboard focus stays, or the focus would fall off the page while scrolling.
  const kept = tabStop.value ? positionOf(rows.value, tabStop.value)?.row : undefined
  if (kept !== undefined && (kept < from || kept >= to)) indexes.push(kept)
  return indexes.sort((a, b) => a - b).map(index => ({ index, row: rows.value[index] }))
})

const filmTitle = (id: string) => library.film(id)?.name ?? id
const filmName = (id: string) => {
  const film = library.film(id)
  return film?.packaging?.edgeText ?? film?.name ?? id
}

/** A picture taken upright lies on its side in a frame that is wider than high, and the other way round. */
function turned(photo: Photo, width: number, frameHeight: number): boolean {
  const aspect = aspectOf(photo)
  return (aspect < 0.95 && width > frameHeight * 1.05) || (aspect > 1.05 && frameHeight > width * 1.05)
}

/** Where each frame of a film line lies: its left edge in the row and its top below the strip's edge. */
const margins = computed(() => new Map(rows.value.flatMap(row => (row.kind === 'strips' ? row.strips.flatMap(s => s.frames.map(f => [f.id, s.margin] as const)) : []))))

/* ---- scrolling ---- */
/** The first picture in sight: what the person is looking at, whatever shape the table takes. */
let looking: string | undefined
function onScroll() {
  const top = surface.value!.scrollTop
  scroll.value = top
  const [first] = visibleRows(rows.value, top, top)
  looking = top > 0 ? rows.value[first]?.items[0].id : undefined
}

/* Another view or a turned phone lays everything out anew; stay with the same pictures. */
watch(
  () => [props.mode, size.value.width],
  async () => {
    const id = looking
    if (!id) return
    await nextTick()
    const at = positionOf(rows.value, id)
    if (!at || !surface.value) return
    surface.value.scrollTop = rows.value[at.row].y
    scroll.value = surface.value.scrollTop
  },
)

function reveal(id: string): void {
  const element = surface.value
  const at = positionOf(rows.value, id)
  if (!element || !at) return
  const row = rows.value[at.row]
  const top = row.y
  const bottom = row.y + row.height + 2 * pad.value
  if (top < element.scrollTop) element.scrollTop = top
  else if (bottom > element.scrollTop + element.clientHeight) element.scrollTop = bottom - element.clientHeight
  scroll.value = element.scrollTop
}

async function focusFrame(id: string | undefined): Promise<void> {
  if (!id || !byId.value.has(id)) return
  focused.value = id
  reveal(id)
  await nextTick()
  surface.value?.querySelector<HTMLElement>(`[data-frame="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
}

let observer: ResizeObserver | undefined
onMounted(() => {
  const element = surface.value!
  const measure = () => (size.value = { width: element.clientWidth, height: element.clientHeight })
  observer = new ResizeObserver(measure)
  observer.observe(element)
  measure()
  pointer?.addEventListener('change', pointerChanged)
  void nextTick(() => {
    element.scrollTop = scroll.value
    if (props.currentId) reveal(props.currentId)
  })
})
onBeforeUnmount(() => {
  clearTimeout(settled)
  observer?.disconnect()
  pointer?.removeEventListener('change', pointerChanged)
})

/* New pictures land at the end: show where they begin, once, however many arrive one by one. */
let arriving: string | undefined
let settled: ReturnType<typeof setTimeout> | undefined
watch(
  () => props.photos.length,
  (now, before) => {
    if (now <= before) return
    arriving ??= order.value[before]
    clearTimeout(settled)
    settled = setTimeout(() => {
      if (arriving) reveal(arriving)
      arriving = undefined
    }, 120)
  },
)

/* ---- marking ---- */
/** Where a Shift selection starts, and what was marked before it began. */
let anchor: string | undefined
let base = new Set<string>()

/* A selection that was ended must not come back with the next Shift click. */
watch(
  () => props.selected.size,
  count => {
    if (count) return
    anchor = undefined
    base = new Set()
  },
)

function mark(id: string): void {
  anchor = id
  base = toggle(props.selected, id)
  emit('select', base)
}
function markRange(to: string): void {
  emit('select', range(order.value, anchor ?? focused.value, to, base))
}

function activate(id: string, event: MouseEvent): void {
  if (event.shiftKey && (props.selected.size || anchor)) markRange(id)
  else if (event.ctrlKey || event.metaKey || event.shiftKey || props.selecting || props.selected.size) mark(id)
  else emit('open', id)
}
function onToggle(id: string, event: MouseEvent | undefined): void {
  if (event?.shiftKey) markRange(id)
  else mark(id)
}

/* ---- keyboard ---- */
const MOVES: Record<string, Move> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'rowStart', End: 'rowEnd', PageUp: 'pageUp', PageDown: 'pageDown' }

function onKeydown(event: KeyboardEvent): void {
  const id = focused.value
  if (!id || !(event.target as HTMLElement).dataset.frame) return
  const mod = event.ctrlKey || event.metaKey
  let move = MOVES[event.key]
  if (mod && event.key === 'Home') move = 'first'
  if (mod && event.key === 'End') move = 'last'
  const key = event.key.toLowerCase()

  if (move && !event.altKey) {
    const next = neighbour(rows.value, id, move)
    if (event.shiftKey && next) {
      if (!anchor || !props.selected.size) {
        anchor = id
        base = new Set(props.selected)
      }
      emit('select', range(order.value, anchor, next, base))
    }
    void focusFrame(next)
  } else if (key === ' ') mark(id)
  else if (key === 'enter' && !mod) emit('open', id)
  else if (key === 'escape' && (props.selected.size || props.selecting)) emit('select', new Set())
  else if (key === 'delete' || key === 'backspace') emit('command', 'delete', id)
  else if (mod && key === 'a') emit('select', new Set(order.value))
  else if (mod && key === 'd') emit('command', 'duplicate', id)
  else if ((mod || event.shiftKey) && key === 'c') emit('command', 'copy', id)
  // Ctrl+V arrives as a paste event, which may also carry files; Shift+V matches the darkroom.
  else if (!mod && event.shiftKey && key === 'v') emit('command', 'paste', id)
  else return
  event.preventDefault()
}
/** A button clicks itself when Space is released; we have already acted. */
function onKeyup(event: KeyboardEvent): void {
  if (event.key === ' ') event.preventDefault()
}

/** Gives the keyboard back to the table without moving it, after a button that had it is gone. */
function focusTable(): void {
  surface.value?.querySelector<HTMLElement>('[data-frame][tabindex="0"]')?.focus({ preventScroll: true })
}

defineExpose({ focusFrame, focusTable, focused })
</script>

<template>
  <div ref="surface" class="surface" :class="mode" @scroll.passive="onScroll">
    <div
      class="content"
      role="grid"
      aria-multiselectable="true"
      :aria-label="t('roll.table.label')"
      :aria-rowcount="rows.length"
      :style="{ height: `${height}px` }"
      @keydown="onKeydown"
      @keyup="onKeyup"
    >
      <div
        v-for="{ index, row } in shown"
        :key="`${mode}-${row.items[0].id}`"
        role="row"
        :aria-rowindex="index + 1"
        class="row"
        :class="row.kind"
        :style="{ transform: `translate(${pad}px, ${row.y + pad}px)`, height: `${row.height}px`, width: `calc(100% - ${2 * pad}px)` }"
      >
        <template v-if="row.kind === 'strips'">
          <FilmBase
            v-for="strip in row.strips"
            :key="strip.frames[0].id"
            class="strip"
            :style="{ left: `${strip.x}px` }"
            :width="strip.width"
            :height="strip.height"
            :margin="strip.margin"
            :gap="strip.gap"
            :frames="strip.frames"
            :numbers="strip.frames.map(i => names.get(i.id) ?? '')"
            :edge-text="filmName(strip.filmId)"
            :perforated="PERFORATED.has(strip.format)"
            :perfs="strip.format === 'half-frame' ? 4 : 8"
          />
        </template>
        <div
          v-for="item in row.items"
          :key="item.id"
          class="place"
          :style="
            row.kind === 'strips'
              ? { left: `${item.x}px`, top: `${margins.get(item.id)}px` }
              : { left: `${item.x + BORDER}px`, top: `${BORDER}px`, width: `${item.width}px`, '--picture': `${item.height}px` }
          "
        >
          <PhotoFrame
            v-if="byId.get(item.id)"
            :photo="byId.get(item.id)!"
            :name="names.get(item.id)!"
            :film="filmTitle(byId.get(item.id)!.recipe.filmId)"
            :width="item.width"
            :height="item.height"
            :selected="selected.has(item.id)"
            :marking="selecting || selected.size > 0"
            :tabbable="item.id === tabStop"
            :turn="row.kind === 'strips' && turned(byId.get(item.id)!, item.width, item.height)"
            :tag="row.kind === 'prints' || item.width > 90"
            @activate="activate(item.id, $event)"
            @toggle="onToggle(item.id, $event)"
            @focus="focused = item.id"
            @notes="emit('notes', item.id)"
          />
          <p v-if="row.kind === 'prints'" class="caption" aria-hidden="true">
            <b>{{ names.get(item.id) }}</b>
            <span v-if="item.width > 72">{{ byId.get(item.id)?.fileName }}</span>
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.surface {
  position: relative;
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
  background: var(--paper);
  color: var(--on-table);
}
.content {
  position: relative;
  overflow: hidden;
}
.row {
  position: absolute;
  top: 0;
  left: 0;
}
.strips {
  --ring: var(--paper);
}
.strip {
  position: absolute;
  top: 0;
  box-shadow: var(--print-shadow);
}
.place {
  position: absolute;
}
.prints {
  --ring: var(--on-table);
}
.prints .place {
  --ring-inset: -10px;
  --window: var(--paper);
}
/* The white border and shadow of a print lying on the table. */
.prints .place::before {
  content: '';
  position: absolute;
  inset: -5px -5px auto;
  height: calc(var(--picture) + 10px);
  background: var(--paper);
  box-shadow: var(--print-shadow);
}
.caption {
  display: flex;
  gap: var(--s2);
  max-width: none;
  padding-top: var(--s2);
  font-size: var(--text-12);
  font-stretch: var(--condensed);
  font-weight: 500;
  line-height: 18px;
  white-space: nowrap;
}
.caption b {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}
.caption span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
