import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { isCancelled, reasonOf } from './components/shell/errors.ts'
import { useToasts } from './components/ui/useToasts.ts'
import { i18n } from './i18n.ts'
import './styles/index.css'

const app = createApp(App).use(createPinia()).use(i18n)
// Views have a boundary of their own; this is for the frame around them, so that a fault there is told, not swallowed.
app.config.errorHandler = error => {
  if (isCancelled(error)) return
  console.error(error)
  useToasts().show({ text: i18n.global.t('shell.error.action', { detail: reasonOf(error) }) })
}
app.mount('#app')
