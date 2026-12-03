import { useId } from 'react'
import { cn } from './cn'

export function QuidMark({
  className,
  title = 'WickyChat',
}: {
  className?: string
  title?: string
}) {
  const id = useId()
  return (
    <svg viewBox="0 0 32 32" className={cn('size-7', className)} role="img" aria-label={title}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6c7dff" />
          <stop offset="1" stopColor="#3b48c9" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <path
        d="M10.5 8h11a4 4 0 0 1 4 4v5.5a4 4 0 0 1-4 4h-7.2l-4.3 3.3v-3.4a4 4 0 0 1-3.5-4V12a4 4 0 0 1 4-4Z"
        fill="#ededf3"
      />
      <path
        d="M11 12.4l2.3 5.2 2.7-4.1 2.7 4.1 2.3-5.2"
        fill="none"
        stroke="#3b48c9"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function QuidWordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <QuidMark className="size-7" />
      <span className="text-[19px] font-semibold tracking-[-0.03em]">WickyChat</span>
    </span>
  )
}
