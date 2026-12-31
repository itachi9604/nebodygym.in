import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LEVELS, levelOf } from '../src/levels'
import { fits } from '../src/places'
import { PLANS, dayOn, daysLeft, nextDay, pickPlan } from '../src/plan'

const catalog = (JSON.parse(readFileSync(new URL('../../data/catalog.json', import.meta.url), 'utf8')) as { id: string; name: string; set?: string; muscles: { name: string }[] }[]).map(
  (e) => ({ ...e, level: levelOf(e as Parameters<typeof levelOf>[0]) }),
)
const upTo = (level: string) => catalog.filter((e) => LEVELS.indexOf(e.level) <= LEVELS.indexOf(level as (typeof LEVELS)[number]))

describe('week plans', () => {
  it('have unique ids, and each day of the week at most once', () => {
    expect(new Set(PLANS.map((p) => p.id)).size).toBe(PLANS.length)
    for (const plan of PLANS) expect(new Set(plan.days.map((d) => d.id)).size).toBe(plan.days.length)
  })

  for (const plan of PLANS)
    for (const level of LEVELS)
      it(`${plan.name} fills every group at the gym, ${level}`, () => {
        const picked = pickPlan(plan, upTo(level), level)
        const ids = [...picked.values()].flat().flatMap((g) => g.exercises.map((e) => e.id))
        for (const day of plan.days)
          for (const { group, exercises } of picked.get(day.id)!) expect(exercises.length, `${day.label} ${group.label}`).toBe(group.count)
        // No exercise twice in a week.
        expect(new Set(ids).size).toBe(ids.length)
      })

  it('finds something for most groups at home', () => {
    for (const plan of PLANS) {
      const picked = pickPlan(plan, upTo('advanced').filter((e) => fits('home', e.id)), 'advanced', true)
      const groups = [...picked.values()].flat()
      expect(groups.filter((g) => g.exercises.length).length / groups.length, plan.name).toBeGreaterThan(0.7)
    }
  })

  it('knows today, the next day and the days left', () => {
    const plan = PLANS.find((p) => p.id === 'push-pull-legs')!
    const friday = new Date(2027, 0, 1, 12)
    expect(dayOn(plan, friday)?.title).toBe('Legs')
    expect(dayOn(plan, new Date(2027, 0, 2, 12))).toBeUndefined()
    expect(nextDay(plan, friday).day.id).toBe('mon')
    expect(nextDay(plan, friday).date.getDate()).toBe(4)
    expect(daysLeft(plan, friday)).toBe(1)
    expect(daysLeft(plan, new Date(2027, 0, 4, 12))).toBe(3)
  })
})
