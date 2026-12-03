'use client'
import {
  faCircleCheck,
  faCircleXmark,
  faGift,
  faHourglassHalf,
  faLock,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  type Attachment,
  type Cosmetic,
  type CosmeticManifest,
  cssImageUrl,
  type ItemKind,
  isSpecKind,
  type SpecKind,
  STICKER_POSITIONS,
  type StickerPosition,
  sanitizeThemeCss,
  THEME_TEMPLATE,
} from '@quid/shared'
import {
  Avatar,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  Field,
  IconButton,
  Input,
  Select,
  Textarea,
  toast,
} from '@quid/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, Gift, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PeoplePicker } from '@/components/dialogs/people-picker'
import { useOrgContext } from '@/components/org-context'
import { NamePlate, ProfileEffect } from '@/components/profile/cosmetics-fx'
import { CreateBundle } from '@/components/shop/bundles'
import { CreateFlair } from '@/components/shop/create-flair'
import { CssImageButton, insertAtCursor } from '@/components/shop/css-image'
import { EXAMPLE_THEME, ExampleBox, exampleFile } from '@/components/shop/example-file'
import { FlairPreview } from '@/components/shop/flair-preview'
import { BUILTIN_ITEMS, ItemPreview, KIND_LABEL, useMakers } from '@/components/shop/items'
import { LiveEditor } from '@/components/shop/live-editor'
import { ThemeSwatch } from '@/components/shop/theme-swatch'
import { del, errorMessage, get, post, put, upload } from '@/lib/api'
import { applyAppTheme } from '@/lib/app-theme'
import { displayName } from '@/lib/format'
import { keys } from '@/lib/queries'

import { AvailabilityFields, useAvailability } from './availability'

const POSITION_LABEL: Record<StickerPosition, string> = {
  tl: 'Top left',
  t: 'Top',
  tr: 'Top right',
  r: 'Right',
  br: 'Bottom right',
  b: 'Bottom',
  bl: 'Bottom left',
  l: 'Left',
}

const EXAMPLE_MANIFEST: CosmeticManifest = {
  name: 'Galaxy Ring',
  description: 'Stars all around you',
  price: 150,
  frame: 'decoration-frame.webp',
  sticker: 'decoration-sticker.png',
  stickerPosition: 'tr',
}

/** Draws an avatar with a not-yet-uploaded custom decoration (local image previews). */
export function CustomPreview({
  frame,
  sticker,
  position,
}: {
  frame: string | null
  sticker: string | null
  position: StickerPosition
}) {
  const { me } = useOrgContext()
  return (
    <span className="q-ava relative inline-flex shrink-0" data-size="xl">
      <Avatar name={me.name} id={me.id} src={me.avatarUrl} size="xl" />
      <span aria-hidden="true" className="q-deco q-deco-custom">
        {frame && <img className="q-deco-frame" src={frame} alt="" />}
        {sticker && <img className={`q-deco-art q-deco-at-${position}`} src={sticker} alt="" />}
      </span>
    </span>
  )
}

