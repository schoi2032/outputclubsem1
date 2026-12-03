/**
 * WickyChat: what students can put in their bundles: only their own approved public cosmetics.
 */
import { cosmetics } from '@quid/db'
import { builtinItem } from '@quid/shared'
import { and, eq, inArray } from 'drizzle-orm'
import type { OrgScope } from '../../core/auth'
import type { AppContext } from '../../core/context'
import { badRequest } from '../../core/errors'

type Db = AppContext['db']
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export const CUSTOM_ITEM = /^u:([0-9a-f-]{36})$/

/** Item ids that are either a Shop item or `u:<cosmetic id>`. */
export const isItemId = (s: string) => CUSTOM_ITEM.test(s) || !!builtinItem(s)

export async function checkContents(db: Db | Tx, scope: OrgScope, items: string[], what: string) {
  for (const i of items) {
    if (!CUSTOM_ITEM.test(i)) throw badRequest(`A ${what} can only hold things students made.`)
  }
  const ids = items.map((i) => CUSTOM_ITEM.exec(i)?.[1]).filter((x): x is string => !!x)
  if (!ids.length) return
  const mine = await db
    .select({ id: cosmetics.id })
    .from(cosmetics)
    .where(
      and(
        inArray(cosmetics.id, ids),
        eq(cosmetics.orgId, scope.orgId),
        eq(cosmetics.creatorId, scope.userId),
        eq(cosmetics.status, 'approved'),
        eq(cosmetics.visibility, 'public'),
      ),
    )
  if (mine.length !== ids.length)
    throw badRequest(`A ${what} can only hold your own approved cosmetics, not other people's.`)
}

/** Built-in items in it. They're not given out any more. */
export const outOfSeason = (items: string[]) => items.filter((i) => !CUSTOM_ITEM.test(i))
