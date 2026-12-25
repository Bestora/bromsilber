// Which of the things the system has to say comes first, and how it can be answered.
import type { ViewName } from '../contracts.ts'
import type { InstallWay } from './install.ts'

export type Notice = 'update' | 'update-busy' | 'install' | 'ios'

export interface Situation {
  needRefresh: boolean
  developing: boolean
  installWay: InstallWay
  installSnoozed: boolean
  photos: number
  view: ViewName
}

/**
 * An update goes first and shows everywhere. The install offer is only for someone who has put a picture on the
 * roll, and only there: it can wait, and in the darkroom of a phone it would take the room the picture needs.
 */
export function chooseNotice({ needRefresh, developing, installWay, installSnoozed, photos, view }: Situation): Notice | undefined {
  if (needRefresh) return developing ? 'update-busy' : 'update'
  if (installSnoozed || !photos || view !== 'roll' || installWay === 'none') return undefined
  return installWay === 'ios' ? 'ios' : 'install'
}

export interface Answer {
  /** Also the key of the button: when the choices change places, focus must not stay on one that now means the opposite. */
  text: string
  kind: 'primary' | 'quiet'
  says: 'accept' | 'later'
}

export const NOTICE_TEXT: Record<Notice, string> = {
  update: 'platform.update.ready',
  'update-busy': 'platform.update.readyBusy',
  install: 'platform.install.offer',
  ios: 'platform.install.ios',
}

const answer = (text: string, says: Answer['says'], kind: Answer['kind'] = 'quiet'): Answer => ({ text, says, kind })

export const ANSWERS: Record<Notice, Answer[]> = {
  update: [answer('platform.update.reload', 'accept', 'primary'), answer('platform.update.later', 'later')],
  // While a picture develops, waiting is the better choice.
  'update-busy': [answer('platform.update.later', 'later', 'primary'), answer('platform.update.reload', 'accept')],
  install: [answer('platform.install.accept', 'accept', 'primary'), answer('platform.install.later', 'later')],
  ios: [answer('platform.install.iosDone', 'later', 'primary')],
}
