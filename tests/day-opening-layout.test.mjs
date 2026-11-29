import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('../src/features/day-opening/day-opening.css', import.meta.url), 'utf8')

/** `head`로 시작하는 블록마다 [시작, 끝) 자리와 안쪽 글. 중괄호 깊이를 센다. */
const blocks = (source, head) => {
  const found = []
  for (let from = source.indexOf(head); from >= 0; from = source.indexOf(head, from + 1)) {
    const open = source.indexOf('{', from)
    let depth = 0
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === '{') depth += 1
      else if (source[i] === '}' && (depth -= 1) === 0) {
        found.push({ start: from, end: i + 1, body: source.slice(open + 1, i) })
        break
      }
    }
  }
  return found
}
/** 블록들을 뺀 나머지 글. */
const outside = (source, cut) =>
  cut.reduceRight((rest, block) => rest.slice(0, block.start) + rest.slice(block.end), source)

test('흐름 배치는 container query 두 단계로만 바뀐다', () => {
  assert.ok(css.includes('container: day-opening / inline-size'))
  const tablet = blocks(css, '@container day-opening (min-width: 640px)')
  const desktop = blocks(css, '@container day-opening (min-width: 1024px)')
  assert.equal(tablet.length, 1)
  assert.equal(desktop.length, 1)
  assert.ok(!css.includes('@media (min-width'))
  assert.ok(!css.includes('max-width: 440px'))
  assert.ok(!css.includes('.day-opening__column'))

  for (const value of ['grid-template-columns: minmax(0, 1fr) 360px', 'position: sticky', 'top: 16px', 'max-width: 640px']) {
    assert.ok(desktop[0].body.includes(value), `1024 블록에 ${value}`)
  }
  for (const value of ['max-width: 720px', 'repeat(6, 1fr)', 'min-width: 160px']) {
    assert.ok(tablet[0].body.includes(value), `640 블록에 ${value}`)
  }
  const base = outside(css, [...tablet, ...desktop].sort((a, b) => a.start - b.start))
  assert.ok(base.includes('repeat(3, 1fr)'), '기본에 시간 칩 세 칸')
})
