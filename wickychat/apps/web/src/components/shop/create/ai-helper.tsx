'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faAt,
  faComment,
  faImage,
  faPalette,
  faPencil,
  faRainbow,
  faRobot,
  faTag,
  faThumbsUp,
  faTriangleExclamation,
  faWandMagicSparkles,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  cssImageUrl,
  EFFECT_GLOWS,
  EFFECT_MOTIONS,
  type EffectSpec,
  NAME_ANIMS,
  parseEffectSpec,
  parseSpec,
  type SpecKind,
  STICKER_POSITIONS,
  type StickerPosition,
  sanitizeThemeCss,
  specValue,
  TYPING_ANIMS,
  TYPING_FONTS,
} from '@quid/shared'
import { Avatar, Button, cn, Textarea, toast } from '@quid/ui'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useOrgContext } from '@/components/org-context'
import { EffectSpecLayer } from '@/components/profile/cosmetics-fx'
import { FlairPreview } from '@/components/shop/flair-preview'
import { ThemeSwatch } from '@/components/shop/theme-swatch'
import { displayName } from '@/lib/format'
import { CustomPreview } from './classic'
import type { EffectStart } from './effect-maker'
import { type Pic, PicChips, PicPicker, picUrl, useBasics, useSubmitCosmetic } from './kit'
import { easyThemeCss } from './theme-maker'

export type AiKind =
  | 'effect'
  | 'decoration'
  | 'plate'
  | 'theme'
  | 'bubble'
  | 'name_effect'
  | 'typing'
  | 'reaction_skin'
  | 'mention_style'

export const AI_KINDS: { id: AiKind; icon: IconDefinition; label: string; what: string }[] = [
  {
    id: 'effect',
    icon: faWandMagicSparkles,
    label: 'Profile effect',
    what: 'an animated effect that plays over my profile card',
  },
  {
    id: 'decoration',
    icon: faImage,
    label: 'Decoration',
    what: 'a frame and/or sticker that goes around my profile picture',
  },
  {
    id: 'plate',
    icon: faTag,
    label: 'Name plate',
    what: 'a wide picture that goes behind my name',
  },
  { id: 'theme', icon: faPalette, label: 'Theme', what: 'a colour theme for the whole chat app' },
  {
    id: 'bubble',
    icon: faComment,
    label: 'Chat bubble',
    what: 'a style for my chat message bubbles',
  },
  {
    id: 'name_effect',
    icon: faRainbow,
    label: 'Name effect',
    what: 'an animated colour effect on my name',
  },
  { id: 'typing', icon: faPencil, label: 'Typing indicator', what: 'what shows when im typing' },
  {
    id: 'reaction_skin',
    icon: faThumbsUp,
    label: 'Reaction skin',
    what: 'a style for the reaction pills under messages',
  },
  {
    id: 'mention_style',
    icon: faAt,
    label: 'Mention style',
    what: 'a style for when I @mention someone',
  },
]

const list = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join(', ')

