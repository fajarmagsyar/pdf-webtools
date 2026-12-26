import type { Dispatch, SetStateAction } from 'react'
import { t } from './i18n'
import { leave, move, useReorder } from './motion'
import { PageView, type Pdf } from './pdf'

/** `rotate` keeps growing past 360, so that a page always turns the same way on screen. */
export type PageRef = { index: number; rotate: number }

export function OrganizeGrid({ pdf, pages, onChange }: { pdf: Pdf; pages: PageRef[]; onChange: Dispatch<SetStateAction<PageRef[]>> }) {
  const { ref, handlers } = useReorder(pages, (page) => page.index, onChange)
  return (
    <ol className="grid" ref={ref}>
      {pages.map((page, i) => (
        <li key={page.index} draggable {...handlers(i)}>
          <PageView pdf={pdf} index={page.index} rotate={page.rotate} />
          <div className="page-actions">
            <button className="plain" disabled={i === 0} aria-label={t('Move page {n} earlier', { n: page.index + 1 })} onClick={() => onChange(move(pages, i, i - 1))}>←</button>
            <span>{page.index + 1}</span>
            <button className="plain" disabled={i === pages.length - 1} aria-label={t('Move page {n} later', { n: page.index + 1 })} onClick={() => onChange(move(pages, i, i + 1))}>→</button>
          </div>
          <div className="page-actions">
            <button className="plain" aria-label={t('Rotate page {n}', { n: page.index + 1 })} onClick={() => onChange(pages.map((p) => (p === page ? { ...p, rotate: p.rotate + 90 } : p)))}>{t('Rotate')}</button>
            <button className="plain" aria-label={t('Delete page {n}', { n: page.index + 1 })} disabled={pages.length === 1} onClick={(e) => leave(e.currentTarget.closest('li'), () => onChange((now) => (now.length > 1 ? now.filter((p) => p.index !== page.index) : now)))}>{t('Delete')}</button>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function SelectGrid({ pdf, selected, onChange }: { pdf: Pdf; selected: number[] | null; onChange: (pages: number[]) => void }) {
  return (
    <ol className="grid">
      {Array.from({ length: pdf.numPages }, (_, i) => (
        <li key={i} className={selected?.includes(i) ? 'selected' : ''}>
          {selected ? (
            <button
              className="pick" aria-pressed={selected.includes(i)} aria-label={t('Page {n}', { n: i + 1 })}
              onClick={() => onChange(selected.includes(i) ? selected.filter((p) => p !== i) : [...selected, i])}
            >
              <PageView pdf={pdf} index={i} />
              <span>{i + 1}</span>
            </button>
          ) : (
            <div className="pick"><PageView pdf={pdf} index={i} /><span>{i + 1}</span></div>
          )}
        </li>
      ))}
    </ol>
  )
}
