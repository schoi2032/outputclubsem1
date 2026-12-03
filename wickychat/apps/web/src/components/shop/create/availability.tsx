'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { faCartShopping, faGem, faLock } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { COSMETIC_STOCK } from '@quid/shared'
import { cn, Input } from '@quid/ui'
import { useState } from 'react'

export function useAvailability() {
  const [visibility, setVisibility] = useState<'public' | 'private'>('public')
  const [limited, setLimited] = useState(false)
  const [stock, setStock] = useState(25)
  const [dynamic, setDynamic] = useState(false)
  return {
    visibility,
    setVisibility,
    limited,
    setLimited,
    stock,
    setStock,
    dynamic,
    setDynamic,
    body: {
      visibility,
      stock: limited ? stock : null,
      dynamic: dynamic && !limited && visibility === 'public',
    },
  }
}

/** Who can use it (everyone, or private) and whether it's a limited edition. */
export function AvailabilityFields({ a }: { a: ReturnType<typeof useAvailability> }) {
  const opt = (v: 'public' | 'private', icon: IconDefinition, title: string, hint: string) => (
    <button
      type="button"
      aria-pressed={a.visibility === v}
      onClick={() => a.setVisibility(v)}
      className={cn(
        'flex-1 rounded-lg border p-3 text-left',
        a.visibility === v ? 'border-accent bg-accent-subtle' : 'border-border hover:bg-bg-muted',
      )}
    >
      <p className="text-[13px] font-semibold">
        <FontAwesomeIcon icon={icon} className="mr-1.5 text-[12px]" />
        {title}
      </p>
      <p className="text-xs text-fg-muted">{hint}</p>
    </button>
  )
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-medium">Who can use it</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {opt('public', faCartShopping, 'Everyone', 'Free in the Shop for anyone to get.')}
        {opt(
          'private',
          faLock,
          'Just me + who I pick',
          "Not in the Shop. You give copies to friends; they can't pass them on.",
        )}
      </div>
      <label className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={a.limited}
          onChange={(e) => a.setLimited(e.target.checked)}
        />
        <FontAwesomeIcon icon={faGem} className="text-[12px]" />
        Limited edition: only
        <Input
          type="number"
          aria-label="Number of copies"
          min={COSMETIC_STOCK.min}
          max={COSMETIC_STOCK.max}
          value={a.stock}
          disabled={!a.limited}
          onChange={(e) =>
            a.setStock(
              Math.max(
                COSMETIC_STOCK.min,
                Math.min(COSMETIC_STOCK.max, Number(e.target.value) || 1),
              ),
            )
          }
          className="w-20"
        />
        copies can ever be given out
      </label>
      {a.limited && (
        <p className="text-2xs text-fg-subtle">
          Each copy gets a number (#1, #2…). Once they're gone, they're gone.
        </p>
      )}
    </div>
  )
}
