import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'
import type { Task } from '../features/tasks/types/task'
import { normalizeText, textLength } from '../features/mind-map/model/text'
import { mockCalibrationFactor } from './calibration'
import { mockCategoryOwnerId } from './categories'
import { mockSchedules, mockTasks } from './db'
import {
  DAY_OPENING_ZONE_ID,
  dayOpeningNow,
  ensureDayOpeningFixture,
  mockOpenings,
  nextItemId,
  nextOpeningId,
  openingOn,
  setDayOpeningNow,
  shiftDate,
  streakOf,
  todayIn,
  type MockItem,
  type MockOpening,
} from './dayOpeningRecords'
import { effectiveExpectedMinutes, planningWindow } from './planner'
import { trashedTaskOf } from './trash'
import { canSee, placementOf } from './workspaceState'

dayjs.extend(utc)
dayjs.extend(timezone)

// 개발용 모크. 하루 열기 경로(ADR-0038 §3·§4·§6, D1·D2 계획). 규칙의 최종 판정은 서버(D1 DayOpeningPolicy)다.
// 문구는 D1 `DayOpeningErrorMessages`의 것을 그대로 쓴다.

const BASE = '/v2/day-openings'
const MAX_ITEMS = 8
const MIN_ITEMS = 1
const MAX_TEXT_LENGTH = 200
const MIN_MINUTES = 5
const MAX_MINUTES = 720
const MINUTE_STEP = 5
const MAX_RANGE_DAYS = 62
const MAX_CANDIDATES = 8
const PRESELECTED = 3
const AI_DAILY_LIMIT = 10
const HISTORY_DAYS = 62
const DISCLOSURE_VERSION = '1'
const PROVIDER = 'Anthropic'

const MESSAGES = {
  NO_ITEMS: '오늘 할 일을 하나 이상 골라 주세요.',
  TOO_MANY_ITEMS: '오늘 할 일은 8개까지 고를 수 있어요. 몇 개를 빼고 다시 시도해 주세요.',
  DUPLICATE_TASK: '같은 할 일이 두 번 들어 있어요. 하나만 남기고 다시 시도해 주세요.',
  TEXT_EMPTY: '적은 글이 비어 있어요. 글을 적거나 지워 주세요.',
  TEXT_TOO_LONG: '글은 200자까지 적을 수 있어요. 글을 줄여 주세요.',
  SOURCE_WITHOUT_TEXT: '글이 없는 답이 있어요. 화면을 새로고침한 뒤 다시 시도해 주세요.',
  MINUTES_OUT_OF_RANGE: '예상 시간은 5분에서 720분 사이로 정해 주세요.',
  MINUTES_NOT_STEP: '예상 시간은 5분 단위로 정해 주세요.',
  FIRST_TASK_NOT_PICKED: '가장 먼저 할 일은 오늘 하기로 고른 할 일이어야 해요. 다시 골라 주세요.',
  TASK_NOT_PICKABLE: '고를 수 없는 할 일이 들어 있어요. 최신 내용을 불러온 뒤 다시 골라 주세요.',
  CONCURRENT_CHANGE: '다른 화면에서 오늘의 하루 열기가 먼저 바뀌었어요. 최신 내용을 불러온 뒤 다시 골라 주세요.',
  DAY_CHANGED: '날짜가 바뀌었어요. 오늘의 하루 열기를 새로 시작해 주세요.',
  DAY_FINISHED: '오늘의 하루 열기는 이미 마쳤어요. 다시 정하기를 누른 뒤 고쳐 주세요.',
  ITEM_NOT_FOUND: '찾는 항목이 없어요. 화면을 새로고침한 뒤 다시 시도해 주세요.',
  RANGE_TOO_LONG: '한 번에 62일까지만 볼 수 있어요. 기간을 줄여 주세요.',
  RANGE_INVALID: '시작 날짜가 끝 날짜보다 늦어요. 기간을 다시 골라 주세요.',
  OUTCOME_NONE: '결과는 해냈어요, 일부만 했어요, 못 했어요 가운데에서 골라 주세요.',
  CONSENT_OUTDATED: '안내 내용이 바뀌었어요. 새 안내를 확인하고 다시 동의해 주세요.',
  BAD_REQUEST: '요청 내용을 다시 확인해 주세요.',
  SERVER: '잠시 후 다시 시도해 주세요.',
  LOGIN: '로그인이 필요해요.',
} as const

