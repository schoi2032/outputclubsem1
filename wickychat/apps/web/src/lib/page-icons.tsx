'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faBolt,
  faBook,
  faBookOpen,
  faBullhorn,
  faCalculator,
  faCalendarDays,
  faCode,
  faComments,
  faFileLines,
  faFlask,
  faFutbol,
  faGamepad,
  faGlobe,
  faGraduationCap,
  faHeart,
  faLightbulb,
  faListCheck,
  faMasksTheater,
  faMusic,
  faPalette,
  faPenToSquare,
  faRobot,
  faStar,
  faThumbtack,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { cn, Popover, PopoverContent, PopoverTrigger } from '@quid/ui'
import { useState } from 'react'

export const PAGE_ICONS: Record<string, IconDefinition> = {
  'file-lines': faFileLines,
  'pen-to-square': faPenToSquare,
  'list-check': faListCheck,
  book: faBook,
  'book-open': faBookOpen,
  flask: faFlask,
  calculator: faCalculator,
  globe: faGlobe,
  code: faCode,
  palette: faPalette,
  music: faMusic,
  futbol: faFutbol,
  'masks-theater': faMasksTheater,
  robot: faRobot,
  gamepad: faGamepad,
  'graduation-cap': faGraduationCap,
  'calendar-days': faCalendarDays,
  comments: faComments,
  lightbulb: faLightbulb,
  bullhorn: faBullhorn,
  thumbtack: faThumbtack,
  star: faStar,
  heart: faHeart,
  bolt: faBolt,
}

export function iconFor(value: string | null | undefined, fallback = 'file-lines') {
  return PAGE_ICONS[value && PAGE_ICONS[value] ? value : fallback] ?? faFileLines
}

export function PageIcon({
  value,
  fallback,
  className,
}: {
  value: string | null | undefined
  fallback?: string
  className?: string
}) {
  return <FontAwesomeIcon icon={iconFor(value, fallback)} className={className} />
}

export function IconPicker({
  value,
  onPick,
  label = 'Change icon',
  className,
  iconClassName,
}: {
  value: string
  onPick: (key: string) => void
  label?: string
  className?: string
  iconClassName?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className={className}>
          <PageIcon value={value} className={iconClassName} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="grid w-64 grid-cols-6 gap-1 p-2">
        {Object.entries(PAGE_ICONS).map(([key, icon]) => (
          <button
            key={key}
            type="button"
            aria-label={key.replace(/-/g, ' ')}
            onClick={() => {
              onPick(key)
              setOpen(false)
            }}
            className={cn(
              'flex size-9 items-center justify-center rounded-md text-fg-muted hover:bg-bg-muted hover:text-fg',
              iconFor(value) === icon && 'bg-accent-subtle text-accent-text',
            )}
          >
            <FontAwesomeIcon icon={icon} className="size-4" />
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
