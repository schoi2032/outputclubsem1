/**
 * WickyChat: shared helpers for the Shop and cosmetics. Coins are gone; everything is free.
 */
import { coinTransactions, cosmetics, users } from '@quid/db'
import {
  cosmeticDecoration,
  customImageValue,
  type Me,
  specValue,
  themeById,
  themeCss,
} from '@quid/shared'
import { and, eq, gte, sql } from 'drizzle-orm'
import type { AppContext } from '../../core/context'

type Db = AppContext['db']
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/** Midnight in Korea (the school's day), as a Date. */
export function startOfSchoolDay(now = new Date()): Date {
  const kst = new Date(now.getTime() + 9 * 3_600_000)
  return new Date(
    Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 3_600_000,
  )
}

/** Coins earned from messages since the start of today. */
export async function earnedFromMessagesToday(db: Db | Tx, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${coinTransactions.amount}), 0)::int` })
    .from(coinTransactions)
    .where(
      and(
        eq(coinTransactions.userId, userId),
        eq(coinTransactions.reason, 'message'),
        gte(coinTransactions.createdAt, startOfSchoolDay()),
      ),
    )
  return Number(row?.n ?? 0)
}

/** Turns an equipped theme id into the CSS the app loads. */
export async function resolveTheme(db: Db, id: string | null): Promise<Me['appTheme']> {
  if (!id) return null
  const builtin = themeById(id)
  if (builtin) return { id, name: builtin.name, css: themeCss(builtin), dark: builtin.dark }
  const m = /^u:([0-9a-f-]{36})$/.exec(id)
  if (!m) return null
  const c = await db.query.cosmetics.findFirst({
    where: eq(cosmetics.id, m[1]!),
    columns: { name: true, css: true, kind: true, status: true },
  })
  if (c?.kind !== 'theme' || !c.css || c.status === 'rejected') return null
  // A theme that says `color-scheme: dark` switches the app to dark mode too.
  return {
    id,
    name: c.name,
    css: c.css,
    dark: /color-scheme\s*:\s*dark/i.test(c.css) ? true : null,
  }
}

/** The daily streak that still counts: it breaks if yesterday was missed. */
export function currentStreak(lastClaim: Date | null, streak: number) {
  if (!lastClaim) return 0
  const yesterday = new Date(startOfSchoolDay().getTime() - 86_400_000)
  return lastClaim >= yesterday ? streak : 0
}

/** Takes an item off someone if they're wearing or using it (after it's sold or traded). */
export async function takeOffItem(db: Db | Tx, userId: string, itemId: string) {
  const u = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: {
      decoration: true,
      appTheme: true,
      profileEffect: true,
      namePlate: true,
      chatBubble: true,
      nameEffect: true,
      messageEffect: true,
      typingStyle: true,
      reactionSkin: true,
      mentionStyle: true,
      soundPack: true,
    },
  })
  if (!u) return
  const m = /^u:([0-9a-f-]{36})$/.exec(itemId)
  const c = m ? await db.query.cosmetics.findFirst({ where: eq(cosmetics.id, m[1]!) }) : null
  const values = new Set([
    itemId,
    ...(c ? [cosmeticDecoration(c), customImageValue(c), ...(c.spec ? [specValue(c)] : [])] : []),
  ])
  const off: Partial<typeof users.$inferInsert> = {}
  if (u.decoration && values.has(u.decoration)) off.decoration = null
  if (u.appTheme && values.has(u.appTheme)) off.appTheme = null
  if (u.profileEffect && values.has(u.profileEffect)) off.profileEffect = null
  if (u.namePlate && values.has(u.namePlate)) off.namePlate = null
  if (u.chatBubble && values.has(u.chatBubble)) off.chatBubble = null
  for (const col of [
    'nameEffect',
    'messageEffect',
    'typingStyle',
    'reactionSkin',
    'mentionStyle',
    'soundPack',
  ] as const) {
    const v = u[col]
    if (v && values.has(v)) off[col] = null
  }
  if (Object.keys(off).length) await db.update(users).set(off).where(eq(users.id, userId))
}

/** Private student-made items can't be sold, traded or passed on. */
export async function isPrivateItem(db: Db | Tx, itemId: string) {
  const m = /^u:([0-9a-f-]{36})$/.exec(itemId)
  if (!m) return false
  const c = await db.query.cosmetics.findFirst({
    where: eq(cosmetics.id, m[1]!),
    columns: { visibility: true },
  })
  return c?.visibility === 'private'
}
