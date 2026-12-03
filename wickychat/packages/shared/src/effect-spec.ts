import { z } from 'zod'

export const EFFECT_MOTIONS = [
  'fall',
  'rise',
  'drift',
  'twinkle',
  'swirl',
  'bounce',
  'zoom',
] as const
export const EFFECT_GLOWS = ['none', 'top', 'bottom', 'edges', 'all'] as const

const glyph = z
  .string()
  .min(1)
  .max(8)
  .regex(/^[^<>"'`\\{}();:]+$/)

export const EFFECT_SPEC = z
  .object({
    particles: z.array(glyph).max(6).default([]),
    images: z.array(z.uuid()).max(4).default([]),
    motion: z.enum(EFFECT_MOTIONS).default('fall'),
    amount: z.number().int().min(3).max(30).default(14),
    size: z.number().int().min(10).max(56).default(20),
    speed: z.number().min(0.4).max(3).default(1),
    glow: z.enum(EFFECT_GLOWS).default('none'),
    tint: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default('#8052ff'),
    overlay: z.uuid().nullable().default(null),
  })
  .refine((s) => s.particles.length || s.images.length || s.overlay || s.glow !== 'none', {
    message: 'Add some emoji, a picture or a glow.',
  })

export type EffectSpec = z.infer<typeof EFFECT_SPEC>

export function parseEffectSpec(raw: unknown): EffectSpec | null {
  const r = EFFECT_SPEC.safeParse(raw)
  return r.success ? r.data : null
}

export function effectSpecFromValue(value: string | null | undefined): EffectSpec | null {
  const m = /^u:[0-9a-f-]{36}\|s:(.+)$/.exec(value ?? '')
  if (!m) return null
  try {
    return parseEffectSpec(JSON.parse(decodeURIComponent(m[1]!)))
  } catch {
    return null
  }
}

export const effectSpecFiles = (s: EffectSpec) => [...s.images, ...(s.overlay ? [s.overlay] : [])]
