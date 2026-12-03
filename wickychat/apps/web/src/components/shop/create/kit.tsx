'use client'
import type { Attachment } from '@quid/shared'
import { Field, Input, toast } from '@quid/ui'
import { useQueryClient } from '@tanstack/react-query'
import { ImagePlus, X } from 'lucide-react'
import { useState } from 'react'
import { useOrgContext } from '@/components/org-context'
import { errorMessage, post, upload } from '@/lib/api'
import { AvailabilityFields, useAvailability } from './availability'

export type Pic = { id: string; name: string }

export const picUrl = (id: string) => `/api/files/${id}/content?inline=1`

export function PicPicker({
  label,
  multiple,
  onAdd,
  disabled,
}: {
  label: string
  multiple?: boolean
  onAdd: (pics: Pic[]) => void
  disabled?: boolean
}) {
  const { api } = useOrgContext()
  const [busy, setBusy] = useState(false)
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-[13px] hover:bg-bg-muted">
      <ImagePlus className="size-3.5" /> {busy ? 'Uploading…' : label}
      <input
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple={multiple}
        hidden
        disabled={busy || disabled}
        onChange={async (e) => {
          const list = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (!list.length) return
          setBusy(true)
          try {
            const out: Pic[] = []
            for (const f of list) {
              if (f.size > 2 * 1024 * 1024) {
                toast.error(`${f.name} is bigger then 2 MB, try a smaller one`)
                continue
              }
              const a = await upload<Attachment>(`${api}/files?purpose=cosmetic`, f).promise
              out.push({ id: a.id, name: f.name })
            }
            if (out.length) onAdd(out)
          } catch (err) {
            toast.error(errorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      />
    </label>
  )
}

export function PicChips({ pics, onRemove }: { pics: Pic[]; onRemove: (id: string) => void }) {
  if (!pics.length) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {pics.map((p) => (
        <li
          key={p.id}
          className="flex items-center gap-1.5 rounded-md border border-border py-1 pr-1.5 pl-1 text-xs"
        >
          <span
            className="size-7 rounded bg-bg-muted bg-contain bg-center bg-no-repeat"
            style={{ backgroundImage: `url("${picUrl(p.id)}")` }}
          />
          <span className="max-w-28 truncate">{p.name}</span>
          <button
            type="button"
            aria-label={`Remove ${p.name}`}
            className="text-fg-subtle hover:text-danger"
            onClick={() => onRemove(p.id)}
          >
            <X className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function useBasics(startPrice = 120, start?: { name?: string; description?: string }) {
  const [name, setName] = useState(start?.name ?? '')
  const [description, setDescription] = useState(start?.description ?? '')
  const [price, _setPrice] = useState(startPrice)
  const avail = useAvailability()
  const fields = (
    <>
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
    </>
  )
  return {
    name,
    setName,
    description,
    setDescription,
    price,
    fields,
    ok: name.trim().length >= 2,
    body: { name, description, price, ...avail.body },
    reset: () => {
      setName('')
      setDescription('')
    },
  }
}

export function useSubmitCosmetic() {
  const { api, org } = useOrgContext()
  const qc = useQueryClient()
  const [saving, setSaving] = useState(false)
  const submit = async (body: Record<string, unknown>) => {
    setSaving(true)
    try {
      await post(`${api}/cosmetics`, body)
      toast.success('Sent to a teacher for review. It shows in the Shop once approved!')
      void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
      return true
    } catch (e) {
      toast.error(errorMessage(e))
      return false
    } finally {
      setSaving(false)
    }
  }
  return { submit, saving }
}
