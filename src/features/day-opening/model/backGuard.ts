/**
 * 뒤로 키를 한 단계 뒤로 쓰려고 흐름 화면이 같은 주소에 쌓는 기록 하나.
 * 기록 표시는 위치 상태에 두어 새로고침해도 남고, 판단은 여기서 하고 훅은 실행만 한다.
 */

export const BACK_GUARD_STATE = 'dayOpeningBackGuard'

export const isGuarded = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && (state as Record<string, unknown>)[BACK_GUARD_STATE] === true

/** 있던 상태(예: `from: 'today'`)는 남기고 표시를 더한다. */
export const withGuard = (state: unknown): Record<string, unknown> =>
  typeof state === 'object' && state !== null ? { ...(state as Record<string, unknown>), [BACK_GUARD_STATE]: true } : { [BACK_GUARD_STATE]: true }

/** popped: 이번 위치 변화가 POP이고 앞 위치는 기록이 있었는데 지금은 없다. exiting: 떠나는 길이 기록을 걷는 중. */
export type GuardInput = { guarded: boolean; popped: boolean; canGoBack: boolean; exiting: boolean }

export type GuardAction = 'push' | 'back' | 'leave' | 'exit' | null

export const guardAction = ({ guarded, popped, canGoBack, exiting }: GuardInput): GuardAction => {
  if (popped && exiting) return 'exit'
  if (popped && canGoBack) return 'back'
  if (popped) return 'leave'
  if (!guarded && canGoBack && !exiting) return 'push'
  return null
}
