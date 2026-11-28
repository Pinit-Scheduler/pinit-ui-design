import { saveDayOpening, classifySaveError, type SaveItem } from '../api/dayOpeningApi'
import {
  changed,
  failed,
  idle,
  initialSave,
  retried,
  succeeded,
  type SaveEffect,
  type SaveState,
} from '../model/saveQueue'

/** 저장 줄이 보내는 초안. `expectedVersion`은 저장 줄이 붙인다. */
export type SaveDraft = { date: string; items: SaveItem[]; firstTaskId: number | null }

type Listener = () => void

export type DayOpeningSaver = {
  readonly date: string
  state: () => SaveState<SaveDraft>
  change: (draft: SaveDraft) => void
  retry: () => void
  subscribe: (listener: Listener) => () => void
  /** 보내는 것도 쌓인 것도 없을 때 풀린다. */
  whenIdle: () => Promise<void>
  /** 충돌·날짜 바뀜을 들을 곳. 페이지가 사라지면 null로 둔다(응답은 끝까지 받는다). */
  setOnEffect: (handler: ((effect: Exclude<SaveEffect<SaveDraft>, null | { type: 'send' }>) => void) | null) => void
}

/**
 * 진행 중 저장(R2)을 돌리는 모듈 객체. 페이지가 사라져도 보내던 저장은 응답까지 가고, 그사이 바뀐 마지막 것도 보낸다.
 * 규칙은 `model/saveQueue.ts`에 있다.
 */
export const createDayOpeningSaver = ({
  date,
  version,
  save = saveDayOpening,
}: {
  date: string
  version: number
  save?: typeof saveDayOpening
}): DayOpeningSaver => {
  let state = initialSave<SaveDraft>(version)
  let onEffect: Parameters<DayOpeningSaver['setOnEffect']>[0] = null
  const listeners = new Set<Listener>()
  const notify = () => listeners.forEach((listener) => listener())

  const apply = ({ state: next, effect }: { state: SaveState<SaveDraft>; effect: SaveEffect<SaveDraft> }) => {
    state = next
    notify()
    if (!effect) return
    if (effect.type === 'send') {
      const { draft, expectedVersion } = effect
      save({ ...draft, expectedVersion }).then(
        (response) => apply(succeeded(state, response.version)),
        (error: unknown) => apply(failed(state, classifySaveError(error))),
      )
      return
    }
    onEffect?.(effect)
  }

  return {
    date,
    state: () => state,
    change: (draft) => apply(changed(state, draft)),
    retry: () => apply(retried(state)),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    whenIdle: () =>
      new Promise<void>((resolve) => {
        if (idle(state)) return resolve()
        const listener = () => {
          if (!idle(state)) return
          listeners.delete(listener)
          resolve()
        }
        listeners.add(listener)
      }),
    setOnEffect: (handler) => {
      onEffect = handler
    },
  }
}

let current: DayOpeningSaver | null = null

/** 지금 저장 줄. 페이지를 닫았다 다시 열어도 같은 날이면 같은 줄이다. */
export const currentSaver = (): DayOpeningSaver | null => current

/** 새로 읽은 기록의 version으로 새 저장 줄을 만든다. */
export const startSaver = (date: string, version: number): DayOpeningSaver => {
  current = createDayOpeningSaver({ date, version })
  return current
}
