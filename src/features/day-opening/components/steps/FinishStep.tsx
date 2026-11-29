import { minutesOf, type Draft } from '../../model/flow'
import { finishSummary, LABELS } from '../../model/labels'
import { orderedActive } from '../../model/planPanel'

type FinishStepProps = {
  draft: Draft
  streak: number
  /** 마친 날을 다시 열었을 때만: 다시 정하기. */
  onReopen?: (() => void) | null
  reopenBusy?: boolean
}

/** 마무리: 제목과 요약. 고른 일 목록과 미룬 일은 오늘 계획 판에 있다. */
const FinishStep = ({ draft, streak, onReopen, reopenBusy }: FinishStepProps) => {
  const items = orderedActive(draft)
  const total = items.reduce((sum, item) => sum + minutesOf(item), 0)
  return (
    <div className="day-opening__finish">
      <h1 tabIndex={-1}>{LABELS.finish.title}</h1>
      <p className="day-opening__lead day-opening__summary">{finishSummary(items.length, total, streak)}</p>
      {onReopen && (
        <button type="button" className="day-opening__link day-opening__reopen" disabled={reopenBusy} onClick={onReopen}>
          {LABELS.finish.reopen}
        </button>
      )}
    </div>
  )
}

export default FinishStep
