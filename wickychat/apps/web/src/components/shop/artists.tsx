'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faAppleWhole,
  faCircleCheck,
  faCircleXmark,
  faComment,
  faHourglassHalf,
  faLock,
  faPaintbrush,
  faPalette,
  faStar,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
/**
 * WickyChat official artists: browse artists, request custom profile art (free), handle requests
 * if you're an artist, and (teachers) approve artists.
 */
import {
  ARTIST,
  type Artist,
  type ArtistPage,
  type ArtistsPage,
  type Commission,
  type CommissionKind,
  type Cosmetic,
  type Wallet,
} from '@quid/shared'
import {
  Avatar,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  Input,
  Select,
  Skeleton,
  Textarea,
  toast,
} from '@quid/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Palette } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { useOrgContext } from '@/components/org-context'
import { errorMessage, get, post } from '@/lib/api'
import { displayName, relative } from '@/lib/format'

const KIND: Record<CommissionKind, string> = {
  decoration: 'Avatar decoration',
  effect: 'Profile effect',
  plate: 'Name plate',
  bubble: 'Chat bubble',
  name_effect: 'Name effect',
  typing: 'Typing indicator',
  reaction_skin: 'Reaction skin',
  mention_style: 'Mention style',
  sound_pack: 'Sound pack',
  theme: 'App theme',
}
const STATUS: Record<
  Commission['status'],
  { icon: IconDefinition | null; label: string; className: string }
> = {
  requested: { icon: faHourglassHalf, label: 'Waiting for the artist', className: 'text-warning' },
  accepted: { icon: faPalette, label: 'In progress', className: 'text-accent-text' },
  delivered: { icon: faCircleCheck, label: 'Delivered', className: 'text-success' },
  declined: { icon: faCircleXmark, label: 'Declined', className: 'text-fg-subtle' },
  cancelled: { icon: null, label: 'Cancelled', className: 'text-fg-subtle' },
}

export function useArtists() {
  const { org, api } = useOrgContext()
  return useQuery({
    queryKey: ['artists', org.id],
    queryFn: ({ signal }) => get<ArtistsPage>(`${api}/artists`, signal),
    staleTime: 30_000,
  })
}

