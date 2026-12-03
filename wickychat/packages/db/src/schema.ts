/**
 * WickyChat database schema.
 *
 * Conventions
 * - Primary keys are UUIDv7 (time-ordered), so `id` doubles as a stable sort key
 *   for keyset pagination.
 * - Every tenant-owned row carries `org_id`. Repositories always filter on it.
 * - Timestamps are `timestamptz`.
 */
import { sql } from 'drizzle-orm'
import {
  bigint,
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { uuidv7 } from 'uuidv7'

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })

const pk = () =>
  uuid('id')
    .primaryKey()
    .$defaultFn(() => uuidv7())
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })
const createdAt = () => ts('created_at').notNull().defaultNow()
const orgRef = () =>
  uuid('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' })

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: pk(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    displayName: text('display_name'),
    avatarKey: text('avatar_key'),
    /** The avatar is a GIF or animated WebP: shown still, and played on hover. */
    avatarAnimated: boolean('avatar_animated').notNull().default(false),
    passwordHash: text('password_hash'),
    emailVerifiedAt: ts('email_verified_at'),
    timezone: text('timezone'),
    isBot: boolean('is_bot').notNull().default(false),
    /** Bots belong to exactly one org; humans to none (they join via memberships). */
    botOrgId: uuid('bot_org_id'),
    /** When the person agreed to the Terms of Service, Privacy Policy and Refund Policy. */
    termsAcceptedAt: ts('terms_accepted_at'),
    /** Personal preferences (appearance, messages, composer, sidebar). See @quid/shared. */
    preferences: jsonb('preferences').$type<Record<string, unknown>>().notNull().default({}),
    /** WickyChat profile: short "About me", pronouns and the colour of the profile card banner. */
    bio: text('bio').notNull().default(''),
    pronouns: text('pronouns').notNull().default(''),
    bannerColor: text('banner_color'),
    /** Uploaded banner image (a file id); shown instead of the colour. GIFs animate. */
    bannerKey: text('banner_key'),
    bannerAnimated: boolean('banner_animated').notNull().default(false),
    /** Fonts and colours for the profile card and name (see ProfileStyle in @quid/shared). */
    profileStyle: jsonb('profile_style').$type<Record<string, unknown>>().notNull().default({}),
    /** Equipped avatar decoration (an id from DECORATIONS in @quid/shared), if any. */
    decoration: text('decoration'),
    /** Equipped app theme: a built-in theme id (THEMES in @quid/shared) or `u:<cosmetic id>`. */
    appTheme: text('app_theme'),
    /** Equipped profile card effect and name plate (built-in id or `u:<cosmetic id>`). */
    profileEffect: text('profile_effect'),
    namePlate: text('name_plate'),
    chatBubble: text('chat_bubble'),
    nameEffect: text('name_effect'),
    messageEffect: text('message_effect'),
    typingStyle: text('typing_style'),
    reactionSkin: text('reaction_skin'),
    mentionStyle: text('mention_style'),
    soundPack: text('sound_pack'),
    /** WickyChat: extra daily-wheel spins (from crates). */
    spinTickets: integer('spin_tickets').notNull().default(0),
    /** WickyChat: up to 6 owned item ids pinned on their profile shelf. */
    showcase: text('showcase').array().notNull().default(sql`'{}'::text[]`),
    /** Days in a row the daily bonus was claimed, and the best run. */
    dailyStreak: integer('daily_streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
    /** Wicky Coins balance. Every change is also written to `coin_transactions`. */
    coins: integer('coins').notNull().default(0),
    /** Last time the daily coin bonus was claimed. */
    dailyClaimedAt: ts('daily_claimed_at'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(sql`lower(${t.email})`),
    index('users_name_trgm').using('gin', sql`${t.name} gin_trgm_ops`),
  ],
)

/** External identities (future OIDC / SAML / SCIM). */
export const identities = pgTable(
  'identities',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    subject: text('subject').notNull(),
    orgId: uuid('org_id'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('identities_provider_subject_uq').on(t.provider, t.subject)],
)

export const sessions = pgTable(
  'sessions',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** How this session signed in; workspaces can require Google. */
    method: text('method').$type<'password' | 'google'>().notNull().default('password'),
    tokenHash: text('token_hash').notNull(),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [
    uniqueIndex('sessions_token_uq').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
  ],
)

export const emailTokens = pgTable(
  'email_tokens',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['verify_email', 'reset_password'] }).notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('email_tokens_hash_uq').on(t.tokenHash)],
)

// ---------------------------------------------------------------------------
// Organizations
// ---------------------------------------------------------------------------

