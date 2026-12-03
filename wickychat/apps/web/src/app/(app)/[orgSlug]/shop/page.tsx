'use client'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faBagShopping,
  faEye,
  faFolderOpen,
  faGift,
  faPaintbrush,
  faPalette,
  faPuzzlePiece,
  faRobot,
  faScrewdriverWrench,
  faSuitcase,
  faWandMagicSparkles,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
/**
 * WickyChat: the Wicky Shop. Everything is free and made by students (create them from a form
 * or a cosmetic.json pack), plus gifting.
 */
import { FLAIR_KINDS, type FlairKind, type ItemKind, type Wallet } from '@quid/shared'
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@quid/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, Gift, Heart, Pin, Store, X } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { PeoplePicker } from '@/components/dialogs/people-picker'
import { useOrgContext } from '@/components/org-context'
import { PageHeader } from '@/components/page-header'
import { useMyShelf } from '@/components/profile/shelf'
import { ArtistsView } from '@/components/shop/artists'
import { BundlesView, MyBundles } from '@/components/shop/bundles'
import { AiHelper } from '@/components/shop/create/ai-helper'
import { CreatePicker, MyCreations } from '@/components/shop/create/classic'
import type { EffectStart } from '@/components/shop/create/effect-maker'
import { Studio } from '@/components/shop/create/studio'
import {
  ItemPreview,
  ItemTags,
  itemName,
  RARITY,
  type ShopItem,
  useCatalog,
  useCommunity,
} from '@/components/shop/items'
import { StickersView } from '@/components/shop/sticker-shop'
import { errorMessage, get, post, put } from '@/lib/api'
import { applyAppTheme } from '@/lib/app-theme'
import { displayName } from '@/lib/format'
import { keys, useMembers } from '@/lib/queries'

type Tab =
  | 'all'
  | 'bundles'
  | 'decorations'
  | 'effects'
  | 'plates'
  | 'bubbles'
  | 'name_effect'
  | 'typing'
  | 'reaction_skin'
  | 'mention_style'
  | 'sound_pack'
  | 'themes'
  | 'stickers'
  | 'create'
  | 'studio'
  | 'ai'
  | 'creations'
  | 'desk'
  | 'artists'
  | 'mine'
const TABS: Tab[] = [
  'all',
  'bundles',
  'decorations',
  'effects',
  'plates',
  'bubbles',
  'name_effect',
  'typing',
  'reaction_skin',
  'mention_style',
  'sound_pack',
  'themes',
  'stickers',
  'create',
  'studio',
  'ai',
  'creations',
  'desk',
  'artists',
  'mine',
]

/**
 * The Shop's sections. Each kind of cosmetic keeps its own tab.
 */
const GROUPS: { id: string; icon: IconDefinition; label: string; tabs: Tab[] }[] = [
  {
    id: 'shop',
    icon: faBagShopping,
    label: 'Shop',
    tabs: ['all', 'decorations', 'effects', 'plates', 'themes', 'stickers', 'bundles', 'artists'],
  },
  {
    id: 'flair',
    icon: faWandMagicSparkles,
    label: 'Chat flair',
    tabs: ['bubbles', 'name_effect', 'typing', 'reaction_skin', 'mention_style', 'sound_pack'],
  },
  { id: 'mine', icon: faSuitcase, label: 'My stuff', tabs: ['mine'] },
  {
    id: 'create',
    icon: faPalette,
    label: 'Create',
    tabs: ['studio', 'ai', 'create', 'creations', 'desk'],
  },
]
const groupOf = (t: Tab) => GROUPS.find((g) => g.tabs.includes(t)) ?? GROUPS[0]!

const TAB_LABEL: Record<Tab, { icon?: IconDefinition; label: string }> = {
  all: { label: 'All' },
  bundles: { label: 'Bundles' },
  decorations: { label: 'Decorations' },
  effects: { label: 'Effects' },
  plates: { label: 'Name plates' },
  bubbles: { label: 'Chat bubbles' },
  name_effect: { label: 'Name effects' },
  typing: { label: 'Typing' },
  reaction_skin: { label: 'Reactions' },
  mention_style: { label: 'Mentions' },
  sound_pack: { label: 'Sounds' },
  themes: { label: 'Themes' },
  stickers: { label: 'Stickers' },
  create: { icon: faScrewdriverWrench, label: 'Classic' },
  studio: { icon: faPuzzlePiece, label: 'Easy studio' },
  ai: { icon: faRobot, label: 'Make it with AI' },
  creations: { icon: faFolderOpen, label: 'My creations' },
  desk: { icon: faPaintbrush, label: 'Artist desk' },
  artists: { icon: faPalette, label: 'Artists' },
  mine: { label: 'My stuff' },
}

