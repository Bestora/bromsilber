// The notices of the platform part over the real app: ?notice=update|update-busy|install|ios, &lang=de, &theme=safelight.
import { createPinia } from 'pinia'
import { createApp, h, ref } from 'vue'
import App from '../src/App.vue'
import { i18n, setLanguage } from '../src/i18n.ts'
import type { Notice } from '../src/platform/notice.ts'
import PlatformNotices from '../src/platform/PlatformNotices.vue'
import '../src/styles/index.css'

const query = new URLSearchParams(location.search)
const notice = ref((query.get('notice') ?? 'update') as Notice | undefined)
const close = () => (notice.value = undefined)

createApp({ render: () => [h(App), h(PlatformNotices, { notice: notice.value, onAccept: close, onLater: close })] })
  .use(createPinia())
  .use(i18n)
  .mount('#app')

// The app follows its settings; the address wins for screenshots.
const language = query.get('lang')
const theme = query.get('theme')
setTimeout(() => {
  if (language === 'de' || language === 'en') setLanguage(language)
  if (theme) document.documentElement.dataset.theme = theme
}, 100)
