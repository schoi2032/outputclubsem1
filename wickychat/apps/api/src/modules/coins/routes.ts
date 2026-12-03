/**
 * WickyChat: the Shop (built-in and student-made cosmetics, all free), gifting, and the review
 * queue for student-made cosmetics.
 */
import {
  coinTransactions,
  cosmetics,
  files,
  orgMemberships,
  userCrates,
  userItems,
  users,
} from '@quid/db'
import {
  BUBBLE_IDS,
  bubbleById,
  builtinMakers,
  COSMETIC_STOCK,
  type CoinTransaction,
  type Cosmetic,
  CRATE_IDS,
  censorText,
  cosmeticDecoration,
  cssImageIds,
  customImageValue,
  DECORATION_IDS,
  decorationById,
  EFFECT_IDS,
  effectById,
  effectSpecFiles,
  FLAIR_IDS,
  FLAIR_KINDS,
  type FlairKind,
  flairById,
  isSpecKind,
  liveImageIds,
  MAX_LIVE_CODE,
  MAX_THEME_CSS,
  PLATE_IDS,
  parseEffectSpec,
  parseSpec,
  plateById,
  SPEC_KINDS,
  type SpecKind,
  STICKER_POSITIONS,
  type StickerPosition,
  sanitizeThemeCss,
  scopeFlairCss,
  specValue,
  THEME_IDS,
  themeById,
  type Wallet,
} from '@quid/shared'
import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { audit } from '../../core/audit'
import { authorize, requireOrg, requireUser } from '../../core/auth'
import type { AppContext } from '../../core/context'
import { badRequest, conflict, forbidden, notFound } from '../../core/errors'
import { type App, orgIdParams, orgParams } from '../../core/http'
import { avatarUrl } from '../users/serialize'
import { notifyArtistFollowers } from './artists'
import { currentStreak, earnedFromMessagesToday, startOfSchoolDay } from './service'

const CUSTOM = /^u:([0-9a-f-]{36})$/

/** Which column an item goes in when it's put on, and what's stored there. */
export const FLAIR_COLUMN = {
  name_effect: 'nameEffect',
  typing: 'typingStyle',
  reaction_skin: 'reactionSkin',
  mention_style: 'mentionStyle',
  sound_pack: 'soundPack',
} as const satisfies Record<FlairKind, keyof typeof users.$inferInsert>

function equipFor(
  itemId: string,
  custom?: {
    id: string
    kind: string
    spec?: unknown
    frameFileId: string | null
    stickerFileId: string | null
    stickerPosition: string
  },
): Partial<typeof users.$inferInsert> {
  if (themeById(itemId) || custom?.kind === 'theme') return { appTheme: itemId }
  if (effectById(itemId)) return { profileEffect: itemId }
  if (plateById(itemId)) return { namePlate: itemId }
  if (bubbleById(itemId)) return { chatBubble: itemId }
  const fl = flairById(itemId)
  if (fl) return { [FLAIR_COLUMN[fl.kind]]: itemId }
  if (custom?.kind === 'bubble') return { chatBubble: specValue(custom) }
  if (custom && (FLAIR_KINDS as string[]).includes(custom.kind))
    return { [FLAIR_COLUMN[custom.kind as FlairKind]]: specValue(custom) }
  if (custom?.kind === 'effect')
    return { profileEffect: custom.spec ? specValue(custom) : customImageValue(custom) }
  if (custom?.kind === 'plate') return { namePlate: customImageValue(custom) }
  return { decoration: custom ? cosmeticDecoration(custom) : itemId }
}

type CosmeticRow = typeof cosmetics.$inferSelect

async function checkEffectSpec(ctx: AppContext, userId: string, raw: unknown) {
  const spec = parseEffectSpec(raw)
  if (!spec) throw badRequest('Add some emoji, a picture or a glow to your effect.')
  if (censorText(spec.particles.join(' ')).hits) throw badRequest('Keep it school-friendly.')
  const want = [...new Set(effectSpecFiles(spec))]
  if (want.length) {
    const mine = await ctx.db
      .select({ id: files.id })
      .from(files)
      .where(
        and(
          inArray(files.id, want),
          eq(files.uploaderId, userId),
          eq(files.purpose, 'cosmetic'),
          isNull(files.deletedAt),
        ),
      )
    if (mine.length !== want.length) throw badRequest('Upload the pictures first.')
  }
  return spec
}