/** AI 선택지(각 40자 이내, 2~3개). */
const AI_TABLE: Record<number, { impacts: string[]; doneConditions: string[] }> = {
  1: {
    impacts: ['다음 스프린트 화면을 근거 있게 정한다', '같은 조사를 두 번 하지 않는다'],
    doneConditions: ['리서치 메모 5개를 표 하나로 묶는다', '결론 3줄을 팀 문서에 올린다'],
  },
  2: {
    impacts: ['알림이 안 오는 문의를 줄인다', '웹 푸시 출시를 막는 일을 없앤다'],
    doneConditions: ['테스트 기기 2대에서 알림을 받는다', '키와 토큰 설정을 문서 1쪽에 남긴다'],
  },
  4: {
    impacts: ['데모에서 핵심을 막힘 없이 보여 준다', '질문에 답할 그림을 미리 갖춘다'],
    doneConditions: ['슬라이드 10장 초안을 완성한다', '데모 순서를 5단계로 적는다'],
  },
  5: {
    impacts: ['분기 성과를 숫자로 설명한다', '다음 분기 목표를 정할 재료를 만든다'],
    doneConditions: ['지표 표 1개와 초안 2쪽을 쓴다', '빠진 숫자 목록을 정리한다'],
  },
  6: {
    impacts: ['답장 밀린 사람을 기다리게 하지 않는다', '중요한 메일을 놓치지 않는다'],
    doneConditions: ['답장할 메일 10통에 답한다', '받은편지함을 30통 아래로 줄인다'],
  },
}
const AI_FALLBACK = {
  impacts: ['마감 전에 여유를 만든다', '다음 일을 막힘 없이 시작한다'],
  doneConditions: ['오늘 몫을 끝내고 결과를 한 줄로 남긴다', '30분마다 진행을 한 줄씩 적는다'],
}

let suggestionSource: 'AI' | 'HISTORY' | 'NONE' | null = null
let suggestionDelay = 900
let available = true
let remainingOverride: number | null = null
let nextSaveFailure: 'lost' | 'server' | null = null
const consents = new Map<number, string>()
const aiUsed = new Map<string, number>()

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const noContent = () => new Response(null, { status: 204 })

type FieldError = { field: string; rejectedValue: unknown; reason: string }
/** 서버의 `ErrorResponse`(`planner.ts`의 `errorBody`와 같은 모양). `message`는 첫 `reason`. */
const errorBody = (status: number, error: string, path: string, errors: FieldError[], message = errors[0]?.reason ?? '') =>
  json({ timestamp: new Date().toISOString(), status, error, message, path: `uri=${path}`, errors }, status)
const badRequest = (path: string, field: string, rejectedValue: unknown, reason: string) =>
  errorBody(400, 'Bad Request', path, [{ field, rejectedValue: rejectedValue ?? null, reason }])
const CONFLICT_MESSAGES = {
  VERSION_CONFLICT: MESSAGES.CONCURRENT_CHANGE,
  DAY_CHANGED: MESSAGES.DAY_CHANGED,
  DAY_FINISHED: MESSAGES.DAY_FINISHED,
} as const
const conflict = (code: keyof typeof CONFLICT_MESSAGES, latestVersion: number | null) =>
  json({ code, message: CONFLICT_MESSAGES[code], latestVersion }, 409)

const readBody = async (request: Request): Promise<Record<string, unknown> | null> => {
  const body: unknown = await request.text().then(JSON.parse).catch(() => null)
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
}

const isCompleted = (task: Task) => task.completed ?? task.isCompleted ?? false

/** 고를 수 있는 할 일: 보이고, 미완료이고, 내 담당. */
const pickable = (actor: number, task: Task) => {
  const placement = placementOf('task', task.id)
  return canSee(actor, placement) && !isCompleted(task) && placement.assigneeId === actor
}
const pickableTask = (actor: number, taskId: number) => {
  const task = mockTasks.find((candidate) => candidate.id === taskId)
  return task && pickable(actor, task) ? task : undefined
}

