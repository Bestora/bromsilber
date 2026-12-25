<script setup lang="ts">
/** The test strip or ring-around, large on the grey card in front of everything. */
import { ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import UiButton from '../ui/UiButton.vue'
import { useModal } from '../ui/useModal.ts'
import RingAround from './RingAround.vue'
import TestStrip from './TestStrip.vue'
import type { StripKind } from './variants.ts'

export type Sheet = { type: 'strip'; kinds: StripKind[]; start: StripKind } | { type: 'ring' }

const props = defineProps<{ sheet?: Sheet }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const id = useId()
const dialog = ref<HTMLDialogElement>()
const modal = useModal(dialog, () => !!props.sheet, () => emit('close'))
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="darkroom-sheet" :aria-labelledby="`${id}-title`" @cancel="modal.cancel" @close="modal.closed">
      <div v-if="sheet" class="inner">
        <header class="head">
          <h2 :id="`${id}-title`">{{ t(sheet.type === 'ring' ? 'print-station.ring.title' : 'print-station.strip.title') }}</h2>
          <UiButton kind="quiet" icon="close" :aria-label="t('print-station.close')" @click="emit('close')" />
        </header>
        <div class="content">
          <RingAround v-if="sheet.type === 'ring'" @done="emit('close')" />
          <TestStrip v-else :kinds="sheet.kinds" :start="sheet.start" @done="emit('close')" />
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.darkroom-sheet {
  width: min(1080px, 100% - var(--s8));
  height: calc(100dvh - var(--s8));
  max-width: none;
  max-height: none;
  margin: auto;
  padding: 0;
  border: 0;
  background: var(--card);
  color: var(--ink);
}
.darkroom-sheet::backdrop {
  background: var(--scrim);
}
.inner {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: var(--s2) var(--s4) var(--s4);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin-bottom: var(--s2);
}
.head h2 {
  font-size: var(--text-20);
}
.content {
  flex: 1;
  min-height: 0;
}
@media (max-width: 599px), (max-height: 560px) {
  .darkroom-sheet {
    width: 100%;
    height: 100dvh;
  }
  .inner {
    padding: var(--s1) var(--s3) var(--s3);
  }
}
@media (max-height: 560px) {
  .inner {
    padding-bottom: var(--s2);
  }
  .head {
    margin-bottom: 0;
  }
}
</style>
