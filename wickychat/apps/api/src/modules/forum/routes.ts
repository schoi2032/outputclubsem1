import { forumCategories, forumComments, forumPosts, forumVotes, organizations } from '@quid/db'
import {
  censorText,
  type DocNode,
  docToText,
  type ForumCategory,
  type ForumComment,
  type ForumPost,
  type ForumPostSummary,
  isDocError,
  sanitizeDoc,
} from '@quid/shared'
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type OrgScope, requireOrg } from '../../core/auth'
import type { AppContext } from '../../core/context'
import { badRequest, forbidden, notFound } from '../../core/errors'
import type { App } from '../../core/http'
import { assertNotTimedOut } from '../moderation/school'
import { createNotifications } from '../notifications/service'
import { userSummaries } from '../productivity/common'

type PostRow = typeof forumPosts.$inferSelect

const isTeacher = (s: OrgScope) => s.role === 'owner' || s.role === 'admin'

const DEFAULTS = [
  { name: 'General', emoji: 'comments', description: 'Anything school related' },
  { name: 'Homework help', emoji: 'book', description: 'Stuck on something? Ask here' },
  { name: 'Clubs', emoji: 'masks-theater', description: 'Club news, meetups and sign ups' },
  { name: 'Ideas', emoji: 'lightbulb', description: 'Ideas for the school and for WickyChat' },
]

function parseBody(input: unknown): DocNode {
  try {
    return sanitizeDoc(input, { rich: true })
  } catch (e) {
    if (isDocError(e)) throw badRequest(e.message)
    throw e
  }
}

function clean(text: string, what: string) {
  if (censorText(text).hits) throw badRequest(`Keep the ${what} school-friendly.`)
}

async function orgSlug(ctx: AppContext, orgId: string) {
  const [o] = await ctx.db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.id, orgId))
  return o?.slug ?? ''
}

async function votedSet(ctx: AppContext, userId: string, ids: string[]) {
  if (!ids.length) return new Set<string>()
  const rows = await ctx.db
    .select({ id: forumVotes.targetId })
    .from(forumVotes)
    .where(and(eq(forumVotes.userId, userId), inArray(forumVotes.targetId, ids)))
  return new Set(rows.map((r) => r.id))
}

async function summaries(
  ctx: AppContext,
  scope: OrgScope,
  rows: PostRow[],
): Promise<ForumPostSummary[]> {
  const people = await userSummaries(
    ctx,
    rows.map((r) => r.authorId),
  )
  const voted = await votedSet(
    ctx,
    scope.userId,
    rows.map((r) => r.id),
  )
  return rows.map((r) => ({
    id: r.id,
    categoryId: r.categoryId,
    title: r.title,
    preview: r.bodyText.slice(0, 200),
    author: (r.authorId && people.get(r.authorId)) || null,
    score: r.score,
    voted: voted.has(r.id),
    commentCount: r.commentCount,
    pinned: r.pinned,
    locked: r.locked,
    answered: !!r.bestCommentId,
    createdAt: r.createdAt.toISOString(),
    lastActivityAt: r.lastActivityAt.toISOString(),
  }))
}

