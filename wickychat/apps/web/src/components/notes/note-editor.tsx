'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faCode,
  faHeading,
  faListCheck,
  faListOl,
  faListUl,
  faMinus,
  faParagraph,
  faQuoteLeft,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import type { Note } from '@quid/shared'
import { cn, toast } from '@quid/ui'
import { useQueryClient } from '@tanstack/react-query'
import { Extension, type JSONContent, type Range } from '@tiptap/core'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Placeholder from '@tiptap/extension-placeholder'
import { type Editor, EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useOrgContext } from '@/components/org-context'
import { Toolbar } from '@/components/productivity/canvas-tab'
import { ApiError, errorMessage, patch } from '@/lib/api'
import { IconPicker, PageIcon } from '@/lib/page-icons'

type Cmd = { label: string; hint: string; icon: IconDefinition; run: (e: Editor, r: Range) => void }

const COMMANDS: Cmd[] = [
  {
    label: 'Text',
    hint: 'Plain writing',
    icon: faParagraph,
    run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run(),
  },
  {
    label: 'Heading 1',
    hint: 'Big section title',
    icon: faHeading,
    run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run(),
  },
  {
    label: 'Heading 2',
    hint: 'Medium title',
    icon: faHeading,
    run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run(),
  },
  {
    label: 'Heading 3',
    hint: 'Small title',
    icon: faHeading,
    run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run(),
  },
  {
    label: 'To-do list',
    hint: 'Checkboxes',
    icon: faListCheck,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run(),
  },
  {
    label: 'Bulleted list',
    hint: 'Simple list',
    icon: faListUl,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run(),
  },
  {
    label: 'Numbered list',
    hint: '1, 2, 3',
    icon: faListOl,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run(),
  },
  {
    label: 'Quote',
    hint: 'Pull out a quote',
    icon: faQuoteLeft,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run(),
  },
  {
    label: 'Code',
    hint: 'Code block',
    icon: faCode,
    run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run(),
  },
  {
    label: 'Divider',
    hint: 'A line across',
    icon: faMinus,
    run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run(),
  },
]

type Menu = { props: SuggestionProps<Cmd>; index: number } | null

type Store = { get: () => Menu; set: (m: Menu) => void }

function slashExtension(store: Store) {
  return Extension.create({
    name: 'slashMenu',
    addProseMirrorPlugins() {
      return [
        Suggestion<Cmd>({
          editor: this.editor,
          char: '/',
          allowSpaces: false,
          items: ({ query }) =>
            COMMANDS.filter((c) => c.label.toLowerCase().includes(query.toLowerCase())),
          command: ({ editor, range, props }) => props.run(editor, range),
          render: () => ({
            onStart: (props) => store.set({ props, index: 0 }),
            onUpdate: (props) =>
              store.set({
                props,
                index: Math.min(store.get()?.index ?? 0, Math.max(0, props.items.length - 1)),
              }),
            onExit: () => store.set(null),
            onKeyDown: ({ event }: SuggestionKeyDownProps) => {
              const m = store.get()
              if (!m?.props.items.length) return false
              const n = m.props.items.length
              if (event.key === 'ArrowDown') {
                store.set({ ...m, index: (m.index + 1) % n })
                return true
              }
              if (event.key === 'ArrowUp') {
                store.set({ ...m, index: (m.index - 1 + n) % n })
                return true
              }
              if (event.key === 'Enter') {
                const pick = m.props.items[m.index]
                if (pick) m.props.command(pick)
                return true
              }
              if (event.key === 'Escape') {
                store.set(null)
                return true
              }
              return false
            },
          }),
        }),
      ]
    },
  })
}