const FORMAT: Record<AiKind, string> = {
  effect: `{
  "name": "short name",
  "description": "one short sentence",
  "particles": ["up to 6 emoji"],
  "images": ["up to 4 of my picture file names to use as particles"],
  "overlay": "one of my picture file names that covers the whole card, or null",
  "motion": one of ${list(EFFECT_MOTIONS)},
  "amount": 3 to 30,
  "size": 10 to 56 (pixels),
  "speed": 0.4 to 3,
  "glow": one of ${list(EFFECT_GLOWS)},
  "tint": "#rrggbb glow colour"
}`,
  decoration: `{
  "name": "short name",
  "description": "one short sentence",
  "frame": "one of my picture file names for a square frame with a see through middle, or null",
  "sticker": "one of my picture file names for a small sticker, or null",
  "stickerPosition": one of ${list(STICKER_POSITIONS)} (t = top, b = bottom, l = left, r = right)
}
At least one of frame or sticker has to be set.`,
  plate: `{
  "name": "short name",
  "description": "one short sentence",
  "image": "one of my picture file names, a wide picture (about 600x80)"
}`,
  theme: `{
  "name": "short name",
  "description": "one short sentence",
  "colors": { "bg": "#rrggbb", "panel": "#rrggbb", "text": "#rrggbb", "accent": "#rrggbb" },
  "dark": true or false,
  "background": "one of my picture file names to put behind everything, or null"
}
"bg" is the main background, "panel" is the side bar, "accent" is buttons and links. Make sure the text is easy to read on the background.`,
  bubble: `{
  "name": "short name",
  "description": "one short sentence",
  "spec": {
    "bg": ["1 to 3 #rrggbb colours, more than one makes a gradient"],
    "text": "#rrggbb",
    "border": "#rrggbb or null",
    "borderStyle": one of "solid", "dashed", "dotted", "none",
    "shape": one of "round", "soft", "square",
    "pattern": one of "none", "dots", "stripes", "grid", "stars",
    "anim": one of "none", "shimmer", "glow", "gradient"
  }
}`,
  name_effect: `{
  "name": "short name",
  "description": "one short sentence",
  "spec": {
    "colors": ["1 to 4 #rrggbb colours"],
    "anim": one of ${list(NAME_ANIMS)},
    "speed": 0.5 to 3
  }
}`,
  typing: `{
  "name": "short name",
  "description": "one short sentence",
  "spec": {
    "glyphs": ["1 to 3 emoji or symbols"],
    "anim": one of ${list(TYPING_ANIMS)},
    "color": "#rrggbb (optional)",
    "phrase": "2 to 24 letters that replace 'is typing', like 'is cooking' (optional)",
    "textColors": ["1 to 3 #rrggbb colours for the words (optional)"],
    "textAnim": one of ${list(NAME_ANIMS)} (optional),
    "font": one of ${list(TYPING_FONTS)} (optional),
    "bold": true or false (optional),
    "italic": true or false (optional),
    "size": one of "small", "normal", "big" (optional),
    "bg": ["1 or 2 #rrggbb colours for a pill behind it (optional)"],
    "border": "#rrggbb (optional)"
  }
}`,
  reaction_skin: `{
  "name": "short name",
  "description": "one short sentence",
  "spec": {
    "bg": ["1 or 2 #rrggbb colours"],
    "border": "#rrggbb",
    "text": "#rrggbb",
    "shape": one of "pill", "square", "pixel",
    "glow": true or false
  }
}`,
  mention_style: `{
  "name": "short name",
  "description": "one short sentence",
  "spec": {
    "bg": ["1 or 2 #rrggbb colours"],
    "text": "#rrggbb",
    "shape": one of "pill", "box", "underline",
    "glow": true or false
  }
}`,
}

const USES_PICS: AiKind[] = ['effect', 'decoration', 'plate', 'theme']

export function buildPrompt(kind: AiKind, idea: string, pics: Pic[]) {
  const k = AI_KINDS.find((x) => x.id === kind)!
  const picLine = pics.length
    ? `I uploaded these pictures to the app, you can use them by there exact file names: ${pics.map((p) => `"${p.name}"`).join(', ')}. I attached them to this chat too so you can see them.`
    : USES_PICS.includes(kind)
      ? "I didn't upload any pictures, so don't use any file names (use null or leave the list empty)."
      : ''
  return [
    `I'm making ${k.what} in my school's chat app, WickyChat. Please design it for me.`,
    `My idea: ${idea.trim() || 'surprise me, something cool and fun'}`,
    picLine,
    `Reply with ONLY a JSON code block in exactly this format and nothing else:\n${FORMAT[kind]}`,
    'Rules: keep it school friendly, only use the options listed, use real #rrggbb hex colours, and make sure the JSON is valid (no comments, no trailing commas).',
  ]
    .filter(Boolean)
    .join('\n\n')
}

type Parsed =
  | { kind: 'effect'; name: string; description: string; spec: EffectSpec; start: EffectStart }
  | {
      kind: 'decoration'
      name: string
      description: string
      frame: Pic | null
      sticker: Pic | null
      position: StickerPosition
    }
  | { kind: 'plate'; name: string; description: string; image: Pic }
  | { kind: 'theme'; name: string; description: string; css: string }
  | { kind: SpecKind; name: string; description: string; spec: unknown }

