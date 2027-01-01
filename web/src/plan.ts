/** Week plans. Each day trains a few muscle groups, each with a number of exercises. */
export interface Group {
  label: string
  /** Muscle names from catalog.json. */
  muscles: string[]
  count: number
  /** Chosen by hand, best first. Used before anything else, if the level allows them. */
  prefer: string[]
}
export interface Day {
  /** The day of the week: mon … sat. */
  id: string
  label: string
  /** A short name for the day, when the list of groups would be too long ("Upper body"). */
  title?: string
  groups: Group[]
  /** Other groups for a workout at home, where some muscles cannot be trained without equipment. */
  home?: Group[]
  /** A day of the user's own plan: these exercises, in this order, at any place and level. */
  exercises?: string[]
}
export interface Plan {
  id: string
  name: string
  /** One line about the plan, after the days per week. */
  about: string
  days: Day[]
  /** Made by the user. */
  custom?: boolean
}

const PREFER: Record<string, string> = {
  Chest:
    'barbell-bench-press dumbbell-bench-press barbell-incline-bench-press dumbbell-incline-bench-press machine-chest-press smith-machine-bench-press push-up incline-push-up cable-pec-fly dumbbell-chest-fly machine-pec-fly',
  Triceps:
    'cable-rope-pushdown barbell-skullcrusher barbell-close-grip-bench-press dumbbell-seated-overhead-tricep-extension parallel-bar-dips bench-dips cable-bar-pushdown cable-rope-overhead-tricep-extension diamond-push-ups machine-dips ez-bar-skullcrusher dumbbell-tricep-kickback machine-tricep-extension',
  Back: 'weighted-pull-ups pull-ups lat-pulldown barbell-bent-over-row machine-seated-cable-row dumbbell-single-arm-row machine-assisted-pull-up chest-supported-dumbbell-row barbell-shrug inverted-row dumbbell-shrug neutral-grip-lat-pulldown band-row',
  Biceps:
    'barbell-curl dumbbell-curl dumbbell-hammer-curl ez-bar-preacher-curl dumbbell-incline-curl cable-bar-curl dumbbell-concentration-curl cable-rope-hammer-curl spider-curl machine-preacher-curl band-curl towel-isometric-curls',
  Quads:
    'barbell-squat front-squat machine-leg-press dumbbell-goblet-squat bulgarian-split-squat machine-leg-extension walking-lunge bodyweight-squat machine-hack-squat smith-machine-squat bodyweight-box-squat',
  Calves:
    'standing-calf-raise-machine seated-calf-raise machine-seated-calf-raise smith-machine-calf-raise single-leg-standing-calf-raise bodyweight-donkey-calf-raise kettlebell-calf-raise',
  Shoulders:
    'barbell-overhead-press dumbbell-lateral-raise cable-rope-face-pulls standing-dumbbell-overhead-press dumbbell-seated-overhead-press arnold-press dumbbell-rear-delt-fly machine-lateral-raise reverse-pec-deck selectorized-overhead-press-machine band-lateral-raise',
  'Full body': 'burpee mountain-climber jumping-jack squat-thrusts high-knees-running bear-crawl jump-squats',
  Core: 'hollow-body-hold dead-bug reverse-crunch bodyweight-russian-twist elbow-side-plank v-up bird-dog',
  Abs: 'toes-to-bar crunches front-plank-on-elbows hanging-leg-raise cable-pallof-press hanging-knee-raises kneeling-cable-crunch bicycle-crunches dead-bug dumbbell-russian-twist elbow-side-plank toes-to-bar',
  Hamstrings:
    'nordic-hamstring-curl barbell-romanian-deadlift seated-leg-curl lying-leg-curl dumbbell-stiff-leg-deadlift kettlebell-romanian-deadlift good-mornings stability-ball-leg-curl single-leg-dumbbell-romanian-deadlift band-leg-curl',
  Glutes:
    'barbell-hip-thrust glute-bridge machine-hip-thrust cable-kickback kettlebell-swing machine-hip-abduction band-glute-bridge single-leg-glute-bridge barbell-glute-bridge',
}

const group = (label: string, muscles: string[], count: number): Group => ({
  label,
  muscles,
  count,
  prefer: PREFER[label]?.split(' ') ?? [],
})

