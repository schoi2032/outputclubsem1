'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faArrowDown,
  faArrowUp,
  faBasketball,
  faBurst,
  faChampagneGlasses,
  faFire,
  faHeart,
  faHurricane,
  faImage,
  faSnowflake,
  faWandMagicSparkles,
  faWater,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { EFFECT_GLOWS, EFFECT_MOTIONS, type EffectSpec, parseEffectSpec } from '@quid/shared'
import { Avatar, Button, cn, Input } from '@quid/ui'
import { X } from 'lucide-react'
import { useState } from 'react'
import { useOrgContext } from '@/components/org-context'
import { EffectSpecLayer } from '@/components/profile/cosmetics-fx'
import { displayName } from '@/lib/format'
import { type Pic, PicChips, PicPicker, picUrl, useBasics, useSubmitCosmetic } from './kit'

const MOTION: Record<EffectSpec['motion'], { icon: IconDefinition; label: string }> = {
  fall: { icon: faArrowDown, label: 'Fall' },
  rise: { icon: faArrowUp, label: 'Float up' },
  drift: { icon: faWater, label: 'Drift' },
  twinkle: { icon: faWandMagicSparkles, label: 'Twinkle' },
  swirl: { icon: faHurricane, label: 'Swirl' },
  bounce: { icon: faBasketball, label: 'Bounce' },
  zoom: { icon: faBurst, label: 'Zoom' },
}

const GLOW: Record<EffectSpec['glow'], string> = {
  none: 'No glow',
  top: 'Top',
  bottom: 'Bottom',
  edges: 'Edges',
  all: 'Pulsing',
}

type Look = {
  particles: string
  motion: EffectSpec['motion']
  amount: number
  size: number
  speed: number
  glow: EffectSpec['glow']
  tint: string
}

const PRESETS: { icon: IconDefinition; label: string; look: Look }[] = [
  {
    icon: faSnowflake,
    label: 'Snow',
    look: {
      particles: '❄️ ❅',
      motion: 'fall',
      amount: 16,
      size: 16,
      speed: 0.8,
      glow: 'top',
      tint: '#9ad7ff',
    },
  },
  {
    icon: faHeart,
    label: 'Hearts',
    look: {
      particles: '💖 💕 💗',
      motion: 'rise',
      amount: 12,
      size: 22,
      speed: 1,
      glow: 'bottom',
      tint: '#ff5cc8',
    },
  },
  {
    icon: faWandMagicSparkles,
    label: 'Sparkle',
    look: {
      particles: '✨ ⭐',
      motion: 'twinkle',
      amount: 14,
      size: 18,
      speed: 1,
      glow: 'edges',
      tint: '#ffd23f',
    },
  },
  {
    icon: faFire,
    label: 'Fire',
    look: {
      particles: '🔥',
      motion: 'rise',
      amount: 18,
      size: 20,
      speed: 1.6,
      glow: 'bottom',
      tint: '#ff6a00',
    },
  },
  {
    icon: faHurricane,
    label: 'Galaxy',
    look: {
      particles: '🪐 ⭐ 🌙',
      motion: 'swirl',
      amount: 10,
      size: 24,
      speed: 0.7,
      glow: 'all',
      tint: '#8052ff',
    },
  },
  {
    icon: faChampagneGlasses,
    label: 'Party',
    look: {
      particles: '🎉 🎊 🥳',
      motion: 'bounce',
      amount: 9,
      size: 26,
      speed: 1.2,
      glow: 'none',
      tint: '#3bceac',
    },
  },
]

export type EffectStart = Partial<Look> & {
  name?: string
  description?: string
  images?: Pic[]
  overlay?: Pic | null
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 6)

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  show,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (n: number) => void
  show?: string
}) {
  return (
    <label className="flex items-center gap-3 text-[13px]">
      <span className="w-20 shrink-0 font-medium">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full max-w-56"
      />
      <span className="w-10 text-xs text-fg-muted tabular-nums">{show ?? value}</span>
    </label>
  )
}