export const organizations = pgTable(
  'organizations',
  {
    id: pk(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    logoKey: text('logo_key'),
    allowedEmailDomains: text('allowed_email_domains').array().notNull().default(sql`'{}'::text[]`),
    /** Reserved for retention / residency settings. */
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
    isDemo: boolean('is_demo').notNull().default(false),
    /** The "Claude" bot user that answers @mentions, created when AI is set up. */
    assistantBotId: uuid('assistant_bot_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('organizations_slug_uq').on(t.slug)],
)

export const orgMemberships = pgTable(
  'org_memberships',
  {
    id: pk(),
    orgId: orgRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', {
      enum: ['owner', 'admin', 'dept_admin', 'team_manager', 'member', 'guest'],
    }).notNull(),
    title: text('title'),
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
    /** Answers to the org's custom profile fields, keyed by field id. */
    profile: jsonb('profile').$type<Record<string, string>>().notNull().default({}),
    joinedAt: ts('joined_at').notNull().defaultNow(),
    deactivatedAt: ts('deactivated_at'),
    /** WickyChat: a teacher put them in a timeout (can't post) until this time. */
    timeoutUntil: ts('timeout_until'),
    timeoutReason: text('timeout_reason'),
  },
  (t) => [
    uniqueIndex('org_memberships_org_user_uq').on(t.orgId, t.userId),
    index('org_memberships_user_idx').on(t.userId),
  ],
)

export const invitations = pgTable(
  'invitations',
  {
    id: pk(),
    orgId: orgRef(),
    email: text('email').notNull(),
    role: text('role', {
      enum: ['owner', 'admin', 'dept_admin', 'team_manager', 'member', 'guest'],
    }).notNull(),
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
    tokenHash: text('token_hash').notNull(),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
    acceptedAt: ts('accepted_at'),
    revokedAt: ts('revoked_at'),
  },
  (t) => [
    uniqueIndex('invitations_token_uq').on(t.tokenHash),
    index('invitations_org_email_idx').on(t.orgId, sql`lower(${t.email})`),
  ],
)

export const departments = pgTable(
  'departments',
  {
    id: pk(),
    orgId: orgRef(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('departments_org_name_uq').on(t.orgId, sql`lower(${t.name})`)],
)

export const teams = pgTable(
  'teams',
  {
    id: pk(),
    orgId: orgRef(),
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('teams_org_name_uq').on(t.orgId, sql`lower(${t.name})`)],
)

export const teamMembers = pgTable(
  'team_members',
  {
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    isManager: boolean('is_manager').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    index('team_members_user_idx').on(t.userId),
  ],
)

// ---------------------------------------------------------------------------
// Channels and conversations
//
// Public/private channels, DMs and group conversations share one table
// (`kind`), so membership, read state, messages and search work uniformly.
// ---------------------------------------------------------------------------

export const channels = pgTable(
  'channels',
  {
    id: pk(),
    orgId: orgRef(),
    kind: text('kind', { enum: ['public', 'private', 'dm', 'group'] }).notNull(),
    name: text('name'),
    topic: text('topic').notNull().default(''),
    description: text('description').notNull().default(''),
    departmentId: uuid('department_id').references(() => departments.id, { onDelete: 'set null' }),
    teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
    postingPolicy: text('posting_policy', { enum: ['everyone', 'admins'] })
      .notNull()
      .default('everyone'),
    membersCanInvite: boolean('members_can_invite').notNull().default(true),
    isDefault: boolean('is_default').notNull().default(false),
    /** For DMs: sorted participant ids, so a pair maps to exactly one DM. */
    dmKey: text('dm_key'),
    avatarKey: text('avatar_key'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    archivedAt: ts('archived_at'),
    lastMessageAt: ts('last_message_at'),
  },
  (t) => [
    uniqueIndex('channels_org_name_uq')
      .on(t.orgId, sql`lower(${t.name})`)
      .where(sql`${t.kind} in ('public','private')`),
    uniqueIndex('channels_dm_key_uq').on(t.orgId, t.dmKey).where(sql`${t.dmKey} is not null`),
    index('channels_org_kind_idx').on(t.orgId, t.kind),
    index('channels_name_trgm').using('gin', sql`${t.name} gin_trgm_ops`),
  ],
)

export const channelMembers = pgTable(
  'channel_members',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    role: text('role', { enum: ['owner', 'admin', 'member'] })
      .notNull()
      .default('member'),
    joinedAt: ts('joined_at').notNull().defaultNow(),
    lastReadMessageId: uuid('last_read_message_id'),
    lastReadAt: ts('last_read_at'),
    muted: boolean('muted').notNull().default(false),
    notifyLevel: text('notify_level', { enum: ['all', 'mentions', 'none'] })
      .notNull()
      .default('all'),
    /** DMs/groups can be hidden from the sidebar until a new message arrives. */
    hidden: boolean('hidden').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.channelId, t.userId] }),
    index('channel_members_user_idx').on(t.userId, t.orgId),
  ],
)

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export const messages = pgTable(
  'messages',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    /** Thread root; null for top-level messages. */
    parentId: uuid('parent_id'),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    kind: text('kind', { enum: ['user', 'system', 'bot'] })
      .notNull()
      .default('user'),
    bodyJson: jsonb('body_json').notNull(),
    bodyText: text('body_text').notNull().default(''),
    search: tsvector('search').generatedAlwaysAs(sql`to_tsvector('english', body_text)`),
    forwardedFromId: uuid('forwarded_from_id'),
    /**
     * Copy of the forwarded message taken at forward time, so readers of the
     * target channel never need access to the source channel.
     */
    forwardSnapshot: jsonb('forward_snapshot').$type<{
      channelId: string
      authorId: string | null
      bodyText: string
      createdAt: string
    }>(),
    replyCount: integer('reply_count').notNull().default(0),
    lastReplyAt: ts('last_reply_at'),
    replyUserIds: uuid('reply_user_ids').array().notNull().default(sql`'{}'::uuid[]`),
    clientId: text('client_id'),
    createdAt: createdAt(),
    editedAt: ts('edited_at'),
    deletedAt: ts('deleted_at'),
  },
  (t) => [
    index('messages_channel_top_idx')
      .on(t.channelId, t.id.desc())
      .where(sql`${t.parentId} is null`),
    index('messages_parent_idx').on(t.parentId, t.id).where(sql`${t.parentId} is not null`),
    index('messages_search_idx').using('gin', t.search),
    index('messages_org_author_idx').on(t.orgId, t.authorId, t.id.desc()),
  ],
)

export const reactions = pgTable(
  'reactions',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    emoji: text('emoji').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId, t.emoji] })],
)

export const mentions = pgTable(
  'mentions',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    channelId: uuid('channel_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.userId] }),
    index('mentions_user_idx').on(t.userId, t.orgId, t.messageId.desc()),
  ],
)

export const files = pgTable(
  'files',
  {
    id: pk(),
    orgId: orgRef(),
    uploaderId: uuid('uploader_id').references(() => users.id, { onDelete: 'set null' }),
    storageKey: text('storage_key').notNull(),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    size: bigint('size', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    width: integer('width'),
    height: integer('height'),
    /** An image with more than one frame (GIF or WebP). */
    animated: boolean('animated').notNull().default(false),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'set null' }),
    purpose: text('purpose', {
      enum: ['attachment', 'avatar', 'logo', 'emoji', 'sound', 'banner', 'cosmetic'],
    })
      .notNull()
      .default('attachment'),
    createdAt: createdAt(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [
    index('files_channel_idx').on(t.channelId, t.id.desc()),
    index('files_message_idx').on(t.messageId),
    index('files_name_trgm').using('gin', sql`${t.name} gin_trgm_ops`),
  ],
)

// ---------------------------------------------------------------------------
// Expressions: custom emoji and soundboard sounds, shared across an org
// ---------------------------------------------------------------------------

/** An org's own emoji, used as `:name:` in messages and reactions. */
export const customEmojis = pgTable(
  'custom_emojis',
  {
    id: pk(),
    orgId: orgRef(),
    name: text('name').notNull(),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    animated: boolean('animated').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('custom_emojis_name_uq').on(t.orgId, t.name)],
)

/** A short clip anyone in a voice room can play for everyone. */
export const soundboardSounds = pgTable(
  'soundboard_sounds',
  {
    id: pk(),
    orgId: orgRef(),
    name: text('name').notNull(),
    emoji: text('emoji'),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    /** 0–100, applied on playback. */
    volume: integer('volume').notNull().default(100),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('soundboard_sounds_org_idx').on(t.orgId, t.id)],
)

export const bookmarks = pgTable(
  'bookmarks',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.messageId] }),
    index('bookmarks_user_idx').on(t.userId, t.orgId),
  ],
)