const TWO_A_DAY: Day[] = [
  { id: 'mon', label: 'Mon', groups: [group('Chest', ['Chest'], 4), group('Triceps', ['Triceps'], 3)] },
  { id: 'tue', label: 'Tue', groups: [group('Back', ['Lats', 'Upper Back', 'Traps'], 4), group('Biceps', ['Biceps'], 3)] },
  { id: 'wed', label: 'Wed', groups: [group('Quads', ['Quads'], 4), group('Calves', ['Calves'], 3)] },
  {
    id: 'thu',
    label: 'Thu',
    groups: [group('Shoulders', ['Front Delts', 'Side Delts', 'Rear Delts'], 4), group('Abs', ['Core', 'Obliques'], 3)],
  },
  { id: 'fri', label: 'Fri', groups: [group('Hamstrings', ['Hamstrings'], 4), group('Glutes', ['Glutes'], 3)] },
  {
    id: 'sat',
    label: 'Sat',
    groups: [group('Biceps', ['Biceps'], 3), group('Triceps', ['Triceps'], 3)],
    home: [group('Full body', [], 4), group('Core', ['Core', 'Obliques'], 3)],
  },
]

const PUSH_PULL_LEGS: Day[] = [
  {
    id: 'mon',
    label: 'Mon',
    title: 'Push',
    groups: [group('Chest', ['Chest'], 3), group('Shoulders', ['Front Delts', 'Side Delts'], 2), group('Triceps', ['Triceps'], 2)],
  },
  {
    id: 'wed',
    label: 'Wed',
    title: 'Pull',
    groups: [group('Back', ['Lats', 'Upper Back', 'Traps'], 4), group('Biceps', ['Biceps'], 2), group('Rear delts', ['Rear Delts'], 1)],
  },
  {
    id: 'fri',
    label: 'Fri',
    title: 'Legs',
    groups: [group('Quads', ['Quads'], 3), group('Hamstrings', ['Hamstrings'], 2), group('Glutes', ['Glutes'], 1), group('Calves', ['Calves'], 1)],
  },
]

const upper = (id: string, label: string): Day => ({
  id,
  label,
  title: 'Upper body',
  groups: [
    group('Chest', ['Chest'], 2),
    group('Back', ['Lats', 'Upper Back'], 2),
    group('Shoulders', ['Front Delts', 'Side Delts', 'Rear Delts'], 1),
    group('Biceps', ['Biceps'], 1),
    group('Triceps', ['Triceps'], 1),
  ],
})
const lower = (id: string, label: string): Day => ({
  id,
  label,
  title: 'Lower body',
  groups: [group('Quads', ['Quads'], 2), group('Hamstrings', ['Hamstrings'], 2), group('Glutes', ['Glutes'], 1), group('Calves', ['Calves'], 1), group('Abs', ['Core', 'Obliques'], 1)],
})

const full = (id: string, label: string): Day => ({
  id,
  label,
  title: 'Full body',
  groups: [
    group('Quads', ['Quads'], 1),
    group('Hamstrings', ['Hamstrings'], 1),
    group('Chest', ['Chest'], 1),
    group('Back', ['Lats', 'Upper Back'], 1),
    group('Shoulders', ['Front Delts', 'Side Delts'], 1),
    group('Biceps', ['Biceps'], 1),
    group('Abs', ['Core', 'Obliques'], 1),
  ],
})

export const PLANS: Plan[] = [
  { id: 'two-a-day', name: 'Two muscles a day', about: 'Two muscle groups each day.', days: TWO_A_DAY },
  { id: 'push-pull-legs', name: 'Push / Pull / Legs', about: 'Push, pull and legs each get their own day.', days: PUSH_PULL_LEGS },
  { id: 'upper-lower', name: 'Upper / Lower', about: 'Upper body twice, lower body twice.', days: [upper('mon', 'Mon'), lower('tue', 'Tue'), upper('thu', 'Thu'), lower('fri', 'Fri')] },
  { id: 'full-body', name: 'Full body', about: 'Three sessions, the whole body each time.', days: [full('mon', 'Mon'), full('wed', 'Wed'), full('fri', 'Fri')] },
]

/** The plan with this id, or the first one. */
export const planById = (id: string | null) => PLANS.find((p) => p.id === id) ?? PLANS[0]

export const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
/** Monday first, for lists of the week. */
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Weekday = (typeof WEEKDAYS)[number]
const LABELS: Record<Weekday, string> = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' }

/** The user's own plan, as it is saved and synced. */
export interface MyPlan {
  name: string
  days: Partial<Record<Weekday, string[]>>
}

/** Turns a saved plan into a plan like the built-in ones. Days without exercises are rest days. */
export function fromMyPlan(id: string, mine: MyPlan): Plan {
  const days = WEEKDAYS.filter((d) => mine.days[d]?.length).map((d): Day => {
    const exercises = mine.days[d]!
    return {
      id: d,
      label: LABELS[d],
      title: exercises.length === 1 ? '1 exercise' : `${exercises.length} exercises`,
      groups: [{ label: 'Your exercises', muscles: [], count: exercises.length, prefer: [] }],
      exercises,
    }
  })
  return { id, name: mine.name, about: 'Your own plan.', days, custom: true }
}

