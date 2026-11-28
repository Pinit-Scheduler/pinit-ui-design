import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { StatusPanel } from '@shared/components/common'
import { MOTION_EXIT_MS, prefersReducedMotion } from '@shared/motion/tokens'
import FeedbackFooter from '../components/FeedbackFooter'
import FlowTopBar from '../components/FlowTopBar'
import BudgetStep from '../components/steps/BudgetStep'
import ChoiceStep from '../components/steps/ChoiceStep'
import ConsentStep from '../components/steps/ConsentStep'
import FirstStep from '../components/steps/FirstStep'
import IntroStep from '../components/steps/IntroStep'
import PickStep from '../components/steps/PickStep'
import StepHeading from '../components/steps/StepHeading'
import TimeStep from '../components/steps/TimeStep'
import WarmupStep from '../components/steps/WarmupStep'
import YesterdayStep from '../components/steps/YesterdayStep'
import { useDayKey } from '../hooks/useDayOpeningToday'
import { useDayOpeningFlow, type Session } from '../hooks/useDayOpeningFlow'
import { activeItems, budgetOf } from '../model/flow'
import { keyIntent } from '../model/keys'
import { calibrationChips, disclosureFor, LABELS } from '../model/labels'
import { closeAction } from '../model/today'
import '../day-opening.css'

type Card = { key: string; element: ReactElement; phase: 'in' | 'out' }

const budgetFor = (session: Session) => budgetOf(session.draft, session.today.remainingMinutes)

/** 카드 하나에 질문 하나. 열쇠가 바뀌면 옛 카드는 옆으로 밀려 나가고 새 카드가 들어온다. */
const useCardSwap = (key: string, element: ReactElement): Card[] => {
  const [leaving, setLeaving] = useState<Card | null>(null)
  const last = useRef<{ key: string; element: ReactElement } | null>(null)
  useEffect(() => {
    const previous = last.current
    last.current = { key, element }
    if (!previous || previous.key === key || prefersReducedMotion()) return
    setLeaving({ key: previous.key, element: previous.element, phase: 'out' })
    const timer = setTimeout(() => setLeaving(null), MOTION_EXIT_MS)
    return () => clearTimeout(timer)
    // 옛 카드는 바뀐 순간의 모습으로 둔다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => {
    if (last.current?.key === key) last.current = { key, element }
  })
  return [...(leaving && leaving.key !== key ? [leaving] : []), { key, element, phase: 'in' }]
}

