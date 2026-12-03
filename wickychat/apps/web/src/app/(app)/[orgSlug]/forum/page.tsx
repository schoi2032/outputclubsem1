'use client'
import { faHouse } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import type { ForumCategory, ForumComment, ForumPost, ForumPostSummary } from '@quid/shared'
import { Avatar, Button, cn, Input, Select, Skeleton, Textarea, toast } from '@quid/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Lock,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  Unlock,
} from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useMemo, useState } from 'react'
import { NoteBody, useNoteTiptap } from '@/components/notes/note-editor'
import { useOrgContext } from '@/components/org-context'
import { StyledName } from '@/components/profile/styled-name'
import { del, errorMessage, get, patch, post } from '@/lib/api'
import { relative } from '@/lib/format'
import { IconPicker, PageIcon } from '@/lib/page-icons'

const isTeacher = (role: string) => role === 'owner' || role === 'admin'
const EMPTY = { type: 'doc', content: [{ type: 'paragraph' }] }

function useNav() {
  const router = useRouter()
  const { base } = useOrgContext()
  return (q: Record<string, string | undefined>) => {
    const s = new URLSearchParams(
      Object.entries(q).filter((e): e is [string, string] => !!e[1]),
    ).toString()
    router.push(`${base}/forum${s ? `?${s}` : ''}`)
  }
}

function useCategories() {
  const { org, api } = useOrgContext()
  return useQuery({
    queryKey: ['forum', 'categories', org.id],
    queryFn: ({ signal }) => get<ForumCategory[]>(`${api}/forum/categories`, signal),
  })
}

function Vote({
  score,
  voted,
  onVote,
  small,
}: {
  score: number
  voted: boolean
  onVote: (up: boolean) => void
  small?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={voted}
      aria-label={voted ? 'Remove upvote' : 'Upvote'}
      onClick={(e) => {
        e.stopPropagation()
        onVote(!voted)
      }}
      className={cn(
        'flex shrink-0 flex-col items-center rounded-md border border-border font-semibold tabular-nums hover:bg-bg-muted',
        small ? 'h-6 flex-row gap-1 px-1.5 text-2xs' : 'w-11 py-1 text-[13px]',
        voted && 'border-accent/50 bg-accent-subtle text-accent-text',
      )}
    >
      <ArrowUp className={small ? 'size-3' : 'size-4'} />
      {score}
    </button>
  )
}

