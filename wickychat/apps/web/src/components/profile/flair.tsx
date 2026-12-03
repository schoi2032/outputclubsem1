'use client'
import {
  type BubbleSpec,
  bubbleById,
  type MentionStyleSpec,
  type NameEffectSpec,
  type ReactionSkinSpec,
  specFromValue,
  type TypingSpec,
} from '@quid/shared'
import { cn } from '@quid/ui'
import type { CSSProperties } from 'react'
import { flairCssClass } from '@/lib/flair-css'
import { LiveLayer } from './live-layer'

type Vars = CSSProperties & Record<`--${string}`, string | number>

const grad = (cols: string[], angle = 90) =>
  cols.length === 1 ? cols[0]! : `linear-gradient(${angle}deg, ${cols.join(', ')})`

export function nameEffectProps(spec: NameEffectSpec | null) {
  if (!spec) return null
  const [c1, c2 = c1, c3 = c2] = spec.colors as [string, string?, string?]
  const style: Vars = {
    '--ne1': c1,
    '--ne2': c2 ?? c1,
    '--ne3': c3 ?? c2 ?? c1,
    '--ne-t': `${(3 / spec.speed).toFixed(2)}s`,
  }
  return { className: `q-ne q-ne-${spec.anim}`, style }
}

export function nameFxFor(value?: string | null) {
  const p = nameEffectProps(specFromValue('name_effect', value))
  return p ? { ...p, className: cn(p.className, flairCssClass('name_effect', value)) } : null
}

export function bubbleProps(value?: string | null): { className: string; style?: Vars } {
  const builtin = bubbleById(value)
  if (builtin) return { className: `q-bubble q-bubble-${builtin.id.slice(2)}` }
  const spec = specFromValue('bubble', value)
  if (!spec) return { className: '' }
  const p = customBubble(spec)
  return { ...p, className: cn(p.className, flairCssClass('bubble', value)) }
}

export function customBubble(spec: BubbleSpec) {
  const style: Vars = {
    '--bb-bg': grad(spec.bg, 125),
    '--bb-fg': spec.text,
    '--bb-border': spec.border ?? 'transparent',
    '--bb-c1': spec.bg[0]!,
  }
  return {
    className: cn(
      'q-bubble q-bubble-custom',
      `q-bb-shape-${spec.shape}`,
      spec.border && spec.borderStyle !== 'none' && `q-bb-border-${spec.borderStyle}`,
      spec.pattern !== 'none' && `q-bb-pat-${spec.pattern}`,
      spec.anim !== 'none' && `q-bb-anim-${spec.anim}`,
    ),
    style,
  }
}

export function reactionSkinProps(value?: string | null) {
  const spec = specFromValue('reaction_skin', value)
  if (!spec) return null
  const p = reactionSkinFromSpec(spec)
  return { ...p, className: cn(p.className, flairCssClass('reaction_skin', value)) }
}

export function reactionSkinFromSpec(spec: ReactionSkinSpec) {
  const style: Vars = {
    '--rs-bg': grad(spec.bg, 135),
    '--rs-border': spec.border,
    '--rs-fg': spec.text,
  }
  return {
    className: cn('q-rs', `q-rs-${spec.shape}`, spec.glow && 'q-rs-glow'),
    style,
  }
}

export function mentionStyleProps(value?: string | null) {
  const spec = specFromValue('mention_style', value)
  if (!spec) return null
  const p = mentionFromSpec(spec)
  return { ...p, className: cn(p.className, flairCssClass('mention_style', value)) }
}

export function mentionFromSpec(spec: MentionStyleSpec) {
  const style: Vars = { '--ms-bg': grad(spec.bg, 120), '--ms-fg': spec.text }
  return { className: cn('q-ms', `q-ms-${spec.shape}`, spec.glow && 'q-ms-glow'), style }
}

export function TypingLine({
  spec,
  text,
  value,
}: {
  spec: TypingSpec | null
  text: string
  value?: string | null
}) {
  const words = spec?.textColors
    ? nameEffectProps({ colors: spec.textColors, anim: spec.textAnim ?? 'none', speed: 1 })
    : null
  const pill: Vars | undefined = spec?.bg
    ? { '--typ-bg': grad(spec.bg, 110), '--typ-border': spec.border ?? 'transparent' }
    : undefined
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5',
        pill && 'q-ty-pill',
        flairCssClass('typing', value),
        'q-live-host',
        spec?.size === 'small' && 'text-[10px]',
        spec?.size === 'big' && 'text-[13px]',
      )}
      style={pill}
    >
      <LiveLayer kind="typing" value={value} pad={3} />
      {spec ? (
        <TypingGlyphs spec={spec} />
      ) : (
        <span className="inline-flex gap-0.5">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-1 animate-bounce rounded-full bg-fg-subtle"
              style={{ animationDelay: `${i * 120}ms` }}
            />
          ))}
        </span>
      )}
      <span
        className={cn(
          'q-ty-words',
          words?.className,
          spec?.font && `q-font-${spec.font}`,
          spec?.bold && 'font-bold',
          spec?.italic && 'italic',
        )}
        style={words?.style}
      >
        {text}…
      </span>
    </span>
  )
}

export function TypingGlyphs({ spec }: { spec: TypingSpec }) {
  return (
    <span
      className={`q-ty q-ty-glyphs q-ty-${spec.anim}`}
      style={spec.color ? { color: spec.color } : undefined}
      aria-hidden="true"
    >
      {spec.glyphs.map((g, i) => (
        <span key={i} style={{ animationDelay: `${i * 140}ms` }}>
          {g}
        </span>
      ))}
    </span>
  )
}