const DayOpeningPage = () => {
  const dayKey = useDayKey()
  const navigate = useNavigate()
  const location = useLocation()
  const flow = useDayOpeningFlow(dayKey)
  const { session, step, item, selection, setSelection, band, cta } = flow
  const stageRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    const action = closeAction(location.state, (window.history.state as { idx?: number } | null)?.idx)
    if (action.back) navigate(-1)
    else navigate(action.to, { replace: true })
  }, [location.state, navigate])

  const ctaRef = useRef(cta)
  useEffect(() => {
    ctaRef.current = cta
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const intent = keyIntent(event, Boolean(ctaRef.current?.enabled))
      if (intent === 'close') {
        event.preventDefault()
        close()
        return
      }
      if (intent !== 'confirm') return
      // 선택지 단추 위의 Enter는 그 단추를 누른다. 단추 띠의 단추는 브라우저가 누른다.
      if (event.target instanceof HTMLButtonElement) return
      event.preventDefault()
      ctaRef.current?.run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const cardKey = session && step ? `${session.flow.at}:${step.kind}:${'taskId' in step ? step.taskId : ''}` : 'none'

  useEffect(() => {
    if (cardKey === 'none') return
    const heading = stageRef.current?.querySelector<HTMLElement>('.day-opening__card[data-phase="in"] h1')
    heading?.focus({ preventScroll: true })
  }, [cardKey])

  const locked = band !== null
  const today = session?.today

  const renderStep = (): ReactElement => {
    if (!session || !step || !today) return <></>
    switch (step.kind) {
      case 'intro':
        return (
          <IntroStep
            date={today.date}
            candidateCount={today.candidates.length}
            remainingMinutes={today.remainingMinutes}
            streak={today.streak.current}
          />
        )
      case 'yesterday':
        return (
          <YesterdayStep
            items={today.yesterdayPending}
            value={selection.yesterday}
            locked={locked}
            onChange={(itemId, outcome) =>
              setSelection((previous) => ({ ...previous, yesterday: { ...previous.yesterday, [itemId]: outcome } }))
            }
          />
        )
      case 'warmup':
        return today.warmup ? (
          <WarmupStep
            question={today.warmup}
            chosen={selection.warmup}
            result={selection.warmupResult}
            onChoose={(index) => setSelection((previous) => ({ ...previous, warmup: index }))}
          />
        ) : (
          <></>
        )
      case 'pick':
        return (
          <PickStep
            entries={session.catalog}
            picked={selection.pick}
            today={today.date}
            preselectedCount={session.ctx.preselectedCount}
            onToggle={(taskId) =>
              setSelection((previous) => ({
                ...previous,
                pick: previous.pick.includes(taskId) ? previous.pick.filter((id) => id !== taskId) : [...previous.pick, taskId],
              }))
            }
            onAdd={(entry) => {
              flow.setSession({ ...session, catalog: [...session.catalog, entry] })
              setSelection((previous) => ({ ...previous, pick: [...previous.pick, entry.taskId] }))
            }}
          />
        )
      case 'consent': {
        const disclosure = disclosureFor(today.suggestions.consent.currentVersion, today.suggestions.consent.provider)
        return disclosure ? <ConsentStep disclosure={disclosure} /> : <></>
      }
      case 'why':
      case 'done':
        return item && flow.optionsView ? (
          <ChoiceStep
            field={step.kind === 'why' ? 'impact' : 'doneCondition'}
            title={item.title}
            deadlineDate={item.deadlineDate}
            today={today.date}
            view={flow.optionsView}
            chosen={selection.choice}
            typed={selection.typed}
            locked={locked}
            onChoose={(option) => setSelection((previous) => ({ ...previous, choice: option, typed: '' }))}
            onType={(text) => setSelection((previous) => ({ ...previous, typed: text, choice: text ? null : previous.choice }))}
          />
        ) : (
          <></>
        )
      case 'time':
        return item ? (
          <TimeStep
            title={item.title}
            deadlineDate={item.deadlineDate}
            today={today.date}
            chips={flow.timeChips}
            chosen={selection.minutes ?? item.defaultMinutes}
            locked={locked}
            onChoose={(minutes) => setSelection((previous) => ({ ...previous, minutes }))}
          />
        ) : (
          <></>
        )
      case 'budget':
        return (
          <BudgetStep
            budget={budgetFor(session)}
            deferTitle={flow.deferTitle}
            choice={selection.budget}
            locked={locked}
            onChoose={(choice) => setSelection((previous) => ({ ...previous, budget: choice }))}
          />
        )
      case 'first':
        return (
          <FirstStep
            items={activeItems(session.draft)}
            chosen={selection.first}
            locked={locked}
            onChoose={(taskId) => setSelection((previous) => ({ ...previous, first: taskId }))}
          />
        )
      case 'finish':
        return <StepHeading title={LABELS.finish.title} />
    }
  }

  const cards = useCardSwap(cardKey, renderStep())

  if (flow.load.status === 'loading' || (!session && flow.load.status !== 'error')) {
    return (
      <div className="day-opening day-opening--status">
        <StatusPanel variant="loading" title={LABELS.todayCard.title} />
      </div>
    )
  }
  if (flow.load.status === 'error' || !session || !cta) {
    return (
      <div className="day-opening day-opening--status">
        <StatusPanel
          variant="error"
          title={flow.load.status === 'error' ? flow.load.message : LABELS.todayCard.failed}
          action={
            <div className="day-opening__status-actions">
              <button type="button" className="workspace-button" onClick={() => void flow.reload()}>
                {LABELS.todayCard.retry}
              </button>
              <button type="button" className="workspace-button workspace-button--ghost" onClick={close}>
                {LABELS.topBar.close}
              </button>
            </div>
          }
        />
      </div>
    )
  }

  const chips = band?.chips
  const chipLabels = chips && item ? calibrationChips(chips.values[0], chips.values[1], item.calibrationFactor ?? 1) : null

  return (
    <div className="day-opening">
      <div className="day-opening__column">
        <FlowTopBar
          progress={flow.progress}
          streak={session.today.streak.current}
          onClose={close}
          saveFailed={flow.saveFailed}
          onRetry={flow.retrySave}
        />
        <div className="day-opening__stage" ref={stageRef}>
          {cards.map((card) => (
            <section key={card.key} className="day-opening__card" data-phase={card.phase} aria-hidden={card.phase === 'out' || undefined}>
              {card.element}
            </section>
          ))}
        </div>
        <FeedbackFooter
          tone={band ? band.tone : flow.rejection ? 'miss' : 'none'}
          title={band?.title}
          body={band?.body}
          error={flow.rejection}
          extra={
            chips && chipLabels ? (
              <div className="day-opening__mini-row">
                {chips.values.map((value, index) => (
                  <button
                    key={value}
                    type="button"
                    className="day-opening__mini"
                    aria-pressed={selection.bandMinutes === value}
                    onClick={() => setSelection((previous) => ({ ...previous, bandMinutes: value }))}
                  >
                    {chipLabels[index]}
                  </button>
                ))}
              </div>
            ) : null
          }
          ctaLabel={cta.label}
          ctaEnabled={cta.enabled}
          onCta={cta.run}
          secondary={band ? null : cta.secondary}
        />
      </div>
    </div>
  )
}

export default DayOpeningPage
