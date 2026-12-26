import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react'

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

/** A short side-to-side shake, for "that didn't work" and "look here first". */
export function shake(el: Element | null | undefined) {
  if (!el || still()) return
  el.animate({ transform: [0, -7, 6, -4, 2, 0].map((x) => `translateX(${x}px)`) }, { duration: 320, easing: 'ease-out' })
}

/** Plays the way out, then calls `done`. */
export function leave(el: Element | null, done: () => void) {
  if (!el || still()) return done()
  const out = el.animate({ opacity: [1, 0], transform: ['none', 'scale(0.94)'] }, { duration: 130, easing: 'ease-in', fill: 'forwards' })
  out.onfinish = done
}

/** Counts up to a number instead of jumping to it. */
export function useCount(target: number) {
  const [shown, setShown] = useState(target)
  const now = useRef(target)
  useEffect(() => {
    const from = now.current
    const start = performance.now()
    let frame = 0
    const step = (time: number) => {
      const part = still() ? 1 : Math.min(1, Math.max(0, (time - start) / 300))
      now.current = from + (target - from) * part
      setShown(now.current)
      if (part < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target])
  return shown
}

export const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** A list whose items can be dragged into order, and which slide to their new places however they got there. */
export function useReorder<T>(list: T[], keyOf: (item: T) => number, onChange: Dispatch<SetStateAction<T[]>>) {
  const ref = useRef<HTMLOListElement>(null)
  const places = useRef(new Map<number, { x: number; y: number }>())
  const settled = useRef(0)
  const passed = useRef<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const keys = list.map(keyOf)
  const latest = useRef(keys)
  latest.current = keys

  // Offsets ignore transforms, so these are resting places even in the middle of a slide.
  const measure = () => new Map([...ref.current!.children].map((el, i) => {
    const { offsetLeft: x, offsetTop: y } = el as HTMLElement
    return [latest.current[i], { x, y }]
  }))

  useLayoutEffect(() => {
    const before = places.current
    const after = measure()
    places.current = after
    if (still()) return
    let fresh = 0
    keys.forEach((key, i) => {
      const el = ref.current!.children[i]
      const was = before.get(key)
      const is = after.get(key)!
      if (!was) {
        if (fresh < 12) {
          el.animate(
            { opacity: [0, 1], transform: ['translateY(-14px)', 'none'] },
            { duration: 240, delay: fresh++ * 35, easing: EASE, fill: 'backwards' },
          )
        }
        return
      }
      const mid = new DOMMatrix(getComputedStyle(el).transform)
      const x = was.x - is.x
      const y = was.y - is.y
      if (!x && !y) return
      settled.current = performance.now() + 200
      el.animate({ transform: [`translate(${x + mid.e}px, ${y + mid.f}px)`, 'none'] }, { duration: 220, easing: EASE })
    })
  }, [keys.join()])

  // Pages change height once they are drawn, and windows get resized.
  useEffect(() => {
    const watch = new ResizeObserver(() => { places.current = measure() })
    watch.observe(ref.current!)
    return () => watch.disconnect()
  }, [])

  const handlers = (i: number) => ({
    className: drag === i ? 'dragging' : '',
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.effectAllowed = 'move'
      passed.current = null
      setDrag(i)
    },
    onDragOver: (e: DragEvent) => {
      if (drag === null) return
      e.preventDefault()
      // Items sliding under a still pointer, or the one just swapped, must not swap back.
      if (drag === i || passed.current === keys[i] || performance.now() < settled.current) return
      passed.current = keys[i]
      onChange(move(list, drag, i))
      setDrag(i)
    },
    onDragLeave: (e: DragEvent) => {
      if (passed.current === keys[i] && !e.currentTarget.contains(e.relatedTarget as Node | null)) passed.current = null
    },
    onDragEnd: () => setDrag(null),
  })
  return { ref, handlers }
}
