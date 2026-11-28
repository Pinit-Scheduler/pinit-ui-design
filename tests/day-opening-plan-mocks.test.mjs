import assert from 'node:assert/strict'
import test from 'node:test'
import { setup } from './support/mocks.mjs'

const SEOUL_TODAY = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
const shiftDate = (date, days) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}
// 내일은 하루 전체가 시간창이라 지금 몇 시에 돌려도 자리가 있다.
const TOMORROW = shiftDate(SEOUL_TODAY, 1)
const plans = (query = '') => `/v2/plans?date=${TOMORROW}&zoneId=Asia/Seoul${query}`
const minutesOf = (iso) => {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?/.exec(iso)
  return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0)
}

test('파라미터가 없으면 지금과 같다', async () => {
  const { api } = setup()
  const before = await api(plans())
  const again = await api(plans())
  assert.equal(before.status, 200)
  assert.deepEqual(again.body, before.body)
  assert.ok(before.body.blocks.some((block) => block.taskId !== 4 && block.taskId !== 1))
})

test('고른 할 일만 그 분으로', async () => {
  const { api } = setup()
  const { status, body } = await api(plans('&taskIds=4,1&minutes=45,30'))
  assert.equal(status, 200)
  const byTask = Object.fromEntries(body.blocks.map((b) => [b.taskId, minutesOf(b.duration)]))
  assert.equal(byTask[4], 45, '작업 4의 예상 90분과 상관없이')
  assert.equal(body.blocks.every((b) => [1, 4].includes(b.taskId)), true)
  assert.equal(body.objective.dailyObjectiveWork, 'PT1H15M', '하루 목표는 고른 분의 합')
  const far = await api(`/v2/plans?date=${TOMORROW}&zoneId=Asia/Seoul&horizonDays=0&taskIds=6&minutes=30`)
  assert.deepEqual(far.body.blocks.map((b) => [b.taskId, minutesOf(b.duration)]), [[6, 30]], '마감 범위 밖이어도 고른 일은 블록이 된다')
})

test('개수가 다르면 400', async () => {
  const { api } = setup()
  for (const query of ['&taskIds=4,1&minutes=45', '&taskIds=4&minutes=7', '&taskIds=4', '&minutes=30', '&taskIds=4&minutes=725', '&taskIds=a&minutes=30']) {
    const response = await api(plans(query))
    assert.equal(response.status, 400, query)
    assert.equal(response.body.message, '고른 할 일과 시간을 다시 확인해 주세요.')
  }
  const nine = Array.from({ length: 9 }, (_, i) => i + 1)
  assert.equal((await api(plans(`&taskIds=${nine.join(',')}&minutes=${nine.map(() => 30).join(',')}`))).status, 400)
})

test('plannedMinutes로 적용하면 그 길이의 일정', async () => {
  const { api } = setup()
  const preview = (await api(plans('&taskIds=6&minutes=45'))).body
  const block = preview.blocks[0]
  const applied = await api('/v2/plans/apply', 'POST', {
    date: TOMORROW,
    zoneId: 'Asia/Seoul',
    blocks: [{ taskId: 6, startTime: block.start.dateTime, plannedMinutes: 45 }],
  })
  assert.equal(applied.status, 201)
  assert.equal(applied.body.schedules[0].plannedDuration, 'PT45M')
  const fresh = setup()
  const first = (await fresh.api(plans())).body.blocks[0]
  const plain = await fresh.api('/v2/plans/apply', 'POST', {
    date: TOMORROW,
    zoneId: 'Asia/Seoul',
    blocks: [{ taskId: first.taskId, startTime: first.start.dateTime }],
  })
  assert.equal(plain.status, 201)
  assert.equal(plain.body.schedules[0].plannedDuration, first.duration, '없으면 지금과 같다')
})

test('주간 리뷰가 다짐을 센다', async () => {
  const { api, load } = setup()
  // 기록은 이 mock의 지금으로 처음 쓸 때 채운다: 2026-11-28(토) 서울 09:30이면 이번 주는 11/23~11/29.
  load('src/mocks/dayOpening.ts').mockDayOpeningControls.setNow(Date.parse('2026-11-28T00:30:00Z'))
  const { body } = await api('/v2/statistics/weekly-review?weekStart=2026-11-23')
  const { misses, ...counts } = body.commitments
  assert.deepEqual(counts, {
    openedDays: 5,
    longestStreak: 5,
    items: 9,
    met: 4,
    partly: 2,
    notMet: 1,
    unknown: 2,
    deferred: 1,
    plannedMinutes: 305,
    actualMinutes: 335,
    actualUnknown: 4,
  })
  assert.deepEqual(misses.map((m) => [m.date, m.taskId, m.outcome]), [
    ['2026-11-24', 1, 'PARTLY'],
    ['2026-11-25', 4, 'NOT_MET'],
    ['2026-11-26', 5, 'PARTLY'],
  ])
  assert.equal(misses[0].doneCondition, '결론 3줄을 팀 문서에 올린다')
  assert.equal(misses[0].taskTitle, 'UI 리서치 정리')
  const other = (await api('/v2/statistics/weekly-review?weekStart=2026-11-23', 'GET', undefined, { as: 2 })).body.commitments
  assert.equal(other.openedDays, 0)
  assert.equal(other.items, 0)
  assert.deepEqual(other.misses, [])
})
