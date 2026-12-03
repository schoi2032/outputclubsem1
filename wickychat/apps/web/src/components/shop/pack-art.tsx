'use client'
/**
 * WickyChat: shared pieces for bundles: the box art, the gift dialog, and the name, emoji,
 * description and colour fields.
 */
import type { CrateDef } from '@quid/shared'
import { Button, cn, Dialog, DialogContent, DialogFooter, Input } from '@quid/ui'
import { Gift } from 'lucide-react'
import { useState } from 'react'
import { PeoplePicker } from '@/components/dialogs/people-picker'
import { useOrgContext } from '@/components/org-context'

export function PackArt({ pack, size = 'md' }: { pack: CrateDef; size?: 'sm' | 'md' | 'lg' }) {
  const box =
    size === 'lg' ? 'size-36 text-6xl' : size === 'sm' ? 'size-12 text-2xl' : 'size-24 text-5xl'
  return (
    <div
      aria-hidden="true"
      className={cn(
        'q-crate relative flex shrink-0 items-center justify-center rounded-2xl shadow-md',
        box,
      )}
      style={{
        background: `linear-gradient(135deg, ${pack.colors[0]}, ${pack.colors[1]})`,
      }}
    >
      <span className="drop-shadow-[0_2px_4px_rgb(0_0_0/0.35)]">{pack.emoji}</span>
      <span className="pointer-events-none absolute inset-x-0 top-1/2 h-[14%] -translate-y-1/2 bg-black/15" />
    </div>
  )
}

export function GiftDialog({
  title,
  description,
  onSend,
  onClose,
}: {
  title: string
  description: string
  onSend: (to: string) => Promise<void>
  onClose: () => void
}) {
  const { me } = useOrgContext()
  const [to, setTo] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description={description}>
        <PeoplePicker
          value={to}
          onChange={(ids) => setTo(ids.slice(-1))}
          exclude={[me.id]}
          autoFocus
        />
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!to.length}
            loading={busy}
            onClick={async () => {
              if (!to[0]) return
              setBusy(true)
              try {
                await onSend(to[0])
                onClose()
              } catch {
              } finally {
                setBusy(false)
              }
            }}
          >
            <Gift /> Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function PackFields(p: {
  what: string
  name: string
  setName: (v: string) => void
  emoji: string
  setEmoji: (v: string) => void
  description: string
  setDescription: (v: string) => void
  colors: [string, string]
  setColors: (fn: (c: [string, string]) => [string, string]) => void
}) {
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <div className="flex flex-1 flex-col gap-1 text-[13px] font-medium">
          <span>Name</span>
          <Input
            aria-label={`${p.what} name`}
            required
            minLength={2}
            maxLength={40}
            value={p.name}
            onChange={(e) => p.setName(e.target.value)}
          />
        </div>
        <div className="flex w-20 flex-col gap-1 text-[13px] font-medium">
          <span>Emoji</span>
          <Input
            aria-label={`${p.what} emoji`}
            maxLength={4}
            value={p.emoji}
            onChange={(e) => p.setEmoji(e.target.value)}
            className="text-center text-lg"
          />
        </div>
      </div>
      <div className="flex flex-col gap-1 text-[13px] font-medium">
        <span>Description</span>
        <Input
          aria-label={`${p.what} description`}
          maxLength={140}
          value={p.description}
          onChange={(e) => p.setDescription(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1 text-[13px] font-medium">
        <span>Colours</span>
        <span className="flex gap-2">
          {([0, 1] as const).map((i) => (
            <input
              key={i}
              type="color"
              aria-label={`Colour ${i + 1}`}
              value={p.colors[i]}
              onChange={(e) =>
                p.setColors((c) => (i === 0 ? [e.target.value, c[1]] : [c[0], e.target.value]))
              }
              className="h-9 w-12 cursor-pointer rounded-md border border-border bg-transparent"
            />
          ))}
        </span>
      </div>
    </>
  )
}
