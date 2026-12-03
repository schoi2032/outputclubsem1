'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faBolt,
  faHeart,
  faImage,
  faLemon,
  faMoon,
  faSun,
  faTree,
  faWater,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { cssImageUrl, sanitizeThemeCss } from '@quid/shared'
import { Button, cn } from '@quid/ui'
import { Eye, EyeOff, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useOrgContext } from '@/components/org-context'
import { ThemeSwatch } from '@/components/shop/theme-swatch'
import { applyAppTheme } from '@/lib/app-theme'
import { type Pic, PicPicker, useBasics, useSubmitCosmetic } from './kit'

type Colors = { bg: string; panel: string; text: string; accent: string; dark: boolean }

const STARTS: { icon: IconDefinition; label: string; c: Colors }[] = [
  {
    icon: faMoon,
    label: 'Midnight',
    c: { bg: '#15132b', panel: '#0d0b1f', text: '#ece8ff', accent: '#8b6cff', dark: true },
  },
  {
    icon: faHeart,
    label: 'Strawberry',
    c: { bg: '#fff4f6', panel: '#ffe1e8', text: '#3a1720', accent: '#e8436b', dark: false },
  },
  {
    icon: faTree,
    label: 'Forest',
    c: { bg: '#12201a', panel: '#0b1611', text: '#e3f2e8', accent: '#4fc785', dark: true },
  },
  {
    icon: faWater,
    label: 'Ocean',
    c: { bg: '#eef7fb', panel: '#d6ecf5', text: '#0f2a36', accent: '#1f86c9', dark: false },
  },
  {
    icon: faLemon,
    label: 'Lemon',
    c: { bg: '#fffbe8', panel: '#fff1b8', text: '#2e2810', accent: '#c99a06', dark: false },
  },
  {
    icon: faBolt,
    label: 'Neon',
    c: { bg: '#0a0a0f', panel: '#000000', text: '#f2f2f7', accent: '#ff2bd6', dark: true },
  },
]

const mix = (a: string, b: string, pct: number) => `color-mix(in oklab, ${a} ${pct}%, ${b})`

function bright(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16)
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000
}

export function easyThemeCss(c: Colors, picture: string | null, see: number) {
  const glass = (col: string) => (picture && see > 0 ? mix(col, 'transparent', 100 - see) : col)
  const lines = [
    `--q-bg: ${glass(c.bg)};`,
    `--q-bg-subtle: ${glass(mix(c.panel, c.bg, 50))};`,
    `--q-bg-rail: ${glass(c.panel)};`,
    `--q-bg-muted: ${mix(c.text, c.bg, 10)};`,
    `--q-bg-emphasis: ${mix(c.text, c.bg, 18)};`,
    `--q-bg-overlay: ${c.panel};`,
    `--q-border: ${mix(c.text, c.bg, 14)};`,
    `--q-border-strong: ${mix(c.text, c.bg, 28)};`,
    `--q-fg: ${c.text};`,
    `--q-fg-muted: ${mix(c.text, c.bg, 75)};`,
    `--q-fg-subtle: ${mix(c.text, c.bg, 52)};`,
    `--q-accent: ${c.accent};`,
    `--q-accent-hover: ${mix(c.accent, c.text, 85)};`,
    `--q-accent-subtle: ${mix(c.accent, c.bg, c.dark ? 22 : 16)};`,
    `--q-accent-fg: ${bright(c.accent) > 160 ? '#111111' : '#ffffff'};`,
    `--q-accent-text: ${c.accent};`,
    `--q-danger: ${c.dark ? '#ff6b81' : '#d03a3a'};`,
    `--q-success: ${c.dark ? '#5ee0a0' : '#1d9a57'};`,
    `--q-warning: ${c.dark ? '#fcd34d' : '#b7860b'};`,
    `--q-mention-bg: ${mix('#f5a524', c.bg, c.dark ? 18 : 22)};`,
    `--q-mention-border: ${mix('#f5a524', c.bg, 55)};`,
    `color-scheme: ${c.dark ? 'dark' : 'light'};`,
  ]
  const root = `:root[data-wtheme],\n:root.dark[data-wtheme] {\n${lines.map((l) => `  ${l}`).join('\n')}\n}`
  return picture
    ? `${root}\n\n:root[data-wtheme] body {\n  background: ${picture} center / cover fixed;\n}\n`
    : `${root}\n`
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="flex items-center gap-3 text-[13px]">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-12 cursor-pointer rounded border border-border bg-transparent"
      />
      {label}
    </label>
  )
}

