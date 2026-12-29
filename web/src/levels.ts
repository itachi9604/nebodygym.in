export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const
export type Level = (typeof LEVELS)[number]

/** A rough guide from the name of the exercise, not a coaching decision. Fix single exercises in FIXED. */
const FIXED: Record<string, Level> = {
  // beginner
  'back-extension': 'beginner',
  'bodyweight-alternating-reverse-lunges': 'beginner',
  'bodyweight-deadlift': 'beginner',
  'bodyweight-hip-abduction': 'beginner',
  'bodyweight-reverse-lunge': 'beginner',
  'broomstick-pass-throughs': 'beginner',
  'cable-chest-press': 'beginner',
  'cable-hip-abduction': 'beginner',
  'chest-supported-dumbbell-row': 'beginner',
  'controlled-forearm-pronation-supination': 'beginner',
  'dumbbell-farmer-carry': 'beginner',
  'dumbbell-single-arm-row': 'beginner',
  'dumbbell-squat': 'beginner',
  'dumbbell-sumo-squat': 'beginner',
  'fire-hydrants': 'beginner',
  'forward-lunge': 'beginner',
  'frog-pump': 'beginner',
  'hip-hinge-drill': 'beginner',
  'jumping-jack': 'beginner',
  'plate-pinch': 'beginner',
  'quadruped-bent-knee-hip-extension': 'beginner',
  'reverse-pec-deck': 'beginner',
  'scapular-pull-up': 'beginner',
  'single-leg-balance': 'beginner',
  'stair-climber': 'beginner',
  'standing-cable-hip-abduction': 'beginner',
  'supermans': 'beginner',
  'upright-stationary-bike': 'beginner',
  // intermediate
  '2-to-1-landing': 'intermediate',
  'assault-bike': 'intermediate',
  'assisted-pistol-squat': 'intermediate',
  'barbell-banded-back-squat': 'intermediate',
  'barbell-box-squats': 'intermediate',
  'barbell-pullover': 'intermediate',
  'battle-ropes': 'intermediate',
  'bodyweight-spinal-jefferson-curl': 'intermediate',
  'dip-bar-knee-raise': 'intermediate',
  'hollow-body-hold': 'intermediate',
  'medicine-ball-throw': 'intermediate',
  'overhead-hold-with-load': 'intermediate',
  'pike-push-up': 'intermediate',
  'pogo-hops': 'intermediate',
  'seated-barbell-military-press': 'intermediate',
  'side-plank-lateral-raise': 'intermediate',
  'snap-down-landing': 'intermediate',
  'suspension-kneeling-rollout': 'intermediate',
  'timed-side-hop-test': 'intermediate',
  'versaclimber': 'intermediate',
  'wall-ball': 'intermediate',
  // advanced
  'barbell-spinal-jefferson-curl': 'advanced',
  'dumbbell-spinal-jefferson-curl': 'advanced',
  'kettlebell-spinal-jefferson-curl': 'advanced',
}

/** The first rule that matches the name wins. */
const RULES: [Level, RegExp][] = [
  [
    'advanced',
    /snatch|clean|jerk|muscle[- ]up|turkish get-up|windmill|devil press|man maker|dragon flag|l-sit|toes-to-bar|archer|plyometric|depth jump|pistol|nordic|copenhagen|weighted (pull|parallel)|sprint|bounds?\b|tuck jump|broad jump|box jump|single leg hop|hop test|atomic|body saw|butterfly|hanging leg raise|v-up|deficit|snap down|2-to-1|assault bike|versaclimber|sled|battle ropes|pike push|inverted shoulder press|zercher|thruster/,
  ],
  ['beginner', /assisted|machine|selectorized|stretch|mobility/],
  [
    'intermediate',
    /barbell (squat|back|front|hack|bench|overhead|row|deadlift|hip)|romanian|deadlift|bulgarian|good morning|pull[- ]?ups?\b|chin[- ]?ups?\b|parallel bar dips|hanging|single[- ]leg|crossing balance|decline|swim|trail run|long run|tempo run|intervals|hill climb|burpee|jump|squat thrust|lunge|carry|split squat/,
  ],
  [
    'beginner',
    /\bband(ed)?\b|lever|smith|seated|wall|knee push|incline push|walk|hiking|cooldown|warmup|steady|elliptical|arc trainer|cycling|spin bike|jumping jack|bird dog|dead bug|crunch|bridge|plank on elbows|hand plank|elbow side plank|dead hang|scapular|pallof|side bend|curl|raise|fly|pushdown|kickback|shrug|pulldown|pullover|calf|wrist|face pull|chop|chopper|goblet|bodyweight squat|box squat|step-up|hip thrust|lying|kneeling|treadmill run|shadow boxing|bench dips|push-up plus|bicycle|sit-up|situp|russian twist|captain's chair|knee raise|hold|circles|march/,
  ],
]

const BY_SET: Record<string, Level> = { q_mobility: 'beginner', n_power: 'advanced' }

export function levelOf(e: { id: string; name: string; set?: string }): Level {
  const name = e.name.toLowerCase()
  return FIXED[e.id] ?? RULES.find(([, rule]) => rule.test(name))?.[0] ?? BY_SET[e.set ?? ''] ?? 'intermediate'
}