function SlashMenu({ menu }: { menu: Menu }) {
  if (!menu?.props.items.length) return null
  const rect = menu.props.clientRect?.()
  if (!rect) return null
  return (
    <div
      className="fixed z-50 w-60 overflow-hidden rounded-lg border border-border bg-bg-overlay py-1 shadow-pop"
      style={{ top: rect.bottom + 6, left: rect.left }}
      role="listbox"
    >
      {menu.props.items.map((c, i) => (
        <button
          key={c.label}
          type="button"
          role="option"
          aria-selected={i === menu.index}
          onMouseDown={(e) => {
            e.preventDefault()
            menu.props.command(c)
          }}
          className={cn(
            'flex w-full items-center gap-2.5 px-2.5 py-1.5 text-left text-[13px] hover:bg-bg-muted',
            i === menu.index && 'bg-bg-muted',
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-bg text-xs font-semibold text-fg-muted">
            <FontAwesomeIcon icon={c.icon} className="size-3" />
          </span>
          <span>
            <span className="block font-medium">{c.label}</span>
            <span className="block text-2xs text-fg-subtle">{c.hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

export function useNoteTiptap({
  content,
  editable,
  onUpdate,
  label,
}: {
  content: unknown
  editable: boolean
  onUpdate?: () => void
  label: string
}) {
  const [menu, setMenu] = useState<Menu>(null)
  const menuRef = useRef<Menu>(null)
  const store = useRef<Store>({
    get: () => menuRef.current,
    set: (m) => {
      menuRef.current = m
      setMenu(m)
    },
  })
  const update = useRef(onUpdate)
  update.current = onUpdate
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        underline: false,
        link: { openOnClick: true, autolink: true, protocols: ['http', 'https', 'mailto'] },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: ({ node }) =>
          node.type.name === 'heading' ? 'Heading' : "Write something, or type '/' for blocks…",
      }),
      slashExtension(store.current),
    ],
    content: content as JSONContent,
    editorProps: { attributes: { 'aria-label': label } },
    onUpdate: () => update.current?.(),
  })
  return { editor, menu }
}

export function NoteBody({
  editor,
  menu,
  editable,
}: {
  editor: Editor | null
  menu: Menu
  editable: boolean
}) {
  return (
    <>
      {editable && (
        <div className="sticky top-0 z-10 -mx-2 mb-3 rounded-lg bg-bg/90 px-2 py-1 backdrop-blur">
          <Toolbar editor={editor} />
        </div>
      )}
      <EditorContent editor={editor} className="q-canvas q-note min-h-[40vh] text-[15px]" />
      <SlashMenu menu={menu} />
    </>
  )
}

export function NoteEditor({
  note,
  onSaved,
  readOnly,
}: {
  note: Note
  onSaved?: (n: Note) => void
  readOnly?: boolean
}) {
  const { api } = useOrgContext()
  const qc = useQueryClient()
  const editable = note.canEdit && !readOnly
  const version = useRef(note.version)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<{ title?: string; icon?: string }>({})
  const [status, setStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const [title, setTitle] = useState(note.title)
  const [icon, setIcon] = useState(note.icon)
  const editorRef = useRef<Editor | null>(null)

  const save = useCallback(async () => {
    const ed = editorRef.current
    if (!ed) return
    setStatus('saving')
    const extra = pending.current
    pending.current = {}
    try {
      const saved = await patch<Note>(`${api}/notes/${note.id}`, {
        version: version.current,
        ...(dirty.current && { body: ed.getJSON() }),
        ...extra,
      })
      version.current = saved.version
      dirty.current = false
      setStatus('saved')
      onSaved?.(saved)
      void qc.invalidateQueries({ queryKey: ['notes'] })
    } catch (e) {
      setStatus('unsaved')
      pending.current = { ...extra, ...pending.current }
      toast.error(
        e instanceof ApiError && e.status === 409
          ? 'This note changed in another tab. Reload the page to see it.'
          : errorMessage(e),
      )
    }
  }, [api, note.id, onSaved, qc])

  const later = useCallback(() => {
    setStatus('unsaved')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void save()
    }, 800)
  }, [save])

  const { editor, menu } = useNoteTiptap({
    content: note.body,
    editable,
    label: `Note ${note.title || 'Untitled'}`,
    onUpdate: () => {
      dirty.current = true
      later()
    },
  })
  editorRef.current = editor

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current)
        void save()
      }
    },
    [save],
  )

  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-8 md:px-12">
      <div className="mb-2 flex items-center justify-between gap-2 text-2xs text-fg-subtle">
        <span>
          {editable
            ? status === 'saved'
              ? 'Saved'
              : status === 'saving'
                ? 'Saving…'
                : 'Not saved yet'
            : 'Read only'}
        </span>
      </div>
      {editable ? (
        <IconPicker
          value={icon}
          onPick={(k) => {
            setIcon(k)
            pending.current.icon = k
            later()
          }}
          className="mb-2 flex size-14 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted"
          iconClassName="size-9"
        />
      ) : (
        <PageIcon value={icon} className="mb-2 size-9 text-fg-muted" />
      )}
      <input
        aria-label="Title"
        value={title}
        readOnly={!editable}
        placeholder="Untitled"
        maxLength={120}
        onChange={(e) => {
          setTitle(e.target.value)
          pending.current.title = e.target.value
          later()
        }}
        className="mb-4 w-full bg-transparent text-[30px] font-bold tracking-tight outline-none placeholder:text-fg-subtle"
      />
      <NoteBody editor={editor} menu={menu} editable={editable} />
    </div>
  )
}