export function EffectMaker({ start }: { start?: EffectStart }) {
  const { me } = useOrgContext()
  const basics = useBasics(140, start)
  const { submit, saving } = useSubmitCosmetic()
  const [look, setLook] = useState<Look>({ ...PRESETS[2]!.look, ...start })
  const [images, setImages] = useState<Pic[]>(start?.images ?? [])
  const [overlay, setOverlay] = useState<Pic | null>(start?.overlay ?? null)
  const set = (p: Partial<Look>) => setLook((l) => ({ ...l, ...p }))

  const spec = parseEffectSpec({
    particles: words(look.particles),
    images: images.map((p) => p.id),
    motion: look.motion,
    amount: look.amount,
    size: look.size,
    speed: look.speed,
    glow: look.glow,
    tint: look.tint,
    overlay: overlay?.id ?? null,
  })

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_280px]">
      <form
        className="flex flex-col gap-5"
        onSubmit={async (e) => {
          e.preventDefault()
          if (spec && (await submit({ kind: 'effect', spec, ...basics.body }))) basics.reset()
        }}
      >
        <section className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">1. Start from one of these (or skip)</p>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setLook(p.look)}
                className="rounded-full border border-border px-3 py-1 text-[13px] hover:bg-bg-muted"
              >
                <FontAwesomeIcon icon={p.icon} className="mr-1.5 text-[12px]" />
                {p.label}
              </button>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">2. What flys around</p>
          <label htmlFor="fx-emoji" className="flex flex-col gap-1 text-[13px]">
            Emoji (up to 6, put spaces between them)
            <Input
              id="fx-emoji"
              value={look.particles}
              maxLength={60}
              onChange={(e) => set({ particles: e.target.value })}
              className="w-64"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <PicPicker
              label="Add your own pictures or GIFs"
              multiple
              disabled={images.length >= 4}
              onAdd={(p) => setImages((x) => [...x, ...p].slice(0, 4))}
            />
            <span className="text-2xs text-fg-subtle">
              Up to 4. Small PNGs or GIFs with a see thru background look best.
            </span>
          </div>
          <PicChips
            pics={images}
            onRemove={(id) => setImages((x) => x.filter((p) => p.id !== id))}
          />
        </section>

        <section className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">3. How it moves</p>
          <div className="flex flex-wrap gap-1.5">
            {EFFECT_MOTIONS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={look.motion === m}
                onClick={() => set({ motion: m })}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-[13px]',
                  look.motion === m
                    ? 'border-accent bg-accent-subtle font-semibold'
                    : 'border-border hover:bg-bg-muted',
                )}
              >
                <FontAwesomeIcon icon={MOTION[m].icon} className="mr-1.5 text-[12px]" />
                {MOTION[m].label}
              </button>
            ))}
          </div>
          <Slider
            label="How many"
            value={look.amount}
            min={3}
            max={30}
            onChange={(n) => set({ amount: n })}
          />
          <Slider
            label="Size"
            value={look.size}
            min={10}
            max={56}
            onChange={(n) => set({ size: n })}
            show={`${look.size}px`}
          />
          <Slider
            label="Speed"
            value={look.speed}
            min={0.4}
            max={3}
            step={0.1}
            onChange={(n) => set({ speed: n })}
            show={`${look.speed.toFixed(1)}x`}
          />
        </section>

        <section className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">4. Glow and extras</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {EFFECT_GLOWS.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={look.glow === g}
                onClick={() => set({ glow: g })}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-[13px]',
                  look.glow === g
                    ? 'border-accent bg-accent-subtle font-semibold'
                    : 'border-border hover:bg-bg-muted',
                )}
              >
                {GLOW[g]}
              </button>
            ))}
            <input
              type="color"
              aria-label="Glow colour"
              value={look.tint}
              onChange={(e) => set({ tint: e.target.value })}
              className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {overlay ? (
              <span className="flex items-center gap-1.5 text-xs">
                <FontAwesomeIcon icon={faImage} />
                {overlay.name}
                <button
                  type="button"
                  aria-label="Remove the full card picture"
                  className="text-fg-subtle hover:text-danger"
                  onClick={() => setOverlay(null)}
                >
                  <X className="size-3.5" />
                </button>
              </span>
            ) : (
              <PicPicker label="Full card GIF (optional)" onAdd={(p) => setOverlay(p[0] ?? null)} />
            )}
            <span className="text-2xs text-fg-subtle">
              A see thru GIF that covers the whole card, like the old style effects.
            </span>
          </div>
        </section>

        <section className="flex flex-col gap-4 border-t border-border pt-4">
          <p className="text-[13px] font-semibold">5. Name it and send it in</p>
          {basics.fields}
        </section>
        <p className="text-xs text-fg-subtle">
          Only use pictures you made or are allowed to use. A teacher checks it before its in the
          Shop.
        </p>
        <div>
          <Button type="submit" variant="primary" loading={saving} disabled={!spec || !basics.ok}>
            Submit for review
          </Button>
        </div>
      </form>

      <div className="flex flex-col items-center gap-3 self-start rounded-xl border border-border p-4 md:sticky md:top-4">
        <p className="text-2xs font-semibold text-fg-subtle uppercase">Live preview</p>
        <div className="relative isolate flex h-96 w-full flex-col items-center overflow-hidden rounded-xl bg-gradient-to-b from-[#3b2a6b] to-[#1b1530] pt-10 text-white">
          <Avatar name={me.name} id={me.id} src={me.avatarUrl} size="xl" />
          <p className="mt-3 text-[15px] font-bold">{displayName(me)}</p>
          <p className="text-xs opacity-70">This is what people see on your card</p>
          {spec ? (
            <EffectSpecLayer key={JSON.stringify(spec)} spec={spec} src={picUrl} />
          ) : (
            <p className="mt-auto mb-6 px-4 text-center text-xs opacity-80">
              Add some emoji, a picture or a glow
            </p>
          )}
        </div>
        <p className="text-[14px] font-semibold">{basics.name || 'Your profile effect'}</p>
      </div>
    </div>
  )
}