const taskStateOf = (actor: number, taskId: number) => {
  const task = mockTasks.find((candidate) => candidate.id === taskId)
  if (!task) return trashedTaskOf(taskId) ? 'TRASHED' : 'GONE'
  return placementOf('task', taskId).assigneeId === actor ? 'ACTIVE' : 'NOT_ASSIGNED'
}

const itemView = (actor: number, item: MockItem) => ({
  id: item.id,
  taskId: item.taskId,
  position: item.position,
  taskTitle: item.taskTitle,
  taskState: taskStateOf(actor, item.taskId),
  impact: item.impact,
  impactSource: item.impactSource,
  doneCondition: item.doneCondition,
  doneConditionSource: item.doneConditionSource,
  plannedMinutes: item.plannedMinutes,
  deferred: item.deferred,
  outcome: item.outcome,
  outcomeVia: item.outcomeVia,
  actualMinutes: item.actualMinutes,
})

const openingView = (actor: number, opening: MockOpening) => ({
  id: opening.id,
  date: opening.date,
  startedAt: opening.startedAt,
  finishedAt: opening.finishedAt,
  firstTaskId: opening.firstTaskId,
  version: opening.version,
  items: [...opening.items].sort((a, b) => a.position - b.position).map((item) => itemView(actor, item)),
})

const roundUp = (minutes: number) => Math.min(MAX_MINUTES, Math.ceil(minutes / MINUTE_STEP) * MINUTE_STEP)

/** 같은 할 일의 가장 최근 기록 분, 없으면 작업의 예상 시간(5분 올림, 720 상한). */
const defaultMinutesOf = (actor: number, task: Task) => {
  const recent = mockOpenings
    .filter((opening) => opening.memberId === actor)
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap((opening) => opening.items.filter((item) => item.taskId === task.id && item.plannedMinutes !== null))[0]
  return recent?.plannedMinutes ?? roundUp(effectiveExpectedMinutes(task))
}

type Fact = { task: Task; scheduledStart: number | null; deadline: string | null }

