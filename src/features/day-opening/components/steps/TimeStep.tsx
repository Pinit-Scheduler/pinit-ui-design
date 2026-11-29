import { formatMinutes } from '../../model/format'
import { LABELS } from '../../model/labels'
import StepHeading from './StepHeading'
import TaskLine from './TaskLine'

type TimeStepProps = {
  title: string
  deadlineDate: string | null
  today: string
  chips: number[]
  chosen: number
  locked: boolean
  onChoose: (minutes: number) => void
}

const TimeStep = ({ title, deadlineDate, today, chips, chosen, locked, onChoose }: TimeStepProps) => (
  <>
    <StepHeading kicker={LABELS.time.kicker} title={LABELS.time.title} />
    <TaskLine title={title} deadlineDate={deadlineDate} today={today} />
    <div className="day-opening__chips-grid">
      {chips.map((minutes) => (
        <button
          key={minutes}
          type="button"
          className="day-opening__opt day-opening__opt--chip"
          aria-pressed={chosen === minutes}
          disabled={locked}
          onClick={() => onChoose(minutes)}
        >
          {formatMinutes(minutes)}
        </button>
      ))}
    </div>
  </>
)

export default TimeStep