type KindFilter = 'all' | ItemKind
type SortBy = 'popular' | 'name'

const KIND_FILTERS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'decoration', label: 'Decorations' },
  { id: 'effect', label: 'Effects' },
  { id: 'plate', label: 'Name plates' },
  { id: 'bubble', label: 'Chat bubbles' },
  { id: 'theme', label: 'Themes' },
]

function ShopInner() {
  const { me, org, api } = useOrgContext()
  const qc = useQueryClient()
  const router = useRouter()
  const params = useSearchParams()
  const members = useMembers(org.id)
  const [busy, setBusy] = useState<string | null>(null)
  const [giftItem, setGiftItem] = useState<ShopItem | null>(null)
  const [giftTo, setGiftTo] = useState<string[]>([])
  const presetGift = params.get('gift')
  const presetPerson = members.data?.find((m) => m.id === presetGift)
  const urlTab = params.get('tab') as Tab | null
  const [tab, setTab] = useState<Tab>(
    params.get('artist') ? 'artists' : urlTab && TABS.includes(urlTab) ? urlTab : 'all',
  )
  const [effectStart, setEffectStart] = useState<EffectStart | null>(null)
  const group = groupOf(tab)
  // Coming back to a section opens the tab you were last on there.
  const [lastTab, setLastTab] = useState<Record<string, Tab>>({})
  useEffect(() => {
    setLastTab((m) => (m[groupOf(tab).id] === tab ? m : { ...m, [groupOf(tab).id]: tab }))
  }, [tab])

  const wallet = useQuery({
    queryKey: ['wallet'],
    queryFn: ({ signal }) => get<Wallet>('/api/me/wallet', signal),
  })
  const community = useCommunity()
  const catalog = useCatalog()
  const w = wallet.data
  const communityList = community.data ?? []
  const ownedSet = useMemo(() => new Set(w?.owned ?? []), [w?.owned])

  const allItems = [...catalog.values()].filter((it) => it.rarity === 'community')
  const byKind = (k: ItemKind) => allItems.filter((it) => it.kind === k)

  // Previewing a theme puts it on for a moment; leaving the Shop puts yours back.
  const [preview, setPreview] = useState<string | null>(null)
  const myThemeKey = JSON.stringify(me.appTheme)
  useEffect(() => {
    if (!preview) return
    return () => applyAppTheme(JSON.parse(myThemeKey))
  }, [preview, myThemeKey])
  const togglePreview = (it: ShopItem) => {
    if (preview === it.itemId) return setPreview(null)
    applyAppTheme({ css: it.css ?? '', dark: it.dark ?? null }, { cache: false })
    setPreview(it.itemId)
  }

  const refresh = (next?: Wallet) => {
    if (next) qc.setQueryData(['wallet'], next)
    void qc.invalidateQueries({ queryKey: keys.me })
    void qc.invalidateQueries({ queryKey: ['members'] })
  }

  const act = async (key: string, fn: () => Promise<Wallet>, success?: string) => {
    setBusy(key)
    try {
      refresh(await fn())
      if (success) toast.success(success)
      return true
    } catch (e) {
      toast.error(errorMessage(e))
      return false
    } finally {
      setBusy(null)
    }
  }

  const buy = (it: ShopItem) =>
    act(
      it.itemId,
      async () => {
        const next = await post<Wallet>(`/api/me/shop/${encodeURIComponent(it.itemId)}/buy`, {})
        if (it.stock != null) void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
        return next
      },
      `${it.name} is yours! ✨`,
    )
  const equip = (id: string | null) =>
    act(`equip:${id}`, () => put<Wallet>('/api/me/decoration', { itemId: id }))
  const equipSlot = (slot: 'effect' | 'plate' | 'bubble' | FlairKind, id: string | null) =>
    act(`${slot}:${id}`, () => put<Wallet>('/api/me/equip', { slot, itemId: id }))
  const switchTheme = (id: string | null) => {
    setPreview(null)
    return act(`theme:${id}`, () => put<Wallet>('/api/me/theme', { itemId: id }))
  }
  const sendGift = async (it: ShopItem, to: string) => {
    const person = members.data?.find((m) => m.id === to)
    const name = person ? displayName(person) : 'them'
    const ok = await act(
      `gift:${it.itemId}`,
      async () => {
        if (it.visibility === 'private') {
          // Private: the creator gives a free copy.
          await post(`${api}/cosmetics/${it.itemId.slice(2)}/give`, { to })
          void qc.invalidateQueries({ queryKey: ['cosmetics', org.id] })
          return get<Wallet>('/api/me/wallet')
        }
        return post<Wallet>(`/api/me/shop/${encodeURIComponent(it.itemId)}/buy`, { giftTo: to })
      },
      it.visibility === 'private'
        ? `Gave ${name} a copy of ${it.name} 🎁`
        : `Sent ${it.name} to ${name} 🎁`,
    )
    if (ok) {
      setGiftItem(null)
      setGiftTo([])
      if (presetGift) router.replace('?')
    }
  }

  const equippedKey = w?.equipped?.split('|')[0] ?? null
  const shelf = useMyShelf()

  const card = (it: ShopItem) => {
    const owned = ownedSet.has(it.itemId)
    const isTheme = it.kind === 'theme'
    const slot =
      it.kind === 'effect' ||
      it.kind === 'plate' ||
      it.kind === 'bubble' ||
      (FLAIR_KINDS as string[]).includes(it.kind)
        ? (it.kind as 'effect' | 'plate' | 'bubble' | FlairKind)
        : null
    const wearing = isTheme
      ? w?.equippedTheme === it.itemId
      : slot
        ? (slot === 'effect'
            ? w?.equippedEffect
            : slot === 'plate'
              ? w?.equippedPlate
              : slot === 'bubble'
                ? w?.equippedBubble
                : w?.equippedFlair[slot]) === it.value
        : equippedKey === it.itemId
    const takeOff = () => (isTheme ? switchTheme(null) : slot ? equipSlot(slot, null) : equip(null))
    const putOn = () =>
      isTheme ? switchTheme(it.itemId) : slot ? equipSlot(slot, it.itemId) : equip(it.itemId)
    const busyKey = isTheme ? 'theme' : (slot ?? 'equip')
    const gifted = w?.giftedBy[it.itemId]
    const soldOut = it.stock != null && (it.sales ?? 0) >= it.stock
    const isPrivate = it.visibility === 'private'
    const mineToGive = isPrivate && it.creator?.id === me.id
    const canBuy = it.live && !soldOut && !isPrivate
    const canGift = mineToGive ? !soldOut : canBuy
    return (
      <li
        key={it.itemId}
        className={cn(
          'group relative flex flex-col items-center rounded-xl border p-4 text-center transition-colors',
          wearing ? 'border-accent bg-accent-subtle' : 'border-border hover:border-border-strong',
        )}
      >
        {!presetGift && (owned || canBuy) && (
          <button
            type="button"
            className={cn(
              'absolute top-2 right-2 z-10 rounded-full p-1 transition-opacity hover:bg-bg-muted',
              (owned ? shelf.pinned : shelf.wanted).has(it.itemId)
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
            )}
            title={
              owned
                ? shelf.pinned.has(it.itemId)
                  ? 'Unpin from your profile'
                  : 'Pin to your profile shelf'
                : shelf.wanted.has(it.itemId)
                  ? 'Remove from wishlist'
                  : 'Add to wishlist'
            }
            aria-label={`${owned ? 'Pin' : 'Wishlist'} ${it.name}`}
            aria-pressed={(owned ? shelf.pinned : shelf.wanted).has(it.itemId)}
            onClick={() => (owned ? shelf.togglePin(it.itemId) : shelf.toggleWant(it.itemId))}
          >
            {owned ? (
              <Pin
                className={cn(
                  'size-4',
                  shelf.pinned.has(it.itemId) ? 'fill-accent text-accent' : 'text-fg-subtle',
                )}
              />
            ) : (
              <Heart
                className={cn(
                  'size-4',
                  shelf.wanted.has(it.itemId) ? 'fill-[#e0457b] text-[#e0457b]' : 'text-fg-subtle',
                )}
              />
            )}
          </button>
        )}
        <ItemPreview it={it} />
        <p className="mt-1 text-[14px] font-semibold">{it.name}</p>
        <span
          className={cn(
            'mt-1 rounded-full px-2 py-0.5 text-2xs font-semibold',
            RARITY[it.rarity].className,
          )}
        >
          {RARITY[it.rarity].label}
        </span>
        <ItemTags it={it} serial={owned ? w?.serials[it.itemId] : undefined} />
        <p className="mt-2 min-h-[2.5em] text-xs text-fg-muted">{it.description}</p>
        {it.creator && (
          <p className="text-2xs text-fg-subtle">
            by {displayName(it.creator)}
            {!isPrivate && it.sales != null && ` · ${it.sales} got it`}
          </p>
        )}
        {gifted && (
          <p className="text-2xs text-accent-text">
            <FontAwesomeIcon icon={faGift} className="mr-1" />
            from {gifted.name}
          </p>
        )}
        <div className="mt-3 flex w-full gap-1.5">
          {presetGift ? (
            <Button
              size="sm"
              variant="primary"
              className="w-full"
              disabled={!canGift || !w}
              loading={busy === `gift:${it.itemId}`}
              onClick={() => sendGift(it, presetGift)}
            >
              <Gift /> Send it
            </Button>
          ) : (
            <>
              {wearing ? (
                <Button
                  size="sm"
                  className="flex-1"
                  loading={busy === `${busyKey}:null`}
                  onClick={() => takeOff()}
                >
                  {isTheme ? 'Using ✓' : 'Wearing ✓'}
                </Button>
              ) : owned ? (
                <Button
                  size="sm"
                  variant="primary"
                  className="flex-1"
                  loading={busy === `${busyKey}:${it.itemId}`}
                  onClick={() => putOn()}
                >
                  {isTheme ? 'Use' : 'Wear'}
                </Button>
              ) : !canBuy ? (
                <Button size="sm" className="flex-1" disabled>
                  {soldOut ? 'All gone' : !it.live ? 'Event over' : 'Private'}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  className="flex-1"
                  disabled={!w}
                  loading={busy === it.itemId}
                  onClick={() => buy(it)}
                >
                  Get it free
                </Button>
              )}
              {isTheme && !wearing && (
                <Button
                  size="sm"
                  title={preview === it.itemId ? 'Stop preview' : 'Preview'}
                  aria-label={`${preview === it.itemId ? 'Stop previewing' : 'Preview'} ${it.name}`}
                  aria-pressed={preview === it.itemId}
                  onClick={() => togglePreview(it)}
                >
                  {preview === it.itemId ? <EyeOff /> : <Eye />}
                </Button>
              )}
              {canGift && (
                <Button
                  size="sm"
                  title={mineToGive ? 'Give someone a copy' : 'Gift to someone'}
                  aria-label={`Gift ${it.name}`}
                  onClick={() => setGiftItem(it)}
                >
                  <Gift />
                </Button>
              )}
            </>
          )}
        </div>
      </li>
    )
  }

  const grid = (items: ShopItem[], empty: string) =>
    !items.length ? (
      <p className="py-10 text-center text-[13px] text-fg-subtle">{empty}</p>
    ) : (
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{items.map(card)}</ul>
    )

  // --- The All tab ---
  const [kind, setKind] = useState<KindFilter>('all')
  const [sort, setSort] = useState<SortBy>('popular')
  const [q, setQ] = useState('')
  const [hideOwned, setHideOwned] = useState(false)
  const needle = q.trim().toLowerCase()
  const filtered = allItems
    .filter((it) => kind === 'all' || it.kind === kind)
    .filter((it) => !hideOwned || !ownedSet.has(it.itemId))
    .filter(
      (it) =>
        !needle ||
        it.name.toLowerCase().includes(needle) ||
        it.description.toLowerCase().includes(needle),
    )
    .sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name) : (b.sales ?? 0) - (a.sales ?? 0),
    )
  const ownedItems = [...catalog.values()].filter((it) => ownedSet.has(it.itemId))

  return (
    <div className="q-anim-on flex min-h-0 flex-1 flex-col">
      <PageHeader title="Wicky Shop" icon={<Store />} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl p-4 md:p-6">
          {presetGift && (
            <div className="mb-4 flex items-center gap-3 rounded-lg border border-accent bg-accent-subtle px-4 py-3 text-[13px]">
              <Gift className="size-4 text-accent-text" />
              <span className="flex-1">
                Picking a gift for{' '}
                <strong>{presetPerson ? displayName(presetPerson) : 'someone'}</strong>. It's free.
              </span>
              <Button size="sm" variant="ghost" onClick={() => router.replace('?')}>
                <X /> Cancel
              </Button>
            </div>
          )}

          <section className="mb-6 flex items-center gap-5 rounded-xl border border-border bg-gradient-to-br from-[#8052ff]/10 to-[#15846e]/10 p-5">
            <Avatar
              name={me.name}
              id={me.id}
              src={me.avatarUrl}
              decoration={w?.equipped ?? me.decoration}
              size="xl"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">
                Everything here is free and made by students{' '}
                <FontAwesomeIcon
                  icon={faWandMagicSparkles}
                  className="text-[13px] text-accent-text"
                />
              </p>
              <p className="text-xs text-fg-muted">
                Don't see what you want? Make it yourself in Create.
              </p>
              <p className="mt-1 text-xs text-fg-subtle">
                Wearing: {w?.equipped ? itemName(w.equipped, communityList) : 'nothing'}
                {w?.equipped && (
                  <button
                    type="button"
                    className="ml-2 text-accent-text hover:underline"
                    onClick={() => equip(null)}
                  >
                    Take off
                  </button>
                )}
              </p>
              <p className="text-xs text-fg-subtle">
                Theme: {w?.equippedTheme ? itemName(w.equippedTheme, communityList) : 'default'}
                {w?.equippedTheme && (
                  <button
                    type="button"
                    className="ml-2 text-accent-text hover:underline"
                    onClick={() => switchTheme(null)}
                  >
                    Turn off
                  </button>
                )}
              </p>
            </div>
          </section>

          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
            {/* Sections first, then the tabs inside the one you're in. */}
            <nav className="mb-2 flex flex-wrap gap-1.5" aria-label="Shop sections">
              {GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={group.id === g.id}
                  onClick={() => setTab(lastTab[g.id] ?? g.tabs[0]!)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
                    group.id === g.id
                      ? 'border-accent bg-accent text-accent-fg'
                      : 'border-border text-fg-muted hover:bg-bg-muted hover:text-fg',
                  )}
                >
                  <FontAwesomeIcon icon={g.icon} className="text-[12px]" />
                  {g.label}
                </button>
              ))}
            </nav>
            {group.tabs.length > 1 && (
              <TabsList className="flex-wrap gap-x-4 gap-y-0">
                {group.tabs.map((t) => (
                  <TabsTrigger key={t} value={t}>
                    {TAB_LABEL[t].icon && (
                      <FontAwesomeIcon icon={TAB_LABEL[t].icon} className="mr-1.5 text-[12px]" />
                    )}
                    {TAB_LABEL[t].label}
                  </TabsTrigger>
                ))}
              </TabsList>
            )}

            <TabsContent value="all" className="pt-4">
              <div className="mb-4 flex flex-col gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {KIND_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={kind === f.id}
                      onClick={() => setKind(f.id)}
                      className={cn(
                        'rounded-full border px-3 py-1 text-[13px]',
                        kind === f.id
                          ? 'border-accent bg-accent text-accent-fg'
                          : 'border-border text-fg-muted hover:bg-bg-muted',
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    placeholder="Search everything…"
                    aria-label="Search the Shop"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    className="w-56"
                  />
                  <Select
                    className="w-auto"
                    aria-label="Sort"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortBy)}
                  >
                    <option value="popular">Popular</option>
                    <option value="name">A–Z</option>
                  </Select>
                  <label className="flex items-center gap-1.5 text-[13px] text-fg-muted">
                    <input
                      type="checkbox"
                      checked={hideOwned}
                      onChange={(e) => setHideOwned(e.target.checked)}
                    />
                    Hide what I own
                  </label>
                  <span className="ml-auto text-xs text-fg-subtle">{filtered.length} things</span>
                </div>
              </div>
              {community.isLoading ? (
                <Skeleton className="h-60" />
              ) : (
                grid(filtered, 'Nothing here yet. Make the first one in Create!')
              )}
            </TabsContent>

            <TabsContent value="bundles" className="pt-4">
              <BundlesView wallet={w} catalog={catalog} />
            </TabsContent>

            <TabsContent value="decorations" className="pt-4">
              {community.isLoading ? (
                <Skeleton className="h-60" />
              ) : (
                grid(
                  byKind('decoration'),
                  'No student-made decorations yet. Make the first one in the Create tab!',
                )
              )}
            </TabsContent>
            <TabsContent value="effects" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                Animated effects that play over your profile card.
              </p>
              {grid(byKind('effect'), 'No student-made effects yet. Make one in the Create tab!')}
            </TabsContent>
            <TabsContent value="plates" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                An animated background behind your name in DMs and member lists.
              </p>
              {grid(
                byKind('plate'),
                'No student-made name plates yet. Make one in the Create tab!',
              )}
            </TabsContent>
            <TabsContent value="bubbles" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                A style behind every message you send, so everyone in the chat can see it.
              </p>
              {grid(byKind('bubble'), 'No student-made bubbles yet. Make one in the Create tab!')}
            </TabsContent>
            <TabsContent value="name_effect" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                Animated colours for your name, everywhere it shows up in chat.
              </p>
              {grid(
                byKind('name_effect'),
                'Nobody has made one yet. Be the first in the Create tab!',
              )}
            </TabsContent>
            <TabsContent value="typing" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                What people see while your typing, instead of the three gray dots.
              </p>
              {grid(byKind('typing'), 'Nobody has made one yet. Be the first in the Create tab!')}
            </TabsContent>
            <TabsContent value="reaction_skin" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                Changes how the reactions look on your messages, so everyone who reacts sees it.
              </p>
              {grid(
                byKind('reaction_skin'),
                'Nobody has made one yet. Be the first in the Create tab!',
              )}
            </TabsContent>
            <TabsContent value="mention_style" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                How your @mentions look in the messages you send.
              </p>
              {grid(
                byKind('mention_style'),
                'Nobody has made one yet. Be the first in the Create tab!',
              )}
            </TabsContent>
            <TabsContent value="sound_pack" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                Sounds for when you get a ping and when you send a message. Only you can here them.
              </p>
              {grid(
                byKind('sound_pack'),
                'Nobody has made one yet. Be the first in the Create tab!',
              )}
            </TabsContent>
            <TabsContent value="themes" className="pt-4">
              <p className="mb-3 text-[13px] text-fg-muted">
                Themes change the colours of the whole app, just for you. Press{' '}
                <FontAwesomeIcon icon={faEye} className="text-[12px]" /> to try one on first.
              </p>
              {grid(
                byKind('theme'),
                'No student-made themes yet. Write one in CSS in the Create tab!',
              )}
            </TabsContent>
            <TabsContent value="stickers" className="pt-4">
              <StickersView wallet={w} />
            </TabsContent>
            <TabsContent value="artists" className="pt-4">
              <ArtistsView preset={params.get('artist') ?? undefined} />
            </TabsContent>
            <TabsContent value="create" className="pt-4">
              <CreatePicker />
            </TabsContent>
            <TabsContent value="studio" className="pt-4">
              <Studio
                key={effectStart ? JSON.stringify(effectStart) : 'studio'}
                effectStart={effectStart}
                onAi={() => setTab('ai')}
              />
            </TabsContent>
            <TabsContent value="ai" className="pt-4">
              <AiHelper
                onOpenEffect={(st) => {
                  setEffectStart(st)
                  setTab('studio')
                }}
              />
            </TabsContent>
            <TabsContent value="creations" className="pt-4">
              <MyCreations empty />
            </TabsContent>
            <TabsContent value="desk" className="pt-4">
              <ArtistsView mode="desk" />
            </TabsContent>
            <TabsContent value="mine" className="pt-4">
              <h3 className="mb-3 text-[14px] font-semibold">Your collection</h3>
              {grid(ownedItems, "You don't own anything yet.")}
              <MyCreations />
              <MyBundles />
            </TabsContent>
          </Tabs>

          <p className="mt-10 border-t border-border pt-4 text-center text-2xs text-fg-subtle">
            Animated stickers are{' '}
            <a
              className="underline"
              href="https://googlefonts.github.io/noto-emoji-animation/"
              target="_blank"
              rel="noreferrer"
            >
              Noto Animated Emoji
            </a>{' '}
            by Google, used under{' '}
            <a
              className="underline"
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 4.0
            </a>
            . Student-made cosmetics belong to their creators and are checked by a teacher before
            they show up in the Shop.
          </p>
        </div>
      </div>

      <Dialog open={!!giftItem} onOpenChange={(o) => !o && setGiftItem(null)}>
        <DialogContent
          title={`Gift ${giftItem?.name ?? ''}`}
          description={
            giftItem?.visibility === 'private'
              ? "It's private: they can use it, but can't pass it on."
              : "Pick who gets it. It's free."
          }
        >
          <PeoplePicker
            value={giftTo}
            onChange={(ids) => setGiftTo(ids.slice(-1))}
            exclude={[me.id]}
            autoFocus
          />
          <DialogFooter>
            <Button onClick={() => setGiftItem(null)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!giftTo.length}
              loading={busy === `gift:${giftItem?.itemId}`}
              onClick={() => giftItem && giftTo[0] && sendGift(giftItem, giftTo[0])}
            >
              <Gift /> Send gift
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function ShopPage() {
  return (
    <Suspense>
      <ShopInner />
    </Suspense>
  )
}