export function readAnswer(kind: AiKind, text: string, pics: Pic[]): Parsed | { error: string } {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)?.[1]
  const raw = fenced ?? text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  let j: any
  try {
    j = JSON.parse(raw)
  } catch {
    return {
      error: "That doesn't look like valid JSON. Ask the AI to send only the JSON code block.",
    }
  }
  if (!j || typeof j !== 'object') return { error: 'The answer should be one JSON object.' }
  const name = typeof j.name === 'string' ? j.name.slice(0, 40) : ''
  const description = typeof j.description === 'string' ? j.description.slice(0, 140) : ''
  const find = (n: unknown): Pic | null | 'missing' => {
    if (n == null || n === '') return null
    const p = pics.find((x) => x.name.toLowerCase() === String(n).toLowerCase())
    return p ?? 'missing'
  }
  const missing = (n: unknown) =>
    `The AI used a picture called "${n}" but you didn't upload one with that name.`

  if (kind === 'effect') {
    const imgs: Pic[] = []
    for (const n of Array.isArray(j.images) ? j.images : []) {
      const p = find(n)
      if (p === 'missing') return { error: missing(n) }
      if (p) imgs.push(p)
    }
    const overlay = find(j.overlay)
    if (overlay === 'missing') return { error: missing(j.overlay) }
    const particles = Array.isArray(j.particles) ? j.particles.map(String).slice(0, 6) : []
    const spec = parseEffectSpec({
      particles,
      images: imgs.map((p) => p.id),
      overlay: overlay?.id ?? null,
      motion: j.motion,
      amount: typeof j.amount === 'number' ? Math.round(j.amount) : undefined,
      size: typeof j.size === 'number' ? Math.round(j.size) : undefined,
      speed: j.speed,
      glow: j.glow,
      tint: j.tint,
    })
    if (!spec)
      return { error: 'Some of the effect settings are wrong (like the motion, glow or numbers).' }
    return {
      kind,
      name,
      description,
      spec,
      start: {
        name,
        description,
        particles: particles.join(' '),
        images: imgs,
        overlay,
        motion: spec.motion,
        amount: spec.amount,
        size: spec.size,
        speed: spec.speed,
        glow: spec.glow,
        tint: spec.tint,
      },
    }
  }
  if (kind === 'decoration') {
    const frame = find(j.frame)
    const sticker = find(j.sticker)
    if (frame === 'missing') return { error: missing(j.frame) }
    if (sticker === 'missing') return { error: missing(j.sticker) }
    if (!frame && !sticker)
      return { error: 'A decoration needs a frame picture, a sticker, or both.' }
    const position = STICKER_POSITIONS.includes(j.stickerPosition) ? j.stickerPosition : 'tr'
    return { kind, name, description, frame, sticker, position }
  }
  if (kind === 'plate') {
    const image = find(j.image)
    if (image === 'missing') return { error: missing(j.image) }
    if (!image) return { error: 'A name plate needs a picture. Upload one first.' }
    return { kind, name, description, image }
  }
  if (kind === 'theme') {
    const c = j.colors ?? {}
    const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
    if (![c.bg, c.panel, c.text, c.accent].every(hex))
      return {
        error: 'The theme colours have to be #rrggbb hex colours (bg, panel, text and accent).',
      }
    const bg = find(j.background)
    if (bg === 'missing') return { error: missing(j.background) }
    const css = easyThemeCss(
      { bg: c.bg, panel: c.panel, text: c.text, accent: c.accent, dark: !!j.dark },
      bg ? cssImageUrl(bg.id) : null,
      35,
    )
    return { kind, name, description, css }
  }
  const spec = parseSpec(kind, j.spec)
  if (!spec) return { error: 'Some of the settings in "spec" are wrong or missing.' }
  return { kind, name, description, spec }
}

const PREVIEW_ID = '00000000-0000-4000-8000-000000000000'