export function ThemeMaker({ onClassic }: { onClassic?: (css: string) => void }) {
  const { me } = useOrgContext()
  const basics = useBasics(150)
  const { submit, saving } = useSubmitCosmetic()
  const [c, setC] = useState<Colors>(STARTS[0]!.c)
  const [pic, setPic] = useState<Pic | null>(null)
  const [see, setSee] = useState(35)
  const [previewing, setPreviewing] = useState(false)
  const css = easyThemeCss(c, pic ? cssImageUrl(pic.id) : null, see)
  const clean = sanitizeThemeCss(css).css
  const myThemeKey = JSON.stringify(me.appTheme)

  useEffect(() => {
    if (previewing) applyAppTheme({ css: clean, dark: c.dark }, { cache: false })
  }, [previewing, clean, c.dark])
  useEffect(() => {
    if (!previewing) return
    return () => applyAppTheme(JSON.parse(myThemeKey))
  }, [previewing, myThemeKey])

  const set = (p: Partial<Colors>) => setC((x) => ({ ...x, ...p }))

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_260px]">
      <form
        className="flex flex-col gap-5"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await submit({ kind: 'theme', css, ...basics.body })) {
            basics.reset()
            setPreviewing(false)
          }
        }}
      >
        <section className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">1. Pick a starting look</p>
          <div className="flex flex-wrap gap-1.5">
            {STARTS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setC(s.c)}
                className="rounded-full border border-border px-3 py-1 text-[13px] hover:bg-bg-muted"
              >
                <FontAwesomeIcon icon={s.icon} className="mr-1.5 text-[12px]" />
                {s.label}
              </button>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">2. Change the colours</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <ColorRow label="Background" value={c.bg} onChange={(v) => set({ bg: v })} />
            <ColorRow label="Side bar" value={c.panel} onChange={(v) => set({ panel: v })} />
            <ColorRow label="Text" value={c.text} onChange={(v) => set({ text: v })} />
            <ColorRow
              label="Buttons and links"
              value={c.accent}
              onChange={(v) => set({ accent: v })}
            />
          </div>
          <div className="inline-flex w-fit rounded-lg border border-border p-0.5 text-[13px]">
            {[false, true].map((d) => (
              <button
                key={String(d)}
                type="button"
                aria-pressed={c.dark === d}
                onClick={() => set({ dark: d })}
                className={cn(
                  'rounded-md px-3 py-1',
                  c.dark === d ? 'bg-accent text-accent-fg' : 'text-fg-muted',
                )}
              >
                <FontAwesomeIcon icon={d ? faMoon : faSun} className="mr-1.5 text-[12px]" />
                {d ? 'Dark theme' : 'Light theme'}
              </button>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold">3. A picture behind everything (optional)</p>
          <div className="flex flex-wrap items-center gap-2">
            {pic ? (
              <span className="flex items-center gap-1.5 text-xs">
                <FontAwesomeIcon icon={faImage} />
                {pic.name}
                <button
                  type="button"
                  aria-label="Remove the picture"
                  className="text-fg-subtle hover:text-danger"
                  onClick={() => setPic(null)}
                >
                  <X className="size-3.5" />
                </button>
              </span>
            ) : (
              <PicPicker label="Choose a picture or GIF" onAdd={(p) => setPic(p[0] ?? null)} />
            )}
            <span className="text-2xs text-fg-subtle">
              Big and a bit blurry or dark works best.
            </span>
          </div>
          {pic && (
            <label className="flex items-center gap-3 text-[13px]">
              See thru panels
              <input
                type="range"
                min={0}
                max={70}
                value={see}
                onChange={(e) => setSee(Number(e.target.value))}
              />
              <span className="text-xs text-fg-muted">{see}%</span>
            </label>
          )}
        </section>
        <section className="flex flex-col gap-4 border-t border-border pt-4">
          <p className="text-[13px] font-semibold">4. Name it and send it in</p>
          {basics.fields}
        </section>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setPreviewing((v) => !v)}>
            {previewing ? <EyeOff /> : <Eye />} {previewing ? 'Stop preview' : 'Try it on the app'}
          </Button>
          {onClassic && (
            <Button type="button" variant="ghost" onClick={() => onClassic(css)}>
              Keep editing the CSS
            </Button>
          )}
          <Button type="submit" variant="primary" loading={saving} disabled={!basics.ok}>
            Submit for review
          </Button>
        </div>
      </form>
      <div className="flex flex-col items-center gap-3 self-start rounded-xl border border-border p-5">
        <p className="text-2xs font-semibold text-fg-subtle uppercase">Preview</p>
        <ThemeSwatch css={clean} />
        <p className="text-[14px] font-semibold">{basics.name || 'Your theme'}</p>
      </div>
    </div>
  )
}
