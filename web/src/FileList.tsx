import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { size } from './api'
import { t } from './i18n'
import { leave, move, useReorder } from './motion'
import { PageView, usePdf } from './pdf'
import { extension } from './tools'

export type Item = { id: number; file: File }

function Preview({ file }: { file: File }) {
  const kind = extension(file.name)
  const isPdf = kind === '.pdf'
  const { pdf } = usePdf(isPdf ? file : undefined)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file.type.startsWith('image/')) return
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  if (pdf) return <div className="thumb"><PageView pdf={pdf} index={0} /></div>
  if (url) return <div className="thumb"><img src={url} alt="" onError={() => setUrl('')} /></div>
  return <div className="thumb blank">{kind.slice(1).toUpperCase()}</div>
}

export function FileList({ items, onChange, ordered }: { items: Item[]; onChange: Dispatch<SetStateAction<Item[]>>; ordered: boolean }) {
  const { ref, handlers } = useReorder(items, (item) => item.id, onChange)
  return (
    <ol className="files" ref={ref}>
      {items.map((item, i) => (
        <li key={item.id} draggable={ordered} {...handlers(i)}>
          <Preview file={item.file} />
          <div className="file-name"><b>{item.file.name}</b><small>{size(item.file.size)}</small></div>
          <div className="row-actions">
            {ordered && (
              <>
                <button className="plain" disabled={i === 0} onClick={() => onChange(move(items, i, i - 1))} aria-label={t('Move {name} up', { name: item.file.name })}>{t('Up')}</button>
                <button className="plain" disabled={i === items.length - 1} onClick={() => onChange(move(items, i, i + 1))} aria-label={t('Move {name} down', { name: item.file.name })}>{t('Down')}</button>
              </>
            )}
            <button className="plain" onClick={(e) => leave(e.currentTarget.closest('li'), () => onChange((now) => now.filter((x) => x.id !== item.id)))} aria-label={t('Remove {name}', { name: item.file.name })}>{t('Remove')}</button>
          </div>
        </li>
      ))}
    </ol>
  )
}