/** 오늘 시작하는 내 일정 → 마감이 오늘 이전·오늘 → 마감이 가까운 순 → 마감 없음 → 중요도 높은 순 → id(D1 `Candidates`). */
const rankedFacts = (actor: number, today: string, zoneId: string): Fact[] => {
  const facts = mockTasks
    .filter((task) => pickable(actor, task))
    .map((task): Fact => {
      const starts = mockSchedules
        .filter((schedule) => schedule.ownerId === actor && schedule.taskId === task.id)
        .map((schedule) => dayjs.tz(schedule.date.dateTime, schedule.date.zoneId || zoneId))
        .filter((start) => start.tz(zoneId).format('YYYY-MM-DD') === today)
        .map((start) => start.valueOf())
      return { task, scheduledStart: starts.length ? Math.min(...starts) : null, deadline: task.dueDate?.date ?? null }
    })
  const late = (fact: Fact) => (fact.deadline !== null && fact.deadline <= today ? 0 : 1)
  return facts.sort(
    (a, b) =>
      Number(a.scheduledStart === null) - Number(b.scheduledStart === null) ||
      (a.scheduledStart ?? 0) - (b.scheduledStart ?? 0) ||
      late(a) - late(b) ||
      (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') ||
      b.task.importance - a.task.importance ||
      a.task.id - b.task.id,
  )
}

/** 데이터가 있는 첫 종류(D1 `WarmupQuestions`). mock은 선택지를 섞지 않는다. */
const warmupFor = (facts: Fact[], today: string) => {
  const dated = facts.filter((fact) => fact.deadline !== null && fact.deadline >= today)
  if (dated.length > 0) {
    const nearest = dated.reduce((a, b) => ((b.deadline as string) < (a.deadline as string) ? b : a))
    const days = dayjs(nearest.deadline).diff(dayjs(today), 'day')
    const start = Math.max(0, days - 1)
    return {
      kind: 'NEAREST_DEADLINE_DDAY',
      prompt: `가장 가까운 마감인 '${nearest.task.title}' 할 일, 마감까지 D-day로 며칠 남았을까요?`,
      choices: [0, 1, 2].map((i) => `D-${start + i}`),
      answerIndex: days - start,
      explanation: `'${nearest.task.title}'의 마감은 ${days === 0 ? '오늘이라 D-0' : `${days}일 뒤라 D-${days}`}예요.`,
    }
  }
  const scheduled = facts.find((fact) => fact.scheduledStart !== null)
  const others = facts.filter((fact) => fact.scheduledStart === null).slice(0, 2)
  if (scheduled && others.length > 0) {
    return {
      kind: 'SCHEDULED_TODAY',
      prompt: '오늘 일정이 잡혀 있는 할 일은 무엇일까요?',
      choices: [scheduled, ...others].map((fact) => fact.task.title),
      answerIndex: 0,
      explanation: `오늘 일정이 잡혀 있는 할 일은 '${scheduled.task.title}' 하나예요.`,
    }
  }
  const weekday = dayjs(today).day()
  const monday = shiftDate(today, -((weekday + 6) % 7))
  const sunday = shiftDate(monday, 6)
  const count = facts.filter((fact) => fact.deadline !== null && fact.deadline >= monday && fact.deadline <= sunday).length
  if (count < 1) return null
  const start = Math.max(0, count - 1)
  return {
    kind: 'DUE_THIS_WEEK_COUNT',
    prompt: '이번 주(월요일부터 일요일까지)에 마감인 할 일은 몇 개일까요?',
    choices: [0, 1, 2].map((i) => `${start + i}개`),
    answerIndex: count - start,
    explanation: `이번 주에 마감인 할 일은 ${count}개예요.`,
  }
}

/** 오늘 시간창에서 지금부터 남은 분. 생활 시간과 미완료 일정이 겹치는 곳은 한 번만 뺀다(D1 `RemainingTime`, 5분 내림). */
const remainingMinutesOf = (actor: number, today: string, zoneId: string, now: number) => {
  if (remainingOverride !== null) return remainingOverride
  const { windowStart, windowEnd, occupied } = planningWindow(today, zoneId, actor, now)
  const from = Math.max(now, windowStart)
  if (from >= windowEnd) return 0
  const clipped = occupied
    .map(({ start, end }) => ({ start: Math.max(start, from), end: Math.min(end, windowEnd) }))
    .filter((span) => span.start < span.end)
    .sort((a, b) => a.start - b.start)
  let busy = 0
  let covered = from
  for (const span of clipped) {
    const start = Math.max(span.start, covered)
    if (start < span.end) {
      busy += span.end - start
      covered = span.end
    }
  }
  const minutes = Math.floor((windowEnd - from - busy) / 60000)
  return minutes - (minutes % MINUTE_STEP)
}

const usedKey = (actor: number, date: string) => `${actor}|${date}`

const readToday = (actor: number, zoneId: string) => {
  const now = dayOpeningNow()
  const today = todayIn(zoneId, now)
  const facts = rankedFacts(actor, today, zoneId)
  const opening = openingOn(actor, today)
  const yesterday = openingOn(actor, shiftDate(today, -1))
  return json({
    date: today,
    zoneId,
    opening: opening ? openingView(actor, opening) : null,
    candidates: facts.slice(0, MAX_CANDIDATES).map(({ task, deadline }, index) => ({
      taskId: task.id,
      title: task.title,
      deadlineDate: deadline,
      importance: task.importance,
      defaultMinutes: defaultMinutesOf(actor, task),
      preselected: index < PRESELECTED,
      calibrationFactor: mockCalibrationFactor(task.difficulty),
    })),
    remainingMinutes: remainingMinutesOf(actor, today, zoneId, now),
    streak: streakOf(actor, today),
    warmup: warmupFor(facts, today),
    yesterdayPending: yesterday
      ? [...yesterday.items]
          .sort((a, b) => a.position - b.position)
          .filter((item) => item.outcome === 'NONE' && !item.deferred)
          .map((item) => itemView(actor, item))
      : [],
    suggestions: {
      available,
      consent: { currentVersion: DISCLOSURE_VERSION, consented: consents.has(actor), provider: PROVIDER },
      dailyLimit: AI_DAILY_LIMIT,
      usedToday: aiUsed.get(usedKey(actor, today)) ?? 0,
    },
  })
}

type Submitted = {
  taskId: number
  impact: string | null
  impactSource: string | null
  doneCondition: string | null
  doneConditionSource: string | null
  plannedMinutes: number | null
  deferred: boolean
}

const asText = (value: unknown) => (typeof value === 'string' ? value : null)

/** D1 `DayOpeningPolicy.normalizeAndValidate`: 개수는 하나만, 나머지는 항목 차례로 모두 모은다. */
const validate = (actor: number, items: Submitted[], firstTaskId: number | null) => {
  if (items.length < MIN_ITEMS) return { errors: [{ field: 'items', rejectedValue: 'NO_ITEMS', reason: MESSAGES.NO_ITEMS }], items }
  if (items.length > MAX_ITEMS)
    return { errors: [{ field: 'items', rejectedValue: 'TOO_MANY_ITEMS', reason: MESSAGES.TOO_MANY_ITEMS }], items }
  const errors: FieldError[] = []
  const add = (field: string, rule: keyof typeof MESSAGES) => errors.push({ field, rejectedValue: rule, reason: MESSAGES[rule] })
  const seen = new Set<number>()
  const normalized = items.map((item, index) => {
    const at = `items[${index}]`
    if (seen.has(item.taskId)) add(`${at}.taskId`, 'DUPLICATE_TASK')
    seen.add(item.taskId)
    if (!pickableTask(actor, item.taskId)) add(`${at}.taskId`, 'TASK_NOT_PICKABLE')
    const text = (field: 'impact' | 'doneCondition') => {
      const raw = item[field]
      const source = item[field === 'impact' ? 'impactSource' : 'doneConditionSource']
      if (raw === null) {
        if (source !== null) add(`${at}.${field}Source`, 'SOURCE_WITHOUT_TEXT')
        return null
      }
      const clean = normalizeText(raw)
      if (clean.length === 0) add(`${at}.${field}`, 'TEXT_EMPTY')
      else if (textLength(clean) > MAX_TEXT_LENGTH) add(`${at}.${field}`, 'TEXT_TOO_LONG')
      return clean
    }
    const impact = text('impact')
    const doneCondition = text('doneCondition')
    if (item.plannedMinutes !== null) {
      if (item.plannedMinutes < MIN_MINUTES || item.plannedMinutes > MAX_MINUTES) add(`${at}.plannedMinutes`, 'MINUTES_OUT_OF_RANGE')
      else if (item.plannedMinutes % MINUTE_STEP !== 0) add(`${at}.plannedMinutes`, 'MINUTES_NOT_STEP')
    }
    return { ...item, impact, doneCondition }
  })
  if (firstTaskId !== null && !items.some((item) => item.taskId === firstTaskId && !item.deferred)) {
    add('firstTaskId', 'FIRST_TASK_NOT_PICKED')
  }
  return { errors, items: normalized }
}

const readItems = (value: unknown): Submitted[] | null => {
  if (!Array.isArray(value)) return null
  const items: Submitted[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null
    const entry = raw as Record<string, unknown>
    if (typeof entry.taskId !== 'number') return null
    items.push({
      taskId: entry.taskId,
      impact: asText(entry.impact),
      impactSource: asText(entry.impactSource),
      doneCondition: asText(entry.doneCondition),
      doneConditionSource: asText(entry.doneConditionSource),
      plannedMinutes: typeof entry.plannedMinutes === 'number' ? entry.plannedMinutes : null,
      deferred: entry.deferred === true,
    })
  }
  return items
}

const saveToday = async (actor: number, zoneId: string, path: string, request: Request) => {
  const body = await readBody(request)
  const items = readItems(body?.items)
  if (!body || typeof body.date !== 'string' || typeof body.expectedVersion !== 'number' || !items)
    return badRequest(path, 'items', null, MESSAGES.BAD_REQUEST)
  const now = dayOpeningNow()
  const today = todayIn(zoneId, now)
  if (body.date !== today) return conflict('DAY_CHANGED', null)
  const existing = openingOn(actor, today)
  const version = existing?.version ?? 0
  // D1 `DayOpeningService.save`: 마친 날이면 읽은 version이 맞아도 먼저 DAY_FINISHED(다시 정하기 뒤에만 저장).
  if (existing?.finishedAt) return conflict('DAY_FINISHED', version)
  if (body.expectedVersion !== version) return conflict('VERSION_CONFLICT', version)
  const firstTaskId = typeof body.firstTaskId === 'number' ? body.firstTaskId : null
  const checked = validate(actor, items, firstTaskId)
  if (checked.errors.length > 0) return errorBody(400, 'Bad Request', path, checked.errors)
  if (nextSaveFailure === 'server') {
    nextSaveFailure = null
    return errorBody(500, 'Internal Server Error', path, [], MESSAGES.SERVER)
  }
  const kept = new Map((existing?.items ?? []).map((item) => [item.taskId, item]))
  const nextItems = checked.items.map((item, position): MockItem => {
    const previous = kept.get(item.taskId)
    return {
      id: previous?.id ?? nextItemId(),
      taskId: item.taskId,
      position,
      taskTitle: mockTasks.find((task) => task.id === item.taskId)?.title ?? previous?.taskTitle ?? '',
      impact: item.impact,
      impactSource: item.impactSource,
      doneCondition: item.doneCondition,
      doneConditionSource: item.doneConditionSource,
      plannedMinutes: item.plannedMinutes,
      deferred: item.deferred,
      outcome: previous?.outcome ?? 'NONE',
      outcomeVia: previous?.outcomeVia ?? null,
      actualMinutes: previous?.actualMinutes ?? null,
    }
  })
  let saved: MockOpening
  if (existing) {
    existing.items = nextItems
    existing.firstTaskId = firstTaskId
    existing.version += 1
    saved = existing
  } else {
    saved = {
      id: nextOpeningId(),
      memberId: actor,
      date: today,
      zoneId,
      startedAt: new Date(now).toISOString(),
      finishedAt: null,
      firstTaskId,
      version: 1,
      items: nextItems,
    }
    mockOpenings.push(saved)
  }
  if (nextSaveFailure === 'lost') {
    nextSaveFailure = null
    return errorBody(503, 'Service Unavailable', path, [], MESSAGES.SERVER)
  }
  return json({ version: saved.version })
}

const finishOrReopen = async (actor: number, zoneId: string, path: string, request: Request, action: 'finish' | 'reopen') => {
  const body = await readBody(request)
  if (!body || typeof body.date !== 'string' || typeof body.expectedVersion !== 'number')
    return badRequest(path, 'expectedVersion', null, MESSAGES.BAD_REQUEST)
  const now = dayOpeningNow()
  const today = todayIn(zoneId, now)
  if (body.date !== today) return conflict('DAY_CHANGED', null)
  const opening = openingOn(actor, today)
  const version = opening?.version ?? 0
  if (action === 'finish' && opening?.finishedAt && body.expectedVersion === version)
    return json({ version, streak: streakOf(actor, today) })
  if (!opening || body.expectedVersion !== version) return conflict('VERSION_CONFLICT', version)
  opening.version += 1
  if (action === 'reopen') {
    opening.finishedAt = null
    return json({ version: opening.version })
  }
  opening.finishedAt = new Date(now).toISOString()
  return json({ version: opening.version, streak: streakOf(actor, today) })
}

const OUTCOMES = ['MET', 'PARTLY', 'NOT_MET']
const VIAS = ['COMPLETION', 'TODAY_SHARE', 'NEXT_MORNING']

const saveOutcome = async (actor: number, itemId: number, path: string, request: Request) => {
  const owner = mockOpenings.find((opening) => opening.memberId === actor && opening.items.some((item) => item.id === itemId))
  const item = owner?.items.find((candidate) => candidate.id === itemId)
  if (!item) return json({ message: MESSAGES.ITEM_NOT_FOUND }, 404)
  const body = await readBody(request)
  if (!body || typeof body.outcome !== 'string' || !OUTCOMES.includes(body.outcome))
    return badRequest(path, 'outcome', body?.outcome, MESSAGES.OUTCOME_NONE)
  if (typeof body.via !== 'string' || !VIAS.includes(body.via)) return badRequest(path, 'via', body.via, MESSAGES.BAD_REQUEST)
  item.outcome = body.outcome as MockItem['outcome']
  item.outcomeVia = body.via
  return noContent()
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

const readRange = (actor: number, path: string, url: URL) => {
  const from = url.searchParams.get('from') ?? ''
  const to = url.searchParams.get('to') ?? ''
  if (!DATE.test(from) || !dayjs(from).isValid()) return badRequest(path, 'from', from, MESSAGES.BAD_REQUEST)
  if (!DATE.test(to) || !dayjs(to).isValid()) return badRequest(path, 'to', to, MESSAGES.BAD_REQUEST)
  if (to < from) return badRequest(path, 'to', to, MESSAGES.RANGE_INVALID)
  if (dayjs(to).diff(dayjs(from), 'day') + 1 > MAX_RANGE_DAYS) return badRequest(path, 'to', 'RANGE_TOO_LONG', MESSAGES.RANGE_TOO_LONG)
  const openings = mockOpenings
    .filter((opening) => opening.memberId === actor && opening.date >= from && opening.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((opening) => openingView(actor, opening))
  return json({ from, to, openings })
}

/** 그 할 일의 오늘 이전 기록에서 최근부터 겹치지 않는 답 셋. */
const historyOf = (actor: number, taskId: number, today: string) => {
  const since = shiftDate(today, -HISTORY_DAYS)
  const items = mockOpenings
    .filter((opening) => opening.memberId === actor && opening.date < today && opening.date >= since)
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap((opening) => opening.items.filter((item) => item.taskId === taskId))
  const distinct = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => !!value))].slice(0, 3)
  return { taskId, impacts: distinct(items.map((item) => item.impact)), doneConditions: distinct(items.map((item) => item.doneCondition)) }
}

