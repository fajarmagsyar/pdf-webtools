import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Box } from './api'
import { t } from './i18n'
import { PageView, type Pdf } from './pdf'

export type Mark = Box & { id: number }

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
let nextId = 1
export const withId = (box: Box): Mark => ({ ...box, id: nextId++ })

/**
 * Pages with boxes on them, used for both signing and redacting.
 * Dragging on empty paper draws a box when `draw` is set, otherwise a click calls `onPlace`.
 */
export function Canvas({ pdf, marks, onChange, draw, ratio, onPlace, children }: {
  pdf: Pdf
  marks: Mark[]
  onChange: (marks: Mark[]) => void
  draw?: boolean
  /** Width over height to keep while resizing, in real units. */
  ratio?: number
  onPlace?: (page: number, x: number, y: number, pageRatio: number) => void
  children?: ReactNode
}) {
  return (
    <div className="canvas">
      {Array.from({ length: pdf.numPages }, (_, page) => (
        <Surface key={page} {...{ pdf, page, marks, onChange, draw, ratio, onPlace }}>{children}</Surface>
      ))}
    </div>
  )
}

function Surface({ pdf, page, marks, onChange, draw, ratio, onPlace, children }: {
  pdf: Pdf
  page: number
  marks: Mark[]
  onChange: (marks: Mark[]) => void
  draw?: boolean
  ratio?: number
  onPlace?: (page: number, x: number, y: number, pageRatio: number) => void
  children?: ReactNode
}) {
  const area = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Box | null>(null)
  const gesture = useRef<{ kind: 'draw' | 'move' | 'size'; x: number; y: number; mark?: Mark } | null>(null)

  const at = (e: PointerEvent) => {
    const r = area.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1), pageRatio: r.width / r.height }
  }
  const put = (mark: Mark) => onChange(marks.map((m) => (m.id === mark.id ? mark : m)))

  const down = (e: PointerEvent) => {
    if (e.button) return
    const { x, y, pageRatio } = at(e)
    const target = e.target as HTMLElement
    if (target.closest('button')) return
    const id = Number(target.closest<HTMLElement>('[data-mark]')?.dataset.mark)
    const mark = marks.find((m) => m.id === id)
    if (mark) gesture.current = { kind: target.dataset.grip ? 'size' : 'move', x, y, mark }
    else if (draw) gesture.current = { kind: 'draw', x, y }
    else return onPlace?.(page, x, y, pageRatio)
    area.current!.setPointerCapture(e.pointerId)
  }

  const moved = (e: PointerEvent) => {
    const g = gesture.current
    if (!g) return
    const { x, y, pageRatio } = at(e)
    if (g.kind === 'draw') {
      setDraft({ page, x: Math.min(x, g.x), y: Math.min(y, g.y), w: Math.abs(x - g.x), h: Math.abs(y - g.y) })
    } else if (g.kind === 'move') {
      const m = g.mark!
      put({ ...m, x: clamp(m.x + x - g.x, 0, 1 - m.w), y: clamp(m.y + y - g.y, 0, 1 - m.h) })
    } else {
      const m = g.mark!
      let w = clamp(m.w + x - g.x, 0.02, 1 - m.x)
      let h = clamp(m.h + y - g.y, 0.008, 1 - m.y)
      if (ratio) {
        h = Math.min((w * pageRatio) / ratio, 1 - m.y)
        w = (h * ratio) / pageRatio
      }
      put({ ...m, w, h })
    }
  }

  const up = () => {
    if (draft && draft.w > 0.004 && draft.h > 0.003) onChange([...marks, withId(draft)])
    setDraft(null)
    gesture.current = null
  }

  const key = (e: KeyboardEvent, m: Mark) => {
    const step = e.shiftKey ? 0.02 : 0.004
    const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0]
    if (dx || dy) put({ ...m, x: clamp(m.x + dx, 0, 1 - m.w), y: clamp(m.y + dy, 0, 1 - m.h) })
    else if (e.key === 'Delete' || e.key === 'Backspace') onChange(marks.filter((x) => x !== m))
    else return
    e.preventDefault()
  }

  const place = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` })
  return (
    <figure>
      <div
        ref={area} className={draw ? 'surface draws' : 'surface'}
        onPointerDown={down} onPointerMove={moved} onPointerUp={up}
        onPointerCancel={() => {
          setDraft(null)
          gesture.current = null
        }}
      >
        <PageView pdf={pdf} index={page} />
        {marks.filter((m) => m.page === page).map((m) => (
          <div
            key={m.id} data-mark={m.id} className={draw ? 'mark black' : 'mark'} style={place(m)} tabIndex={0}
            role="group" aria-label={t(draw ? 'Redaction on page {n}. Arrow keys move it, Delete removes it.' : 'Signature on page {n}. Arrow keys move it, Delete removes it.', { n: page + 1 })}
            onKeyDown={(e) => e.target === e.currentTarget && key(e, m)}
          >
            {children}
            <button className="mark-remove" aria-label={t('Remove')} onClick={() => onChange(marks.filter((x) => x !== m))}>×</button>
            <i data-grip="1" />
          </div>
        ))}
        {draft && <div className="mark black" style={place(draft)} />}
      </div>
      <figcaption>{t('Page {n} of {total}', { n: page + 1, total: pdf.numPages })}</figcaption>
    </figure>
  )
}
