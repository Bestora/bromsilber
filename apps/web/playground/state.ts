// The stores and the engine without the interface around them: /playground/state.html?fake (stand-in engine) or without ?fake
// (the worker with WebGPU). &lang=de, &theme=safelight.
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import { i18n } from '../src/i18n.ts'
import '../src/styles/index.css'
import StateDemo from './state.vue'

createApp(StateDemo).use(createPinia()).use(i18n).mount('#app')