const suggest = async (actor: number, zoneId: string, path: string, request: Request) => {
  const body = await readBody(request)
  if (!body || !Array.isArray(body.taskIds)) return badRequest(path, 'taskIds', null, MESSAGES.BAD_REQUEST)
  const today = todayIn(zoneId)
  const ids = [...new Set(body.taskIds.filter((id): id is number => typeof id === 'number'))]
    .filter((id) => pickableTask(actor, id))
    .slice(0, MAX_ITEMS)
  if (suggestionDelay > 0) await new Promise((resolve) => setTimeout(resolve, suggestionDelay))
  if (ids.length === 0) return json({ source: 'NONE', items: [] })
  const key = usedKey(actor, today)
  const used = aiUsed.get(key) ?? 0
  const histories = ids.map((id) => historyOf(actor, id, today))
  const hasHistory = histories.some((entry) => entry.impacts.length > 0 || entry.doneConditions.length > 0)
  const source =
    suggestionSource ??
    (available && consents.has(actor) && used < AI_DAILY_LIMIT ? 'AI' : hasHistory ? 'HISTORY' : 'NONE')
  if (source === 'AI') {
    aiUsed.set(key, used + 1)
    return json({ source, items: ids.map((taskId) => ({ taskId, ...(AI_TABLE[taskId] ?? AI_FALLBACK) })) })
  }
  if (source === 'HISTORY') return json({ source, items: histories })
  return json({ source, items: ids.map((taskId) => ({ taskId, impacts: [], doneConditions: [] })) })
}