function CategoryBar({ active }: { active?: string }) {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const cats = useCategories()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('comments')
  const [teachersOnly, setTeachersOnly] = useState(false)
  const add = async () => {
    try {
      await post(`${api}/forum/categories`, { name, emoji, teachersOnly })
      setAdding(false)
      setName('')
      void qc.invalidateQueries({ queryKey: ['forum', 'categories', org.id] })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  const remove = async (c: ForumCategory) => {
    try {
      await del(`${api}/forum/categories/${c.id}`)
      void qc.invalidateQueries({ queryKey: ['forum'] })
      go({})
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  return (
    <aside className="flex w-full shrink-0 flex-col gap-1 overflow-y-auto border-border p-3 md:w-60 md:border-r">
      <button
        type="button"
        onClick={() => go({})}
        className={cn(
          'flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] text-fg-muted hover:bg-bg-muted',
          !active && 'bg-bg-emphasis text-fg',
        )}
      >
        <FontAwesomeIcon icon={faHouse} className="w-5 text-fg-subtle" /> All posts
      </button>
      {cats.isLoading && <Skeleton className="h-24" />}
      {(cats.data ?? []).map((c) => (
        <div key={c.id} className="group flex items-center">
          <button
            type="button"
            onClick={() => go({ c: c.id })}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] text-fg-muted hover:bg-bg-muted',
              active === c.id && 'bg-bg-emphasis text-fg',
            )}
            title={c.description}
          >
            <PageIcon value={c.emoji} fallback="comments" className="w-5 text-fg-subtle" />
            <span className="min-w-0 flex-1 truncate">{c.name}</span>
            {c.teachersOnly && <Lock className="size-3 text-fg-subtle" />}
            <span className="text-2xs text-fg-subtle tabular-nums">{c.postCount}</span>
          </button>
          {isTeacher(org.role) && c.postCount === 0 && (
            <button
              type="button"
              aria-label={`Delete ${c.name}`}
              onClick={() => void remove(c)}
              className="hidden rounded p-1 text-fg-subtle hover:text-danger group-hover:block"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      ))}
      {isTeacher(org.role) &&
        (adding ? (
          <div className="mt-2 flex flex-col gap-2 rounded-lg border border-border p-2 text-[13px]">
            <div className="flex gap-2">
              <IconPicker
                value={emoji}
                onPick={setEmoji}
                label="Category icon"
                className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border"
                iconClassName="size-4"
              />
              <Input
                autoFocus
                maxLength={40}
                placeholder="Category name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-fg-muted">
              <input
                type="checkbox"
                checked={teachersOnly}
                onChange={(e) => setTeachersOnly(e.target.checked)}
              />
              Only teachers can post here
            </label>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={!name.trim()}
                onClick={() => void add()}
              >
                Add
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="mt-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-fg-subtle hover:bg-bg-muted hover:text-fg"
          >
            <Plus className="size-4" /> New category
          </button>
        ))}
    </aside>
  )
}

function PostList({ category }: { category?: string }) {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const cats = useCategories()
  const [sort, setSort] = useState<'hot' | 'new' | 'top'>('hot')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const key = ['forum', 'posts', org.id, category ?? '', sort, search]
  const posts = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      get<ForumPostSummary[]>(
        `${api}/forum/posts?sort=${sort}${category ? `&category=${category}` : ''}${search ? `&q=${encodeURIComponent(search)}` : ''}`,
        signal,
      ),
  })
  const cat = cats.data?.find((c) => c.id === category)
  const vote = async (p: ForumPostSummary, up: boolean) => {
    qc.setQueryData<ForumPostSummary[]>(key, (l) =>
      l?.map((x) => (x.id === p.id ? { ...x, voted: up, score: x.score + (up ? 1 : -1) } : x)),
    )
    try {
      await post(`${api}/forum/posts/${p.id}/vote`, { up })
    } catch (e) {
      toast.error(errorMessage(e))
      void qc.invalidateQueries({ queryKey: key })
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-8">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-[22px] font-bold">
            {cat ? (
              <span className="flex items-center gap-3">
                <PageIcon value={cat.emoji} fallback="comments" className="size-5 text-fg-subtle" />
                {cat.name}
              </span>
            ) : (
              'Forum'
            )}
          </h1>
          <Button variant="primary" size="sm" onClick={() => go({ new: '1', c: category })}>
            <Plus /> New post
          </Button>
        </div>
        {cat?.description && (
          <p className="-mt-2 mb-4 text-[13px] text-fg-muted">{cat.description}</p>
        )}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border p-0.5 text-[13px]">
            {(['hot', 'new', 'top'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={sort === s}
                onClick={() => setSort(s)}
                className={cn(
                  'rounded px-2.5 py-1 font-medium text-fg-muted capitalize',
                  sort === s && 'bg-bg-emphasis text-fg',
                )}
              >
                {s}
              </button>
            ))}
          </div>
          <form
            className="flex min-w-[180px] flex-1 items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              setSearch(q.trim())
            }}
          >
            <Input
              aria-label="Search posts"
              placeholder="Search posts"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Button type="submit" size="sm" variant="ghost" aria-label="Search">
              <Search />
            </Button>
          </form>
        </div>
        {posts.isLoading && <Skeleton className="h-40" />}
        {posts.data && !posts.data.length && (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-[13px] text-fg-muted">
            {search ? 'Nothing matched that search.' : 'No posts yet. Be the first one!'}
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {(posts.data ?? []).map((p) => {
            const pc = cats.data?.find((c) => c.id === p.categoryId)
            return (
              <li key={p.id}>
                <div className="relative flex gap-3 rounded-lg border border-border p-3 hover:border-border-strong hover:bg-bg-subtle">
                  <span className="relative z-10">
                    <Vote score={p.score} voted={p.voted} onVote={(up) => void vote(p, up)} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[15px] font-semibold">
                      {p.pinned && <Pin className="size-3.5 shrink-0 text-accent" />}
                      {p.locked && <Lock className="size-3.5 shrink-0 text-fg-subtle" />}
                      <button
                        type="button"
                        onClick={() => go({ p: p.id })}
                        className="truncate text-left after:absolute after:inset-0 after:content-['']"
                      >
                        {p.title}
                      </button>
                      {p.answered && <CheckCircle2 className="size-4 shrink-0 text-success" />}
                    </p>
                    {p.preview && (
                      <p className="mt-0.5 line-clamp-2 text-[13px] text-fg-muted">{p.preview}</p>
                    )}
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-2xs text-fg-subtle">
                      {!category && pc && (
                        <span className="flex items-center gap-1">
                          <PageIcon value={pc.emoji} fallback="comments" className="size-3" />
                          {pc.name}
                        </span>
                      )}
                      <span>{p.author ? <StyledName user={p.author} /> : 'Deleted user'}</span>
                      <span>{relative(p.createdAt)}</span>
                      <span className="flex items-center gap-1">
                        <MessageSquare className="size-3" /> {p.commentCount}
                      </span>
                    </p>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

function NewPost({ category }: { category?: string }) {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const cats = useCategories()
  const usable = (cats.data ?? []).filter((c) => !c.teachersOnly || isTeacher(org.role))
  const [cat, setCat] = useState(category ?? '')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const { editor, menu } = useNoteTiptap({ content: EMPTY, editable: true, label: 'Post body' })
  const chosen = cat || usable[0]?.id || ''
  const send = async () => {
    setBusy(true)
    try {
      const p = await post<ForumPost>(`${api}/forum/posts`, {
        categoryId: chosen,
        title,
        body: editor?.getJSON(),
      })
      void qc.invalidateQueries({ queryKey: ['forum'] })
      go({ p: p.id })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-8">
        <Button size="sm" variant="ghost" className="mb-3" onClick={() => go({ c: category })}>
          <ArrowLeft /> Back
        </Button>
        <h1 className="mb-4 text-[22px] font-bold">New post</h1>
        <Select
          aria-label="Category"
          value={chosen}
          onChange={(e) => setCat(e.target.value)}
          className="mb-3 max-w-xs"
        >
          {usable.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <input
          aria-label="Title"
          placeholder="Title"
          maxLength={140}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="mb-4 w-full bg-transparent text-[24px] font-bold outline-none placeholder:text-fg-subtle"
        />
        <div className="rounded-lg border border-border px-3 pb-3">
          <NoteBody editor={editor} menu={menu} editable />
        </div>
        <div className="mt-4 flex gap-2">
          <Button
            variant="primary"
            loading={busy}
            disabled={title.trim().length < 3 || !chosen}
            onClick={() => void send()}
          >
            Post
          </Button>
          <Button variant="ghost" onClick={() => go({ c: category })}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  )
}

function ReplyBox({
  onSend,
  onCancel,
  autoFocus,
  placeholder,
}: {
  onSend: (text: string) => Promise<boolean>
  onCancel?: () => void
  autoFocus?: boolean
  placeholder: string
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        autoFocus={autoFocus}
        rows={3}
        maxLength={4000}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="primary"
          loading={busy}
          disabled={!text.trim()}
          onClick={async () => {
            setBusy(true)
            if (await onSend(text.trim())) setText('')
            setBusy(false)
          }}
        >
          Comment
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  )
}

function CommentTree({
  post: p,
  parent,
  depth,
  byParent,
  onReply,
  onVote,
  onDelete,
  onBest,
}: {
  post: ForumPost
  parent: string | null
  depth: number
  byParent: Map<string | null, ForumComment[]>
  onReply: (parentId: string, text: string) => Promise<boolean>
  onVote: (c: ForumComment, up: boolean) => void
  onDelete: (c: ForumComment) => void
  onBest: (c: ForumComment | null) => void
}) {
  const [replying, setReplying] = useState<string | null>(null)
  const kids = byParent.get(parent) ?? []
  if (!kids.length) return null
  return (
    <ul className={cn('flex flex-col gap-3', depth > 0 && 'mt-3 border-l-2 border-border pl-4')}>
      {kids.map((c) => {
        const best = p.bestCommentId === c.id
        return (
          <li key={c.id} id={`c-${c.id}`}>
            <div className={cn('rounded-lg', best && 'border border-success/40 bg-success/5 p-3')}>
              <div className="flex items-center gap-2 text-2xs text-fg-subtle">
                {c.author && (
                  <Avatar
                    name={c.author.name}
                    id={c.author.id}
                    src={c.author.avatarUrl}
                    decoration={c.author.decoration}
                    size="xs"
                  />
                )}
                <span className="font-medium text-fg">
                  {c.deleted ? (
                    'deleted'
                  ) : c.author ? (
                    <StyledName user={c.author} />
                  ) : (
                    'Deleted user'
                  )}
                </span>
                <span>{relative(c.createdAt)}</span>
                {best && (
                  <span className="flex items-center gap-1 font-semibold text-success">
                    <CheckCircle2 className="size-3.5" /> Best answer
                  </span>
                )}
              </div>
              <p
                className={cn(
                  'mt-1 text-[14px] whitespace-pre-wrap',
                  c.deleted && 'text-fg-subtle italic',
                )}
              >
                {c.deleted ? 'This comment was deleted.' : c.body}
              </p>
              {!c.deleted && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <Vote small score={c.score} voted={c.voted} onVote={(up) => onVote(c, up)} />
                  {(!p.locked || p.canModerate) && depth < 4 && (
                    <Button size="sm" variant="ghost" onClick={() => setReplying(c.id)}>
                      Reply
                    </Button>
                  )}
                  {(p.canEdit || p.canModerate) && !c.parentId && (
                    <Button size="sm" variant="ghost" onClick={() => onBest(best ? null : c)}>
                      <CheckCircle2 /> {best ? 'Unmark best' : 'Best answer'}
                    </Button>
                  )}
                  {c.canDelete && (
                    <Button size="sm" variant="ghost" onClick={() => onDelete(c)}>
                      <Trash2 /> Delete
                    </Button>
                  )}
                </div>
              )}
            </div>
            {replying === c.id && (
              <div className="mt-2">
                <ReplyBox
                  autoFocus
                  placeholder="Write a reply"
                  onCancel={() => setReplying(null)}
                  onSend={async (t) => {
                    const ok = await onReply(c.id, t)
                    if (ok) setReplying(null)
                    return ok
                  }}
                />
              </div>
            )}
            <CommentTree
              post={p}
              parent={c.id}
              depth={depth + 1}
              byParent={byParent}
              onReply={onReply}
              onVote={onVote}
              onDelete={onDelete}
              onBest={onBest}
            />
          </li>
        )
      })}
    </ul>
  )
}

function PostBody({ p, onSaved }: { p: ForumPost; onSaved: (x: ForumPost) => void }) {
  const { api } = useOrgContext()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(p.title)
  const [busy, setBusy] = useState(false)
  const { editor, menu } = useNoteTiptap({
    content: p.body,
    editable: editing,
    label: 'Post body',
  })
  return (
    <>
      {editing ? (
        <input
          aria-label="Title"
          maxLength={140}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full bg-transparent text-[24px] font-bold outline-none"
        />
      ) : (
        <h1 className="text-[24px] leading-tight font-bold">{p.title}</h1>
      )}
      <div className={cn('mt-3', editing && 'rounded-lg border border-border px-3 pb-3')}>
        <NoteBody editor={editor} menu={menu} editable={editing} />
      </div>
      {p.canEdit && (
        <div className="mt-2 flex gap-2">
          {editing ? (
            <>
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                onClick={async () => {
                  setBusy(true)
                  try {
                    onSaved(
                      await patch<ForumPost>(`${api}/forum/posts/${p.id}`, {
                        title,
                        body: editor?.getJSON(),
                      }),
                    )
                    setEditing(false)
                    editor?.setEditable(false)
                  } catch (e) {
                    toast.error(errorMessage(e))
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                Save
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(false)
                  setTitle(p.title)
                  editor?.setEditable(false)
                  editor?.commands.setContent(p.body as never)
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(true)
                editor?.setEditable(true)
              }}
            >
              <Pencil /> Edit
            </Button>
          )}
        </div>
      )}
    </>
  )
}

function PostView({ id }: { id: string }) {
  const { org, api } = useOrgContext()
  const qc = useQueryClient()
  const go = useNav()
  const cats = useCategories()
  const key = ['forum', 'post', id]
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => get<ForumPost>(`${api}/forum/posts/${id}`, signal),
  })
  const p = q.data
  const byParent = useMemo(() => {
    const m = new Map<string | null, ForumComment[]>()
    for (const c of p?.comments ?? []) m.set(c.parentId, [...(m.get(c.parentId) ?? []), c])
    for (const [k, list] of m)
      m.set(
        k,
        list.sort((a, b) =>
          k === null && p?.bestCommentId
            ? Number(b.id === p.bestCommentId) - Number(a.id === p.bestCommentId) ||
              b.score - a.score
            : k === null
              ? b.score - a.score || a.createdAt.localeCompare(b.createdAt)
              : a.createdAt.localeCompare(b.createdAt),
        ),
      )
    return m
  }, [p])
  if (q.isError)
    return <p className="p-8 text-[13px] text-fg-muted">This post was deleted or doesn't exist.</p>
  if (!p) return <Skeleton className="m-8 h-64" />
  const set = (x: ForumPost) => qc.setQueryData(key, x)
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key })
    void qc.invalidateQueries({ queryKey: ['forum', 'posts', org.id] })
  }
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      refresh()
      return true
    } catch (e) {
      toast.error(errorMessage(e))
      return false
    }
  }
  const cat = cats.data?.find((c) => c.id === p.categoryId)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-8">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => go({ c: p.categoryId })}>
            <ArrowLeft /> {cat ? cat.name : 'Back'}
          </Button>
          <span className="flex-1" />
          {p.canModerate && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(() => patch(`${api}/forum/posts/${p.id}`, { pinned: !p.pinned }))
                }
              >
                <Pin /> {p.pinned ? 'Unpin' : 'Pin'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(() => patch(`${api}/forum/posts/${p.id}`, { locked: !p.locked }))
                }
              >
                {p.locked ? <Unlock /> : <Lock />} {p.locked ? 'Unlock' : 'Lock'}
              </Button>
            </>
          )}
          {(p.canEdit || p.canModerate) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                if (await run(() => del(`${api}/forum/posts/${p.id}`))) go({ c: p.categoryId })
              }}
            >
              <Trash2 /> Delete
            </Button>
          )}
        </div>
        <div className="flex gap-4">
          <Vote
            score={p.score}
            voted={p.voted}
            onVote={(up) => {
              set({ ...p, voted: up, score: p.score + (up ? 1 : -1) })
              void run(() => post(`${api}/forum/posts/${p.id}/vote`, { up }))
            }}
          />
          <div className="min-w-0 flex-1">
            <p className="mb-1 flex flex-wrap items-center gap-2 text-2xs text-fg-subtle">
              {p.author && (
                <Avatar
                  name={p.author.name}
                  id={p.author.id}
                  src={p.author.avatarUrl}
                  decoration={p.author.decoration}
                  size="xs"
                />
              )}
              <span className="font-medium text-fg">
                {p.author ? <StyledName user={p.author} /> : 'Deleted user'}
              </span>
              <span>{relative(p.createdAt)}</span>
              {p.editedAt && <span>(edited)</span>}
              {p.pinned && (
                <span className="flex items-center gap-1 text-accent">
                  <Pin className="size-3" /> Pinned
                </span>
              )}
            </p>
            <PostBody key={`${p.id}:${p.editedAt}`} p={p} onSaved={set} />
          </div>
        </div>
        <section className="mt-8 border-t border-border pt-6">
          <h2 className="mb-3 text-[15px] font-semibold">
            {p.commentCount} {p.commentCount === 1 ? 'comment' : 'comments'}
          </h2>
          {p.locked && !p.canModerate ? (
            <p className="mb-4 flex items-center gap-2 text-[13px] text-fg-muted">
              <Lock className="size-4" /> A teacher locked this post, so no new comments.
            </p>
          ) : (
            <div className="mb-6">
              <ReplyBox
                placeholder="Add a comment"
                onSend={(t) => run(() => post(`${api}/forum/posts/${p.id}/comments`, { body: t }))}
              />
            </div>
          )}
          <CommentTree
            post={p}
            parent={null}
            depth={0}
            byParent={byParent}
            onReply={(parentId, t) =>
              run(() => post(`${api}/forum/posts/${p.id}/comments`, { body: t, parentId }))
            }
            onVote={(c, up) => void run(() => post(`${api}/forum/comments/${c.id}/vote`, { up }))}
            onDelete={(c) => void run(() => del(`${api}/forum/comments/${c.id}`))}
            onBest={(c) =>
              void run(() => patch(`${api}/forum/posts/${p.id}`, { bestCommentId: c?.id ?? null }))
            }
          />
        </section>
      </div>
    </div>
  )
}

function ForumInner() {
  const params = useSearchParams()
  const p = params.get('p') ?? undefined
  const c = params.get('c') ?? undefined
  const isNew = params.get('new') === '1'
  const open = !!p || isNew
  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <div className={cn('md:flex', open ? 'hidden' : 'flex')}>
        <CategoryBar active={c} />
      </div>
      <main className="flex min-h-0 flex-1 flex-col">
        {isNew ? (
          <NewPost category={c} />
        ) : p ? (
          <PostView key={p} id={p} />
        ) : (
          <PostList key={c ?? 'all'} category={c} />
        )}
      </main>
    </div>
  )
}

export default function ForumPage() {
  return (
    <Suspense>
      <ForumInner />
    </Suspense>
  )
}