/** Profile effects and name plates students make: one image each. */
export function CreateImageItem({ kind, simple }: { kind: 'effect' | 'plate'; simple?: boolean }) {
  const { org, api, me } = useOrgContext()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, _setPrice] = useState(120)
  const avail = useAvailability()
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [live, setLive] = useState<string | null>(null)
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])

  const submit = async () => {
    if (!file) return
    setSaving(true)
    try {
      const f = await upload<Attachment>(`${api}/files?purpose=cosmetic`, file).promise
      await post(`${api}/cosmetics`, {
        kind,
        name,
        description,
        price,
        frameFileId: f.id,
        ...(live?.trim() && { live }),
        ...avail.body,
      })
      toast.success('Sent to a teacher for review. It shows in the Shop once approved!')
      setName('')
      setDescription('')
      setFile(null)
      void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_260px]">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Name">
          {(p) => (
            <Input
              {...p}
              required
              minLength={2}
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Description">
          {(p) => (
            <Input
              {...p}
              maxLength={140}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        <AvailabilityFields a={avail} />
        <ExampleBox
          title={kind === 'effect' ? 'Example: Falling Stars' : 'Example: Neon Ribbons'}
          tips={
            kind === 'effect'
              ? [
                  'About 340×500, a tall image the same shape as a profile card.',
                  'Transparent background! Only the stars should show, so people can still read the card.',
                  'Keep the middle mostly empty and put the busy stuff near the edges.',
                  'An animated WebP or GIF loops over and over, under 2 MB.',
                ]
              : [
                  'About 600×80, long and thin like a banner.',
                  'Darker or softer colours so the name on top is still easy to read.',
                  'It can be animated (WebP or GIF) and it loops, under 2 MB.',
                  'Rounded corners look nice, and keep important stuff away from the left where the name goes.',
                ]
          }
          files={[
            kind === 'effect'
              ? { name: 'profile-effect.webp', label: 'Download the example' }
              : { name: 'name-plate.webp', label: 'Download the example' },
          ]}
          onTry={async () => {
            setFile(
              await exampleFile(kind === 'effect' ? 'profile-effect.webp' : 'name-plate.webp'),
            )
            if (!name) setName(kind === 'effect' ? 'Falling Stars' : 'Neon Ribbons')
          }}
        />
        <div>
          <p className="mb-1 text-[13px] font-medium">Image</p>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[13px] hover:bg-bg-muted">
            <Upload className="size-3.5" /> {file ? file.name : 'Choose image'}
            <input
              type="file"
              accept="image/png,image/gif,image/webp"
              hidden
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                e.target.value = ''
              }}
            />
          </label>
          <p className="mt-1 text-2xs text-fg-subtle">
            {kind === 'effect'
              ? 'A transparent GIF or WebP that plays over the whole card (about 340×500). Keep the middle mostly clear so people can read the card.'
              : 'A wide image or GIF (about 600×80) that goes behind your name. Darker or softer images keep names readable.'}{' '}
            Up to 2 MB.
          </p>
        </div>
        {!simple && <LiveEditor kind={kind} value={live} onChange={setLive} />}
        <p className="text-xs text-fg-subtle">
          Only use art you made yourself or have permission to use. A teacher checks it first.
        </p>
        <div>
          <Button type="submit" variant="primary" loading={saving} disabled={!file}>
            Submit for review
          </Button>
        </div>
      </form>
      <div className="flex flex-col items-center gap-3 self-start rounded-xl border border-border p-5">
        <p className="text-2xs font-semibold text-fg-subtle uppercase">Preview</p>
        {kind === 'effect' ? (
          <div className="relative flex h-40 w-full items-center justify-center overflow-hidden rounded-lg bg-gradient-to-b from-[#3b2a6b] to-[#1b1530]">
            <Avatar name={me.name} id={me.id} src={me.avatarUrl} size="xl" />
            {url && (
              // biome-ignore lint/performance/noImgElement: local preview of the picked file
              <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
            )}
          </div>
        ) : (
          <div className="relative isolate flex w-full items-center gap-2 overflow-hidden rounded-md px-2 py-1.5">
            {url && (
              <span
                aria-hidden="true"
                className="q-plate q-plate-img"
                style={{ backgroundImage: `url("${url}")` }}
              />
            )}
            <Avatar name={me.name} id={me.id} src={me.avatarUrl} size="xs" />
            <span className="truncate text-[13px] font-semibold">{displayName(me)}</span>
          </div>
        )}
        <p className="text-[14px] font-semibold">
          {name || `Your ${KIND_LABEL[kind].toLowerCase()}`}
        </p>
      </div>
    </div>
  )
}

export function CreateFlairItem({ kind, simple }: { kind: SpecKind; simple?: boolean }) {
  const avail = useAvailability()
  return (
    <CreateFlair
      kind={kind}
      simple={simple}
      availability={<AvailabilityFields a={avail} />}
      availabilityBody={avail.body}
    />
  )
}

export function CreatePicker() {
  const [kind, setKind] = useState<ItemKind | 'bundle'>('decoration')
  return (
    <>
      <div className="mb-5 inline-flex flex-wrap rounded-lg border border-border p-0.5 text-[13px]">
        {(
          [
            'decoration',
            'effect',
            'plate',
            'theme',
            'bubble',
            'name_effect',
            'typing',
            'reaction_skin',
            'mention_style',
            'sound_pack',
            'bundle',
          ] as const
        ).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              'rounded-md px-3 py-1',
              kind === k ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:bg-bg-muted',
            )}
          >
            {k === 'bundle' ? (
              <>
                <FontAwesomeIcon icon={faGift} className="mr-1.5 text-[12px]" />
                Bundle
              </>
            ) : (
              KIND_LABEL[k]
            )}
          </button>
        ))}
      </div>
      {isSpecKind(kind) ? (
        <CreateFlairItem key={kind} kind={kind} />
      ) : kind === 'decoration' ? (
        <CreateCosmetic />
      ) : kind === 'theme' ? (
        <CreateTheme />
      ) : kind === 'bundle' ? (
        <CreateBundle />
      ) : kind === 'effect' || kind === 'plate' ? (
        <CreateImageItem key={kind} kind={kind} />
      ) : null}
    </>
  )
}