export async function forumRoutes(app: App, ctx: AppContext) {
  const base = '/api/orgs/:orgId/forum'
  const orgP = z.object({ orgId: z.uuid() })
  const idP = z.object({ orgId: z.uuid(), id: z.uuid() })

  async function ensureCategories(orgId: string) {
    const have = await ctx.db
      .select({ id: forumCategories.id })
      .from(forumCategories)
      .where(eq(forumCategories.orgId, orgId))
      .limit(1)
    if (have.length) return
    await ctx.db
      .insert(forumCategories)
      .values(DEFAULTS.map((d, i) => ({ ...d, orgId, position: i })))
  }

  async function loadPost(scope: OrgScope, id: string) {
    const row = await ctx.db.query.forumPosts.findFirst({
      where: and(
        eq(forumPosts.id, id),
        eq(forumPosts.orgId, scope.orgId),
        isNull(forumPosts.deletedAt),
      ),
    })
    if (!row) throw notFound('Post')
    return row
  }

  async function full(scope: OrgScope, row: PostRow): Promise<ForumPost> {
    const [s] = await summaries(ctx, scope, [row])
    const cs = await ctx.db
      .select()
      .from(forumComments)
      .where(eq(forumComments.postId, row.id))
      .orderBy(asc(forumComments.createdAt))
      .limit(1000)
    const people = await userSummaries(
      ctx,
      cs.map((c) => c.authorId),
    )
    const voted = await votedSet(
      ctx,
      scope.userId,
      cs.map((c) => c.id),
    )
    const comments: ForumComment[] = cs.map((c) => {
      const deleted = !!c.deletedAt
      return {
        id: c.id,
        parentId: c.parentId,
        author: deleted ? null : (c.authorId && people.get(c.authorId)) || null,
        body: deleted ? '' : c.body,
        score: c.score,
        voted: voted.has(c.id),
        deleted,
        createdAt: c.createdAt.toISOString(),
        editedAt: c.editedAt?.toISOString() ?? null,
        canDelete: !deleted && (c.authorId === scope.userId || isTeacher(scope)),
      }
    })
    return {
      ...s!,
      body: row.bodyJson,
      editedAt: row.editedAt?.toISOString() ?? null,
      bestCommentId: row.bestCommentId,
      comments,
      canEdit: row.authorId === scope.userId,
      canModerate: isTeacher(scope),
    }
  }

  async function vote(scope: OrgScope, targetId: string, up: boolean) {
    if (up) {
      const ins = await ctx.db
        .insert(forumVotes)
        .values({ userId: scope.userId, targetId })
        .onConflictDoNothing()
        .returning({ id: forumVotes.targetId })
      return ins.length ? 1 : 0
    }
    const del = await ctx.db
      .delete(forumVotes)
      .where(and(eq(forumVotes.userId, scope.userId), eq(forumVotes.targetId, targetId)))
      .returning({ id: forumVotes.targetId })
    return del.length ? -1 : 0
  }

  app.get(`${base}/categories`, { schema: { params: orgP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    await ensureCategories(scope.orgId)
    const rows = await ctx.db
      .select({
        id: forumCategories.id,
        name: forumCategories.name,
        emoji: forumCategories.emoji,
        description: forumCategories.description,
        teachersOnly: forumCategories.teachersOnly,
        postCount: sql<number>`(select count(*)::int from ${forumPosts} where ${forumPosts.categoryId} = ${forumCategories.id} and ${forumPosts.deletedAt} is null)`,
      })
      .from(forumCategories)
      .where(eq(forumCategories.orgId, scope.orgId))
      .orderBy(asc(forumCategories.position), asc(forumCategories.createdAt))
    return rows satisfies ForumCategory[]
  })

  const categoryBody = z.object({
    name: z.string().trim().min(1).max(40),
    emoji: z
      .string()
      .trim()
      .regex(/^[a-z-]{1,30}$/)
      .default('comments'),
    description: z.string().trim().max(140).default(''),
    teachersOnly: z.boolean().default(false),
  })

  app.post(
    `${base}/categories`,
    { schema: { params: orgP, body: categoryBody } },
    async (req, reply) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      if (!isTeacher(scope)) throw forbidden('Only teachers can make categories.')
      const [{ n } = { n: 0 }] = await ctx.db
        .select({ n: sql<number>`count(*)::int` })
        .from(forumCategories)
        .where(eq(forumCategories.orgId, scope.orgId))
      if (n >= 30) throw badRequest('That is enough categories (30).')
      const [row] = await ctx.db
        .insert(forumCategories)
        .values({ ...req.body, orgId: scope.orgId, position: n })
        .returning()
      return reply.code(201).send({ ...row!, postCount: 0 })
    },
  )

  app.patch(
    `${base}/categories/:id`,
    { schema: { params: idP, body: categoryBody.partial() } },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      if (!isTeacher(scope)) throw forbidden()
      const [row] = await ctx.db
        .update(forumCategories)
        .set(req.body)
        .where(and(eq(forumCategories.id, req.params.id), eq(forumCategories.orgId, scope.orgId)))
        .returning()
      if (!row) throw notFound('Category')
      return row
    },
  )

  app.delete(`${base}/categories/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    if (!isTeacher(scope)) throw forbidden()
    await ctx.db
      .delete(forumCategories)
      .where(and(eq(forumCategories.id, req.params.id), eq(forumCategories.orgId, scope.orgId)))
    return { ok: true }
  })

  app.get(
    `${base}/posts`,
    {
      schema: {
        params: orgP,
        querystring: z.object({
          category: z.uuid().optional(),
          sort: z.enum(['hot', 'new', 'top']).default('hot'),
          q: z.string().trim().max(100).optional(),
          offset: z.coerce.number().int().min(0).max(5000).default(0),
        }),
      },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const { category, sort, q, offset } = req.query
      const hot = sql`(${forumPosts.score} + ${forumPosts.commentCount} * 0.5 + 1) / power(extract(epoch from (now() - ${forumPosts.createdAt})) / 3600 + 2, 1.5)`
      const rows = await ctx.db
        .select()
        .from(forumPosts)
        .where(
          and(
            eq(forumPosts.orgId, scope.orgId),
            isNull(forumPosts.deletedAt),
            category ? eq(forumPosts.categoryId, category) : undefined,
            q
              ? or(ilike(forumPosts.title, `%${q}%`), ilike(forumPosts.bodyText, `%${q}%`))
              : undefined,
          ),
        )
        .orderBy(
          desc(forumPosts.pinned),
          ...(sort === 'new'
            ? [desc(forumPosts.createdAt)]
            : sort === 'top'
              ? [desc(forumPosts.score), desc(forumPosts.createdAt)]
              : [desc(hot), desc(forumPosts.createdAt)]),
        )
        .limit(30)
        .offset(offset)
      return summaries(ctx, scope, rows)
    },
  )

  app.post(
    `${base}/posts`,
    {
      schema: {
        params: orgP,
        body: z.object({
          categoryId: z.uuid(),
          title: z.string().trim().min(3).max(140),
          body: z.unknown().optional(),
        }),
      },
      config: { rateLimit: { max: 6, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      if (scope.role === 'guest') throw forbidden('Guests can read the forum but not post.')
      await assertNotTimedOut(ctx, scope.orgId, scope.userId)
      const cat = await ctx.db.query.forumCategories.findFirst({
        where: and(
          eq(forumCategories.id, req.body.categoryId),
          eq(forumCategories.orgId, scope.orgId),
        ),
      })
      if (!cat) throw notFound('Category')
      if (cat.teachersOnly && !isTeacher(scope))
        throw forbidden('Only teachers can post in this category.')
      const body = parseBody(req.body.body ?? { type: 'doc', content: [{ type: 'paragraph' }] })
      const text = docToText(body)
      clean(req.body.title, 'title')
      clean(text, 'post')
      const [row] = await ctx.db
        .insert(forumPosts)
        .values({
          orgId: scope.orgId,
          categoryId: cat.id,
          authorId: scope.userId,
          title: req.body.title,
          bodyJson: body,
          bodyText: text,
        })
        .returning()
      await ctx.db
        .insert(forumVotes)
        .values({ userId: scope.userId, targetId: row!.id })
        .onConflictDoNothing()
      const [saved] = await ctx.db
        .update(forumPosts)
        .set({ score: 1 })
        .where(eq(forumPosts.id, row!.id))
        .returning()
      return reply.code(201).send(await full(scope, saved!))
    },
  )

  app.get(`${base}/posts/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    return full(scope, await loadPost(scope, req.params.id))
  })

  app.patch(
    `${base}/posts/:id`,
    {
      schema: {
        params: idP,
        body: z.object({
          title: z.string().trim().min(3).max(140).optional(),
          body: z.unknown().optional(),
          pinned: z.boolean().optional(),
          locked: z.boolean().optional(),
          bestCommentId: z.uuid().nullable().optional(),
        }),
      },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const row = await loadPost(scope, req.params.id)
      const mine = row.authorId === scope.userId
      const b = req.body
      if ((b.title !== undefined || b.body !== undefined) && !mine)
        throw forbidden('Only the author can edit this post.')
      if ((b.pinned !== undefined || b.locked !== undefined) && !isTeacher(scope))
        throw forbidden('Only teachers can pin or lock posts.')
      if (b.bestCommentId !== undefined && !mine && !isTeacher(scope))
        throw forbidden('Only the author can pick the best answer.')
      if (b.bestCommentId) {
        const c = await ctx.db.query.forumComments.findFirst({
          where: and(eq(forumComments.id, b.bestCommentId), eq(forumComments.postId, row.id)),
          columns: { id: true },
        })
        if (!c) throw notFound('Comment')
      }
      const body = b.body === undefined ? null : parseBody(b.body)
      if (b.title) clean(b.title, 'title')
      if (body) clean(docToText(body), 'post')
      const [saved] = await ctx.db
        .update(forumPosts)
        .set({
          ...(b.title && { title: b.title }),
          ...(body && { bodyJson: body, bodyText: docToText(body) }),
          ...((b.title || body) && { editedAt: new Date() }),
          ...(b.pinned !== undefined && { pinned: b.pinned }),
          ...(b.locked !== undefined && { locked: b.locked }),
          ...(b.bestCommentId !== undefined && { bestCommentId: b.bestCommentId }),
        })
        .where(eq(forumPosts.id, row.id))
        .returning()
      return full(scope, saved!)
    },
  )

  app.delete(`${base}/posts/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const row = await loadPost(scope, req.params.id)
    if (row.authorId !== scope.userId && !isTeacher(scope)) throw forbidden()
    await ctx.db.update(forumPosts).set({ deletedAt: new Date() }).where(eq(forumPosts.id, row.id))
    return { ok: true }
  })

  app.post(
    `${base}/posts/:id/vote`,
    {
      schema: { params: idP, body: z.object({ up: z.boolean() }) },
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const row = await loadPost(scope, req.params.id)
      const d = await vote(scope, row.id, req.body.up)
      const [s] = d
        ? await ctx.db
            .update(forumPosts)
            .set({ score: sql`${forumPosts.score} + ${d}` })
            .where(eq(forumPosts.id, row.id))
            .returning({ score: forumPosts.score })
        : [{ score: row.score }]
      return { score: s!.score, voted: req.body.up }
    },
  )

  app.post(
    `${base}/posts/:id/comments`,
    {
      schema: {
        params: idP,
        body: z.object({
          body: z.string().trim().min(1).max(4000),
          parentId: z.uuid().nullable().default(null),
        }),
      },
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      if (scope.role === 'guest') throw forbidden('Guests can read the forum but not comment.')
      await assertNotTimedOut(ctx, scope.orgId, scope.userId)
      const row = await loadPost(scope, req.params.id)
      if (row.locked && !isTeacher(scope)) throw forbidden('A teacher locked this post.')
      clean(req.body.body, 'comment')
      let parentAuthor: string | null = null
      if (req.body.parentId) {
        const p = await ctx.db.query.forumComments.findFirst({
          where: and(eq(forumComments.id, req.body.parentId), eq(forumComments.postId, row.id)),
          columns: { authorId: true },
        })
        if (!p) throw notFound('Comment')
        parentAuthor = p.authorId
      }
      const [c] = await ctx.db
        .insert(forumComments)
        .values({
          orgId: scope.orgId,
          postId: row.id,
          parentId: req.body.parentId,
          authorId: scope.userId,
          body: req.body.body,
        })
        .returning()
      await ctx.db
        .update(forumPosts)
        .set({ commentCount: sql`${forumPosts.commentCount} + 1`, lastActivityAt: new Date() })
        .where(eq(forumPosts.id, row.id))
      const who = new Set(
        [row.authorId, parentAuthor].filter((x): x is string => !!x && x !== scope.userId),
      )
      if (who.size) {
        const me = (await userSummaries(ctx, [scope.userId])).get(scope.userId)
        const name = me?.displayName || me?.name || 'Someone'
        const slug = await orgSlug(ctx, scope.orgId)
        await createNotifications(
          ctx,
          [...who].map((userId) => ({
            orgId: scope.orgId,
            userId,
            kind: 'forum_reply' as const,
            actorId: scope.userId,
            channelId: null,
            messageId: null,
            threadId: null,
            title:
              userId === parentAuthor
                ? `${name} replied to your comment on “${row.title}”`
                : `${name} commented on “${row.title}”`,
            preview: req.body.body.slice(0, 200),
            link: `/${slug}/forum?p=${row.id}#c-${c!.id}`,
          })),
        )
      }
      return reply.code(201).send(await full(scope, await loadPost(scope, row.id)))
    },
  )

  app.delete(`${base}/comments/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const c = await ctx.db.query.forumComments.findFirst({
      where: and(eq(forumComments.id, req.params.id), eq(forumComments.orgId, scope.orgId)),
    })
    if (!c || c.deletedAt) throw notFound('Comment')
    if (c.authorId !== scope.userId && !isTeacher(scope)) throw forbidden()
    await ctx.db
      .update(forumComments)
      .set({ deletedAt: new Date() })
      .where(eq(forumComments.id, c.id))
    await ctx.db
      .update(forumPosts)
      .set({
        commentCount: sql`greatest(${forumPosts.commentCount} - 1, 0)`,
        bestCommentId: sql`case when ${forumPosts.bestCommentId} = ${c.id} then null else ${forumPosts.bestCommentId} end`,
      })
      .where(eq(forumPosts.id, c.postId))
    return { ok: true }
  })

  app.post(
    `${base}/comments/:id/vote`,
    {
      schema: { params: idP, body: z.object({ up: z.boolean() }) },
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const c = await ctx.db.query.forumComments.findFirst({
        where: and(
          eq(forumComments.id, req.params.id),
          eq(forumComments.orgId, scope.orgId),
          isNull(forumComments.deletedAt),
        ),
      })
      if (!c) throw notFound('Comment')
      const d = await vote(scope, c.id, req.body.up)
      const [s] = d
        ? await ctx.db
            .update(forumComments)
            .set({ score: sql`${forumComments.score} + ${d}` })
            .where(eq(forumComments.id, c.id))
            .returning({ score: forumComments.score })
        : [{ score: c.score }]
      return { score: s!.score, voted: req.body.up }
    },
  )
}