const FLAIR_CSS_CHECK_ID = '00000000-0000-4000-8000-000000000000'

async function checkSpec(ctx: AppContext, userId: string, kind: SpecKind, raw: unknown) {
  const spec = parseSpec(kind, raw)
  if (!spec)
    throw badRequest('Some of the settings for this look wrong. Check the colours and options.')
  const words = JSON.stringify(spec)
  if (censorText(words).hits) throw badRequest('Keep it school-friendly.')
  if (kind === 'sound_pack') {
    if (!('notify' in spec)) throw badRequest('Upload your own sounds for a custom sound pack.')
    const want = [spec.notify, spec.send].filter((x): x is string => !!x)
    const mine = await ctx.db
      .select({ id: files.id })
      .from(files)
      .where(
        and(
          inArray(files.id, want),
          eq(files.uploaderId, userId),
          eq(files.purpose, 'sound'),
          isNull(files.deletedAt),
        ),
      )
    if (mine.length !== want.length) throw badRequest('Upload the sounds first.')
  }
  return spec
}

export function serializeCosmetic(
  c: CosmeticRow,
  creator: { id: string; name: string; displayName: string | null },
): Cosmetic {
  return {
    id: c.id,
    kind: c.kind as Cosmetic['kind'],
    css: c.kind === 'theme' ? c.css : null,
    decoration: c.kind === 'decoration' ? cosmeticDecoration(c) : '',
    value:
      c.kind === 'effect' && c.spec
        ? specValue(c)
        : c.kind === 'effect' || c.kind === 'plate'
          ? customImageValue(c)
          : isSpecKind(c.kind)
            ? specValue(c)
            : `u:${c.id}`,
    spec: c.spec ?? undefined,
    name: c.name,
    description: c.description,
    price: c.price,
    creator,
    frameUrl: avatarUrl(c.frameFileId),
    stickerUrl: avatarUrl(c.stickerFileId),
    stickerPosition: c.stickerPosition as StickerPosition,
    status: c.status as Cosmetic['status'],
    reviewNote: c.reviewNote,
    sales: c.sales,
    visibility: c.visibility as Cosmetic['visibility'],
    stock: c.stock,
    dynamic: c.dynamic,
    createdAt: c.createdAt.toISOString(),
  }
}

export async function loadWallet(ctx: AppContext, userId: string): Promise<Wallet> {
  const [u, owned, history, earned, crates, sent] = await Promise.all([
    ctx.db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: {
        coins: true,
        decoration: true,
        appTheme: true,
        dailyClaimedAt: true,
        dailyStreak: true,
        profileEffect: true,
        namePlate: true,
        chatBubble: true,
        nameEffect: true,
        typingStyle: true,
        reactionSkin: true,
        mentionStyle: true,
        soundPack: true,
        spinTickets: true,
      },
    }),
    ctx.db
      .select({
        itemId: userItems.itemId,
        serial: userItems.serial,
        giverId: userItems.giftedBy,
        giverName: users.name,
      })
      .from(userItems)
      .leftJoin(users, eq(users.id, userItems.giftedBy))
      .where(eq(userItems.userId, userId)),
    ctx.db
      .select()
      .from(coinTransactions)
      .where(eq(coinTransactions.userId, userId))
      .orderBy(desc(coinTransactions.id))
      .limit(30),
    earnedFromMessagesToday(ctx.db, userId),
    ctx.db
      .select({
        id: userCrates.id,
        crateId: userCrates.crateId,
        giverId: userCrates.giftedBy,
        giverName: users.name,
      })
      .from(userCrates)
      .leftJoin(users, eq(users.id, userCrates.giftedBy))
      .where(and(eq(userCrates.userId, userId), isNull(userCrates.openedAt)))
      .orderBy(desc(userCrates.id))
      .limit(200),
    coinsSentToday(ctx, userId),
  ])
  if (!u) throw notFound('User')
  const valid = owned.filter(
    (o) =>
      DECORATION_IDS.includes(o.itemId) ||
      THEME_IDS.includes(o.itemId) ||
      EFFECT_IDS.includes(o.itemId) ||
      PLATE_IDS.includes(o.itemId) ||
      BUBBLE_IDS.includes(o.itemId) ||
      FLAIR_IDS.includes(o.itemId) ||
      CUSTOM.test(o.itemId),
  )
  const giftedBy: Wallet['giftedBy'] = {}
  for (const o of valid)
    if (o.giverId && o.giverName) giftedBy[o.itemId] = { id: o.giverId, name: o.giverName }
  const serials: Wallet['serials'] = {}
  for (const o of valid) if (o.serial) serials[o.itemId] = o.serial
  return {
    crates: crates
      .filter((c) => CRATE_IDS.includes(c.crateId) || c.crateId.startsWith('u:'))
      .map((c) => ({
        id: c.id,
        crateId: c.crateId,
        giftedBy: c.giverId && c.giverName ? { id: c.giverId, name: c.giverName } : null,
      })),
    serials,
    coinsSentToday: sent,
    coins: u.coins,
    spinTickets: u.spinTickets,
    owned: valid.map((o) => o.itemId),
    giftedBy,
    equipped: u.decoration,
    equippedTheme: u.appTheme,
    equippedEffect: u.profileEffect,
    equippedPlate: u.namePlate,
    equippedBubble: u.chatBubble,
    equippedFlair: {
      name_effect: u.nameEffect,
      typing: u.typingStyle,
      reaction_skin: u.reactionSkin,
      mention_style: u.mentionStyle,
      sound_pack: u.soundPack,
    },
    streak: currentStreak(u.dailyClaimedAt, u.dailyStreak),
    dailyAvailable: !u.dailyClaimedAt || u.dailyClaimedAt < startOfSchoolDay(),
    earnedFromMessagesToday: earned,
    history: history.map((h) => ({
      id: h.id,
      amount: h.amount,
      reason: h.reason as CoinTransaction['reason'],
      ref: h.ref,
      createdAt: h.createdAt.toISOString(),
    })),
  }
}