const saveConsent = async (actor: number, path: string, request: Request) => {
  const body = await readBody(request)
  if (!body || typeof body.disclosureVersion !== 'string')
    return badRequest(path, 'disclosureVersion', null, MESSAGES.BAD_REQUEST)
  if (body.disclosureVersion !== DISCLOSURE_VERSION)
    return json({ code: 'CONSENT_OUTDATED', message: MESSAGES.CONSENT_OUTDATED, currentVersion: DISCLOSURE_VERSION }, 409)
  if (!consents.has(actor)) consents.set(actor, new Date(dayOpeningNow()).toISOString())
  return json({ disclosureVersion: DISCLOSURE_VERSION, consentedAt: consents.get(actor) })
}

const OUTCOME_PATH = /^\/v2\/day-openings\/items\/(\d+)\/outcome$/

export const handleDayOpening = async (
  path: string,
  method: string,
  request: Request,
  zoneId: string,
): Promise<Response | null> => {
  if (path !== BASE && !path.startsWith(`${BASE}/`)) return null
  const outcome = OUTCOME_PATH.exec(path)
  const route =
    path === `${BASE}/today` && method === 'GET' ? 'read'
    : path === `${BASE}/today` && method === 'PUT' ? 'save'
    : path === `${BASE}/today/suggestions` && method === 'POST' ? 'suggest'
    : path === `${BASE}/today/finish` && method === 'POST' ? 'finish'
    : path === `${BASE}/today/reopen` && method === 'POST' ? 'reopen'
    : path === `${BASE}/consent` && method === 'PUT' ? 'consent'
    : path === BASE && method === 'GET' ? 'range'
    : outcome && method === 'PUT' ? 'outcome'
    : null
  if (!route) return null
  const actor = mockCategoryOwnerId(request)
  if (!actor) return json({ message: MESSAGES.LOGIN }, 401)
  ensureDayOpeningFixture()
  switch (route) {
    case 'read':
      return readToday(actor, zoneId)
    case 'save':
      return saveToday(actor, zoneId, path, request)
    case 'suggest':
      return suggest(actor, zoneId, path, request)
    case 'finish':
    case 'reopen':
      return finishOrReopen(actor, zoneId, path, request, route)
    case 'consent':
      return saveConsent(actor, path, request)
    case 'range':
      return readRange(actor, path, new URL(request.url))
    case 'outcome':
      return saveOutcome(actor, Number(outcome?.[1]), path, request)
  }
}

