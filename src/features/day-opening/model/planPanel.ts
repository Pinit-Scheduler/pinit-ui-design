/**
 * 오늘 계획 판의 값. 흐름의 현재 답에서 계산하는 순수 함수이고 서버에 묻지 않는다.
 * 저장 시점은 그대로(계속을 누를 때)이고, 확인해 띠가 뜬 답과 시간 칩의 지금 값만 판에 먼저 보인다.
 */

import { activeItems, type Draft, type DraftItem, type PickCatalogEntry, type Step } from './flow'

export type PendingAnswer =
  | { key: string; field: 'impact' | 'doneCondition'; text: string }
  | { key: string; field: 'minutes'; minutes: number }

export type PlanPanelInput = {
  draft: Draft
  step: Step | null
  pending: PendingAnswer | null
  picking: readonly PickCatalogEntry[] | null
  /** 오늘 가능한가에서 켜 둔 줄의 키. 그 단계에서만 판이 이 집합을 미룬 것으로 본다. */
  deferPreview: readonly string[] | null
  remainingMinutes: number
  pinned: boolean
}

export type PlanRow = {
  /** 항목 키(`t:`·`s:`). */
  key: string
  n: number
  title: string
  impact: string | null
  doneCondition: string | null
  minutes: number | null
  now: boolean
}

export type PlanPanelView = {
  rows: PlanRow[]
  deferred: { key: string; title: string }[]
  currentIndex: number | null
  totalMinutes: number
  remainingMinutes: number
  overMinutes: number
  over: boolean
  meter: { fill: number; cap: number }
  pinned: boolean
}

export const PANEL_FILL_MS = 450

/** 확인해 띠가 뜬 왜·끝, 그리고 시간 단계에서 고르는 칩의 지금 값. */
export const pendingAnswer = (
  step: Step | null,
  now: { confirmed: boolean; text: string; minutes: number | null },
): PendingAnswer | null => {
  if (!step) return null
  if (step.kind === 'why' && now.confirmed && now.text) return { key: step.key, field: 'impact', text: now.text }
  if (step.kind === 'done' && now.confirmed && now.text) return { key: step.key, field: 'doneCondition', text: now.text }
  if (step.kind === 'time' && now.minutes !== null) return { key: step.key, field: 'minutes', minutes: now.minutes }
  return null
}

/** 첫 순서 먼저, 그다음 목록 차례. 미룬 일은 뺀다. */
export const orderedActive = (draft: Draft): DraftItem[] => {
  const items = activeItems(draft)
  return [
    ...items.filter((item) => item.key === draft.firstKey),
    ...items.filter((item) => item.key !== draft.firstKey),
  ]
}

export const meterOf = (total: number, remaining: number): { fill: number; cap: number } => {
  const max = Math.max(total, remaining, 1) * 1.08
  return { fill: Math.min(1, total / max), cap: Math.min(1, remaining / max) }
}

type RowSource = Pick<DraftItem, 'key' | 'title' | 'impact' | 'doneCondition' | 'plannedMinutes'>

const blank = (entry: Pick<PickCatalogEntry, 'key' | 'title'>): RowSource => ({
  key: entry.key,
  title: entry.title,
  impact: null,
  doneCondition: null,
  plannedMinutes: null,
})

/** 오늘 가능한가에서 켜 둔 줄을 미룬 것으로 본 초안. 미룬 첫 순서는 비운다. */
const previewed = (draft: Draft, deferKeys: readonly string[]): Draft => {
  const on = new Set(deferKeys)
  return {
    items: draft.items.map((item) => (item.deferred === on.has(item.key) ? item : { ...item, deferred: on.has(item.key) })),
    firstKey: draft.firstKey !== null && on.has(draft.firstKey) ? null : draft.firstKey,
  }
}

export const planPanelView = (input: PlanPanelInput): PlanPanelView => {
  const { step, pending, picking, remainingMinutes, pinned } = input
  const draft = input.deferPreview !== null && step?.kind === 'budget' ? previewed(input.draft, input.deferPreview) : input.draft
  const base: RowSource[] = picking
    ? picking.map((entry) => draft.items.find((item) => item.key === entry.key) ?? blank(entry))
    : orderedActive(draft)
  const pickedKeys = new Set(picking ? picking.map((entry) => entry.key) : [])
  const asking =
    !pinned && step !== null && (step.kind === 'why' || step.kind === 'done' || step.kind === 'time' || step.kind === 'when')
      ? step.key
      : null

  let currentIndex: number | null = null
  const rows: PlanRow[] = base.map((item, index) => {
    const mine = pending && pending.key === item.key ? pending : null
    const now = asking === item.key
    if (now) currentIndex = index
    return {
      key: item.key,
      n: index + 1,
      title: item.title,
      impact: mine && mine.field === 'impact' ? mine.text : item.impact,
      doneCondition: mine && mine.field === 'doneCondition' ? mine.text : item.doneCondition,
      minutes: mine && mine.field === 'minutes' ? mine.minutes : item.plannedMinutes,
      now,
    }
  })

  const totalMinutes = rows.reduce((sum, row) => sum + (row.minutes ?? 0), 0)
  const overMinutes = Math.max(0, totalMinutes - remainingMinutes)
  return {
    rows,
    deferred: draft.items.filter((item) => item.deferred && !pickedKeys.has(item.key)).map((item) => ({ key: item.key, title: item.title })),
    currentIndex,
    totalMinutes,
    remainingMinutes,
    overMinutes,
    over: totalMinutes > remainingMinutes,
    meter: meterOf(totalMinutes, remainingMinutes),
    pinned,
  }
}

/** 값이 없다가 생겼거나 바뀐 칸의 키(`<항목 키>:impact|doneCondition|minutes`). */
export const filledKeys = (before: PlanPanelView | null, after: PlanPanelView): string[] => {
  if (!before) return []
  const keys: string[] = []
  for (const row of after.rows) {
    const old = before.rows.find((candidate) => candidate.key === row.key)
    for (const field of ['impact', 'doneCondition', 'minutes'] as const) {
      if (row[field] !== null && row[field] !== (old ? old[field] : null)) keys.push(`${row.key}:${field}`)
    }
  }
  return keys
}