async function coinsSentToday(ctx: AppContext, userId: string) {
  const [row] = await ctx.db
    .select({ n: sql<number>`coalesce(-sum(${coinTransactions.amount}), 0)::int` })
    .from(coinTransactions)
    .where(
      and(
        eq(coinTransactions.userId, userId),
        eq(coinTransactions.reason, 'coins_sent'),
        gte(coinTransactions.createdAt, startOfSchoolDay()),
      ),
    )
  return Number(row?.n ?? 0)
}

/**
 * Takes one copy of a student-made cosmetic, if any are left (limited ones). Returns the copy
 * number for limited ones, null for unlimited, or throws when it's sold out.
 */
export async function takeCopy(
  tx: Parameters<Parameters<AppContext['db']['transaction']>[0]>[0],
  id: string,
) {
  const [row] = await tx
    .update(cosmetics)
    .set({ sales: sql`${cosmetics.sales} + 1` })
    .where(
      and(
        eq(cosmetics.id, id),
        or(isNull(cosmetics.stock), sql`${cosmetics.sales} < ${cosmetics.stock}`),
      ),
    )
    .returning({ sales: cosmetics.sales, stock: cosmetics.stock })
  if (!row) throw conflict('Sold out! Every copy of this one is taken.')
  return row.stock ? row.sales : null
}

export async function checkPerson(ctx: AppContext, me: string, to: string) {
  if (to === me) throw badRequest("You can't gift something to yourself.")
  const target = await ctx.db.query.users.findFirst({
    where: eq(users.id, to),
    columns: { id: true, isBot: true },
  })
  if (!target || target.isBot || !(await sameOrg(ctx, me, to))) throw notFound('Person')
}

/** Both people must be active members of the same school organization. */
export async function sameOrg(ctx: AppContext, a: string, b: string) {
  const rows = await ctx.db
    .select({ orgId: orgMemberships.orgId, userId: orgMemberships.userId })
    .from(orgMemberships)
    .where(and(inArray(orgMemberships.userId, [a, b]), isNull(orgMemberships.deactivatedAt)))
  const orgsA = new Set(rows.filter((r) => r.userId === a).map((r) => r.orgId))
  return rows.some((r) => r.userId === b && orgsA.has(r.orgId))
}

