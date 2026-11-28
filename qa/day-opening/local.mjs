import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 하루 열기 화면 확인. 모든 응답은 개발 서버의 내장 mock(VITE_USE_MOCK_API, src/mocks/dayOpening.ts)이 만든다.
// QA_ORIGIN을 주면(예: `npm start`의 http://127.0.0.1:4173) 서버를 띄우지 않고 그 주소를 쓴다.
// 장면마다 새 탭에서 로그인한다(새로 읽으면 mock의 상태가 처음으로 돌아간다). 그 안에서는 메뉴와 단추로만 옮겨 다닌다.
process.env.VITE_USE_MOCK_API = 'true'
const { chromium } = createRequire(import.meta.url)('playwright')

const port = 5199
const origin = process.env.QA_ORIGIN ?? `http://127.0.0.1:${port}`
const root = fileURLToPath(new URL('../../', import.meta.url))
const output = process.env.QA_SCREENSHOT_DIR ?? fileURLToPath(new URL('./screenshots/', import.meta.url))
const viewports = {
  desktop: { width: 1280, height: 860 },
  mobile: { width: 390, height: 800 },
}
const only = process.env.QA_VIEWPORT
const onlyScene = process.env.QA_SCENE

let server = null
if (!process.env.QA_ORIGIN) {
  const { createServer } = await import('vite')
  server = await createServer({ root, clearScreen: false, server: { host: '127.0.0.1', port, strictPort: true } })
  await server.listen()
}

const errors = []
/** 일부러 실패시킨 응답(500·503·409 등)은 앱의 HTTP 도우미가 console.error로 남긴다. 그 장면에서만 기대한 것으로 센다. */
let expected = []
const counters = {}

const settle = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity),
  )

const step = async (page, viewport, name, run, { dark = true } = {}) => {
  try {
    await run()
  } catch (error) {
    const failed = path.join(process.env.QA_FAILED_DIR ?? os.tmpdir(), `day-opening-${viewport}-${name}-failed.png`)
    await page.screenshot({ path: failed }).catch(() => {})
    console.log(`failed ${viewport} ${name} (화면: ${failed})`)
    throw error
  }
  await settle(page)
  counters[viewport] = (counters[viewport] ?? 0) + 1
  const number = String(counters[viewport]).padStart(2, '0')
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  assert.ok(width <= viewports[viewport].width, `${name}: 가로로 넘친다(${width}px)`)
  const file = `${viewport}-${number}-${name}`
  await page.screenshot({ path: path.join(output, `${file}.png`) })
  if (dark) {
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    // 색이 바뀌는 transition이 끝난 뒤에 찍는다.
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(output, `${file}-dark.png`) })
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light'
    })
    await page.waitForTimeout(300)
  }
  console.log(`ok ${viewport} ${name}`)
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const cta = (page) => page.locator('.day-opening__cta')
const heading = (page) => page.locator('.day-opening__card[data-phase="in"] h1')
const band = (page) => page.locator('.day-opening__band')
const card = (page) => page.locator('.day-opening__card[data-phase="in"]')
const progressValue = (page) => page.locator('.day-opening__progress').getAttribute('aria-valuenow').then(Number)

