import { useEffect, useState } from 'react'
import dayjs from 'dayjs'

export default function useToday() {
  const [today, setToday] = useState(() => dayjs().format('YYYY-MM-DD'))
  useEffect(() => {
    const refresh = () => setToday(dayjs().format('YYYY-MM-DD'))
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return today
}
