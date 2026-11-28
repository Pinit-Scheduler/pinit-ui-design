import { useCallback, useEffect, useRef, useState } from 'react'
import { requestSuggestions, type SuggestionsResponse } from '../api/dayOpeningApi'
import {
  receiveSuggestions,
  startSuggestions,
  suggestionsKey,
  timeoutSuggestions,
  type Suggestions,
} from '../model/answers'
import { SUGGESTION_TIMEOUT_MS } from '../model/labels'

/** 같은 날·같은 고른 목록의 R3 응답. 이어 하기·다시 정하기에서 다시 부르지 않는다(새로 고치면 사라진다). */
const remembered = new Map<string, SuggestionsResponse>()

const NONE: SuggestionsResponse = { source: 'NONE', items: [] }

/**
 * R3. 고른 목록마다 한 번 부르고 8초 뒤 끊어 없음으로 본다. 끊은 뒤에 온 응답과 옛 요청의 응답은 버린다.
 * 실패해도 오류를 보이지 않고 없음으로 본다(직접 쓰기는 늘 된다).
 */
export const useSuggestions = () => {
  const [state, setState] = useState<Suggestions>(() => ({ status: 'ready', requestId: 0, response: NONE }))
  const sequence = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    controller.current?.abort()
    controller.current = null
  }, [])

  useEffect(() => stop, [stop])

  const request = useCallback(
    (date: string, taskIds: number[]) => {
      stop()
      const requestId = ++sequence.current
      const key = suggestionsKey(date, taskIds)
      const known = remembered.get(key)
      if (known) {
        setState({ status: 'ready', requestId, response: known })
        return
      }
      if (taskIds.length === 0) {
        setState({ status: 'ready', requestId, response: NONE })
        return
      }
      setState(startSuggestions(requestId))
      const abort = new AbortController()
      controller.current = abort
      timer.current = setTimeout(() => {
        abort.abort()
        setState((previous) => timeoutSuggestions(previous, requestId))
      }, SUGGESTION_TIMEOUT_MS)
      requestSuggestions(taskIds, abort.signal).then(
        (response) => {
          if (abort.signal.aborted) return
          remembered.set(key, response)
          if (timer.current) clearTimeout(timer.current)
          setState((previous) => receiveSuggestions(previous, requestId, response))
        },
        () => {
          if (abort.signal.aborted) return
          if (timer.current) clearTimeout(timer.current)
          setState((previous) => receiveSuggestions(previous, requestId, NONE))
        },
      )
    },
    [stop],
  )

  return { suggestions: state, request }
}