export async function coinRoutes(app: App, ctx: AppContext) {
  app.get('/api/me/wallet', async (req) => {
    const me = requireUser(req)
    return loadWallet(ctx, me.id)
  })

  /**
   * Gets an item (built-in id, or `u:<id>` for a student-made one) for yourself, or as a gift
   * for someone else with `giftTo`. Everything is free.
   */
  app.post(
    '/api/me/shop/:itemId/buy',
    {
      schema: {
        params: z.object({ itemId: z.string().max(60) }),
        body: z.object({ giftTo: z.uuid().optional() }).optional(),
      },
    },
    async (req) => {
      const me = requireUser(req)
      const giftTo = req.body?.giftTo
      const itemId = req.params.itemId
      if (giftTo === me.id) throw badRequest("You can't gift something to yourself.")

      let custom: CosmeticRow | undefined
      const builtin =
        decorationById(itemId) ??
        themeById(itemId) ??
        effectById(itemId) ??
        plateById(itemId) ??
        bubbleById(itemId) ??
        flairById(itemId)
      const m = CUSTOM.exec(itemId)
      if (builtin) {
        throw badRequest('Built-in items are gone. Make your own in Create!')
      } else if (m) {
        custom = await ctx.db.query.cosmetics.findFirst({ where: eq(cosmetics.id, m[1]!) })
        if (custom?.status !== 'approved') throw notFound('Item')
        if (custom.visibility === 'private') throw notFound('Item')
      } else throw notFound('Item')

      const owner = giftTo ?? me.id
      if (giftTo) {
        const target = await ctx.db.query.users.findFirst({
          where: eq(users.id, giftTo),
          columns: { id: true, isBot: true },
        })
        if (!target || target.isBot || !(await sameOrg(ctx, me.id, giftTo)))
          throw notFound('Person')
      }

      await ctx.db.transaction(async (tx) => {
        const has = await tx.query.userItems.findFirst({
          where: and(eq(userItems.userId, owner), eq(userItems.itemId, itemId)),
        })
        if (has) throw conflict(giftTo ? 'They already have this one.' : 'You already own this.')
        const serial = custom ? await takeCopy(tx, custom.id) : null
        await tx
          .insert(userItems)
          .values({ userId: owner, itemId, giftedBy: giftTo ? me.id : null, serial })
        if (!giftTo) await tx.update(users).set(equipFor(itemId, custom)).where(eq(users.id, me.id))
      })
      return loadWallet(ctx, me.id)
    },
  )

  app.put(
    '/api/me/decoration',
    { schema: { body: z.object({ itemId: z.string().max(60).nullable() }) } },
    async (req) => {
      const me = requireUser(req)
      const { itemId } = req.body
      let decoration: string | null = null
      if (itemId) {
        const owned = await ctx.db.query.userItems.findFirst({
          where: and(eq(userItems.userId, me.id), eq(userItems.itemId, itemId)),
        })
        if (!owned) throw badRequest("You don't own that decoration.")
        const m = CUSTOM.exec(itemId)
        if (m) {
          const c = await ctx.db.query.cosmetics.findFirst({ where: eq(cosmetics.id, m[1]!) })
          if (c?.kind !== 'decoration') throw badRequest('That decoration no longer exists.')
          decoration = cosmeticDecoration(c)
        } else if (decorationById(itemId)) {
          decoration = itemId
        } else throw badRequest("You don't own that decoration.")
      }
      await ctx.db.update(users).set({ decoration }).where(eq(users.id, me.id))
      return loadWallet(ctx, me.id)
    },
  )

  /** Puts on (or takes off, with null) a profile effect or name plate you own. */
  app.put(
    '/api/me/equip',
    {
      schema: {
        body: z.object({
          slot: z.enum(['effect', 'plate', 'bubble', ...FLAIR_KINDS]),
          itemId: z.string().max(60).nullable(),
        }),
      },
    },
    async (req) => {
      const me = requireUser(req)
      const { slot, itemId } = req.body
      const column =
        slot === 'effect'
          ? 'profileEffect'
          : slot === 'plate'
            ? 'namePlate'
            : slot === 'bubble'
              ? 'chatBubble'
              : FLAIR_COLUMN[slot]
      let value: string | null = null
      if (itemId) {
        const owned = await ctx.db.query.userItems.findFirst({
          where: and(eq(userItems.userId, me.id), eq(userItems.itemId, itemId)),
        })
        if (!owned) throw badRequest("You don't own that.")
        const m = CUSTOM.exec(itemId)
        const custom = m
          ? await ctx.db.query.cosmetics.findFirst({ where: eq(cosmetics.id, m[1]!) })
          : undefined
        const set = equipFor(itemId, custom)
        if (!(column in set)) throw badRequest("That doesn't go there.")
        value = set[column] ?? null
      }
      await ctx.db
        .update(users)
        .set({ [column]: value })
        .where(eq(users.id, me.id))
      return loadWallet(ctx, me.id)
    },
  )

  /** Puts on (or takes off, with null) an app theme you own. */
  app.put(
    '/api/me/theme',
    { schema: { body: z.object({ itemId: z.string().max(60).nullable() }) } },
    async (req) => {
      const me = requireUser(req)
      const { itemId } = req.body
      if (itemId) {
        const owned = await ctx.db.query.userItems.findFirst({
          where: and(eq(userItems.userId, me.id), eq(userItems.itemId, itemId)),
        })
        const m = CUSTOM.exec(itemId)
        const custom = m
          ? await ctx.db.query.cosmetics.findFirst({
              where: and(eq(cosmetics.id, m[1]!), eq(cosmetics.kind, 'theme')),
              columns: { creatorId: true, status: true },
            })
          : undefined
        const mine = custom?.creatorId === me.id && custom.status !== 'rejected'
        const ok = (owned && (themeById(itemId) || custom)) || mine
        if (!ok) throw badRequest("You don't own that theme.")
      }
      await ctx.db.update(users).set({ appTheme: itemId }).where(eq(users.id, me.id))
      return loadWallet(ctx, me.id)
    },
  )

  // --- Student-made cosmetics ----------------------------------------------------------

  app.get(
    '/api/orgs/:orgId/cosmetics',
    {
      schema: {
        params: orgParams,
        querystring: z.object({
          view: z.enum(['shop', 'mine', 'review']).default('shop'),
        }),
      },
    },
    async (req): Promise<Cosmetic[]> => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const { view } = req.query
      if (view === 'review') authorize(scope, 'audit.read')
      const rows = await ctx.db
        .select({
          c: cosmetics,
          creator: { id: users.id, name: users.name, displayName: users.displayName },
        })
        .from(cosmetics)
        .innerJoin(users, eq(users.id, cosmetics.creatorId))
        .where(
          and(
            eq(cosmetics.orgId, scope.orgId),
            view === 'shop'
              ? and(
                  eq(cosmetics.status, 'approved'),
                  or(
                    eq(cosmetics.visibility, 'public'),
                    eq(cosmetics.creatorId, scope.userId),
                    sql`exists (select 1 from ${userItems} where ${userItems.userId} = ${scope.userId} and ${userItems.itemId} = 'u:' || ${cosmetics.id}::text)`,
                  ),
                )
              : view === 'mine'
                ? eq(cosmetics.creatorId, scope.userId)
                : eq(cosmetics.status, 'pending'),
          ),
        )
        .orderBy(view === 'shop' ? desc(cosmetics.sales) : desc(cosmetics.id))
        .limit(200)
      return rows.map((r) => serializeCosmetic(r.c, r.creator))
    },
  )

  app.post(
    '/api/orgs/:orgId/cosmetics',
    {
      schema: {
        params: orgParams,
        body: z.object({
          name: z.string().trim().min(2).max(40),
          description: z.string().trim().max(140).default(''),
          price: z.number().int().optional(),
          kind: z
            .enum(['decoration', 'theme', 'effect', 'plate', ...SPEC_KINDS])
            .default('decoration'),
          css: z.string().max(MAX_THEME_CSS).optional(),
          live: z.string().max(MAX_LIVE_CODE).optional(),
          spec: z.unknown().optional(),
          frameFileId: z.uuid().nullable().default(null),
          stickerFileId: z.uuid().nullable().default(null),
          stickerPosition: z.enum(STICKER_POSITIONS).default('tr'),
          visibility: z.enum(['public', 'private']).default('public'),
          stock: z
            .number()
            .int()
            .min(COSMETIC_STOCK.min)
            .max(COSMETIC_STOCK.max)
            .nullable()
            .default(null),
          dynamic: z.boolean().default(false),
        }),
      },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const b = req.body
      const isTheme = b.kind === 'theme'
      const flairCss = isSpecKind(b.kind) && b.kind !== 'sound_pack' ? b.css?.trim() || null : null
      if (flairCss && isSpecKind(b.kind)) {
        const scoped = scopeFlairCss(b.kind, FLAIR_CSS_CHECK_ID, flairCss)
        if ('error' in scoped) throw badRequest(scoped.error)
      }
      const css = isTheme ? sanitizeThemeCss(b.css ?? '').css : flairCss
      if (isTheme && !css) throw badRequest('Write some CSS for your theme.')
      const effectSpec =
        b.kind === 'effect' && b.spec !== undefined
          ? await checkEffectSpec(ctx, scope.userId, b.spec)
          : null
      const isImage = (b.kind === 'effect' && !effectSpec) || b.kind === 'plate'
      if (isImage && !b.frameFileId) throw badRequest('Add an image.')
      const spec = isSpecKind(b.kind)
        ? await checkSpec(ctx, scope.userId, b.kind, b.spec)
        : effectSpec
      if (b.kind === 'decoration' && !b.frameFileId && !b.stickerFileId)
        throw badRequest('Add a frame image, a sticker image, or both.')
      if (censorText(b.name).hits || censorText(b.description).hits)
        throw badRequest('Keep the name and description school-friendly.')
      if (css && censorText(css).hits)
        throw badRequest('Keep the CSS (and its comments) school-friendly.')
      const live = b.kind !== 'sound_pack' ? b.live?.trim() || null : null
      if (live && censorText(live).hits) throw badRequest('Keep the code school-friendly.')
      const cssImages = [
        ...new Set([...(css ? cssImageIds(css) : []), ...(live ? liveImageIds(live) : [])]),
      ]
      if (cssImages.length) {
        if (cssImages.length > 20) throw badRequest('Use up to 20 images.')
        const own = await ctx.db
          .select({ id: files.id })
          .from(files)
          .where(
            and(
              inArray(files.id, cssImages),
              eq(files.uploaderId, scope.userId),
              eq(files.purpose, 'cosmetic'),
              isNull(files.deletedAt),
            ),
          )
        if (own.length !== cssImages.length)
          throw badRequest('Only use images you uploaded with the Add image button.')
      }
      const ids =
        isTheme || spec ? [] : [b.frameFileId, b.stickerFileId].filter((x): x is string => !!x)
      const mine = !ids.length
        ? []
        : await ctx.db
            .select({ id: files.id })
            .from(files)
            .where(
              and(
                inArray(files.id, ids),
                eq(files.uploaderId, scope.userId),
                eq(files.purpose, 'cosmetic'),
                isNull(files.deletedAt),
              ),
            )
      if (mine.length !== ids.length) throw badRequest('Upload the images first.')
      const [{ pending } = { pending: 0 }] = await ctx.db
        .select({ pending: sql<number>`count(*)::int` })
        .from(cosmetics)
        .where(and(eq(cosmetics.creatorId, scope.userId), eq(cosmetics.status, 'pending')))
      if (pending >= 5)
        throw badRequest('You have 5 cosmetics waiting for review. Wait for a teacher first.')
      const [row] = await ctx.db
        .insert(cosmetics)
        .values({
          orgId: scope.orgId,
          creatorId: scope.userId,
          name: b.name,
          description: b.description,
          price: 0,
          kind: b.kind,
          css,
          live,
          spec,
          frameFileId: isTheme || spec ? null : b.frameFileId,
          stickerFileId: isTheme || isImage || spec ? null : b.stickerFileId,
          stickerPosition: b.stickerPosition,
          visibility: b.visibility,
          stock: b.stock,
          dynamic: false,
        })
        .returning()
      const me = await ctx.db.query.users.findFirst({
        where: eq(users.id, scope.userId),
        columns: { id: true, name: true, displayName: true },
      })
      return reply.code(201).send(serializeCosmetic(row!, me!))
    },
  )

  app.post(
    '/api/orgs/:orgId/cosmetics/themes/bulk',
    {
      schema: {
        params: orgParams,
        body: z.object({
          themes: z
            .array(
              z.object({
                name: z.string().trim().min(2).max(40),
                css: z.string().max(MAX_THEME_CSS),
              }),
            )
            .min(1)
            .max(30),
          visibility: z.enum(['public', 'private']).default('public'),
        }),
      },
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const teacher = scope.role === 'owner' || scope.role === 'admin'
      const failed: { name: string; error: string }[] = []
      const ok: { name: string; css: string }[] = []
      for (const t of req.body.themes) {
        const css = sanitizeThemeCss(t.css).css
        if (!css) failed.push({ name: t.name, error: 'No CSS left after cleaning it.' })
        else if (censorText(t.name).hits || censorText(css).hits)
          failed.push({ name: t.name, error: 'Keep it school-friendly.' })
        else if (cssImageIds(css).length)
          failed.push({ name: t.name, error: 'Themes with pictures go thru the normal form.' })
        else ok.push({ name: t.name, css })
      }
      if (!teacher && ok.length) {
        const [{ pending } = { pending: 0 }] = await ctx.db
          .select({ pending: sql<number>`count(*)::int` })
          .from(cosmetics)
          .where(and(eq(cosmetics.creatorId, scope.userId), eq(cosmetics.status, 'pending')))
        const room = Math.max(0, 5 - pending)
        for (const t of ok.splice(room))
          failed.push({ name: t.name, error: 'You already have 5 waiting for review.' })
      }
      const now = new Date()
      const rows = ok.length
        ? await ctx.db.transaction(async (tx) => {
            const made = await tx
              .insert(cosmetics)
              .values(
                ok.map((t) => ({
                  orgId: scope.orgId,
                  creatorId: scope.userId,
                  name: t.name,
                  description: '',
                  price: 0,
                  kind: 'theme' as const,
                  css: t.css,
                  visibility: req.body.visibility,
                  dynamic: false,
                  ...(teacher && {
                    status: 'approved' as const,
                    reviewedBy: scope.userId,
                    reviewedAt: now,
                  }),
                })),
              )
              .returning({ id: cosmetics.id, name: cosmetics.name })
            if (teacher)
              await tx
                .insert(userItems)
                .values(made.map((m) => ({ userId: scope.userId, itemId: `u:${m.id}` })))
                .onConflictDoNothing()
            return made
          })
        : []
      if (teacher && rows.length)
        await audit(ctx.db, {
          orgId: scope.orgId,
          actorId: scope.userId,
          action: 'cosmetic.approved',
          targetType: 'cosmetic',
          targetId: rows[0]!.id,
          metadata: { bulk: rows.map((r) => r.name) },
          ip: req.ip,
        })
      return reply.code(201).send({ created: rows, approved: teacher, failed })
    },
  )

  app.get(
    '/api/orgs/:orgId/cosmetics/styles',
    {
      schema: {
        params: orgParams,
        querystring: z.object({ ids: z.string().max(40 * 37) }),
      },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const ids = [...new Set(req.query.ids.split(','))]
        .filter((x) => z.uuid().safeParse(x).success)
        .slice(0, 40)
      if (!ids.length) return {}
      const teacher = scope.role === 'owner' || scope.role === 'admin'
      const rows = await ctx.db
        .select({
          id: cosmetics.id,
          kind: cosmetics.kind,
          css: cosmetics.css,
          live: cosmetics.live,
          status: cosmetics.status,
          creatorId: cosmetics.creatorId,
        })
        .from(cosmetics)
        .where(and(eq(cosmetics.orgId, scope.orgId), inArray(cosmetics.id, ids)))
      const out: Record<string, { css?: string; live?: string }> = {}
      for (const r of rows) {
        if (r.status !== 'approved' && r.creatorId !== scope.userId && !teacher) continue
        const css = r.css && isSpecKind(r.kind) && r.kind !== 'sound_pack' ? r.css : undefined
        const live = r.live ?? undefined
        if (css || live) out[r.id] = { ...(css && { css }), ...(live && { live }) }
      }
      return out
    },
  )

  /** Teachers approve or reject a student-made cosmetic (or take an approved one down). */
  app.post(
    '/api/orgs/:orgId/cosmetics/:id/review',
    {
      schema: {
        params: orgIdParams,
        body: z.object({
          approve: z.boolean(),
          note: z.string().trim().max(200).optional(),
        }),
      },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      authorize(scope, 'audit.read')
      const c = await ctx.db.query.cosmetics.findFirst({
        where: and(eq(cosmetics.id, req.params.id), eq(cosmetics.orgId, scope.orgId)),
      })
      if (!c) throw notFound('Cosmetic')
      const status = req.body.approve ? 'approved' : 'rejected'
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(cosmetics)
          .set({
            status,
            reviewNote: req.body.note ?? null,
            reviewedBy: scope.userId,
            reviewedAt: new Date(),
          })
          .where(eq(cosmetics.id, c.id))
        // The creator always gets their own cosmetic once it's approved.
        if (req.body.approve)
          await tx
            .insert(userItems)
            .values({ userId: c.creatorId, itemId: `u:${c.id}` })
            .onConflictDoNothing()
      })
      if (req.body.approve && c.status !== 'approved' && c.visibility === 'public')
        await notifyArtistFollowers(ctx, c).catch((err) =>
          ctx.log.warn({ err }, 'artist follower notify failed'),
        )
      await audit(ctx.db, {
        orgId: scope.orgId,
        actorId: scope.userId,
        action: req.body.approve ? 'cosmetic.approved' : 'cosmetic.rejected',
        targetType: 'cosmetic',
        targetId: c.id,
        metadata: { name: c.name, note: req.body.note ?? null },
        ip: req.ip,
      })
      return { ok: true, status }
    },
  )

  /** Creators can delete their own unapproved cosmetics. */
  app.delete('/api/orgs/:orgId/cosmetics/:id', { schema: { params: orgIdParams } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const c = await ctx.db.query.cosmetics.findFirst({
      where: and(eq(cosmetics.id, req.params.id), eq(cosmetics.orgId, scope.orgId)),
    })
    if (!c) throw notFound('Cosmetic')
    if (c.creatorId !== scope.userId) throw forbidden()
    if (c.status === 'approved')
      throw badRequest("Approved cosmetics can't be deleted, since people may own them.")
    await ctx.db.delete(cosmetics).where(eq(cosmetics.id, c.id))
    return { ok: true }
  })

  /** Who designed the built-in items that a student made (item id → person). */
  app.get('/api/orgs/:orgId/shop/makers', { schema: { params: orgParams } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const makers = builtinMakers()
    const emails = [...new Set(Object.values(makers))]
    if (!emails.length) return {}
    const rows = await ctx.db
      .select({
        id: users.id,
        name: users.name,
        displayName: users.displayName,
        email: users.email,
      })
      .from(users)
      .innerJoin(
        orgMemberships,
        and(eq(orgMemberships.userId, users.id), eq(orgMemberships.orgId, scope.orgId)),
      )
      .where(inArray(sql`lower(${users.email})`, emails))
    const byEmail = new Map(rows.map((r) => [r.email.toLowerCase(), r]))
    const out: Record<string, { id: string; name: string; displayName: string | null }> = {}
    for (const [item, email] of Object.entries(makers)) {
      const u = byEmail.get(email)
      if (u) out[item] = { id: u.id, name: u.name, displayName: u.displayName }
    }
    return out
  })

  /**
   * The creator of a private cosmetic gives someone a copy. Free, but limited ones still only
   * have so many copies. The person who gets it can use it but can't sell, trade or pass it on.
   */
  app.post(
    '/api/orgs/:orgId/cosmetics/:id/give',
    { schema: { params: orgIdParams, body: z.object({ to: z.uuid() }) } },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const c = await ctx.db.query.cosmetics.findFirst({
        where: and(eq(cosmetics.id, req.params.id), eq(cosmetics.orgId, scope.orgId)),
      })
      if (!c) throw notFound('Cosmetic')
      if (c.creatorId !== scope.userId)
        throw forbidden('Only the person who made it can give copies.')
      if (c.visibility !== 'private')
        throw badRequest('This one is in the Shop. Gift it from there instead.')
      if (c.status !== 'approved') throw badRequest('A teacher needs to approve it first.')
      const to = req.body.to
      if (to === scope.userId) throw badRequest('You already have it.')
      const target = await ctx.db.query.orgMemberships.findFirst({
        where: and(
          eq(orgMemberships.orgId, scope.orgId),
          eq(orgMemberships.userId, to),
          isNull(orgMemberships.deactivatedAt),
        ),
        columns: { id: true },
      })
      if (!target) throw notFound('Person')
      const itemId = `u:${c.id}`
      await ctx.db.transaction(async (tx) => {
        const has = await tx.query.userItems.findFirst({
          where: and(eq(userItems.userId, to), eq(userItems.itemId, itemId)),
        })
        if (has) throw conflict('They already have this one.')
        const serial = await takeCopy(tx, c.id)
        await tx.insert(userItems).values({ userId: to, itemId, giftedBy: scope.userId, serial })
      })
      return { ok: true }
    },
  )
}
