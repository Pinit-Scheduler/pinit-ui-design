import assert from 'node:assert/strict'
import test from 'node:test'
import { loadModules } from './support/mocks.mjs'

const load = loadModules()
const guard = load('src/features/day-opening/model/backGuard.ts')

test('기록 표시', () => {
  const marked = guard.withGuard({ from: 'today' })
  assert.equal(guard.isGuarded(marked), true)
  assert.equal(marked.from, 'today', '이미 있던 상태는 남긴다')
  assert.equal(guard.isGuarded(null), false)
  assert.equal(guard.isGuarded({}), false)
  const bare = guard.withGuard(null)
  assert.equal(guard.isGuarded(bare), true)
  assert.deepEqual(Object.keys(bare), [guard.BACK_GUARD_STATE], '상태가 없으면 표시만')
})

test('guardAction 표', () => {
  const rows = [
    [false, false, true, false, 'push'],
    [true, false, true, false, null],
    [false, false, false, false, null],
    [false, true, true, false, 'back'],
    [false, true, false, false, 'leave'],
    [false, true, true, true, 'exit'],
    [false, false, true, true, null],
  ]
  for (const [guarded, popped, canGoBack, exiting, expected] of rows) {
    assert.equal(
      guard.guardAction({ guarded, popped, canGoBack, exiting }),
      expected,
      `g=${guarded} p=${popped} c=${canGoBack} e=${exiting}`,
    )
  }
})
