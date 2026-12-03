import {
  channelMembers,
  noteAssignments,
  notes,
  organizations,
  orgMemberships,
  users,
} from '@quid/db'
import {
  type DocNode,
  docToText,
  isDocError,
  type Note,
  type NoteAssignment,
  type NoteAssignmentSummary,
  type NoteSummary,
  sanitizeDoc,
} from '@quid/shared'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type OrgScope, requireOrg } from '../../core/auth'
import type { AppContext } from '../../core/context'
import { badRequest, conflict, forbidden, notFound } from '../../core/errors'
import type { App } from '../../core/http'
import { requireChannel } from '../channels/service'
import { createNotifications } from '../notifications/service'
import { userSummaries } from '../productivity/common'

type NoteRow = typeof notes.$inferSelect
type AssignmentRow = typeof noteAssignments.$inferSelect

const EMPTY_DOC: DocNode = { type: 'doc', content: [{ type: 'paragraph' }] }
const isTeacher = (s: OrgScope) => s.role === 'owner' || s.role === 'admin'
const icon = z
  .string()
  .trim()
  .regex(/^[a-z-]{1,30}$/)

function parseBody(input: unknown) {
  try {
    return sanitizeDoc(input, { rich: true })
  } catch (e) {
    if (isDocError(e)) throw badRequest(e.message)
    throw e
  }
}

async function orgSlug(ctx: AppContext, orgId: string) {
  const [o] = await ctx.db
    .select({ slug: organizations.slug })
    .from(organizations)
    .where(eq(organizations.id, orgId))
  return o?.slug ?? ''
}

async function summaries(ctx: AppContext, rows: NoteRow[]): Promise<NoteSummary[]> {
  const aIds = [...new Set(rows.map((r) => r.assignmentId).filter((x): x is string => !!x))]
  const as = aIds.length
    ? await ctx.db.select().from(noteAssignments).where(inArray(noteAssignments.id, aIds))
    : []
  const people = await userSummaries(
    ctx,
    as.map((a) => a.createdBy),
  )
  const byId = new Map(as.map((a) => [a.id, a]))
  return rows.map((r) => {
    const a = r.assignmentId ? byId.get(r.assignmentId) : undefined
    return {
      id: r.id,
      title: r.title,
      icon: r.icon,
      preview: r.bodyText.slice(0, 160),
      updatedAt: r.updatedAt.toISOString(),
      assignment: a
        ? {
            id: a.id,
            title: a.title,
            dueAt: a.dueAt?.toISOString() ?? null,
            by: people.get(a.createdBy) ?? null,
          }
        : null,
      turnedInAt: r.turnedInAt?.toISOString() ?? null,
      grade: r.grade,
      hasFeedback: !!r.feedback,
    }
  })
}

async function full(ctx: AppContext, scope: OrgScope, r: NoteRow): Promise<Note> {
  const [s] = await summaries(ctx, [r])
  const people = await userSummaries(ctx, [r.ownerId, r.gradedBy])
  const assignment = r.assignmentId
    ? await ctx.db.query.noteAssignments.findFirst({
        where: eq(noteAssignments.id, r.assignmentId),
        columns: { createdBy: true },
      })
    : undefined
  const mine = r.ownerId === scope.userId
  return {
    ...s!,
    body: r.bodyJson,
    version: r.version,
    owner: people.get(r.ownerId) ?? null,
    feedback: r.feedback,
    gradedBy: (r.gradedBy && people.get(r.gradedBy)) || null,
    gradedAt: r.gradedAt?.toISOString() ?? null,
    canEdit: mine && !r.turnedInAt,
    canGrade:
      !!r.assignmentId && !mine && (assignment?.createdBy === scope.userId || isTeacher(scope)),
  }
}

async function assignmentSummaries(
  ctx: AppContext,
  rows: AssignmentRow[],
): Promise<NoteAssignmentSummary[]> {
  if (!rows.length) return []
  const counts = await ctx.db
    .select({
      id: notes.assignmentId,
      total: sql<number>`count(*)::int`,
      turnedIn: sql<number>`count(${notes.turnedInAt})::int`,
      graded: sql<number>`count(${notes.gradedAt})::int`,
    })
    .from(notes)
    .where(
      inArray(
        notes.assignmentId,
        rows.map((r) => r.id),
      ),
    )
    .groupBy(notes.assignmentId)
  const byId = new Map(counts.map((c) => [c.id, c]))
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    icon: r.icon,
    dueAt: r.dueAt?.toISOString() ?? null,
    channelId: r.channelId,
    createdAt: r.createdAt.toISOString(),
    total: byId.get(r.id)?.total ?? 0,
    turnedIn: byId.get(r.id)?.turnedIn ?? 0,
    graded: byId.get(r.id)?.graded ?? 0,
  }))
}

