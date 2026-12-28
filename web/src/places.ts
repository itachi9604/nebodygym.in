/** Where the workout happens. The gym has everything; home and office are chosen by hand. */
export type Place = 'gym' | 'home' | 'office'
export const PLACES: Place[] = ['gym', 'home', 'office']

const ids = (list: string) => new Set(list.trim().split(/\s+/))

/** No equipment: only the floor, a wall, a chair or sofa, a towel or a door frame. */
const HOME = ids(`
  bodyweight-squat bodyweight-squat-to-stand squat-to-calf-raise bodyweight-box-squat wall-sit split-squat-isometric-hold
  bulgarian-split-squat cossack-squat sissy-squat pistol-squat assisted-pistol-squat jump-squats
  forward-lunge bodyweight-reverse-lunge bodyweight-alternating-reverse-lunges walking-lunge bodyweight-alternating-lateral-lunge
  bodyweight-step-up single-leg-step-down bodyweight-deficit-reverse-lunge
  bodyweight-deadlift single-legged-romanian-deadlifts hip-hinge-drill glute-bridge single-leg-glute-bridge frog-pump
  single-leg-hip-thrust supermans fire-hydrants quadruped-bent-knee-hip-extension bodyweight-hip-abduction towel-slide-leg-curl
  single-leg-standing-calf-raise bodyweight-donkey-calf-raise bent-knee-soleus-raise tibialis-raise
  push-up wide-push-up diamond-push-ups bodyweight-knee-push-ups incline-push-up decline-push-up pike-push-up archer-push-up
  push-up-plus bench-dips prone-y-t-raises towel-doorframe-row towel-isometric-curls arm-circles-front-back
  crunches sit-up reverse-crunch bicycle-crunches dead-bug bodyweight-russian-twist hollow-body-hold v-up lying-straight-leg-raise
  front-plank-on-elbows hand-plank elbow-side-plank mountain-climber bird-dog bear-crawl
  burpee squat-thrusts jumping-jack high-knees-running vertical-jump shadow-boxing
  cat-camel open-book-rotation worlds-greatest-stretch spiderman-stretch hip-circles 90-90-hip-switches leg-swings-front-to-back
  adductor-groin-stretch half-kneeling-hip-flexor-rock
`)

/** Standing or seated, with a chair, a desk or a wall. No floor, no jumping, and little sweat. */
const OFFICE = ids(`
  bodyweight-squat bodyweight-box-squat squat-to-calf-raise wall-sit split-squat-isometric-hold
  single-leg-standing-calf-raise bent-knee-soleus-raise tibialis-raise bodyweight-deadlift hip-hinge-drill
  single-leg-balance single-leg-balance-reach leg-swings-front-to-back hip-circles
  incline-push-up close-grip-incline-push-up arm-circles-front-back towel-isometric-curls standing-wall-shoulder-opening-stretch
  seated-ankle-circles seated-chin-tuck-neck-retraction seated-lateral-neck-flexion-hold seated-pelvic-tilt-anterior-posterior
  seated-shoulder-rolls-scapular-retraction seated-thoracic-extension-chest-opener seated-wrist-extensor-stretch
  seated-wrist-flexor-stretch
`)

/** A ten minute break at the desk: two for the legs, two for the upper body, two stretches. */
export const DESK_BREAK = [
  'bodyweight-box-squat',
  'squat-to-calf-raise',
  'incline-push-up',
  'arm-circles-front-back',
  'seated-chin-tuck-neck-retraction',
  'seated-thoracic-extension-chest-opener',
]

export const PLACE_NAMES: Record<Place, string> = { gym: 'Gym', home: 'Home', office: 'Office' }

export function fits(place: Place, id: string) {
  return place === 'gym' || (place === 'home' ? HOME : OFFICE).has(id)
}

export const ALL_LISTED = [...HOME, ...OFFICE, ...DESK_BREAK]