const registerEmail = async (page) => {
  const code = new Promise((resolve) => {
    const listen = (message) => {
      const match = /인증 코드: (\d{6})/.exec(message.text())
      if (!match) return
      page.off('console', listen)
      resolve(match[1])
    }
    page.on('console', listen)
  })
  await page.getByPlaceholder('you@example.com').fill('qa@example.com')
  await button(page, '코드 받기').click()
  await page.getByPlaceholder('6자리 숫자').fill(await code)
  await button(page, '이메일 등록').click()
  await page.waitForURL(/\/app\//)
}

/** `beforeSubmit`은 로그인 화면에서(앱이 오늘 화면을 열기 전에) 부른다. mock 조절은 여기서 건다. */
const login = async (page, { username = 'demo', password = 'demo1234', beforeSubmit = async () => {} } = {}) => {
  await page.goto(`${origin}/login`)
  await page.waitForFunction(() => Boolean(window.__pinitMock))
  await beforeSubmit()
  await page.getByPlaceholder('아이디를 입력하세요').fill(username)
  await page.getByPlaceholder('비밀번호를 입력하세요').fill(password)
  await button(page, '로그인').click()
  await page.waitForURL(/\/(app\/|email-registration$)/)
  if (page.url().endsWith('/email-registration')) await registerEmail(page)
  const skip = page.getByRole('button', { name: '건너뛰기', exact: true })
  await skip.waitFor({ timeout: 5000 }).then(() => skip.click(), () => {})
  await skip.waitFor({ state: 'detached' })
}

const mock = (page, script, arg) => page.evaluate(script, arg)

/**
 * mock은 화면의 fetch를 바꿔 답하므로 네트워크 요청이 없다. 화면의 fetch를 한 겹 감싸 보낸 요청과 받은 응답을 센다.
 * 로그인 뒤(mock이 fetch를 바꾼 뒤) 한 번 부른다.
 */
const recordRequests = (page) =>
  page.evaluate(() => {
    if (window.__qaRequests) return
    const log = []
    window.__qaRequests = log
    const inner = window.fetch
    window.fetch = (input, init) => {
      const request = new Request(input, init)
      const entry = { method: request.method, path: new URL(request.url).pathname, body: init?.body ?? null, done: false, status: null }
      log.push(entry)
      return inner(input, init).then(
        (response) => {
          entry.done = true
          entry.status = response.status
          return response
        },
        (error) => {
          entry.done = true
          throw error
        },
      )
    }
  })
const sent = (page, method, pathname) =>
  page.evaluate(([m, p]) => window.__qaRequests.filter((r) => r.method === m && r.path === p), [method, pathname])

/** 하루 열기로 들어간다(Task 13 전에는 들어가는 단추가 없어 앱 안 이동으로 연다). */
const openFlow = async (page) => {
  await page.evaluate(() => {
    window.history.pushState({ usr: { from: 'today' }, key: 'qa', idx: (window.history.state?.idx ?? 0) + 1 }, '', '/app/day-opening')
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
  await page.waitForURL(/\/app\/day-opening$/)
  await heading(page).waitFor()
}

const pressCta = async (page, label) => {
  const target = cta(page)
  if (label) await target.filter({ hasText: label }).waitFor()
  await target.click()
}

const choose = (page, name) => card(page).getByRole('button', { name, exact: true }).click()

const expectHeading = async (page, text) => {
  await page.waitForFunction(
    (wanted) => document.querySelector('.day-opening__card[data-phase="in"] h1')?.textContent === wanted,
    text,
  )
}

/** 시작~첫 순서. 장면이 필요한 곳에서 멈추게 `until`을 준다. */
const walkFlow = async (page, viewport, { record = true } = {}) => {
  const run = (name, fn) => (record ? step(page, viewport, name, fn) : fn())
  await recordRequests(page)

  await run('intro', async () => {
    await expectHeading(page, '오늘 하루를 열어 볼까요?')
    assert.equal(await page.locator('.day-opening__stats > div').count(), 3)
    assert.equal(await page.locator('.workspace-sidebar').count(), 0, '사이드바가 없다')
    assert.equal(await page.locator('.bottom-tab').count(), 0, '아래 탭이 없다')
    assert.equal(await page.locator('.top-bar').count(), 0, '앱의 위 막대가 없다')
    const box = await page.locator('.day-opening__column').boundingBox()
    assert.ok(box.width <= 440, `카드 줄 폭 ${box.width}`)
    if (viewport === 'desktop') assert.ok(Math.abs(box.x + box.width / 2 - 640) <= 2, '가운데')
  })
  await pressCta(page, '시작하기')

  await run('yesterday', async () => {
    await expectHeading(page, '어제 고른 일은 어떻게 됐나요?')
    const row = card(page).locator('li', { hasText: 'UI 리서치 정리' })
    await row.getByRole('button', { name: '일부만', exact: true }).click()
    await pressCta(page, '확인')
    await band(page).getByText('어제 다짐을 정리했어요').waitFor()
  })
  await pressCta(page, '계속')

  await run('warmup-wrong', async () => {
    const choices = card(page).locator('.day-opening__opt')
    await choices.first().waitFor()
    const count = await choices.count()
    assert.equal(count, 3)
    // mock의 정답은 가장 가까운 마감의 D-day이고 선택지를 섞지 않는다. 오늘 마감이 있으면 D-0이 첫 칸이다.
    await choices.nth(2).click()
    await pressCta(page, '확인')
    await band(page).locator('strong').waitFor()
    const title = await band(page).locator('strong').textContent()
    if (title === '맞아요!') {
      assert.equal(await choices.nth(2).getAttribute('class').then((c) => c.includes('is-right')), true)
    } else {
      assert.equal(title, '정답은 이거예요')
      assert.equal(await card(page).locator('.day-opening__opt.is-right').count(), 1)
      assert.equal(await card(page).locator('.day-opening__opt.is-wrong').count(), 1)
    }
    assert.equal(await choices.nth(0).isDisabled(), true, '다시 누를 수 없다')
  })
  await pressCta(page, '계속')

  await run('pick', async () => {
    await expectHeading(page, '오늘은 어떤 일을 할까요?')
    assert.equal((await cta(page).textContent()).trim(), '3개로 시작')
    const pressed = card(page).locator('.day-opening__opt[aria-pressed="true"]')
    assert.equal(await pressed.count(), 3)
    await pressed.first().click()
    assert.equal((await cta(page).textContent()).trim(), '2개로 시작')
    await card(page).locator('.day-opening__opt[aria-pressed="false"]').first().click()
    assert.equal((await cta(page).textContent()).trim(), '3개로 시작')
  })
  await pressCta(page, '3개로 시작')

  await run('consent', async () => {
    await expectHeading(page, '선택지를 AI가 제안해도 될까요?')
    await page.getByText('외부 AI 제공자(Anthropic)', { exact: false }).waitFor()
  })
  await pressCta(page, '동의하고 계속')

  await run('why-ai', async () => {
    await expectHeading(page, '이 일을 하면 뭐가 좋아지나요?')
    const options = card(page).locator('button.day-opening__opt')
    await options.nth(1).waitFor()
    await options.first().click()
    await pressCta(page, '확인')
    await band(page).getByText('좋아요, 이게 오늘의 이유예요').waitFor()
    const before = (await sent(page, 'PUT', '/v2/day-openings/today')).length
    await pressCta(page, '계속')
    await page.waitForFunction(() => document.querySelector('.day-opening__card[data-phase="in"] h1')?.textContent?.includes('무엇이 끝나'))
    assert.equal((await sent(page, 'PUT', '/v2/day-openings/today')).length, before + 1, 'PUT 한 번')
  })

  await run('done-typed', async () => {
    const input = card(page).locator('input.day-opening__free')
    await input.fill('예상 질문 7개에 답한다')
    await input.press('Enter')
    await band(page).getByText('완료 조건을 정했어요').waitFor()
    await input.press('Enter').catch(() => page.keyboard.press('Enter'))
    await expectHeading(page, '오늘 이 일에 몇 분 쓸까요?')
  })

  await run('time-calibration', async () => {
    await pressCta(page, '확인')
    const chips = page.locator('.day-opening__mini')
    await chips.first().waitFor()
    assert.equal(await chips.count(), 2)
    await chips.filter({ hasText: '그대로' }).click()
    assert.equal(await chips.filter({ hasText: '그대로' }).getAttribute('aria-pressed'), 'true')
  })
  await pressCta(page, '계속')
}

/** 첫 문제의 답을 남은 할 일마다 채운다(AI 첫 선택지 → 확인 → 계속, 시간은 그대로). */
const answerRemaining = async (page) => {
  for (let guard = 0; guard < 40; guard += 1) {
    const title = await heading(page).textContent()
    if (title === '오늘 이 일에 몇 분 쓸까요?') {
      await pressCta(page, '확인')
      const keep = page.locator('.day-opening__mini').filter({ hasText: '그대로' })
      if (await keep.count()) await keep.click()
      await pressCta(page, '계속')
    } else if (title === '이 일을 하면 뭐가 좋아지나요?' || title === '다 했다고 말하려면 무엇이 끝나 있어야 하나요?') {
      const options = card(page).locator('button.day-opening__opt')
      await options.first().waitFor()
      await options.first().click()
      await pressCta(page, '확인')
      await pressCta(page, '계속')
    } else {
      return title
    }
    await page.waitForTimeout(50)
  }
  throw new Error('문제가 끝나지 않는다')
}

const sceneFlow = async (browser, viewport) => {
  const page = await browser.newPage({ viewport: viewports[viewport], deviceScaleFactor: 1 })
  watch(page, viewport)
  await login(page, {
    beforeSubmit: async () => {
      await mock(page, () => window.__pinitMock.dayOpening.setRemainingMinutes(60))
      await mock(page, () => fetch('/v2/time-calibration', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"enabled":true}' }))
    },
  })
  await openFlow(page)
  await walkFlow(page, viewport)
  const reached = await answerRemaining(page)
  assert.equal(reached, '오늘 남은 시간보다 많아요')

  await step(page, viewport, 'budget-over', async () => {
    await page.getByText('이 넘쳐요. 어떻게 할까요?', { exact: false }).waitFor()
    assert.ok(await page.locator('.day-opening__fill.is-over').count())
    assert.equal(await card(page).locator('button.day-opening__opt').count(), 3)
    const before = await progressValue(page)
    await choose(page, '완료 조건을 줄여서 다시 정하기')
    await pressCta(page, '확인')
    await band(page).getByText('가장 긴 일의 완료 조건을 다시 정해요').waitFor()
    await pressCta(page, '계속')
    await expectHeading(page, '다 했다고 말하려면 무엇이 끝나 있어야 하나요?')
    assert.ok((await progressValue(page)) >= before, '막대가 줄지 않았다')
  })
  await answerRemaining(page)
  await choose(page, '그대로 해 보기')
  await pressCta(page, '확인')
  await pressCta(page, '계속')

  await step(page, viewport, 'first', async () => {
    await expectHeading(page, '가장 먼저 손댈 일은 무엇인가요?')
    await card(page).locator('button.day-opening__opt').first().click()
    await pressCta(page, '확인')
    await page.waitForFunction(() => !document.querySelector('.day-opening__card[data-phase="in"] h1')?.textContent?.includes('먼저 손댈'))
  })
  await page.close()
}

const sceneKeyboard = async (browser, viewport) => {
  const page = await browser.newPage({ viewport: viewports[viewport], deviceScaleFactor: 1 })
  watch(page, viewport)
  await login(page)
  await openFlow(page)
  await step(page, viewport, 'keyboard', async () => {
    await pressCta(page, '시작하기')
    await expectHeading(page, '어제 고른 일은 어떻게 됐나요?')
    const nonButtons = await card(page).evaluate((node) =>
      [...node.querySelectorAll('[aria-pressed]')].filter((el) => el.tagName !== 'BUTTON').length,
    )
    assert.equal(nonButtons, 0, '선택지는 모두 단추')
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => document.activeElement?.tagName)
    assert.equal(focused, 'BUTTON')
    await page.keyboard.press('Escape')
    await page.waitForURL(/\/app\/today$/)
  }, { dark: false })
  await page.close()
}

const watch = (page, viewport) => {
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text()
    if (expected.some((pattern) => pattern.test(text))) return
    errors.push(`${viewport}: ${text}`)
  })
  page.on('pageerror', (error) => errors.push(`${viewport} pageerror: ${error.message}`))
}

const scenes = { flow: sceneFlow, keyboard: sceneKeyboard }

await mkdir(output, { recursive: true })
const browser = await chromium.launch()
try {
  for (const viewport of Object.keys(viewports)) {
    if (only && only !== viewport) continue
    for (const [name, scene] of Object.entries(scenes)) {
      if (onlyScene && onlyScene !== name) continue
      expected = []
      await scene(browser, viewport)
    }
  }
} finally {
  await browser.close()
  await server?.close()
}
assert.deepEqual(errors, [], '기대하지 않은 console error')
console.log('day-opening QA: 모든 단계 통과')
