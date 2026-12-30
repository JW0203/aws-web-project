import dayjs from 'dayjs'

interface Props {
  date?: string
}

export default function FollowUpBadge({ date }: Props) {
  if (!date) return <span style={{ color: '#aaa' }}>—</span>

  const today = dayjs().format('YYYY-MM-DD')
  const isOverdue = date < today
  const isToday = date === today

  if (isOverdue) {
    return (
      <span className="badge badge-overdue" title={`Overdue: ${date}`}>
        ⚠ {date}
      </span>
    )
  }
  if (isToday) {
    return (
      <span className="badge badge-pending" title="Due today">
        Today
      </span>
    )
  }
  return <span style={{ color: '#333' }}>{date}</span>
}
