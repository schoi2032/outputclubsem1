'use client'
import type { Note, NoteAssignment, NoteAssignmentSummary, NoteSummary } from '@quid/shared'
import { Button, cn, Field, Input, Select, Skeleton, Textarea, toast } from '@quid/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2, NotebookPen, Plus, Send, Trash2 } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { PeoplePicker } from '@/components/dialogs/people-picker'
import { NoteBody, NoteEditor, useNoteTiptap } from '@/components/notes/note-editor'
import { useOrgContext } from '@/components/org-context'
import { del, errorMessage, get, post } from '@/lib/api'
import { displayName } from '@/lib/format'
import { IconPicker, PageIcon } from '@/lib/page-icons'
import { useChannels } from '@/lib/queries'

const isTeacher = (role: string) => role === 'owner' || role === 'admin'

function dueLabel(iso: string | null) {
  if (!iso) return null
  const d = new Date(iso)
  const late = d.getTime() < Date.now()
  return {
    text: `Due ${d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
    late,
  }
}

function useNav() {
  const router = useRouter()
  const { base } = useOrgContext()
  return (q: Record<string, string>) => {
    const s = new URLSearchParams(q).toString()
    router.push(`${base}/notes${s ? `?${s}` : ''}`)
  }
}

function Row({
  active,
  icon,
  title,
  sub,
  onClick,
}: {
  active: boolean
  icon: string
  title: string
  sub?: React.ReactNode
  onClick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] text-fg-muted hover:bg-bg-muted',
          active && 'bg-bg-emphasis text-fg',
        )}
      >
        <PageIcon value={icon} className="w-5 shrink-0 text-fg-subtle" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{title || 'Untitled'}</span>
          {sub && <span className="block truncate text-2xs text-fg-subtle">{sub}</span>}
        </span>
      </button>
    </li>
  )
}

function Sidebar({ sel }: { sel: { n?: string; a?: string; isNew: boolean } }) {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const teacher = isTeacher(org.role)
  const list = useQuery({
    queryKey: ['notes', org.id],
    queryFn: ({ signal }) => get<NoteSummary[]>(`${api}/notes`, signal),
  })
  const given = useQuery({
    queryKey: ['notes', 'assignments', org.id],
    queryFn: ({ signal }) => get<NoteAssignmentSummary[]>(`${api}/note-assignments`, signal),
    enabled: teacher,
  })
  const assigned = (list.data ?? []).filter((n) => n.assignment)
  const mine = (list.data ?? []).filter((n) => !n.assignment)
  const make = async () => {
    try {
      const n = await post<Note>(`${api}/notes`, {})
      void qc.invalidateQueries({ queryKey: ['notes', org.id] })
      go({ n: n.id })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  return (
    <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-border p-3 md:w-64 md:border-r">
      <div className="flex gap-2">
        <Button size="sm" variant="primary" className="flex-1" onClick={() => void make()}>
          <Plus /> New page
        </Button>
        {teacher && (
          <Button size="sm" onClick={() => go({ new: '1' })}>
            <Send /> Assign
          </Button>
        )}
      </div>
      {list.isLoading && <Skeleton className="h-24" />}
      {assigned.length > 0 && (
        <section>
          <p className="mb-1 px-2 text-2xs font-semibold text-fg-subtle uppercase">
            Assigned to me
          </p>
          <ul>
            {assigned.map((n) => {
              const due = dueLabel(n.assignment?.dueAt ?? null)
              return (
                <Row
                  key={n.id}
                  active={sel.n === n.id && !sel.a}
                  icon={n.icon}
                  title={n.title}
                  sub={
                    n.grade ? (
                      `Graded: ${n.grade}`
                    ) : n.turnedInAt ? (
                      'Turned in'
                    ) : due ? (
                      <span className={due.late ? 'text-danger' : undefined}>{due.text}</span>
                    ) : (
                      'To do'
                    )
                  }
                  onClick={() => go({ n: n.id })}
                />
              )
            })}
          </ul>
        </section>
      )}
      {teacher && (given.data?.length ?? 0) > 0 && (
        <section>
          <p className="mb-1 px-2 text-2xs font-semibold text-fg-subtle uppercase">I assigned</p>
          <ul>
            {given.data!.map((a) => (
              <Row
                key={a.id}
                active={sel.a === a.id}
                icon={a.icon}
                title={a.title}
                sub={`${a.turnedIn}/${a.total} turned in`}
                onClick={() => go({ a: a.id })}
              />
            ))}
          </ul>
        </section>
      )}
      <section>
        <p className="mb-1 px-2 text-2xs font-semibold text-fg-subtle uppercase">My pages</p>
        {!list.isLoading && !mine.length && (
          <p className="px-2 text-xs text-fg-subtle">Nothing yet. Make a page with New page.</p>
        )}
        <ul>
          {mine.map((n) => (
            <Row
              key={n.id}
              active={sel.n === n.id}
              icon={n.icon}
              title={n.title}
              onClick={() => go({ n: n.id })}
            />
          ))}
        </ul>
      </section>
    </aside>
  )
}

function GradePanel({ note, onDone }: { note: Note; onDone: (n: Note) => void }) {
  const { api } = useOrgContext()
  const qc = useQueryClient()
  const [grade, setGrade] = useState(note.grade ?? '')
  const [feedback, setFeedback] = useState(note.feedback ?? '')
  const [busy, setBusy] = useState(false)
  const send = async (returnIt: boolean) => {
    setBusy(true)
    try {
      const n = await post<Note>(`${api}/notes/${note.id}/grade`, {
        grade: grade.trim() || null,
        feedback: feedback.trim() || null,
        returnIt,
      })
      toast.success(returnIt ? 'Handed back so they can fix it' : 'Saved and sent to the student')
      void qc.invalidateQueries({ queryKey: ['notes'] })
      onDone(n)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mx-auto mb-6 w-full max-w-3xl rounded-xl border border-border bg-bg-subtle p-4 text-[13px]">
      <p className="mb-3 font-semibold">
        {note.owner ? displayName(note.owner) : 'Student'}'s work ·{' '}
        <span className="font-normal text-fg-muted">
          {note.turnedInAt
            ? `turned in ${new Date(note.turnedInAt).toLocaleString()}`
            : 'not turned in yet'}
        </span>
      </p>
      <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
        <Field label="Grade">
          {(p) => (
            <Input
              {...p}
              maxLength={20}
              placeholder="A, 9/10…"
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
            />
          )}
        </Field>
        <Field label="Comment">
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={2000}
              placeholder="Nice job on…"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={busy} onClick={() => void send(false)}>
          Save grade and comment
        </Button>
        {note.turnedInAt && (
          <Button size="sm" disabled={busy} onClick={() => void send(true)}>
            Hand back to fix
          </Button>
        )}
      </div>
    </div>
  )
}

function NoteView({ id, back }: { id: string; back?: () => void }) {
  const { api, org } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const q = useQuery({
    queryKey: ['notes', 'one', id],
    queryFn: ({ signal }) => get<Note>(`${api}/notes/${id}`, signal),
  })
  const [busy, setBusy] = useState(false)
  const n = q.data
  if (q.isError)
    return <p className="p-8 text-[13px] text-fg-muted">This note couldn't be opened.</p>
  if (!n) return <Skeleton className="m-8 h-64" />
  const set = (x: Note) => qc.setQueryData(['notes', 'one', id], x)
  const mine = n.canEdit || (!n.canGrade && !!n.owner)
  const due = dueLabel(n.assignment?.dueAt ?? null)
  const turnIn = async () => {
    setBusy(true)
    try {
      set(await post<Note>(`${api}/notes/${n.id}/turn-in`))
      void qc.invalidateQueries({ queryKey: ['notes', org.id] })
      toast.success('Turned in! Your teacher can see it now.')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    try {
      await del(`${api}/notes/${n.id}`)
      void qc.invalidateQueries({ queryKey: ['notes', org.id] })
      go({})
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-[13px]">
        {back && (
          <Button size="sm" variant="ghost" onClick={back}>
            <ArrowLeft /> Back to class list
          </Button>
        )}
        {n.assignment && (
          <span className="text-fg-muted">
            Assignment from {n.assignment.by ? displayName(n.assignment.by) : 'a teacher'}
            {due && (
              <span className={cn('ml-2', due.late && !n.turnedInAt && 'text-danger')}>
                · {due.text}
              </span>
            )}
          </span>
        )}
        <span className="flex-1" />
        {n.assignment && mine && !n.turnedInAt && (
          <Button size="sm" variant="primary" loading={busy} onClick={() => void turnIn()}>
            Turn in
          </Button>
        )}
        {n.assignment && mine && n.turnedInAt && (
          <span className="flex items-center gap-1.5 font-medium text-success">
            <CheckCircle2 className="size-4" /> Turned in
          </span>
        )}
        {!n.assignment && n.canEdit && (
          <Button size="sm" variant="ghost" onClick={() => void remove()}>
            <Trash2 /> Delete
          </Button>
        )}
      </div>
      {mine && (n.grade || n.feedback) && (
        <div className="mx-auto mt-6 w-full max-w-3xl rounded-xl border border-accent/40 bg-accent-subtle p-4 text-[13px]">
          <p className="font-semibold">
            {n.grade ? `Grade: ${n.grade}` : 'Teacher comment'}
            {n.gradedBy && (
              <span className="font-normal text-fg-muted"> · {displayName(n.gradedBy)}</span>
            )}
          </p>
          {n.feedback && <p className="mt-1 whitespace-pre-wrap">{n.feedback}</p>}
        </div>
      )}
      {n.canGrade && (
        <div className="px-4 pt-6">
          <GradePanel note={n} onDone={set} />
        </div>
      )}
      <NoteEditor key={`${n.id}:${n.canEdit}`} note={n} onSaved={set} />
    </div>
  )
}

function NewAssignment() {
  const { api, org, me } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const channels = useChannels(org.id)
  const [title, setTitle] = useState('')
  const [icon, setIcon] = useState('pen-to-square')
  const [target, setTarget] = useState<'channel' | 'people'>('channel')
  const [channelId, setChannelId] = useState('')
  const [people, setPeople] = useState<string[]>([])
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const { editor, menu } = useNoteTiptap({
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    editable: true,
    label: 'Assignment instructions',
  })
  const classes = (channels.data ?? []).filter(
    (c) => (c.kind === 'public' || c.kind === 'private') && !c.archivedAt,
  )
  const send = async () => {
    setBusy(true)
    try {
      const a = await post<NoteAssignmentSummary>(`${api}/note-assignments`, {
        title,
        icon,
        body: editor?.getJSON(),
        channelId: target === 'channel' ? channelId || null : null,
        userIds: target === 'people' ? people : [],
        dueAt: due ? new Date(due).toISOString() : null,
      })
      toast.success(`Assigned to ${a.total} ${a.total === 1 ? 'student' : 'students'}`)
      void qc.invalidateQueries({ queryKey: ['notes', 'assignments', org.id] })
      go({ a: a.id })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const ready = title.trim() && (target === 'channel' ? channelId : people.length)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-6 py-8 md:px-12">
        <p className="mb-4 text-2xs font-semibold text-fg-subtle uppercase">New assignment</p>
        <div className="mb-4 flex items-center gap-3">
          <IconPicker
            value={icon}
            onPick={setIcon}
            className="flex size-12 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted"
            iconClassName="size-7"
          />
          <input
            aria-label="Assignment title"
            placeholder="Title, like Lab report 3"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-transparent text-[26px] font-bold outline-none placeholder:text-fg-subtle"
          />
        </div>
        <div className="mb-6 grid gap-3 rounded-xl border border-border p-4 text-[13px] sm:grid-cols-2">
          <Field label="Give it to">
            {(p) => (
              <Select
                {...p}
                value={target}
                onChange={(e) => setTarget(e.target.value as 'channel' | 'people')}
              >
                <option value="channel">Everyone in a class channel</option>
                <option value="people">Students I pick</option>
              </Select>
            )}
          </Field>
          <Field label="Due (optional)">
            {(p) => (
              <Input
                {...p}
                type="datetime-local"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            )}
          </Field>
          <div className="sm:col-span-2">
            {target === 'channel' ? (
              <Field label="Class channel">
                {(p) => (
                  <Select {...p} value={channelId} onChange={(e) => setChannelId(e.target.value)}>
                    <option value="">Pick a channel…</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : (
              <PeoplePicker value={people} onChange={setPeople} exclude={[me.id]} />
            )}
          </div>
          <p className="text-xs text-fg-subtle sm:col-span-2">
            Every student gets there own copy of what you write below to fill in. Teachers are left
            out.
          </p>
        </div>
        <NoteBody editor={editor} menu={menu} editable />
        <div className="mt-6 flex gap-2">
          <Button variant="primary" loading={busy} disabled={!ready} onClick={() => void send()}>
            <Send /> Assign it
          </Button>
          <Button variant="ghost" onClick={() => go({})}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  )
}

function AssignmentView({ id, copy }: { id: string; copy?: string }) {
  const { api, org } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const q = useQuery({
    queryKey: ['notes', 'assignment', id],
    queryFn: ({ signal }) => get<NoteAssignment>(`${api}/note-assignments/${id}`, signal),
  })
  if (copy) return <NoteView id={copy} back={() => go({ a: id })} />
  const a = q.data
  if (q.isError)
    return <p className="p-8 text-[13px] text-fg-muted">This assignment couldn't be opened.</p>
  if (!a) return <Skeleton className="m-8 h-64" />
  const due = dueLabel(a.dueAt)
  const remove = async () => {
    try {
      await del(`${api}/note-assignments/${a.id}`)
      void qc.invalidateQueries({ queryKey: ['notes', 'assignments', org.id] })
      go({})
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-6 py-8 md:px-12">
        <PageIcon value={a.icon} fallback="pen-to-square" className="mb-2 size-9 text-fg-muted" />
        <h1 className="text-[26px] font-bold">{a.title}</h1>
        <p className="mt-1 text-[13px] text-fg-muted">
          {a.turnedIn} of {a.total} turned in · {a.graded} graded
          {due && <span className={due.late ? 'text-danger' : undefined}> · {due.text}</span>}
        </p>
        <ul className="mt-6 divide-y divide-border rounded-lg border border-border">
          {a.copies.map((c) => (
            <li key={c.noteId}>
              <button
                type="button"
                onClick={() => go({ a: a.id, n: c.noteId })}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-[13px] hover:bg-bg-muted"
              >
                <span className="flex-1 font-medium">{displayName(c.student)}</span>
                <span
                  className={cn(
                    'text-xs',
                    c.grade
                      ? 'text-accent-text'
                      : c.turnedInAt
                        ? 'text-success'
                        : c.started
                          ? 'text-fg-muted'
                          : 'text-fg-subtle',
                  )}
                >
                  {c.grade
                    ? `Graded: ${c.grade}`
                    : c.turnedInAt
                      ? 'Turned in, needs grading'
                      : c.started
                        ? 'Working on it'
                        : 'Not started'}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-6">
          <Button size="sm" variant="ghost" onClick={() => void remove()}>
            <Trash2 /> Delete assignment (removes every students copy)
          </Button>
        </div>
      </div>
    </div>
  )
}

function Empty() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-[13px] text-fg-muted">
      <NotebookPen className="size-8 text-fg-subtle" />
      <p className="text-[15px] font-semibold text-fg">Notes</p>
      <p>
        Pick a page on the left, or make a new one. Type / in a page for headings, to-dos and more.
      </p>
    </div>
  )
}

function NotesInner() {
  const params = useSearchParams()
  const n = params.get('n') ?? undefined
  const a = params.get('a') ?? undefined
  const isNew = params.get('new') === '1'
  const open = isNew || n || a
  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <div className={cn('md:flex', open ? 'hidden' : 'flex')}>
        <Sidebar sel={{ n, a, isNew }} />
      </div>
      <main className={cn('min-h-0 flex-1 flex-col', open ? 'flex' : 'hidden md:flex')}>
        {isNew ? (
          <NewAssignment />
        ) : a ? (
          <AssignmentView key={`${a}:${n ?? ''}`} id={a} copy={n} />
        ) : n ? (
          <NoteView key={n} id={n} />
        ) : (
          <Empty />
        )}
      </main>
    </div>
  )
}

export default function NotesPage() {
  return (
    <Suspense>
      <NotesInner />
    </Suspense>
  )
}