/** 개발자 도구의 `__pinitMock.dayOpening`. */
export const mockDayOpeningControls = {
  /** 이 mock과 남은 시간 계산의 지금. null이면 Date.now(). */
  setNow(ms: number | null) {
    setDayOpeningNow(ms)
  },
  /** R3의 출처를 정한다. null이면 규칙대로. */
  setSuggestionSource(source: 'AI' | 'HISTORY' | 'NONE' | null) {
    suggestionSource = source
  },
  /** R3를 늦게 답한다(ms, 기본 900). */
  setSuggestionDelay(ms: number) {
    suggestionDelay = Math.max(0, Number(ms) || 0)
  },
  /** AI 스위치(기본 켜짐). */
  setAvailable(on: boolean) {
    available = on
  },
  /** 회원의 AI 동의(기본 없음). */
  setConsented(on: boolean, memberId = 1) {
    if (on) consents.set(memberId, new Date(dayOpeningNow()).toISOString())
    else consents.delete(memberId)
  },
  /** R1의 남은 시간. null이면 계산한다. */
  setRemainingMinutes(minutes: number | null) {
    remainingOverride = minutes
  },
  /** 다음 R2 한 번을 실패시킨다. lost: 반영한 뒤 503, server: 반영하지 않고 500. */
  failNextSave(kind: 'lost' | 'server' | null) {
    nextSaveFailure = kind
  },
  /** 다른 화면이 저장한 것처럼 오늘 기록의 version을 올린다. 새 version(기록이 없으면 0). */
  remoteSave(memberId = 1) {
    ensureDayOpeningFixture()
    const opening = openingOn(memberId, todayIn(DAY_OPENING_ZONE_ID))
    if (!opening) return 0
    opening.version += 1
    return opening.version
  },
  /** 오늘 기록을 지운다. */
  resetToday(memberId = 1) {
    ensureDayOpeningFixture()
    const today = todayIn(DAY_OPENING_ZONE_ID)
    const index = mockOpenings.findIndex((opening) => opening.memberId === memberId && opening.date === today)
    if (index >= 0) mockOpenings.splice(index, 1)
  },
}