function Preview({ p }: { p: Parsed }) {
  const { me } = useOrgContext()
  if (p.kind === 'effect')
    return (
      <div className="relative isolate flex h-72 w-full flex-col items-center overflow-hidden rounded-xl bg-gradient-to-b from-[#3b2a6b] to-[#1b1530] pt-8 text-white">
        <Avatar name={me.name} id={me.id} src={me.avatarUrl} size="xl" />
        <p className="mt-3 text-[15px] font-bold">{displayName(me)}</p>
        <EffectSpecLayer spec={p.spec} src={picUrl} />
      </div>
    )
  if (p.kind === 'decoration')
    return (
      <div className="my-3">
        <CustomPreview
          frame={p.frame ? picUrl(p.frame.id) : null}
          sticker={p.sticker ? picUrl(p.sticker.id) : null}
          position={p.position}
        />
      </div>
    )
  if (p.kind === 'plate')
    return (
      <div className="relative isolate flex w-full items-center gap-2 overflow-hidden rounded-md px-2 py-1.5">
        <span
          aria-hidden="true"
          className="q-plate q-plate-img"
          style={{ backgroundImage: `url("${picUrl(p.image.id)}")` }}
        />
        <Avatar name={me.name} id={me.id} src={me.avatarUrl} size="xs" />
        <span className="truncate text-[13px] font-semibold">{displayName(me)}</span>
      </div>
    )
  if (p.kind === 'theme') return <ThemeSwatch css={sanitizeThemeCss(p.css).css} />
  return (
    <div className="flex min-h-20 w-full items-center justify-center rounded-lg bg-bg-subtle p-3">
      <FlairPreview kind={p.kind} value={specValue({ id: PREVIEW_ID, spec: p.spec })} />
    </div>
  )
}

function bodyOf(p: Parsed): Record<string, unknown> {
  if (p.kind === 'effect') return { kind: 'effect', spec: p.spec }
  if (p.kind === 'decoration')
    return {
      kind: 'decoration',
      frameFileId: p.frame?.id ?? null,
      stickerFileId: p.sticker?.id ?? null,
      stickerPosition: p.position,
    }
  if (p.kind === 'plate') return { kind: 'plate', frameFileId: p.image.id }
  if (p.kind === 'theme') return { kind: 'theme', css: p.css }
  return { kind: p.kind, spec: p.spec }
}

const AIS = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/' },
  { name: 'Claude', url: 'https://claude.ai/new' },
]

