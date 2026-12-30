// A line chart of the body weight over time, in plain SVG. One series, so no legend: the last point
// carries its value, and a tap or a drag shows the date and weight of the nearest point.

const SVG = 'http://www.w3.org/2000/svg'
const W = 320
const H = 196
/** Room for the reading on top, the last value on the right, the dates below and the kg on the left. */
const PAD = { top: 34, right: 58, bottom: 24, left: 34 }

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const node = document.createElementNS(SVG, tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
  return node
}

/** A tick step of 0.5, 1, 2, 5, 10… kg that gives about four gridlines. */
function niceStep(span: number) {
  const raw = Math.max(span, 0.5) / 4
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw)!
  return Math.max(step, 0.5)
}

export interface Point {
  date: Date
  kg: number
}

const short = (date: Date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const kgText = (kg: number) => `${Number(kg.toFixed(1))} kg`

/** Draws the chart into `box`. Needs at least two points; the caller says what to do with fewer. */
export function drawWeightChart(box: HTMLElement, points: Point[]) {
  const times = points.map((p) => p.date.getTime())
  const t0 = Math.min(...times)
  const t1 = Math.max(...times)
  const low = Math.min(...points.map((p) => p.kg))
  const high = Math.max(...points.map((p) => p.kg))
  const step = niceStep(high - low)
  const y0 = Math.floor((low - step / 2) / step) * step
  const y1 = Math.ceil((high + step / 2) / step) * step
  const x = (t: number) => PAD.left + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.left - PAD.right)
  const y = (kg: number) => PAD.top + (1 - (kg - y0) / (y1 - y0)) * (H - PAD.top - PAD.bottom)

  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'weight-chart', role: 'img' })
  chart.setAttribute('aria-label', `Body weight from ${short(points[0].date)} to ${short(points.at(-1)!.date)}: ${kgText(points[0].kg)} to ${kgText(points.at(-1)!.kg)}`)

  // Gridlines and kg ticks: hairlines, recessive.
  for (let kg = y0; kg <= y1 + 1e-9; kg += step) {
    chart.append(svg('line', { x1: PAD.left, x2: W - PAD.right, y1: y(kg), y2: y(kg), class: 'grid' }))
    const label = svg('text', { x: PAD.left - 6, y: y(kg) + 4, class: 'tick', 'text-anchor': 'end' })
    label.textContent = String(Number(kg.toFixed(1)))
    chart.append(label)
  }
  // Dates: the first and the last, and the middle one when there is room.
  const dateTicks = [t0, t1]
  if (t1 - t0 > 20 * 864e5) dateTicks.splice(1, 0, (t0 + t1) / 2)
  for (const t of dateTicks) {
    const label = svg('text', { x: x(t), y: H - 6, class: 'tick', 'text-anchor': t === t0 ? 'start' : t === t1 ? 'end' : 'middle' })
    label.textContent = short(new Date(t))
    chart.append(label)
  }

  // The line, then the points on it, each with a ring in the surface colour.
  chart.append(svg('polyline', { points: points.map((p) => `${x(p.date.getTime())},${y(p.kg)}`).join(' '), class: 'line' }))
  // A dot on every weigh-in only while they are far enough apart; a long history shows the line, and the last one.
  const roomy = (W - PAD.left - PAD.right) / Math.max(1, points.length - 1) >= 10
  for (const p of roomy ? points : points.slice(-1)) chart.append(svg('circle', { cx: x(p.date.getTime()), cy: y(p.kg), r: 4, class: 'dot' }))
  const last = points.at(-1)!
  const end = svg('text', { x: x(last.date.getTime()) + 8, y: y(last.kg) + 4, class: 'end' })
  end.textContent = kgText(last.kg)
  chart.append(end)

  // The crosshair: snaps to the nearest weigh-in under the finger or the pointer.
  const cross = svg('line', { y1: PAD.top, y2: H - PAD.bottom, class: 'cross', visibility: 'hidden' })
  const focus = svg('circle', { r: 6, class: 'focus', visibility: 'hidden' })
  chart.append(cross, focus)
  const tip = Object.assign(document.createElement('div'), { className: 'chart-tip', hidden: true })

  const show = (event: PointerEvent) => {
    const rect = chart.getBoundingClientRect()
    const px = ((event.clientX - rect.left) / rect.width) * W
    const nearest = points.reduce((best, p) => (Math.abs(x(p.date.getTime()) - px) < Math.abs(x(best.date.getTime()) - px) ? p : best))
    const cx = x(nearest.date.getTime())
    const cy = y(nearest.kg)
    cross.setAttribute('x1', String(cx))
    cross.setAttribute('x2', String(cx))
    focus.setAttribute('cx', String(cx))
    focus.setAttribute('cy', String(cy))
    cross.setAttribute('visibility', 'visible')
    focus.setAttribute('visibility', 'visible')
    tip.hidden = false
    tip.textContent = `${nearest.date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${kgText(nearest.kg)}`
    const left = (cx / W) * rect.width
    tip.style.left = `${Math.min(Math.max(left, 60), rect.width - 60)}px`
  }
  const hide = () => {
    cross.setAttribute('visibility', 'hidden')
    focus.setAttribute('visibility', 'hidden')
    tip.hidden = true
  }
  chart.addEventListener('pointermove', show)
  chart.addEventListener('pointerdown', show)
  // A mouse leaving hides it; a finger lifting leaves the reading in place until the next tap.
  chart.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') hide()
  })

  box.replaceChildren(chart, tip)
}