/** The day of the plan on a date, or undefined on a rest day. */
export const dayOn = (plan: Plan, date = new Date()) => plan.days.find((d) => d.id === WEEK[date.getDay()])

/** The next training day after a date, with its date. */
export function nextDay(plan: Plan, date = new Date()) {
  for (let i = 1; i <= 7; i++) {
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + i, 12)
    const day = dayOn(plan, next)
    if (day) return { day, date: next }
  }
  return { day: plan.days[0], date }
}

/** Training days from a date to the end of its week (Sunday), the date included. */
export function daysLeft(plan: Plan, date = new Date()) {
  const index = (date.getDay() + 6) % 7
  return plan.days.filter((d) => (WEEK.indexOf(d.id) + 6) % 7 >= index).length
}

/** The groups of a day at a place. */
export const groupsOf = (d: Day, home = false) => (home && d.home) || d.groups

/** "Fri: Hamstrings + Glutes", or "Mon: Upper body". */
export const dayTitle = (d: Day, home = false) => d.title ?? groupsOf(d, home).map((g) => g.label).join(' + ')
export const dayName = (d: Day, home = false) => `${d.label}: ${dayTitle(d, home)}`

interface Pickable {
  id: string
  name: string
  set?: string
  level?: string
  muscles: { name: string }[]
}

/** Stretches, tests and cardio are left out of a strength plan. */
const SKIP_SETS = new Set(['q_mobility', 'r_cardio'])
const SKIP_NAMES = /stretch|test|hold|drill|to stand|isometric|eccentric|tempo/

/** Words that change the tool or the grip, but not the movement. */
const TOOLS =
  /\b(barbell|dumbbells?|kettlebells?|cable|machine|smith|lever|plate|loaded|selectorized|band(ed)?|ez|bar|rope|bodyweight|weighted|wide-grip|close-grip|close|wide|narrow|reverse-grip|reverse|neutral-grip|neutral|grip|underhand|overhand|single|arm|single-arm|alternating|standing|seated|lying|kneeling|pause|with|and|the|\(.*?\)|-)\b/g

/** "Wide-Grip Barbell Bench Press" and "Barbell Bench Press" are the same movement. */
const movement = (name: string) => name.toLowerCase().replace(TOOLS, ' ').replace(/s\b/g, '').replace(/\s+/g, ' ').trim()

/**
 * Picks the exercises of every day from the exercises that are allowed (for example by level).
 * The hand picked list of a group comes first. If the level leaves too few of them, the main muscle of an exercise is its first one. When a group has several muscles, they take turns,
 * so a shoulder day gets front, side and rear delts. No exercise is used on two days.
 */
export function pickPlan<T extends Pickable>(plan: Plan, pool: T[], level = '', home = false): Map<string, { group: Group; exercises: T[] }[]> {
  // Exercises of the chosen level go first; the easier ones that are also in the pool come after them.
  const first = <X extends Pickable>(list: X[]) => [...list].sort((a, b) => Number(a.level !== level) - Number(b.level !== level))
  const used = new Set<string>()
  const picked = new Map<string, { group: Group; exercises: T[] }[]>()
  for (const day of plan.days.filter((d) => !d.exercises)) {
    picked.set(
      day.id,
      groupsOf(day, home).map((g) => {
        const fit = (e: T, m: string) =>
          e.muscles[0]?.name === m && !used.has(e.id) && !SKIP_SETS.has(e.set ?? '') && !SKIP_NAMES.test(e.name.toLowerCase())
        const exercises: T[] = []
        const moves = new Set<string>()
        // The hand picked ones first, then the others with the same main muscle fill the gaps.
        const preferred = first(g.prefer.flatMap((id) => pool.filter((x) => x.id === id)))
        for (const e of preferred) {
          if (used.has(e.id) || exercises.length >= g.count) continue
          exercises.push(e)
          used.add(e.id)
          moves.add(movement(e.name))
        }
        const queues = g.muscles.map((m) => first(pool.filter((e) => fit(e, m))))
        // First one exercise per movement, then fill up with the rest if a group has too few movements.
        for (const varied of [true, false]) {
          const cursors = queues.map(() => 0)
          while (exercises.length < g.count && queues.some((q, i) => cursors[i] < q.length)) {
            queues.forEach((q, i) => {
              while (cursors[i] < q.length && exercises.length < g.count) {
                const e = q[cursors[i]++]
                if (used.has(e.id) || (varied && moves.has(movement(e.name)))) continue
                exercises.push(e)
                used.add(e.id)
                moves.add(movement(e.name))
                break
              }
            })
          }
        }
        return { group: g, exercises }
      }),
    )
  }
  return picked
}