function niceName(file: string) {
  const base = file
    .replace(/\.css$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
  return base.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 40)
}

function BulkThemes() {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const [list, setList] = useState<{ name: string; css: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ name: string; error: string }[]>([])
  const teacher = org.role === 'owner' || org.role === 'admin'

  const pick = async (files: FileList | null) => {
    if (!files?.length) return
    const read = await Promise.all(
      [...files]
        .slice(0, 30)
        .map(async (f) => ({ name: niceName(f.name), css: (await f.text()).slice(0, 20_000) })),
    )
    setList(read)
    setErrors([])
  }

  const send = async () => {
    setBusy(true)
    try {
      const r = await post<{
        created: { id: string; name: string }[]
        approved: boolean
        failed: { name: string; error: string }[]
      }>(`${api}/cosmetics/themes/bulk`, { themes: list })
      setErrors(r.failed)
      if (r.created.length)
        toast.success(
          r.approved
            ? `${r.created.length} themes added to the Shop`
            : `${r.created.length} themes sent to a teacher for review`,
        )
      setList((l) => l.filter((t) => r.failed.some((f) => f.name === t.name)))
      void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-6 rounded-xl border border-dashed border-border p-4 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">Upload a bunch of themes at once</p>
          <p className="text-xs text-fg-subtle">
            Pick up to 30 .css files. Each file becomes it's own theme, named after the file.
            {teacher
              ? ' Since your a teacher they go straight into the Shop.'
              : ' Up to 5 can wait for review at a time.'}
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-bg-muted">
          <Upload className="size-3.5" /> Choose .css files
          <input
            type="file"
            accept=".css,text/css"
            multiple
            hidden
            onChange={async (e) => {
              await pick(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      {list.length > 0 && (
        <>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {list.map((t, i) => (
              <li key={`${i}-${t.name}`} className="flex items-center gap-2">
                <ThemeSwatch css={sanitizeThemeCss(t.css).css} className="h-9 w-12 shrink-0" />
                <Input
                  aria-label="Theme name"
                  maxLength={40}
                  value={t.name}
                  onChange={(e) =>
                    setList((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                  }
                />
                <IconButton
                  label="Remove"
                  onClick={() => setList((l) => l.filter((_, j) => j !== i))}
                >
                  <X />
                </IconButton>
              </li>
            ))}
          </ul>
          {errors.length > 0 && (
            <ul className="mt-2 text-xs text-danger">
              {errors.map((e) => (
                <li key={e.name}>
                  {e.name}: {e.error}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              disabled={list.some((t) => t.name.trim().length < 2)}
              onClick={() => void send()}
            >
              Upload {list.length} {list.length === 1 ? 'theme' : 'themes'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setList([])}>
              Clear
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

export function CreateTheme({ start }: { start?: string }) {
  const { org, api, me } = useOrgContext()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, _setPrice] = useState(150)
  const avail = useAvailability()
  const [css, setCss] = useState(start ?? THEME_TEMPLATE)
  const cssBox = useRef<HTMLTextAreaElement>(null)
  const [previewing, setPreviewing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [live, setLive] = useState<string | null>(null)
  const clean = useMemo(() => sanitizeThemeCss(css), [css])
  const myThemeKey = JSON.stringify(me.appTheme)

  // Live preview while it's on; your own theme comes back when you stop or leave.
  useEffect(() => {
    if (!previewing) return
    applyAppTheme(
      { css: clean.css, dark: /color-scheme\s*:\s*dark/i.test(clean.css) ? true : null },
      { cache: false },
    )
  }, [previewing, clean.css])
  useEffect(() => {
    if (!previewing) return
    return () => applyAppTheme(JSON.parse(myThemeKey))
  }, [previewing, myThemeKey])

  const submit = async () => {
    setSaving(true)
    try {
      await post(`${api}/cosmetics`, {
        kind: 'theme',
        name,
        description,
        price,
        css,
        ...(live?.trim() && { live }),
        ...avail.body,
      })
      toast.success('Sent to a teacher for review. It shows under Themes once approved!')
      setName('')
      setDescription('')
      setPreviewing(false)
      void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <BulkThemes />
      <div className="grid gap-6 md:grid-cols-[1fr_260px]">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                required
                minLength={2}
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Description">
            {(p) => (
              <Input
                {...p}
                maxLength={140}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            )}
          </Field>
          <AvailabilityFields a={avail} />
          <ExampleBox
            title="Example: Galaxy Glass (a theme with a background picture)"
            tips={[
              'Themes are CSS. Change the --q-… colours and the whole app changes.',
              'For a picture behind everything, press Add image, then use it on body like the example does.',
              'Background pictures look best big (1600×1000 or so) and blurry or dark, so text stays readable.',
              'See through panels (rgb(... / 0.6)) let your picture show thru. Press Preview to try it on the real app.',
            ]}
            files={[{ name: 'theme-background.webp', label: 'Example background' }]}
            onTry={async () => {
              const a = await upload<Attachment>(
                `${api}/files?purpose=cosmetic`,
                await exampleFile('theme-background.webp'),
              ).promise
              setCss(EXAMPLE_THEME(cssImageUrl(a.id)))
              if (!name) setName('Galaxy Glass')
              setPreviewing(true)
            }}
          />
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium">CSS</p>
              <div className="flex gap-1.5">
                <CssImageButton onAdd={(u) => insertAtCursor(cssBox, css, u, setCss)} />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-bg-muted">
                  <Upload className="size-3.5" /> Load .css file
                  <input
                    type="file"
                    accept=".css,text/css"
                    hidden
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) setCss((await f.text()).slice(0, 20_000))
                    }}
                  />
                </label>
                <Button type="button" size="sm" onClick={() => setCss(THEME_TEMPLATE)}>
                  Reset
                </Button>
              </div>
            </div>
            <Textarea
              ref={cssBox}
              aria-label="Theme CSS"
              spellCheck={false}
              rows={18}
              value={css}
              onChange={(e) => setCss(e.target.value)}
              className="font-mono text-xs"
            />
            <p className="mt-1 text-2xs text-fg-subtle">
              Set the <code>--q-…</code> colour variables (bg, fg, accent, border…). You can add
              other CSS too, like backgrounds, fonts sizes, animations and whole new layouts for
              parts of the app. Use <b>Add image</b> to put your own pictures in (backgrounds,
              stickers, patterns). Links to other sites (<code>url()</code> to the web,{' '}
              <code>@import</code>) are removed so nobody gets tracked.
            </p>
            {!!clean.removed.length && (
              <p className="mt-1 text-xs text-warning">
                These will be removed: {clean.removed.join(', ')}
              </p>
            )}
          </div>
          <LiveEditor kind="theme" value={live} onChange={setLive} />
          <p className="text-xs text-fg-subtle">
            A teacher checks every theme before it goes on sale. Themes that make WickyChat hard to
            use or hide things won't be approved.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setPreviewing((v) => !v)}>
              {previewing ? <EyeOff /> : <Eye />}{' '}
              {previewing ? 'Stop preview' : 'Preview on the app'}
            </Button>
            <Button type="submit" variant="primary" loading={saving} disabled={!clean.css}>
              Submit for review
            </Button>
          </div>
        </form>
        <div className="flex flex-col items-center gap-3 self-start rounded-xl border border-border p-5">
          <p className="text-2xs font-semibold text-fg-subtle uppercase">Preview</p>
          <ThemeSwatch css={clean.css} />
          <p className="text-[14px] font-semibold">{name || 'Your theme'}</p>
        </div>
      </div>
    </>
  )
}

export function CreateCosmetic({ simple }: { simple?: boolean }) {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState(100)
  const avail = useAvailability()
  const [frame, setFrame] = useState<File | null>(null)
  const [sticker, setSticker] = useState<File | null>(null)
  const [position, setPosition] = useState<StickerPosition>('tr')
  const [saving, setSaving] = useState(false)
  const [live, setLive] = useState<string | null>(null)

  const frameUrl = useMemo(() => (frame ? URL.createObjectURL(frame) : null), [frame])
  const stickerUrl = useMemo(() => (sticker ? URL.createObjectURL(sticker) : null), [sticker])
  useEffect(() => () => void (frameUrl && URL.revokeObjectURL(frameUrl)), [frameUrl])
  useEffect(() => () => void (stickerUrl && URL.revokeObjectURL(stickerUrl)), [stickerUrl])

  /** Reads a pack: a cosmetic.json plus the images it names. */
  const loadPack = async (list: FileList | null) => {
    const picked = Array.from(list ?? [])
    const json = picked.find((f) => f.name.toLowerCase().endsWith('.json'))
    if (!json) return toast.error('Include a cosmetic.json in what you pick.')
    let m: Partial<CosmeticManifest>
    try {
      m = JSON.parse(await json.text())
    } catch {
      return toast.error("cosmetic.json isn't valid JSON.")
    }
    const byName = (n?: string) =>
      n ? picked.find((f) => f.name.toLowerCase() === n.toLowerCase()) : undefined
    if (typeof m.name === 'string') setName(m.name.slice(0, 40))
    if (typeof m.description === 'string') setDescription(m.description.slice(0, 140))
    if (typeof m.price === 'number') setPrice(Math.round(m.price))
    if (m.stickerPosition && STICKER_POSITIONS.includes(m.stickerPosition))
      setPosition(m.stickerPosition)
    const f = byName(m.frame)
    const s = byName(m.sticker)
    if (m.frame && !f) toast.error(`Couldn't find ${m.frame} in what you picked.`)
    if (m.sticker && !s) toast.error(`Couldn't find ${m.sticker} in what you picked.`)
    setFrame(f ?? null)
    setSticker(s ?? null)
    if (f || s) toast.success('Pack loaded. Check the preview, then submit.')
  }

  const downloadExample = () => {
    const blob = new Blob([JSON.stringify(EXAMPLE_MANIFEST, null, 2)], {
      type: 'application/json',
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'cosmetic.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const submit = async () => {
    setSaving(true)
    try {
      const up = async (f: File | null) =>
        f ? (await upload<Attachment>(`${api}/files?purpose=cosmetic`, f).promise).id : null
      const [frameFileId, stickerFileId] = await Promise.all([up(frame), up(sticker)])
      await post(`${api}/cosmetics`, {
        name,
        description,
        price,
        frameFileId,
        stickerFileId,
        stickerPosition: position,
        ...(live?.trim() && { live }),
        ...avail.body,
      })
      toast.success('Sent to a teacher for review. It shows in the Shop once approved!')
      setName('')
      setDescription('')
      setFrame(null)
      setSticker(null)
      void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const imgInput = (
    label: string,
    hint: string,
    file: File | null,
    set: (f: File | null) => void,
  ) => (
    <div>
      <p className="mb-1 text-[13px] font-medium">{label}</p>
      <div className="flex items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[13px] hover:bg-bg-muted">
          <Upload className="size-3.5" /> {file ? 'Change' : 'Choose image'}
          <input
            type="file"
            accept="image/png,image/gif,image/webp"
            hidden
            onChange={(e) => {
              set(e.target.files?.[0] ?? null)
              e.target.value = ''
            }}
          />
        </label>
        {file && (
          <>
            <span className="truncate text-xs text-fg-muted">{file.name}</span>
            <button
              type="button"
              aria-label={`Remove ${label}`}
              className="text-fg-subtle hover:text-danger"
              onClick={() => set(null)}
            >
              <X className="size-3.5" />
            </button>
          </>
        )}
      </div>
      <p className="mt-1 text-2xs text-fg-subtle">{hint}</p>
    </div>
  )

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_240px]">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div
          className={cn(
            'rounded-lg border border-dashed border-border p-4 text-[13px]',
            simple && 'hidden',
          )}
        >
          <p className="font-medium">Have a pack?</p>
          <p className="mt-0.5 text-fg-muted">
            Pick your <code>cosmetic.json</code> and its images together and everything fills in.{' '}
            <button type="button" className="text-accent-text underline" onClick={downloadExample}>
              Download an example cosmetic.json
            </button>
          </p>
          <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 hover:bg-bg-muted">
            <Upload className="size-3.5" /> Upload pack
            <input
              type="file"
              multiple
              accept=".json,application/json,image/png,image/gif,image/webp"
              hidden
              onChange={(e) => {
                void loadPack(e.target.files)
                e.target.value = ''
              }}
            />
          </label>
        </div>
        <Field label="Name">
          {(p) => (
            <Input
              {...p}
              required
              minLength={2}
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Description">
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              maxLength={140}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        <AvailabilityFields a={avail} />
        <ExampleBox
          title="Not sure what to make? Try the Galaxy Ring"
          tips={[
            'Frame: a square image (512×512 is great) with a see through middle, the ring goes near the edges.',
            'Sticker: a small PNG with a transparent background, about 200×200. It sits on one edge of the picture.',
            'Animated WebP or GIF frames move! Keep them under 2 MB so they load fast.',
            'Draw it in any app that exports PNG with transparency (Procreate, Krita, Photopea, Canva…).',
          ]}
          files={[
            { name: 'decoration-frame.webp', label: 'Example frame' },
            { name: 'decoration-sticker.png', label: 'Example sticker' },
          ]}
          onTry={async () => {
            const [f, st] = await Promise.all([
              exampleFile('decoration-frame.webp'),
              exampleFile('decoration-sticker.png'),
            ])
            setFrame(f)
            setSticker(st)
            setPosition('tr')
            if (!name) setName('Galaxy Ring')
            if (!description) setDescription('Stars all around you')
          }}
        />
        {imgInput(
          'Frame',
          'A square PNG, GIF or WebP that goes around the whole picture. Leave the middle transparent. Up to 2 MB; GIFs animate.',
          frame,
          setFrame,
        )}
        {imgInput(
          'Sticker',
          'A small image that sits on the edge of the picture.',
          sticker,
          setSticker,
        )}
        {sticker && (
          <Field label="Sticker position">
            {(p) => (
              <Select
                {...p}
                value={position}
                onChange={(e) => setPosition(e.target.value as StickerPosition)}
              >
                {STICKER_POSITIONS.map((s) => (
                  <option key={s} value={s}>
                    {POSITION_LABEL[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {!simple && <LiveEditor kind="decoration" value={live} onChange={setLive} />}
        <p className="text-xs text-fg-subtle">
          Only use art you made yourself or have permission to use. No art copied from Discord,
          games or other apps. A teacher checks every cosmetic before it goes on sale.
        </p>
        <div>
          <Button type="submit" variant="primary" loading={saving} disabled={!frame && !sticker}>
            Submit for review
          </Button>
        </div>
      </form>
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border p-6">
        <p className="text-2xs font-semibold text-fg-subtle uppercase">Preview</p>
        <div className="my-4">
          <CustomPreview frame={frameUrl} sticker={stickerUrl} position={position} />
        </div>
        <p className="text-[14px] font-semibold">{name || 'Your cosmetic'}</p>
      </div>
    </div>
  )
}

export function MyCreations({ empty }: { empty?: boolean }) {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const [giving, setGiving] = useState<Cosmetic | null>(null)
  const [to, setTo] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const { me } = useOrgContext()
  const give = async () => {
    if (!giving || !to[0]) return
    setBusy(true)
    try {
      await post(`${api}/cosmetics/${giving.id}/give`, { to: to[0] })
      toast.success(`Gave a copy of ${giving.name}`)
      void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
      setGiving(null)
      setTo([])
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const makers = useMakers()
  const mine = useQuery({
    queryKey: ['cosmetics', org.id, 'mine'],
    queryFn: ({ signal }) => get<Cosmetic[]>(`${api}/cosmetics?view=mine`, signal),
  })
  const builtinMine = BUILTIN_ITEMS.filter((it) => makers.data?.[it.itemId]?.id === me.id)
  if (!mine.data?.length && !builtinMine.length)
    return empty ? (
      <p className="text-[13px] text-fg-subtle">
        Nothing yet! Make something in the Easy studio, with AI or in Classic and it shows up here.
      </p>
    ) : null
  const status = {
    pending: { icon: faHourglassHalf, label: 'Waiting for review', className: 'text-fg-muted' },
    approved: { icon: faCircleCheck, label: 'On sale', className: 'text-success' },
    rejected: { icon: faCircleXmark, label: 'Not approved', className: 'text-danger' },
  }
  return (
    <section className={empty ? '' : 'mt-10'}>
      <h3 className="mb-3 text-[14px] font-semibold">Your creations</h3>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {builtinMine.map((it) => (
          <li key={it.itemId} className="flex items-center gap-4 p-3">
            <div className="w-20 shrink-0">
              <ItemPreview it={it} compact />
            </div>
            <div className="min-w-0 flex-1 text-[13px]">
              <p className="font-medium">{it.name}</p>
              <p className="text-success">
                <FontAwesomeIcon icon={faCircleCheck} className="mr-1" />
                In the Shop as an official item
              </p>
            </div>
          </li>
        ))}
        {(mine.data ?? []).map((c) => (
          <li key={c.id} className="flex items-center gap-4 p-3">
            {isSpecKind(c.kind) ? (
              <span className="flex h-14 w-28 items-center justify-center overflow-hidden rounded-md bg-bg-muted">
                <FlairPreview kind={c.kind} value={c.value} compact />
              </span>
            ) : c.kind === 'theme' ? (
              <ThemeSwatch css={c.css ?? ''} className="h-14 w-20" />
            ) : c.kind === 'effect' ? (
              <span className="relative isolate block h-20 w-14 overflow-hidden rounded-md bg-gradient-to-b from-[#3b2a6b] to-[#1b1530]">
                <ProfileEffect value={c.value} />
              </span>
            ) : c.kind === 'plate' ? (
              <span className="relative isolate block h-14 w-20 overflow-hidden rounded-md bg-bg-muted">
                <NamePlate value={c.value} />
              </span>
            ) : (
              <span className="p-2">
                <Avatar name="" id={c.id} decoration={c.decoration} size="lg" />
              </span>
            )}
            <div className="min-w-0 flex-1 text-[13px]">
              <p className="font-medium">{c.name}</p>
              <p className={status[c.status].className}>
                <FontAwesomeIcon
                  icon={
                    c.status === 'approved' && c.visibility === 'private'
                      ? faLock
                      : status[c.status].icon
                  }
                  className="mr-1"
                />
                {c.status === 'approved' && c.visibility === 'private'
                  ? `Private · ${c.sales} given`
                  : status[c.status].label}
                {c.status === 'approved' && c.visibility === 'public' && ` · ${c.sales} got it`}
                {c.stock != null && ` · limited to ${c.stock}`}
              </p>
              {c.reviewNote && <p className="text-xs text-fg-muted">Teacher: “{c.reviewNote}”</p>}
            </div>
            {c.status === 'approved' && c.visibility === 'private' && (
              <Button
                size="sm"
                disabled={c.stock != null && c.sales >= c.stock}
                onClick={() => setGiving(c)}
              >
                <Gift /> Give a copy
              </Button>
            )}
            {c.kind === 'theme' && c.status !== 'rejected' && (
              <Button
                size="sm"
                variant={me.appTheme?.id === `u:${c.id}` ? 'ghost' : 'primary'}
                onClick={async () => {
                  const on = me.appTheme?.id === `u:${c.id}`
                  try {
                    await put('/api/me/theme', { itemId: on ? null : `u:${c.id}` })
                    await qc.invalidateQueries({ queryKey: keys.me })
                    toast.success(on ? 'Theme taken off' : `${c.name} is on`)
                  } catch (e) {
                    toast.error(errorMessage(e))
                  }
                }}
              >
                {me.appTheme?.id === `u:${c.id}` ? 'Take off' : 'Use theme'}
              </Button>
            )}
            {c.status !== 'approved' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await del(`${api}/cosmetics/${c.id}`)
                    void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
                  } catch (e) {
                    toast.error(errorMessage(e))
                  }
                }}
              >
                Delete
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Dialog open={!!giving} onOpenChange={(o) => !o && setGiving(null)}>
        <DialogContent
          title={`Give a copy of ${giving?.name ?? ''}`}
          description="Free. They can use it, but can't sell, trade or pass it on."
        >
          <PeoplePicker
            value={to}
            onChange={(ids) => setTo(ids.slice(-1))}
            exclude={[me.id]}
            autoFocus
          />
          <DialogFooter>
            <Button onClick={() => setGiving(null)}>Cancel</Button>
            <Button variant="primary" disabled={!to.length} loading={busy} onClick={give}>
              <Gift /> Give
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
