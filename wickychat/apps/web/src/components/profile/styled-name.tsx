'use client'
import type { UserSummary } from '@quid/shared'
import { cn, useCosmeticsOn } from '@quid/ui'
import { displayName } from '@/lib/format'
import { nameFxFor } from './flair'
import { LiveLayer } from './live-layer'

const HEX = /^#[0-9a-fA-F]{6}$/

/** Classes and inline style for someone's chosen name font and colour(s). */
export function nameStyleProps(style: UserSummary['nameStyle'], className?: string) {
  const font = style?.font && style.font !== 'default' ? `q-font-${style.font}` : ''
  const colors = (style?.colors ?? []).filter((c) => HEX.test(c))
  if (colors.length >= 2)
    return {
      className: cn(font, 'q-name-gradient', className),
      style: { '--q-n1': colors[0], '--q-n2': colors[1] } as React.CSSProperties,
    }
  return {
    className: cn(font, className),
    style: colors[0] ? { color: colors[0] } : undefined,
  }
}

/** A person's display name in their chosen font and colour. */
export function StyledName({ user, className }: { user: UserSummary; className?: string }) {
  const on = useCosmeticsOn()
  const fx = on ? nameFxFor(user.nameEffect) : null
  if (!on) return <span className={className}>{displayName(user)}</span>
  if (fx) {
    const f = user.nameStyle?.font
    return (
      <span
        className={cn(
          f && f !== 'default' && `q-font-${f}`,
          fx.className,
          'q-live-host',
          className,
        )}
        style={fx.style}
      >
        <LiveLayer kind="name_effect" value={user.nameEffect} pad={4} />
        {displayName(user)}
      </span>
    )
  }
  return <span {...nameStyleProps(user.nameStyle, className)}>{displayName(user)}</span>
}