export function ArtistsView({
  preset,
  mode = 'browse',
}: {
  preset?: string
  mode?: 'browse' | 'desk'
}) {
  const { api, org, me, base } = useOrgContext()
  const qc = useQueryClient()
  const q = useArtists()
  const [asking, setAsking] = useState<Artist | null>(null)
  const [delivering, setDelivering] = useState<Commission | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const teacher = org.role === 'owner' || org.role === 'admin'
  const d = q.data
  const set = (p: ArtistsPage) => qc.setQueryData(['artists', org.id], p)

  const act = async (key: string, path: string, body: object = {}, ok?: string) => {
    setBusy(key)
    try {
      set(await post<ArtistsPage>(`${api}/${path}`, body))
      void qc.invalidateQueries({ queryKey: ['wallet'] })
      if (ok) toast.success(ok)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  if (!d) return <Skeleton className="h-60" />
  const approved = d.me?.status === 'approved'
  const presetArtist = preset ? d.artists.find((a) => a.user.id === preset) : undefined

  const card = (a: Artist) => (
    <li
      key={a.user.id}
      className={cn(
        'flex flex-col gap-2 rounded-xl border p-4',
        a.user.id === presetArtist?.user.id ? 'border-accent bg-accent-subtle' : 'border-border',
      )}
    >
      <div className="flex items-center gap-3">
        <Avatar
          name={a.user.name}
          id={a.user.id}
          src={a.user.avatarUrl}
          decoration={a.user.decoration}
          size="lg"
        />
        <div className="min-w-0 flex-1">
          <Link
            href={`${base}/artists/${a.user.id}`}
            className="block truncate text-[14px] font-semibold hover:underline"
          >
            {displayName(a.user)}
          </Link>
          <p className="text-2xs font-semibold text-[#c2410c]">
            <FontAwesomeIcon icon={faPalette} className="mr-1" />
            Official Artist
          </p>
          <p className="text-2xs text-fg-subtle">
            {a.followers} {a.followers === 1 ? 'follower' : 'followers'}
            {a.following && ' (you too)'} · {a.delivered} delivered ·{' '}
            {a.open ? 'taking requests' : 'not taking requests'}
          </p>
        </div>
      </div>
      {a.bio && <p className="text-xs whitespace-pre-wrap text-fg-muted">{a.bio}</p>}
      <div className="mt-auto flex gap-1.5">
        <Button size="sm" asChild>
          <Link href={`${base}/artists/${a.user.id}`}>See work</Link>
        </Button>
        <Button
          size="sm"
          variant="primary"
          className="flex-1"
          disabled={!a.open || a.user.id === me.id}
          onClick={() => setAsking(a)}
        >
          <Palette /> Request art
        </Button>
        {teacher && (
          <Button
            size="sm"
            loading={busy === `revoke:${a.user.id}`}
            onClick={() =>
              act(`revoke:${a.user.id}`, `artists/${a.user.id}/review`, { decision: 'revoked' })
            }
          >
            Remove
          </Button>
        )}
      </div>
    </li>
  )

  const commissionRow = (c: Commission, side: 'sent' | 'received') => {
    const other = side === 'sent' ? c.artist : c.requester
    const late =
      c.status === 'accepted' &&
      c.acceptedAt &&
      Date.now() - new Date(c.acceptedAt).getTime() > ARTIST.deliverDays * 86_400_000
    return (
      <li
        key={c.id}
        className="flex flex-col gap-1.5 rounded-lg border border-border p-3 text-[13px]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Avatar name={other.name} id={other.id} src={other.avatarUrl} size="xs" />
          <span className="font-semibold">{displayName(other)}</span>
          <span className="text-fg-subtle">· {KIND[c.kind]}</span>
          <span className="ml-auto text-2xs text-fg-subtle">{relative(c.createdAt)}</span>
        </div>
        <p className="whitespace-pre-wrap text-fg-muted">{c.description}</p>
        {c.note && (
          <p className="text-xs text-fg-subtle">
            <FontAwesomeIcon icon={faComment} className="mr-1" />
            {c.note}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('text-xs font-medium', STATUS[c.status].className)}>
            {STATUS[c.status].icon && (
              <FontAwesomeIcon icon={STATUS[c.status].icon!} className="mr-1" />
            )}
            {STATUS[c.status].label}
          </span>
          <div className="ml-auto flex gap-1.5">
            {side === 'received' && c.status === 'requested' && (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy === `accept:${c.id}`}
                  onClick={() =>
                    act(
                      `accept:${c.id}`,
                      `commissions/${c.id}/accept`,
                      {},
                      'Accepted! Make it in Create, then deliver it here.',
                    )
                  }
                >
                  Accept
                </Button>
                <Button
                  size="sm"
                  loading={busy === `decline:${c.id}`}
                  onClick={() => act(`decline:${c.id}`, `commissions/${c.id}/decline`)}
                >
                  Decline
                </Button>
              </>
            )}
            {side === 'received' && c.status === 'accepted' && (
              <Button size="sm" variant="primary" onClick={() => setDelivering(c)}>
                Deliver
              </Button>
            )}
            {side === 'sent' && (c.status === 'requested' || late) && (
              <Button
                size="sm"
                loading={busy === `cancel:${c.id}`}
                onClick={() =>
                  act(`cancel:${c.id}`, `commissions/${c.id}/cancel`, {}, 'Cancelled.')
                }
              >
                Cancel
              </Button>
            )}
          </div>
        </div>
      </li>
    )
  }

  if (mode === 'desk')
    return (
      <div className="flex flex-col gap-8">
        <section className="rounded-xl border border-border bg-gradient-to-br from-[#ff7a00]/10 to-[#8052ff]/10 p-4">
          <p className="text-[16px] font-bold">
            <FontAwesomeIcon icon={faPaintbrush} className="mr-1.5 text-[15px]" />
            Artist desk
          </p>
          <p className="mt-1 text-[13px] text-fg-muted">
            {approved
              ? 'Requests people send you show up here. Accept one, make it with any of the editors, then press Deliver.'
              : 'Become an Official Artist and people can pay you to make one of a kind cosmetics for them. Fill this in and a teacher will check it.'}
          </p>
        </section>
        {approved && (
          <section>
            <h3 className="mb-3 text-[14px] font-semibold">Requests for you</h3>
            {!d.received.length ? (
              <p className="text-[13px] text-fg-subtle">No requests yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {d.received.map((c) => commissionRow(c, 'received'))}
              </ul>
            )}
          </section>
        )}
        <ArtistProfile
          mine={d.me}
          onSave={(body) =>
            act('me', 'artists/me', body, d.me ? 'Saved.' : 'Sent to a teacher. 🎨')
          }
          busy={busy === 'me'}
        />
        {delivering && (
          <DeliverDialog c={delivering} onClose={() => setDelivering(null)} onDone={set} />
        )}
      </div>
    )
  const waiting = d.received.filter((c) => c.status === 'requested').length
  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-xl border border-border bg-gradient-to-br from-[#ff7a00]/10 to-[#8052ff]/10 p-4">
        <p className="text-[16px] font-bold">
          <FontAwesomeIcon icon={faPalette} className="mr-1.5 text-[15px]" />
          Official Artists
        </p>
        <p className="mt-1 text-[13px] text-fg-muted">
          Want a one of a kind chat bubble, typing indicator, decoration, name plate or theme? Ask a
          artist. It's free. If they don't deliver within {ARTIST.deliverDays} days, you can cancel.
        </p>
      </section>

      <section>
        <h3 className="mb-3 text-[14px] font-semibold">Artists</h3>
        {!d.artists.length ? (
          <p className="text-[13px] text-fg-subtle">
            No official artists yet. Anyone can apply from the Artist desk in Create!
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{d.artists.map(card)}</ul>
        )}
      </section>

      {approved && waiting > 0 && (
        <p className="rounded-lg border border-accent bg-accent-subtle p-3 text-[13px]">
          <FontAwesomeIcon icon={faPaintbrush} className="mr-1" /> You have {waiting} new{' '}
          {waiting === 1 ? 'request' : 'requests'}. Open the Artist desk in the Create section of
          the Shop to see them.
        </p>
      )}

      {d.sent.length > 0 && (
        <section>
          <h3 className="mb-3 text-[14px] font-semibold">Your requests</h3>
          <ul className="flex flex-col gap-2">{d.sent.map((c) => commissionRow(c, 'sent'))}</ul>
        </section>
      )}

      {!d.me && (
        <p className="text-[13px] text-fg-subtle">
          Want to be a artist? Turn on the Create section in Settings, Preferences and apply from
          the Artist desk there.
        </p>
      )}
      {teacher && d.pending.length > 0 && (
        <section>
          <h3 className="mb-3 text-[14px] font-semibold">
            <FontAwesomeIcon icon={faAppleWhole} className="mr-1.5 text-[13px]" />
            Artist applications
          </h3>
          <ul className="flex flex-col gap-2">
            {d.pending.map((a) => (
              <li
                key={a.user.id}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3 text-[13px]"
              >
                <Avatar name={a.user.name} id={a.user.id} src={a.user.avatarUrl} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{displayName(a.user)}</p>
                  <p className="text-xs text-fg-muted">{a.bio || 'No bio.'}</p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy === `ok:${a.user.id}`}
                  onClick={() =>
                    act(`ok:${a.user.id}`, `artists/${a.user.id}/review`, { decision: 'approved' })
                  }
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    act(`no:${a.user.id}`, `artists/${a.user.id}/review`, { decision: 'rejected' })
                  }
                >
                  Reject
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {asking && <RequestDialog artist={asking} onClose={() => setAsking(null)} onDone={set} />}
    </div>
  )
}

function ArtistProfile({
  mine,
  onSave,
  busy,
}: {
  mine: Artist | null
  onSave: (body: { bio: string; open: boolean; minPrice: number; featured?: string[] }) => void
  busy: boolean
}) {
  const { api, org, me, base } = useOrgContext()
  const [bio, setBio] = useState(mine?.bio ?? '')
  const [open, setOpen] = useState(mine?.open ?? true)
  const minPrice = mine?.minPrice ?? ARTIST.offer.min
  const [picked, setPicked] = useState<string[] | null>(null)
  const isArtist = mine?.status === 'approved'
  const myPage = useQuery({
    queryKey: ['artist-page', org.id, me.id],
    queryFn: ({ signal }) => get<ArtistPage>(`${api}/artists/${me.id}/page`, signal),
    enabled: isArtist,
  })
  const works = myPage.data?.works ?? []
  const featured = picked ?? myPage.data?.featured ?? []
  const toggle = (id: string) =>
    setPicked(
      featured.includes(id)
        ? featured.filter((x) => x !== id)
        : featured.length < 4
          ? [...featured, id]
          : featured,
    )
  if (mine?.status === 'revoked') return null
  const status = mine?.status
  return (
    <section className="rounded-xl border border-border p-4">
      <h3 className="text-[14px] font-semibold">
        {status === 'approved' ? 'Your artist profile' : 'Become an Official Artist'}
      </h3>
      <p className="mt-1 mb-3 text-xs text-fg-muted">
        {status === 'pending' ? (
          <>
            <FontAwesomeIcon icon={faHourglassHalf} className="mr-1" />
            Waiting for a teacher to look at your application.
          </>
        ) : status === 'rejected' ? (
          'Not approved last time. You can update your bio and apply again.'
        ) : status === 'approved' ? (
          'This is what people see before they send you a request.'
        ) : (
          'Tell people what you make. A teacher approves artists. Tip: make a few cosmetics in Create first so they can see your style.'
        )}
      </p>
      <Textarea
        aria-label="Artist bio"
        placeholder="I make pixel-art name plates and cozy themes…"
        maxLength={300}
        value={bio}
        onChange={(e) => setBio(e.target.value)}
        rows={3}
      />
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]">
        {status === 'approved' && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
            Taking requests
          </label>
        )}
        <Button
          size="sm"
          variant="primary"
          className="ml-auto"
          loading={busy}
          disabled={status === 'pending' && bio === (mine?.bio ?? '')}
          onClick={() => onSave({ bio, open, minPrice, ...(picked && { featured: picked }) })}
        >
          {status === 'approved' ? 'Save' : status === 'pending' ? 'Update application' : 'Apply'}
        </Button>
      </div>
      {isArtist && (
        <div className="mt-4 border-t border-border pt-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-[13px] font-medium">
              <FontAwesomeIcon icon={faStar} className="mr-1 text-[12px] text-warning" />
              Featured on your page ({featured.length}/4)
            </p>
            <Link
              href={`${base}/artists/${me.id}`}
              className="ml-auto text-xs font-medium text-accent-text hover:underline"
            >
              See your artist page
            </Link>
          </div>
          {!works.length ? (
            <p className="text-xs text-fg-subtle">
              Once a teacher approves something you made (and its public), you can feature it here.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {works.map((w) => {
                const on = featured.includes(w.id)
                return (
                  <button
                    key={w.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(w.id)}
                    disabled={!on && featured.length >= 4}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs disabled:opacity-40',
                      on
                        ? 'border-accent bg-accent-subtle font-semibold text-accent-text'
                        : 'border-border hover:bg-bg-muted',
                    )}
                  >
                    {on && <FontAwesomeIcon icon={faStar} className="mr-1 text-[11px]" />}
                    {w.name}
                  </button>
                )
              })}
            </div>
          )}
          {picked && <p className="mt-2 text-2xs text-fg-subtle">Hit Save to keep it.</p>}
        </div>
      )}
    </section>
  )
}

export function RequestDialog({
  artist,
  onClose,
  onDone,
}: {
  artist: Artist
  onClose: () => void
  onDone: (p: ArtistsPage) => void
}) {
  const { api } = useOrgContext()
  const _qc = useQueryClient()
  const [kind, setKind] = useState<CommissionKind>('decoration')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      onDone(
        await post<ArtistsPage>(`${api}/commissions`, {
          artistId: artist.user.id,
          kind,
          description,
        }),
      )
      toast.success(`Sent to ${displayName(artist.user)}!`)
      onClose()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Request art from ${displayName(artist.user)}`}
        description="Tell them what you'd like. It's free."
      >
        <div className="flex flex-col gap-3">
          <Select
            value={kind}
            onChange={(e) => setKind(e.target.value as CommissionKind)}
            aria-label="What you want"
          >
            {(Object.keys(KIND) as CommissionKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND[k]}
              </option>
            ))}
          </Select>
          <Textarea
            aria-label="What you want"
            placeholder="Describe it: colours, vibe, a character, your name in a cool font…"
            maxLength={500}
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={description.trim().length < 5}
            onClick={send}
          >
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DeliverDialog({
  c,
  onClose,
  onDone,
}: {
  c: Commission
  onClose: () => void
  onDone: (p: ArtistsPage) => void
}) {
  const { api, org } = useOrgContext()
  const qc = useQueryClient()
  const mine = useQuery({
    queryKey: ['cosmetics', org.id, 'mine'],
    queryFn: ({ signal }) => get<Cosmetic[]>(`${api}/cosmetics?view=mine`, signal),
  })
  const ready = (mine.data ?? []).filter((x) => x.status === 'approved' && x.kind === c.kind)
  const waiting = (mine.data ?? []).filter((x) => x.status === 'pending' && x.kind === c.kind)
  const [pick, setPick] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      const r = await post<{ page: ArtistsPage; wallet: Wallet }>(
        `${api}/commissions/${c.id}/deliver`,
        {
          cosmeticId: pick,
          note,
        },
      )
      onDone(r.page)
      qc.setQueryData(['wallet'], r.wallet)
      toast.success('Delivered!')
      onClose()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Deliver to ${displayName(c.requester)}`}
        description={`Pick the ${KIND[c.kind].toLowerCase()} you made for them. Tip: make it private in Create so it's only theirs.`}
      >
        {!ready.length ? (
          <p className="text-[13px] text-fg-muted">
            You don't have an approved {KIND[c.kind].toLowerCase()} yet. Make one in Create (a
            teacher checks it first).
            {waiting.length > 0 && ` ${waiting.length} waiting for review.`}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {ready.map((x) => (
              <label
                key={x.id}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-[13px]',
                  pick === x.id ? 'border-accent bg-accent-subtle' : 'border-border',
                )}
              >
                <input
                  type="radio"
                  name="deliver"
                  checked={pick === x.id}
                  onChange={() => setPick(x.id)}
                />
                <span className="font-semibold">{x.name}</span>
                <span className="text-fg-subtle">
                  {x.visibility === 'private' ? (
                    <>
                      <FontAwesomeIcon icon={faLock} className="mr-1 text-[11px]" />
                      private
                    </>
                  ) : (
                    'public'
                  )}
                </span>
              </label>
            ))}
            <Input
              placeholder="A note for them (optional)"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!pick} onClick={send}>
            Deliver
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