export async function noteRoutes(app: App, ctx: AppContext) {
  const base = '/api/orgs/:orgId'
  const orgP = z.object({ orgId: z.uuid() })
  const idP = z.object({ orgId: z.uuid(), id: z.uuid() })

  async function loadNote(scope: OrgScope, id: string) {
    const row = await ctx.db.query.notes.findFirst({
      where: and(eq(notes.id, id), eq(notes.orgId, scope.orgId)),
    })
    if (!row) throw notFound('Note')
    if (row.ownerId === scope.userId) return row
    if (row.assignmentId) {
      const a = await ctx.db.query.noteAssignments.findFirst({
        where: eq(noteAssignments.id, row.assignmentId),
        columns: { createdBy: true },
      })
      if (a?.createdBy === scope.userId || isTeacher(scope)) return row
    }
    throw notFound('Note')
  }

  async function loadAssignment(scope: OrgScope, id: string) {
    const row = await ctx.db.query.noteAssignments.findFirst({
      where: and(eq(noteAssignments.id, id), eq(noteAssignments.orgId, scope.orgId)),
    })
    if (!row) throw notFound('Assignment')
    if (row.createdBy !== scope.userId && !isTeacher(scope)) throw notFound('Assignment')
    return row
  }

  app.get(`${base}/notes`, { schema: { params: orgP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const rows = await ctx.db
      .select()
      .from(notes)
      .where(and(eq(notes.orgId, scope.orgId), eq(notes.ownerId, scope.userId)))
      .orderBy(desc(notes.updatedAt))
      .limit(500)
    return summaries(ctx, rows)
  })

  app.post(
    `${base}/notes`,
    {
      schema: {
        params: orgP,
        body: z.object({ title: z.string().trim().max(120).default(''), icon: icon.optional() }),
      },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const [{ n } = { n: 0 }] = await ctx.db
        .select({ n: sql<number>`count(*)::int` })
        .from(notes)
        .where(
          and(
            eq(notes.orgId, scope.orgId),
            eq(notes.ownerId, scope.userId),
            isNull(notes.assignmentId),
          ),
        )
      if (n >= 300) throw badRequest('You have 300 notes already. Delete some old ones first.')
      const [row] = await ctx.db
        .insert(notes)
        .values({
          orgId: scope.orgId,
          ownerId: scope.userId,
          title: req.body.title,
          ...(req.body.icon && { icon: req.body.icon }),
          bodyJson: EMPTY_DOC,
        })
        .returning()
      return reply.code(201).send(await full(ctx, scope, row!))
    },
  )

  app.get(`${base}/notes/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    return full(ctx, scope, await loadNote(scope, req.params.id))
  })

  app.patch(
    `${base}/notes/:id`,
    {
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: {
        params: idP,
        body: z.object({
          version: z.number().int().min(1),
          title: z.string().trim().max(120).optional(),
          icon: icon.optional(),
          body: z.unknown().optional(),
        }),
      },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const row = await loadNote(scope, req.params.id)
      if (row.ownerId !== scope.userId) throw forbidden('Only the owner can edit this.')
      if (row.turnedInAt) throw badRequest('This was turned in, so it is locked.')
      const body = req.body.body === undefined ? null : parseBody(req.body.body)
      const [saved] = await ctx.db
        .update(notes)
        .set({
          ...(req.body.title !== undefined && { title: req.body.title }),
          ...(req.body.icon && { icon: req.body.icon }),
          ...(body && { bodyJson: body, bodyText: docToText(body) }),
          version: row.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(notes.id, row.id), eq(notes.version, req.body.version)))
        .returning()
      if (!saved) throw conflict('This note changed somewhere else. Reload to see it.')
      return full(ctx, scope, saved)
    },
  )

  app.delete(`${base}/notes/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const row = await loadNote(scope, req.params.id)
    if (row.ownerId !== scope.userId) throw forbidden()
    if (row.assignmentId) throw badRequest("Assigned notes can't be deleted.")
    await ctx.db.delete(notes).where(eq(notes.id, row.id))
    return { ok: true }
  })

  app.post(`${base}/notes/:id/turn-in`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const row = await loadNote(scope, req.params.id)
    if (row.ownerId !== scope.userId) throw forbidden()
    if (!row.assignmentId) throw badRequest('Only assigned notes get turned in.')
    if (row.turnedInAt) throw badRequest('Already turned in.')
    const [saved] = await ctx.db
      .update(notes)
      .set({ turnedInAt: new Date(), version: row.version + 1 })
      .where(eq(notes.id, row.id))
      .returning()
    const a = await ctx.db.query.noteAssignments.findFirst({
      where: eq(noteAssignments.id, row.assignmentId),
    })
    if (a) {
      const me = (await userSummaries(ctx, [scope.userId])).get(scope.userId)
      const slug = await orgSlug(ctx, scope.orgId)
      await createNotifications(ctx, [
        {
          orgId: scope.orgId,
          userId: a.createdBy,
          kind: 'note_turned_in',
          actorId: scope.userId,
          channelId: null,
          messageId: null,
          threadId: null,
          title: `${me?.displayName || me?.name || 'Someone'} turned in ${a.title}`,
          preview: saved!.bodyText.slice(0, 200),
          link: `/${slug}/notes?a=${a.id}&n=${row.id}`,
        },
      ])
    }
    return full(ctx, scope, saved!)
  })

  app.post(
    `${base}/notes/:id/grade`,
    {
      schema: {
        params: idP,
        body: z.object({
          grade: z.string().trim().max(20).nullable(),
          feedback: z.string().trim().max(2000).nullable(),
          returnIt: z.boolean().default(false),
        }),
      },
    },
    async (req) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      const row = await loadNote(scope, req.params.id)
      if (row.ownerId === scope.userId || !row.assignmentId) throw forbidden()
      const [saved] = await ctx.db
        .update(notes)
        .set({
          grade: req.body.grade || null,
          feedback: req.body.feedback || null,
          gradedBy: scope.userId,
          gradedAt: new Date(),
          ...(req.body.returnIt && { turnedInAt: null }),
          version: row.version + 1,
        })
        .where(eq(notes.id, row.id))
        .returning()
      const a = await ctx.db.query.noteAssignments.findFirst({
        where: eq(noteAssignments.id, row.assignmentId),
        columns: { title: true },
      })
      const slug = await orgSlug(ctx, scope.orgId)
      await createNotifications(ctx, [
        {
          orgId: scope.orgId,
          userId: row.ownerId,
          kind: 'note_graded',
          actorId: scope.userId,
          channelId: null,
          messageId: null,
          threadId: null,
          title: req.body.returnIt
            ? `${a?.title ?? 'Your note'} was handed back to you`
            : `${a?.title ?? 'Your note'} got ${req.body.grade ? `a grade: ${req.body.grade}` : 'feedback'}`,
          preview: (req.body.feedback ?? '').slice(0, 200),
          link: `/${slug}/notes?n=${row.id}`,
        },
      ])
      return full(ctx, scope, saved!)
    },
  )

  app.get(`${base}/note-assignments`, { schema: { params: orgP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    if (!isTeacher(scope)) return []
    const rows = await ctx.db
      .select()
      .from(noteAssignments)
      .where(
        and(eq(noteAssignments.orgId, scope.orgId), eq(noteAssignments.createdBy, scope.userId)),
      )
      .orderBy(desc(noteAssignments.createdAt))
      .limit(200)
    return assignmentSummaries(ctx, rows)
  })

  app.post(
    `${base}/note-assignments`,
    {
      schema: {
        params: orgP,
        body: z
          .object({
            title: z.string().trim().min(1).max(120),
            icon: icon.default('pen-to-square'),
            body: z.unknown().optional(),
            channelId: z.uuid().nullable().default(null),
            userIds: z.array(z.uuid()).max(500).default([]),
            dueAt: z.iso.datetime().nullable().default(null),
          })
          .refine((b) => b.channelId || b.userIds.length, 'Pick a class channel or some students.'),
      },
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const scope = await requireOrg(ctx, req, req.params.orgId)
      if (!isTeacher(scope)) throw forbidden('Only teachers can assign notes.')
      const body = parseBody(req.body.body ?? EMPTY_DOC)
      const wanted = new Set(req.body.userIds)
      if (req.body.channelId) {
        await requireChannel(ctx, scope, req.body.channelId, 'read')
        const members = await ctx.db
          .select({ userId: channelMembers.userId })
          .from(channelMembers)
          .where(eq(channelMembers.channelId, req.body.channelId))
        for (const m of members) wanted.add(m.userId)
      }
      wanted.delete(scope.userId)
      const students = wanted.size
        ? await ctx.db
            .select({ id: orgMemberships.userId })
            .from(orgMemberships)
            .innerJoin(users, eq(users.id, orgMemberships.userId))
            .where(
              and(
                eq(orgMemberships.orgId, scope.orgId),
                inArray(orgMemberships.userId, [...wanted]),
                isNull(orgMemberships.deactivatedAt),
                eq(users.isBot, false),
                sql`${orgMemberships.role} not in ('owner', 'admin')`,
              ),
            )
        : []
      if (!students.length) throw badRequest('Nobody to assign it to (teachers are left out).')
      const text = docToText(body)
      const a = await ctx.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(noteAssignments)
          .values({
            orgId: scope.orgId,
            createdBy: scope.userId,
            title: req.body.title,
            icon: req.body.icon,
            bodyJson: body,
            channelId: req.body.channelId,
            dueAt: req.body.dueAt ? new Date(req.body.dueAt) : null,
          })
          .returning()
        await tx.insert(notes).values(
          students.map((s) => ({
            orgId: scope.orgId,
            ownerId: s.id,
            assignmentId: row!.id,
            title: req.body.title,
            icon: req.body.icon,
            bodyJson: body,
            bodyText: text,
          })),
        )
        return row!
      })
      const slug = await orgSlug(ctx, scope.orgId)
      const copies = await ctx.db
        .select({ id: notes.id, ownerId: notes.ownerId })
        .from(notes)
        .where(eq(notes.assignmentId, a.id))
      await createNotifications(
        ctx,
        copies.map((c) => ({
          orgId: scope.orgId,
          userId: c.ownerId,
          kind: 'note_assigned' as const,
          actorId: scope.userId,
          channelId: null,
          messageId: null,
          threadId: null,
          title: `New assignment: ${a.title}`,
          preview: a.dueAt ? `Due ${a.dueAt.toDateString()}` : text.slice(0, 200),
          link: `/${slug}/notes?n=${c.id}`,
        })),
      )
      const [s] = await assignmentSummaries(ctx, [a])
      return reply.code(201).send(s)
    },
  )

  app.get(`${base}/note-assignments/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const a = await loadAssignment(scope, req.params.id)
    const [s] = await assignmentSummaries(ctx, [a])
    const rows = await ctx.db
      .select({
        id: notes.id,
        ownerId: notes.ownerId,
        version: notes.version,
        turnedInAt: notes.turnedInAt,
        grade: notes.grade,
      })
      .from(notes)
      .where(eq(notes.assignmentId, a.id))
    const people = await userSummaries(
      ctx,
      rows.map((r) => r.ownerId),
    )
    const copies = rows
      .flatMap((r) => {
        const student = people.get(r.ownerId)
        return student
          ? [
              {
                noteId: r.id,
                student,
                started: r.version > 1,
                turnedInAt: r.turnedInAt?.toISOString() ?? null,
                grade: r.grade,
              },
            ]
          : []
      })
      .sort((x, y) =>
        (x.student.displayName || x.student.name).localeCompare(
          y.student.displayName || y.student.name,
        ),
      )
    const out: NoteAssignment = { ...s!, body: a.bodyJson, copies }
    return out
  })

  app.delete(`${base}/note-assignments/:id`, { schema: { params: idP } }, async (req) => {
    const scope = await requireOrg(ctx, req, req.params.orgId)
    const a = await loadAssignment(scope, req.params.id)
    await ctx.db.delete(noteAssignments).where(eq(noteAssignments.id, a.id))
    return { ok: true }
  })
}