export function AiHelper({ onOpenEffect }: { onOpenEffect: (s: EffectStart) => void }) {
  const [kind, setKind] = useState<AiKind>('effect')
  const [idea, setIdea] = useState('')
  const [pics, setPics] = useState<Pic[]>([])
  const [answer, setAnswer] = useState('')
  const [copied, setCopied] = useState(false)
  const basics = useBasics(130)
  const { submit, saving } = useSubmitCosmetic()
  const prompt = buildPrompt(kind, idea, pics)
  const result = useMemo(
    () => (answer.trim() ? readAnswer(kind, answer, pics) : null),
    [kind, answer, pics],
  )
  const parsed = result && !('error' in result) ? result : null
  const step = (n: number, title: string) => (
    <p className="flex items-center gap-2 text-[14px] font-semibold">
      <span className="flex size-6 items-center justify-center rounded-full bg-accent text-xs text-accent-fg">
        {n}
      </span>
      {title}
    </p>
  )
  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
      toast.success(msg)
    } catch {
      toast.error("Couldn't copy, select the text and copy it yourself")
    }
  }
  const useIt = () => {
    if (!parsed) return
    if (parsed.name && !basics.name) basics.setName(parsed.name)
    if (parsed.description && !basics.description) basics.setDescription(parsed.description)
  }

  return (
    <div className="flex flex-col gap-7">
      <section className="rounded-xl border border-border bg-gradient-to-br from-[#5b6ee8]/10 to-[#ff5cc8]/10 p-4 text-[13px]">
        <p className="text-[16px] font-bold">
          <FontAwesomeIcon icon={faRobot} className="mr-1.5 text-[15px]" />
          Make it with AI
        </p>
        <p className="mt-1 text-fg-muted">
          Not much of a artist? No problem. Tell us your idea, add pictures or GIFs if you have
          them, and we write a message for you to paste into any AI. Then paste what the AI says
          back here and it turns into a real cosmetic.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        {step(1, 'What do you want to make?')}
        <div className="flex flex-wrap gap-1.5">
          {AI_KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={kind === k.id}
              onClick={() => {
                setKind(k.id)
                setAnswer('')
              }}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-[13px]',
                kind === k.id
                  ? 'border-accent bg-accent-subtle font-semibold'
                  : 'border-border hover:bg-bg-muted',
              )}
            >
              <FontAwesomeIcon icon={k.icon} className="mr-1.5 text-[12px]" />
              {k.label}
            </button>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        {step(2, 'Describe it and add pictures')}
        <Textarea
          aria-label="Your idea"
          rows={3}
          maxLength={600}
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          placeholder="like: pink and purple galaxy with little cats floating up, kinda sparkly"
        />
        {USES_PICS.includes(kind) && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <PicPicker
                label="Upload pictures or GIFs"
                multiple
                disabled={pics.length >= 6}
                onAdd={(p) => setPics((x) => [...x, ...p].slice(0, 6))}
              />
              <span className="text-2xs text-fg-subtle">
                Up to 6, under 2 MB each. The AI picks which ones to use.
              </span>
            </div>
            <PicChips pics={pics} onRemove={(id) => setPics((x) => x.filter((p) => p.id !== id))} />
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        {step(3, 'Copy this and paste it into an AI')}
        <pre className="max-h-64 overflow-auto rounded-lg border border-border bg-bg-subtle p-3 text-xs whitespace-pre-wrap">
          {prompt}
        </pre>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            onClick={() => copy(prompt, 'Copied! Now paste it into an AI')}
          >
            {copied ? <Check /> : <Copy />} Copy the message
          </Button>
          {AIS.map((a) => (
            <Button key={a.name} size="sm" variant="ghost" asChild>
              <a href={a.url} target="_blank" rel="noreferrer">
                {a.name} <ExternalLink className="size-3" />
              </a>
            </Button>
          ))}
        </div>
        {pics.length > 0 && (
          <p className="text-xs text-fg-subtle">
            Tip: attach the same pictures in the AI chat so it can actually see them.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        {step(4, "Paste the AI's answer here")}
        <Textarea
          aria-label="The AI's answer"
          rows={6}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          className="font-mono text-xs"
          placeholder="Paste the whole answer, the ```json``` part is enough"
        />
        {result && 'error' in result && (
          <div className="flex flex-col gap-2 rounded-lg border border-danger/40 bg-danger/5 p-3 text-[13px]">
            <p className="text-danger">
              <FontAwesomeIcon icon={faTriangleExclamation} className="mr-1" />
              {result.error}
            </p>
            <div>
              <Button
                size="sm"
                type="button"
                onClick={() =>
                  copy(
                    `That didn't work: ${result.error} Please fix it and send only the JSON code block again, in the exact format I gave you.`,
                    'Copied a fix it message, paste it to the AI',
                  )
                }
              >
                <Copy /> Copy a message asking the AI to fix it
              </Button>
            </div>
          </div>
        )}
      </section>

      {parsed && (
        <section className="grid gap-6 rounded-xl border border-accent/50 p-4 md:grid-cols-[1fr_260px]">
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await submit({ ...bodyOf(parsed), ...basics.body })) {
                basics.reset()
                setAnswer('')
              }
            }}
          >
            {step(5, 'Looks good? Send it in')}
            {(parsed.name || parsed.description) && !basics.name && (
              <div>
                <Button type="button" size="sm" onClick={useIt}>
                  Use the AI's name: “{parsed.name || parsed.description}”
                </Button>
              </div>
            )}
            {basics.fields}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="primary" loading={saving} disabled={!basics.ok}>
                Submit for review
              </Button>
              {parsed.kind === 'effect' && (
                <Button type="button" onClick={() => onOpenEffect(parsed.start)}>
                  Tweak it in the easy editor
                </Button>
              )}
            </div>
            <p className="text-xs text-fg-subtle">
              A teacher still checks everything before its in the Shop, even if a AI made it.
            </p>
          </form>
          <div className="flex flex-col items-center gap-3 self-start">
            <p className="text-2xs font-semibold text-fg-subtle uppercase">Preview</p>
            <Preview p={parsed} />
          </div>
        </section>
      )}
    </div>
  )
}