export const pins = pgTable(
  'pins',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    pinnedBy: uuid('pinned_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.messageId] })],
)

export const drafts = pgTable(
  'drafts',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    bodyJson: jsonb('body_json').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('drafts_target_uq').on(
      t.userId,
      t.channelId,
      sql`coalesce(${t.parentId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
  ],
)

export const scheduledMessages = pgTable(
  'scheduled_messages',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bodyJson: jsonb('body_json').notNull(),
    sendAt: ts('send_at').notNull(),
    status: text('status', { enum: ['pending', 'sent', 'failed', 'canceled'] })
      .notNull()
      .default('pending'),
    sentMessageId: uuid('sent_message_id'),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [
    index('scheduled_due_idx').on(t.sendAt).where(sql`${t.status} = 'pending'`),
    index('scheduled_author_idx').on(t.authorId, t.orgId),
  ],
)

// ---------------------------------------------------------------------------
// Presence and notifications
// ---------------------------------------------------------------------------

export const presence = pgTable('presence', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** Manually chosen status. Online/offline is derived from live connections. */
  status: text('status', { enum: ['active', 'away', 'dnd'] })
    .notNull()
    .default('active'),
  statusText: text('status_text'),
  statusEmoji: text('status_emoji'),
  statusExpiresAt: ts('status_expires_at'),
  lastActiveAt: ts('last_active_at'),
})

export const notifications = pgTable(
  'notifications',
  {
    id: pk(),
    orgId: orgRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'cascade' }),
    threadId: uuid('thread_id'),
    title: text('title').notNull(),
    preview: text('preview').notNull().default(''),
    groupKey: text('group_key').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    readAt: ts('read_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_user_idx').on(t.userId, t.orgId, t.id.desc()),
    index('notifications_unread_idx').on(t.userId, t.orgId).where(sql`${t.readAt} is null`),
  ],
)

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    directMessages: boolean('direct_messages').notNull().default(true),
    mentions: boolean('mentions').notNull().default(true),
    threadReplies: boolean('thread_replies').notNull().default(true),
    channelActivity: boolean('channel_activity').notNull().default(false),
    announcements: boolean('announcements').notNull().default(true),
    emailDigest: boolean('email_digest').notNull().default(false),
    /** Email a summary of mentions, DMs and replies that arrive while you're offline. */
    emailOffline: boolean('email_offline').notNull().default(true),
    lastOfflineEmailAt: ts('last_offline_email_at'),
    lastDigestAt: ts('last_digest_at'),
    muteAll: boolean('mute_all').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.userId, t.orgId] })],
)

// ---------------------------------------------------------------------------
// Voice & Meet (schema only in this stage; see docs/ARCHITECTURE.md)
// ---------------------------------------------------------------------------

export const calls = pgTable(
  'calls',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'set null' }),
    kind: text('kind', { enum: ['direct', 'group'] }).notNull(),
    status: text('status', {
      enum: ['ringing', 'active', 'ended', 'missed', 'rejected'],
    }).notNull(),
    providerRoom: text('provider_room').notNull(),
    startedBy: uuid('started_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    answeredAt: ts('answered_at'),
    endedAt: ts('ended_at'),
  },
  (t) => [index('calls_org_idx').on(t.orgId, t.id.desc())],
)

export const callParticipants = pgTable(
  'call_participants',
  {
    callId: uuid('call_id')
      .notNull()
      .references(() => calls.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    status: text('status', { enum: ['invited', 'joined', 'left', 'declined'] }).notNull(),
    joinedAt: ts('joined_at'),
    leftAt: ts('left_at'),
  },
  (t) => [primaryKey({ columns: [t.callId, t.userId] })],
)

/** One persistent voice room per channel. People drop in and out; nobody is rung. */
export const voiceRooms = pgTable(
  'voice_rooms',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    providerRoom: text('provider_room').notNull(),
    /** `open`: everyone can talk. `stage`: only speakers talk; listeners raise a hand. */
    mode: text('mode', { enum: ['open', 'stage'] })
      .notNull()
      .default('open'),
    /** Extra moderators besides channel owners/admins and org admins. */
    moderatorIds: uuid('moderator_ids').array().notNull().default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('voice_rooms_channel_uq').on(t.channelId)],
)

export const voiceRoomParticipants = pgTable(
  'voice_room_participants',
  {
    roomId: uuid('room_id')
      .notNull()
      .references(() => voiceRooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    role: text('role', { enum: ['speaker', 'listener'] }).notNull(),
    handRaised: boolean('hand_raised').notNull().default(false),
    joinedAt: ts('joined_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.userId] }),
    index('voice_room_participants_user_idx').on(t.userId),
  ],
)

export const meetings = pgTable(
  'meetings',
  {
    id: pk(),
    orgId: orgRef(),
    code: text('code').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    durationMinutes: integer('duration_minutes').notNull().default(30),
    hostId: uuid('host_id').references(() => users.id, { onDelete: 'set null' }),
    coHostIds: uuid('co_host_ids').array().notNull().default(sql`'{}'::uuid[]`),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'set null' }),
    waitingRoom: boolean('waiting_room').notNull().default(true),
    /** Lets people without a WickyChat account ask to join through the meeting's guest link. */
    guestAccess: boolean('guest_access').notNull().default(false),
    scheduledFor: ts('scheduled_for'),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
    providerRoom: text('provider_room').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('meetings_code_uq').on(t.code),
    index('meetings_org_idx').on(t.orgId, t.id.desc()),
  ],
)

export const meetingParticipants = pgTable(
  'meeting_participants',
  {
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => meetings.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    role: text('role', { enum: ['host', 'co_host', 'participant'] }).notNull(),
    status: text('status', {
      enum: ['invited', 'waiting', 'joined', 'left', 'removed', 'denied'],
    }).notNull(),
    joinedAt: ts('joined_at'),
    leftAt: ts('left_at'),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.userId] })],
)

/**
 * Meeting transcript, built from live captions. Each speaker's own browser
 * transcribes only their voice, and only after they turn captions on.
 */
export const meetingTranscriptSegments = pgTable(
  'meeting_transcript_segments',
  {
    id: pk(),
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => meetings.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    speakerId: uuid('speaker_id').references(() => users.id, { onDelete: 'set null' }),
    speakerName: text('speaker_name').notNull(),
    text: text('text').notNull(),
    spokenAt: ts('spoken_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('meeting_transcript_meeting_idx').on(t.meetingId, t.spokenAt)],
)

/** Claude's notes for a meeting, written from its transcript. Readable by attendees. */
export const meetingNotes = pgTable('meeting_notes', {
  meetingId: uuid('meeting_id')
    .primaryKey()
    .references(() => meetings.id, { onDelete: 'cascade' }),
  orgId: orgRef(),
  summary: text('summary').notNull(),
  /** Transcript lines the notes were written from, to tell when they're out of date. */
  transcriptLines: integer('transcript_lines').notNull(),
  /** Who asked for them; null when written automatically after the meeting ended. */
  generatedBy: uuid('generated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

/** People without a WickyChat account who asked to join a meeting through its guest link. */
export const meetingGuests = pgTable(
  'meeting_guests',
  {
    id: pk(),
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => meetings.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    name: text('name').notNull(),
    status: text('status', { enum: ['waiting', 'admitted', 'joined', 'left', 'denied', 'removed'] })
      .notNull()
      .default('waiting'),
    createdAt: createdAt(),
    joinedAt: ts('joined_at'),
    leftAt: ts('left_at'),
  },
  (t) => [index('meeting_guests_meeting_idx').on(t.meetingId)],
)

// ---------------------------------------------------------------------------
// Integrations, bots and AI
// ---------------------------------------------------------------------------

export const integrations = pgTable(
  'integrations',
  {
    id: pk(),
    orgId: orgRef(),
    kind: text('kind', {
      enum: ['incoming_webhook', 'outgoing_webhook', 'github', 'bot', 'plugin'],
    }).notNull(),
    name: text('name').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
    botUserId: uuid('bot_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Non-secret configuration (event list, target URL, channel filter...). */
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    /** Hash of the incoming-webhook URL token, for lookup without storing the token. */
    tokenHash: text('token_hash'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('integrations_org_idx').on(t.orgId),
    uniqueIndex('integrations_token_uq').on(t.tokenHash).where(sql`${t.tokenHash} is not null`),
  ],
)

/** Secrets encrypted with AES-256-GCM. The key never touches the database. */
export const integrationCredentials = pgTable('integration_credentials', {
  id: pk(),
  orgId: orgRef(),
  integrationId: uuid('integration_id').references(() => integrations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  ciphertext: text('ciphertext').notNull(),
  iv: text('iv').notNull(),
  tag: text('tag').notNull(),
  keyVersion: integer('key_version').notNull().default(1),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  rotatedAt: ts('rotated_at'),
})

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: pk(),
    orgId: orgRef(),
    integrationId: uuid('integration_id')
      .notNull()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    payload: jsonb('payload').notNull(),
    status: text('status', { enum: ['pending', 'delivered', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    responseStatus: integer('response_status'),
    createdAt: createdAt(),
    deliveredAt: ts('delivered_at'),
  },
  (t) => [index('webhook_deliveries_integration_idx').on(t.integrationId, t.id.desc())],
)

export const aiProviders = pgTable('ai_providers', {
  id: pk(),
  orgId: orgRef(),
  provider: text('provider', { enum: ['anthropic', 'openai'] }).notNull(),
  model: text('model').notNull(),
  credentialId: uuid('credential_id').references(() => integrationCredentials.id, {
    onDelete: 'set null',
  }),
  enabled: boolean('enabled').notNull().default(false),
  /** Explicit admin authorization to send org data to this provider. */
  dataAccessConsentAt: ts('data_access_consent_at'),
  consentedBy: uuid('consented_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
})

// ---------------------------------------------------------------------------
// Audit & jobs
// ---------------------------------------------------------------------------

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: pk(),
    orgId: orgRef(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ip: text('ip'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_logs_org_idx').on(t.orgId, t.id.desc())],
)

/** WickyChat: Wicky Coins ledger. Positive amounts are earned, negative are spent or lost. */
export const coinTransactions = pgTable(
  'coin_transactions',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    /** daily | message | swear | purchase | gift */
    reason: text('reason').notNull(),
    /** What it was for, e.g. the decoration id that was bought. */
    ref: text('ref'),
    createdAt: createdAt(),
  },
  (t) => [index('coin_transactions_user_idx').on(t.userId, t.id.desc())],
)

/** WickyChat: items someone wants, shown on their profile so friends can gift them. */
export const wishlist = pgTable(
  'wishlist',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
)

/** WickyChat: achievements whose coin reward someone has claimed. */
export const achievementClaims = pgTable(
  'achievement_claims',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    achievementId: text('achievement_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.achievementId] })],
)

/** WickyChat: avatar decorations someone owns. */
export const userItems = pgTable(
  'user_items',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** A built-in decoration id, or `u:<cosmetic id>` for one a student made. */
    itemId: text('item_id').notNull(),
    /** Who bought it for them, if it was a gift. */
    giftedBy: uuid('gifted_by').references(() => users.id, { onDelete: 'set null' }),
    /** Copy number of a limited cosmetic (#3 of 20). Moves with the item. */
    serial: integer('serial'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
)

/**
 * WickyChat: avatar decorations made by students. A teacher approves each one before it
 * can be sold in the Shop. Approved cosmetics can't be changed, so what people bought stays
 * the same.
 */
export const cosmetics = pgTable(
  'cosmetics',
  {
    id: pk(),
    orgId: orgRef(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    price: integer('price').notNull(),
    /** decoration | theme */
    kind: text('kind').notNull().default('decoration'),
    /** Theme CSS, already cleaned by sanitizeThemeCss (themes only). */
    css: text('css'),
    live: text('live'),
    spec: jsonb('spec'),
    /** Image drawn around the whole avatar (transparent in the middle). */
    frameFileId: uuid('frame_file_id').references(() => files.id, { onDelete: 'set null' }),
    /** Small image perched on the avatar, at `stickerPosition`. */
    stickerFileId: uuid('sticker_file_id').references(() => files.id, { onDelete: 'set null' }),
    stickerPosition: text('sticker_position').notNull().default('tr'),
    /** pending | approved | rejected */
    status: text('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: ts('reviewed_at'),
    sales: integer('sales').notNull().default(0),
    /** public (sold in the Shop) | private (only the creator and people they give copies to) */
    visibility: text('visibility').notNull().default('public'),
    /** Limited: how many copies can ever exist. Null = unlimited. */
    stock: integer('stock'),
    /** On the Stock Market: price goes up as people buy and down as they sell. */
    dynamic: boolean('dynamic').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('cosmetics_org_status_idx').on(t.orgId, t.status, t.id.desc()),
    index('cosmetics_creator_idx').on(t.creatorId),
  ],
)

/**
 * WickyChat: every time the swear filter hides words in something a person posts.
 * Only org admins (teachers) can read these, in Settings → Rule breakers.
 */
export const moderationEvents = pgTable(
  'moderation_events',
  {
    id: pk(),
    orgId: orgRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'set null' }),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'set null' }),
    /** What was caught. Only `swear` today. */
    kind: text('kind').notNull().default('swear'),
    /** Where it was caught: a new message, an edit, or a scheduled message. */
    source: text('source').notNull(),
    /** The words the filter hid, as typed. */
    words: text('words').array().notNull().default(sql`'{}'::text[]`),
    /** The text before censoring (capped), so teachers can see context. */
    original: text('original').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [
    index('moderation_events_org_idx').on(t.orgId, t.id.desc()),
    index('moderation_events_user_idx').on(t.orgId, t.userId, t.id.desc()),
  ],
)

/** Minimal durable job queue, drained by `/internal/cron/tick` and an in-process poller. */
export const jobs = pgTable(
  'jobs',
  {
    id: pk(),
    kind: text('kind').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    runAt: ts('run_at').notNull().defaultNow(),
    status: text('status', { enum: ['pending', 'running', 'done', 'failed'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    lockedAt: ts('locked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('jobs_due_idx').on(t.runAt).where(sql`${t.status} = 'pending'`)],
)

// ---------------------------------------------------------------------------
// Connected apps (WickyChat MCP server): OAuth clients, authorization codes and tokens
// ---------------------------------------------------------------------------

/** OAuth clients registered dynamically (RFC 7591), e.g. Claude. Public clients only (PKCE). */
export const oauthClients = pgTable('oauth_clients', {
  id: pk(),
  /** Public client_id handed to the client. */
  clientId: text('client_id').notNull().unique(),
  name: text('name').notNull(),
  redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
  createdAt: createdAt(),
})

/** Short-lived, single-use authorization codes. */
export const oauthCodes = pgTable('oauth_codes', {
  id: pk(),
  codeHash: text('code_hash').notNull().unique(),
  clientId: text('client_id').notNull(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  orgId: orgRef(),
  scopes: jsonb('scopes').$type<string[]>().notNull(),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: createdAt(),
})

/**
 * Bearer tokens for the API surface used by connected apps. Each one acts as one
 * person in one organization, limited to its scopes. OAuth grants carry a client
 * id and a refresh token; personal tokens don't.
 */
export const accessTokens = pgTable(
  'access_tokens',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    clientId: text('client_id'),
    name: text('name').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: ts('expires_at'),
    refreshHash: text('refresh_hash').unique(),
    refreshExpiresAt: ts('refresh_expires_at'),
    lastUsedAt: ts('last_used_at'),
    revokedAt: ts('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('access_tokens_user_idx').on(t.userId, t.orgId)],
)

// ---------------------------------------------------------------------------
// Billing (Paddle): one row per organization
// ---------------------------------------------------------------------------

export const billingAccounts = pgTable('billing_accounts', {
  orgId: uuid('org_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  /** Normalized subscription status; `trialing` without a subscription is WickyChat's own trial. */
  status: text('status')
    .$type<'trialing' | 'active' | 'past_due' | 'paused' | 'canceled'>()
    .notNull()
    .default('trialing'),
  trialEndsAt: ts('trial_ends_at').notNull(),
  /** Which payment provider holds the subscription. */
  provider: text('provider').$type<'paddle' | 'paypal'>(),
  /** The provider's customer (Paddle) or payer (PayPal) ID. */
  customerId: text('customer_id'),
  /** The provider's subscription ID. */
  subscriptionId: text('subscription_id').unique(),
  /** The provider's price (Paddle) or plan (PayPal) ID. */
  priceId: text('price_id'),
  interval: text('interval').$type<'month' | 'year'>(),
  /** Seats the provider is billing for. */
  seats: integer('seats'),
  currentPeriodEnd: ts('current_period_end'),
  /** Set when a cancellation is scheduled for the end of the period. */
  cancelAt: ts('cancel_at'),
  /** occurred_at of the last applied webhook, so out-of-order events don't roll state back. */
  lastEventAt: ts('last_event_at'),
  /** Trial emails to the workspace's owners and admins, so each goes out once. */
  trialStartedEmailAt: ts('trial_started_email_at'),
  trialEndingEmailAt: ts('trial_ending_email_at'),
  trialEndedEmailAt: ts('trial_ended_email_at'),
  /** A promo code an admin applied (e.g. PH10P), used at checkout while it's valid. */
  promoCode: text('promo_code'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
})

// ---------------------------------------------------------------------------
// Plugins: apps that run on their developer's servers and talk to WickyChat over
// signed HTTPS. Installs are `integrations` rows of kind "plugin".
// ---------------------------------------------------------------------------

export interface PluginManifest {
  /** All WickyChat → plugin calls go to {baseUrl}/quid/{verify,install,command,events}. */
  baseUrl: string
  commands: { name: string; description: string; usage?: string }[]
  events: 'message.created'[]
}

export interface PluginCheck {
  id: string
  label: string
  status: 'passed' | 'failed' | 'skipped'
  detail?: string
}

export const plugins = pgTable(
  'plugins',
  {
    id: pk(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    tagline: text('tagline').notNull(),
    description: text('description').notNull().default(''),
    developerName: text('developer_name').notNull(),
    developerEmail: text('developer_email').notNull(),
    homepageUrl: text('homepage_url'),
    /** Storage key of the icon, copied in (and checked) at submission. */
    iconKey: text('icon_key'),
    manifest: jsonb('manifest').$type<PluginManifest>().notNull(),
    /**
     * pending: checks running or failed · unverified: passed automatic checks (community)
     * · verified: reviewed by the WickyChat team · suspended / rejected: unavailable.
     */
    status: text('status')
      .$type<'pending' | 'unverified' | 'verified' | 'suspended' | 'rejected'>()
      .notNull()
      .default('pending'),
    checks: jsonb('checks').$type<PluginCheck[]>().notNull().default([]),
    /** Set for private plugins: only this workspace can see and install it. */
    privateOrgId: uuid('private_org_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'set null' }),
    /** Made and hosted by WickyChat (apps/plugins); listed from OFFICIAL_PLUGINS. */
    official: boolean('official').notNull().default(false),
    /** Signing secret shared with the developer (encrypted). */
    secretCiphertext: text('secret_ciphertext').notNull(),
    secretIv: text('secret_iv').notNull(),
    secretTag: text('secret_tag').notNull(),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: ts('reviewed_at'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('plugins_status_idx').on(t.status),
    index('plugins_private_org_idx').on(t.privateOrgId),
  ],
)

// ---------------------------------------------------------------------------
// Productivity: canvases, tasks, reminders and workflows
// ---------------------------------------------------------------------------

/** A shared document inside a channel (notes, agendas, specs). */
export const canvases = pgTable(
  'canvases',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** A document (rich text) or a whiteboard (Excalidraw scene). */
    kind: text('kind', { enum: ['doc', 'whiteboard'] })
      .notNull()
      .default('doc'),
    bodyJson: jsonb('body_json').notNull(),
    bodyText: text('body_text').notNull().default(''),
    /** Whiteboards: the scene's elements, merged per element by version. */
    scene: jsonb('scene').$type<Record<string, unknown>[]>(),
    /** Bumped on every save; a save must name the version it edited. */
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('canvases_channel_idx').on(t.channelId).where(sql`${t.deletedAt} is null`)],
)

export const tasks = pgTable(
  'tasks',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    /** The message it was made from, if any. */
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    notes: text('notes').notNull().default(''),
    status: text('status', { enum: ['todo', 'doing', 'done'] })
      .notNull()
      .default('todo'),
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    dueAt: ts('due_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    completedAt: ts('completed_at'),
    /** When the "due soon" notification went out. */
    dueNotifiedAt: ts('due_notified_at'),
  },
  (t) => [
    index('tasks_channel_idx').on(t.channelId, t.status),
    index('tasks_assignee_idx').on(t.assigneeId, t.orgId),
  ],
)

/** "Remind me": about a message, or about anything (/remind). */
export const reminders = pgTable(
  'reminders',
  {
    id: pk(),
    orgId: orgRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    text: text('text').notNull().default(''),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'cascade' }),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
    dueAt: ts('due_at').notNull(),
    sentAt: ts('sent_at'),
    doneAt: ts('done_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('reminders_due_idx').on(t.dueAt).where(sql`${t.sentAt} is null`),
    index('reminders_user_idx').on(t.userId, t.orgId),
  ],
)

export type WorkflowTrigger =
  | { type: 'shortcut'; channelId: string }
  | { type: 'channel_join'; channelId: string }
  | { type: 'workspace_join' }
  | { type: 'schedule'; channelId: string; time: string; days: number[]; timezone: string }
  | { type: 'keyword'; channelId: string; keyword: string }

export interface WorkflowFormField {
  id: string
  label: string
  kind: 'text' | 'long' | 'select'
  options?: string[]
  required: boolean
}

export type WorkflowStep =
  | { id: string; type: 'message'; channelId: string; text: string }
  | { id: string; type: 'dm'; to: 'trigger_user' | string; text: string }
  | {
      id: string
      type: 'task'
      channelId: string
      title: string
      assignee: 'trigger_user' | string | null
      dueInDays: number | null
    }

/** No-code automations: a trigger, an optional form, and steps. */
export const workflows = pgTable(
  'workflows',
  {
    id: pk(),
    orgId: orgRef(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    emoji: text('emoji').notNull().default('⚡'),
    enabled: boolean('enabled').notNull().default(true),
    trigger: jsonb('trigger').$type<WorkflowTrigger>().notNull(),
    form: jsonb('form').$type<WorkflowFormField[]>().notNull().default([]),
    steps: jsonb('steps').$type<WorkflowStep[]>().notNull().default([]),
    /** The bot that posts the workflow's messages, named after it. */
    botUserId: uuid('bot_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    runCount: integer('run_count').notNull().default(0),
    lastRunAt: ts('last_run_at'),
    lastError: text('last_error'),
    /** For schedules: the last local date (YYYY-MM-DD) it ran, so it runs once a day. */
    lastScheduledDate: text('last_scheduled_date'),
  },
  (t) => [index('workflows_org_idx').on(t.orgId)],
)

/** WickyChat: a student reports a message to the teachers. */
export const messageReports = pgTable(
  'message_reports',
  {
    id: pk(),
    orgId: orgRef(),
    messageId: uuid('message_id').references(() => messages.id, { onDelete: 'set null' }),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'set null' }),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason').notNull(),
    note: text('note').notNull().default(''),
    /** Copy of the message text when it was reported (it may be edited or deleted later). */
    excerpt: text('excerpt').notNull().default(''),
    /** open | resolved | dismissed */
    status: text('status').notNull().default('open'),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: ts('resolved_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('message_reports_org_idx').on(t.orgId, t.status, t.id.desc()),
    uniqueIndex('message_reports_once_uq').on(t.messageId, t.reporterId),
  ],
)

/** WickyChat: badges a teacher gives by hand ("Teacher's pick"). Others are worked out live. */
export const userBadges = pgTable(
  'user_badges',
  {
    id: pk(),
    orgId: orgRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    badge: text('badge').notNull(),
    note: text('note').notNull().default(''),
    awardedBy: uuid('awarded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('user_badges_uq').on(t.orgId, t.userId, t.badge)],
)

/** WickyChat: items people put up for resale in the Marketplace. */
export const marketListings = pgTable(
  'market_listings',
  {
    id: pk(),
    orgId: orgRef(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    price: integer('price').notNull(),
    /** open | sold | cancelled */
    status: text('status').notNull().default('open'),
    buyerId: uuid('buyer_id').references(() => users.id, { onDelete: 'set null' }),
    soldAt: ts('sold_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('market_listings_org_idx').on(t.orgId, t.status, t.id.desc()),
    uniqueIndex('market_listings_open_uq')
      .on(t.sellerId, t.itemId)
      .where(sql`${t.status} = 'open'`),
  ],
)

/** WickyChat: a poll or quiz posted as a message. */
export const polls = pgTable(
  'polls',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    creatorId: uuid('creator_id').references(() => users.id, { onDelete: 'set null' }),
    /** poll | quiz */
    kind: text('kind').notNull().default('poll'),
    question: text('question').notNull(),
    options: jsonb('options').$type<{ id: string; text: string }[]>().notNull(),
    /** Quizzes: the right answer. Hidden from students until they answer. */
    correctOptionId: text('correct_option_id'),
    multiple: boolean('multiple').notNull().default(false),
    anonymous: boolean('anonymous').notNull().default(false),
    /** Coins for taking part (polls) or for the right answer (quizzes). */
    reward: integer('reward').notNull().default(0),
    closesAt: ts('closes_at'),
    closedAt: ts('closed_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('polls_message_uq').on(t.messageId)],
)

export const pollVotes = pgTable(
  'poll_votes',
  {
    pollId: uuid('poll_id')
      .notNull()
      .references(() => polls.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    optionId: text('option_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.pollId, t.userId, t.optionId] })],
)

/** WickyChat: crates (mystery boxes) someone owns. Unopened until `openedAt`. */
export const userCrates = pgTable(
  'user_crates',
  {
    id: pk(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Crate kind (CRATES in @quid/shared). */
    crateId: text('crate_id').notNull(),
    giftedBy: uuid('gifted_by').references(() => users.id, { onDelete: 'set null' }),
    openedAt: ts('opened_at'),
    /** What it gave: { tier, item } or { tier, coins }. */
    result: jsonb('result').$type<{ tier: string; item?: string; coins?: number }>(),
    createdAt: createdAt(),
  },
  (t) => [index('user_crates_user_idx').on(t.userId, t.openedAt)],
)

/** WickyChat: a trade offer between two people. Nothing moves until `to` accepts. */
export const trades = pgTable(
  'trades',
  {
    id: pk(),
    orgId: orgRef(),
    fromId: uuid('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toId: uuid('to_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    give: jsonb('give').$type<{ items: string[]; crates: string[]; coins: number }>().notNull(),
    get: jsonb('get').$type<{ items: string[]; crates: string[]; coins: number }>().notNull(),
    note: text('note').notNull().default(''),
    /** pending | accepted | declined | cancelled | failed */
    status: text('status').notNull().default('pending'),
    resolvedAt: ts('resolved_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('trades_to_idx').on(t.toId, t.status),
    index('trades_from_idx').on(t.fromId, t.status),
  ],
)

/** WickyChat: loot crates students make from their own cosmetics. */
export const customCrates = pgTable(
  'custom_crates',
  {
    id: pk(),
    orgId: orgRef(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    emoji: text('emoji').notNull().default('📦'),
    description: text('description').notNull().default(''),
    colorA: text('color_a').notNull(),
    colorB: text('color_b').notNull(),
    price: integer('price').notNull(),
    /** [{ item: 'u:<cosmetic id>', tier }] */
    drops: jsonb('drops').$type<{ item: string; tier: string }[]>().notNull(),
    /** active | removed */
    status: text('status').notNull().default('active'),
    sales: integer('sales').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('custom_crates_org_idx').on(t.orgId, t.status)],
)

/** WickyChat: item bundles students make. */
export const customBundles = pgTable(
  'custom_bundles',
  {
    id: pk(),
    orgId: orgRef(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    emoji: text('emoji').notNull().default('🎁'),
    description: text('description').notNull().default(''),
    colorA: text('color_a').notNull(),
    colorB: text('color_b').notNull(),
    price: integer('price').notNull(),
    /** Item ids: built-in or `u:<cosmetic id>`. */
    items: jsonb('items').$type<string[]>().notNull(),
    /** active | removed */
    status: text('status').notNull().default('active'),
    sales: integer('sales').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('custom_bundles_org_idx').on(t.orgId, t.status)],
)

/**
 * WickyChat: an item up for auction. It's taken out of the seller's things while it runs;
 * the top bid's coins are held, and the previous bidder gets theirs back when outbid.
 */
export const auctions = pgTable(
  'auctions',
  {
    id: pk(),
    orgId: orgRef(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    serial: integer('serial'),
    startPrice: integer('start_price').notNull(),
    topBid: integer('top_bid'),
    topBidderId: uuid('top_bidder_id').references(() => users.id, { onDelete: 'set null' }),
    bids: integer('bids').notNull().default(0),
    endsAt: ts('ends_at').notNull(),
    /** open | sold | unsold | cancelled */
    status: text('status').notNull().default('open'),
    createdAt: createdAt(),
  },
  (t) => [
    index('auctions_org_idx').on(t.orgId, t.status),
    index('auctions_due_idx').on(t.status, t.endsAt),
  ],
)

/**
 * WickyChat Stock Market: how many copies of an item (or shares of a person, `p:<user id>`)
 * have been bought and not sold back, per school. The price follows from this.
 */
export const marketSupply = pgTable(
  'market_supply',
  {
    orgId: orgRef(),
    key: text('key').notNull(),
    supply: integer('supply').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.key] })],
)

/** WickyChat: extra copies of an item someone holds as an investment. */
export const holdings = pgTable(
  'holdings',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    qty: integer('qty').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
)

/** WickyChat: shares someone holds in a person. They earn when that person earns coins. */
export const personShares = pgTable(
  'person_shares',
  {
    holderId: uuid('holder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    orgId: orgRef(),
    qty: integer('qty').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.holderId, t.targetId] }),
    index('person_shares_target_idx').on(t.targetId),
  ],
)

/** WickyChat: price history for the Stock Market charts. */
export const priceTicks = pgTable(
  'price_ticks',
  {
    id: pk(),
    orgId: orgRef(),
    key: text('key').notNull(),
    price: integer('price').notNull(),
    at: createdAt(),
  },
  (t) => [index('price_ticks_key_idx').on(t.orgId, t.key, t.at)],
)

/** WickyChat: a coinflip duel posted in chat. Both sides' coins are held until it's flipped. */
export const duels = pgTable(
  'duels',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    challengerId: uuid('challenger_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    opponentId: uuid('opponent_id').references(() => users.id, { onDelete: 'cascade' }),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    amount: integer('amount').notNull(),
    side: text('side').notNull(),
    result: text('result'),
    winnerId: uuid('winner_id').references(() => users.id, { onDelete: 'set null' }),
    /** open | done | expired | cancelled */
    status: text('status').notNull().default('open'),
    expiresAt: ts('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('duels_message_uq').on(t.messageId)],
)

/** WickyChat: a sticker pack a student made. A teacher approves it before it's sold. */
export const stickerPacks = pgTable(
  'sticker_packs',
  {
    id: pk(),
    orgId: orgRef(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    price: integer('price').notNull(),
    /** pending | approved | rejected */
    status: text('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    sales: integer('sales').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('sticker_packs_org_idx').on(t.orgId, t.status)],
)

export const stickers = pgTable(
  'stickers',
  {
    id: pk(),
    packId: uuid('pack_id')
      .notNull()
      .references(() => stickerPacks.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('stickers_pack_idx').on(t.packId)],
)

/** WickyChat: sticker packs someone owns (`b:<id>` built-in or a student pack's id). */
export const userStickerPacks = pgTable(
  'user_sticker_packs',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    packKey: text('pack_key').notNull(),
    giftedBy: uuid('gifted_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.packKey] })],
)

/** WickyChat: the sticker a message is. */
export const messageStickers = pgTable('message_stickers', {
  messageId: uuid('message_id')
    .primaryKey()
    .references(() => messages.id, { onDelete: 'cascade' }),
  stickerKey: text('sticker_key').notNull(),
})

/**
 * WickyChat data log: every change to the economy (coins, items, crates, trades, auctions,
 * the Stock Market, duels, stickers, cosmetics...), written by database triggers so nothing
 * that changes these tables can skip it. Append-only; there's no screen for it.
 * See migration 0038_data_log_triggers.
 */
export const dataLog = pgTable(
  'data_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: ts('at').notNull().defaultNow(),
    /** Table that changed. */
    tbl: text('tbl').notNull(),
    /** INSERT | UPDATE | DELETE */
    op: text('op').notNull(),
    /** The person it's about, when there is one. */
    userId: text('user_id'),
    /** Row before and after (null for inserts / deletes). */
    old: jsonb('old'),
    new: jsonb('new'),
  },
  (t) => [index('data_log_tbl_idx').on(t.tbl, t.at), index('data_log_user_idx').on(t.userId, t.at)],
)

/** WickyChat: daily quest rewards someone has claimed (`bonus` = all 3 done). */
export const questClaims = pgTable(
  'quest_claims',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    questId: text('quest_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day, t.questId] })],
)

/** WickyChat Class vs Class: weeks whose rewards have been handed out. */
export const classWarWeeks = pgTable(
  'class_war_weeks',
  {
    orgId: orgRef(),
    week: text('week').notNull(),
    results: jsonb('results')
      .$type<{ channelId: string; name: string; score: number; place: number }[]>()
      .notNull(),
    settledAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.week] })],
)

/** WickyChat: official artists (students a teacher approved to take art requests). */
export const artists = pgTable(
  'artists',
  {
    orgId: orgRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** pending | approved | rejected | revoked */
    status: text('status').notNull().default('pending'),
    bio: text('bio').notNull().default(''),
    open: boolean('open').notNull().default(true),
    minPrice: integer('min_price').notNull().default(50),
    featured: uuid('featured').array().notNull().default(sql`'{}'::uuid[]`),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] })],
)

/** WickyChat: a request for custom art. The offer's coins are held until it's done. */
export const commissions = pgTable(
  'commissions',
  {
    id: pk(),
    orgId: orgRef(),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    artistId: uuid('artist_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    description: text('description').notNull(),
    offer: integer('offer').notNull(),
    /** requested | accepted | delivered | declined | cancelled */
    status: text('status').notNull().default('requested'),
    note: text('note').notNull().default(''),
    itemId: text('item_id'),
    acceptedAt: ts('accepted_at'),
    deliveredAt: ts('delivered_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('commissions_artist_idx').on(t.artistId, t.status),
    index('commissions_requester_idx').on(t.requesterId, t.status),
  ],
)

/** WickyChat: a question with coins on it. The asker picks the best reply, who wins them. */
export const bounties = pgTable(
  'bounties',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    askerId: uuid('asker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    /** open | awarded | cancelled */
    status: text('status').notNull().default('open'),
    winnerId: uuid('winner_id').references(() => users.id, { onDelete: 'set null' }),
    answerMessageId: uuid('answer_message_id'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('bounties_message_uq').on(t.messageId)],
)

/** WickyChat: today's trivia answers. */
export const triviaAnswers = pgTable(
  'trivia_answers',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    picked: integer('picked').notNull(),
    correct: boolean('correct').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
)

export const calendarEvents = pgTable(
  'calendar_events',
  {
    id: pk(),
    orgId: orgRef(),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    kind: text('kind', { enum: ['event', 'homework', 'test', 'personal'] })
      .notNull()
      .default('event'),
    title: text('title').notNull(),
    notes: text('notes').notNull().default(''),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at'),
    allDay: boolean('all_day').notNull().default(false),
    remindedAt: ts('reminded_at'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('calendar_events_org_idx').on(t.orgId, t.startsAt),
    index('calendar_events_channel_idx').on(t.channelId, t.startsAt),
    index('calendar_events_due_idx').on(t.startsAt).where(sql`${t.remindedAt} is null`),
  ],
)

export const calendarEventDone = pgTable(
  'calendar_event_done',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => calendarEvents.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    doneAt: ts('done_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
)

export const officeHours = pgTable(
  'office_hours',
  {
    id: pk(),
    orgId: orgRef(),
    teacherId: uuid('teacher_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    weekday: integer('weekday').notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    slotMinutes: integer('slot_minutes').notNull().default(15),
    location: text('location').notNull().default(''),
    online: boolean('online').notNull().default(false),
    note: text('note').notNull().default(''),
    timezone: text('timezone').notNull(),
    skipDates: text('skip_dates').array().notNull().default(sql`'{}'::text[]`),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index('office_hours_teacher_idx').on(t.orgId, t.teacherId)],
)

export const officeHourBookings = pgTable(
  'office_hour_bookings',
  {
    id: pk(),
    orgId: orgRef(),
    officeHourId: uuid('office_hour_id').references(() => officeHours.id, {
      onDelete: 'set null',
    }),
    teacherId: uuid('teacher_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    topic: text('topic').notNull().default(''),
    location: text('location').notNull().default(''),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'set null' }),
    status: text('status', { enum: ['booked', 'cancelled'] })
      .notNull()
      .default('booked'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    remindedAt: ts('reminded_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('office_hour_bookings_slot_uq')
      .on(t.teacherId, t.startsAt)
      .where(sql`${t.status} = 'booked'`),
    index('office_hour_bookings_student_idx').on(t.studentId, t.startsAt),
    index('office_hour_bookings_teacher_idx').on(t.teacherId, t.startsAt),
  ],
)

export const artistFollows = pgTable(
  'artist_follows',
  {
    orgId: orgRef(),
    followerId: uuid('follower_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    artistId: uuid('artist_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.followerId, t.artistId] }),
    index('artist_follows_artist_idx').on(t.artistId),
  ],
)

export const noteAssignments = pgTable(
  'note_assignments',
  {
    id: pk(),
    orgId: orgRef(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    icon: text('icon').notNull().default('pen-to-square'),
    bodyJson: jsonb('body_json').notNull(),
    channelId: uuid('channel_id').references(() => channels.id, { onDelete: 'set null' }),
    dueAt: ts('due_at'),
    createdAt: createdAt(),
  },
  (t) => [index('note_assignments_creator_idx').on(t.orgId, t.createdBy)],
)

export const notes = pgTable(
  'notes',
  {
    id: pk(),
    orgId: orgRef(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id').references(() => noteAssignments.id, {
      onDelete: 'cascade',
    }),
    title: text('title').notNull().default(''),
    icon: text('icon').notNull().default('file-lines'),
    bodyJson: jsonb('body_json').notNull(),
    bodyText: text('body_text').notNull().default(''),
    version: integer('version').notNull().default(1),
    turnedInAt: ts('turned_in_at'),
    grade: text('grade'),
    feedback: text('feedback'),
    gradedBy: uuid('graded_by').references(() => users.id, { onDelete: 'set null' }),
    gradedAt: ts('graded_at'),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('notes_owner_idx').on(t.orgId, t.ownerId),
    uniqueIndex('notes_assignment_owner_uq').on(t.assignmentId, t.ownerId),
  ],
)

export const forumCategories = pgTable(
  'forum_categories',
  {
    id: pk(),
    orgId: orgRef(),
    name: text('name').notNull(),
    emoji: text('emoji').notNull().default('comments'),
    description: text('description').notNull().default(''),
    position: integer('position').notNull().default(0),
    teachersOnly: boolean('teachers_only').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('forum_categories_org_idx').on(t.orgId)],
)

export const forumPosts = pgTable(
  'forum_posts',
  {
    id: pk(),
    orgId: orgRef(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => forumCategories.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    bodyJson: jsonb('body_json').notNull(),
    bodyText: text('body_text').notNull().default(''),
    score: integer('score').notNull().default(0),
    commentCount: integer('comment_count').notNull().default(0),
    pinned: boolean('pinned').notNull().default(false),
    locked: boolean('locked').notNull().default(false),
    bestCommentId: uuid('best_comment_id'),
    lastActivityAt: ts('last_activity_at').notNull().defaultNow(),
    createdAt: createdAt(),
    editedAt: ts('edited_at'),
    deletedAt: ts('deleted_at'),
  },
  (t) => [
    index('forum_posts_org_idx').on(t.orgId, t.lastActivityAt),
    index('forum_posts_category_idx').on(t.categoryId),
  ],
)

export const forumComments = pgTable(
  'forum_comments',
  {
    id: pk(),
    orgId: orgRef(),
    postId: uuid('post_id')
      .notNull()
      .references(() => forumPosts.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    score: integer('score').notNull().default(0),
    createdAt: createdAt(),
    editedAt: ts('edited_at'),
    deletedAt: ts('deleted_at'),
  },
  (t) => [index('forum_comments_post_idx').on(t.postId)],
)

export const forumVotes = pgTable(
  'forum_votes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.targetId] })],
)
