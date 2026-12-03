'use client'
import { useSyncExternalStore } from 'react'

let on = true
const listeners = new Set<() => void>()

export function cosmeticsOn() {
  return on
}

export function setCosmeticsOn(value: boolean) {
  if (value === on) return
  on = value
  for (const l of listeners) l()
}

export function onCosmeticsChange(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function useCosmeticsOn() {
  return useSyncExternalStore(onCosmeticsChange, cosmeticsOn, () => true)
}
