// The user's own week plans, kept on this device and synced with the account.

import { notifyChange } from './changes'
import { WEEKDAYS, type MyPlan } from './plan'

const KEY = 'myPlans'
const ID = /^my-[a-z0-9]{1,36}$/
const EXERCISE = /^[a-z0-9-]{1,80}$/

/** A plan read from storage or from the server, cleaned up; undefined if it is not a plan. */
export function cleanPlan(value: unknown): MyPlan | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { name, days } = value as { name?: unknown; days?: unknown }
  if (typeof name !== 'string' || !name.trim() || !days || typeof days !== 'object') return undefined
  const clean: MyPlan = { name: name.trim().slice(0, 40), days: {} }
  // Monday first, so the same plan always has the same text (the sync compares it as text).
  for (const day of WEEKDAYS) {
    const list = (days as Record<string, unknown>)[day]
    if (Array.isArray(list)) {
      const ids = [...new Set(list.filter((id): id is string => typeof id === 'string' && EXERCISE.test(id)))].slice(0, 40)
      if (ids.length) clean.days[day] = ids
    }
  }
  return clean
}

export function myPlans(): Record<string, MyPlan> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    const plans: Record<string, MyPlan> = {}
    for (const [id, value] of Object.entries(raw ?? {})) {
      const plan = ID.test(id) && cleanPlan(value)
      if (plan) plans[id] = plan
    }
    return plans
  } catch {
    return {}
  }
}

export function writeMyPlans(plans: Record<string, MyPlan>) {
  localStorage.setItem(KEY, JSON.stringify(plans))
  notifyChange()
}

export function saveMyPlan(id: string, plan: MyPlan) {
  writeMyPlans({ ...myPlans(), [id]: plan })
}

export function deleteMyPlan(id: string) {
  const plans = myPlans()
  delete plans[id]
  writeMyPlans(plans)
}

export const newPlanId = () => `my-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
export const isMyPlanId = (id: string) => ID.test(id)
