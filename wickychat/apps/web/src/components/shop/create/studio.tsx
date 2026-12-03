'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faAt,
  faBell,
  faComment,
  faImage,
  faPalette,
  faPencil,
  faPuzzlePiece,
  faRainbow,
  faRobot,
  faTag,
  faThumbsUp,
  faWandMagicSparkles,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { type ItemKind, isSpecKind } from '@quid/shared'
import { Button, cn } from '@quid/ui'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { CreateCosmetic, CreateFlairItem, CreateImageItem, CreateTheme } from './classic'
import { EffectMaker, type EffectStart } from './effect-maker'
import { ThemeMaker } from './theme-maker'

type StudioKind = ItemKind

const CARDS: { kind: StudioKind; icon: IconDefinition; title: string; blurb: string }[] = [
  {
    kind: 'effect',
    icon: faWandMagicSparkles,
    title: 'Profile effect',
    blurb: 'Emoji, pictures or GIFs flying over your card',
  },
  {
    kind: 'decoration',
    icon: faImage,
    title: 'Decoration',
    blurb: 'A frame or sticker around your picture',
  },
  { kind: 'plate', icon: faTag, title: 'Name plate', blurb: 'A picture behind your name' },
  {
    kind: 'theme',
    icon: faPalette,
    title: 'Theme',
    blurb: 'Pick colours for the whole app, no code',
  },
  {
    kind: 'bubble',
    icon: faComment,
    title: 'Chat bubble',
    blurb: 'Colours and patterns for your messages',
  },
  {
    kind: 'name_effect',
    icon: faRainbow,
    title: 'Name effect',
    blurb: 'Make your name shimmer or glow',
  },
  {
    kind: 'typing',
    icon: faPencil,
    title: 'Typing indicator',
    blurb: 'What people see while you type',
  },
  {
    kind: 'reaction_skin',
    icon: faThumbsUp,
    title: 'Reaction skin',
    blurb: 'A look for your reactions',
  },
  { kind: 'mention_style', icon: faAt, title: 'Mention style', blurb: 'How your @mentions look' },
  { kind: 'sound_pack', icon: faBell, title: 'Sound pack', blurb: 'Your own ping and send sounds' },
]

export function Studio({
  effectStart,
  onAi,
}: {
  effectStart?: EffectStart | null
  onAi: () => void
}) {
  const [kind, setKind] = useState<StudioKind | null>(effectStart ? 'effect' : null)
  const [classic, setClassic] = useState(false)
  const [themeCss, setThemeCss] = useState<string | null>(null)

  if (!kind)
    return (
      <div className="flex flex-col gap-5">
        <section className="rounded-xl border border-border bg-gradient-to-br from-[#3bceac]/10 to-[#8052ff]/10 p-4 text-[13px]">
          <p className="text-[16px] font-bold">
            <FontAwesomeIcon icon={faPuzzlePiece} className="mr-1.5 text-[15px]" />
            Easy studio
          </p>
          <p className="mt-1 text-fg-muted">
            Pick what you want to make. Everything here is buttons, sliders and colour pickers so
            you dont need to know any code. Want to write CSS? Theres still the Classic tab.
          </p>
          <Button size="sm" className="mt-3" onClick={onAi}>
            <FontAwesomeIcon icon={faRobot} />
            Not sure what to make? Let AI help
          </Button>
        </section>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CARDS.map((c) => (
            <li key={c.kind}>
              <button
                type="button"
                onClick={() => {
                  setKind(c.kind)
                  setClassic(false)
                  setThemeCss(null)
                }}
                className="flex h-full w-full items-start gap-3 rounded-xl border border-border p-4 text-left transition-colors hover:border-accent hover:bg-accent-subtle"
              >
                <span className="text-[26px] leading-none text-accent-text">
                  <FontAwesomeIcon icon={c.icon} fixedWidth />
                </span>
                <span>
                  <span className="block text-[14px] font-semibold">{c.title}</span>
                  <span className="block text-xs text-fg-muted">{c.blurb}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    )

  const card = CARDS.find((c) => c.kind === kind)!
  const hasEasy = kind === 'effect' || kind === 'theme'
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setKind(null)}>
          <ArrowLeft /> Back
        </Button>
        <p className="text-[15px] font-bold">
          <FontAwesomeIcon icon={card.icon} className="mr-1.5 text-[14px]" />
          {card.title}
        </p>
        {hasEasy && (
          <div className="ml-auto inline-flex rounded-lg border border-border p-0.5 text-[13px]">
            {[false, true].map((c) => (
              <button
                key={String(c)}
                type="button"
                aria-pressed={classic === c}
                onClick={() => setClassic(c)}
                className={cn(
                  'rounded-md px-3 py-1',
                  classic === c ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:bg-bg-muted',
                )}
              >
                {c ? (
                  kind === 'effect' ? (
                    <>
                      <FontAwesomeIcon icon={faImage} className="mr-1.5 text-[12px]" />
                      One picture
                    </>
                  ) : (
                    '</> CSS'
                  )
                ) : (
                  <>
                    <FontAwesomeIcon icon={faPuzzlePiece} className="mr-1.5 text-[12px]" />
                    Easy
                  </>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
      {kind === 'effect' ? (
        classic ? (
          <CreateImageItem kind="effect" simple />
        ) : (
          <EffectMaker key={JSON.stringify(effectStart ?? null)} start={effectStart ?? undefined} />
        )
      ) : kind === 'theme' ? (
        classic ? (
          <CreateTheme key={themeCss ?? ''} start={themeCss ?? undefined} />
        ) : (
          <ThemeMaker
            onClassic={(css) => {
              setThemeCss(css)
              setClassic(true)
            }}
          />
        )
      ) : kind === 'decoration' ? (
        <CreateCosmetic simple />
      ) : kind === 'plate' ? (
        <CreateImageItem kind="plate" simple />
      ) : isSpecKind(kind) ? (
        <CreateFlairItem key={kind} kind={kind} simple />
      ) : null}
    </div>
  )
}
