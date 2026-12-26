import { useState } from 'react'
import { size } from './api'
import { Link } from './App'
import { Dropzone } from './Dropzone'
import { t } from './i18n'
import { Pictogram } from './Pictogram'
import { accepts, GROUPS, TOOLS } from './tools'

const EVERYTHING = [...new Set(TOOLS.flatMap((tool) => tool.accept))]

export function Home({ missing }: { missing: boolean }) {
  const [files, setFiles] = useState<File[]>([])
  const usable = files.length ? TOOLS.filter((tool) => accepts(tool, files)) : TOOLS
  const total = files.reduce((sum, f) => sum + f.size, 0)

  return (
    <>
      <section className="desk">
        <div className="desk-text">
          <h1>{t('Work on your PDF files')}</h1>
          <p>
            {missing && `${t('That page doesn’t exist, but every tool is below.')} `}
            {t('Merge, split, convert, compress, sign and redact. Start with a file and see what fits, or pick a tool below.')}
          </p>
        </div>
        {files.length ? (
          <div className="stack">
            <div className="sheet held">
              <ul>
                {files.slice(0, 4).map((f, i) => <li key={i}>{f.name}</li>)}
                {files.length > 4 && <li>{t('and {n} more', { n: files.length - 4 })}</li>}
              </ul>
              <p>{files.length === 1 ? t('1 file') : t('{n} files', { n: files.length })}, {size(total)}</p>
              <button className="plain" onClick={() => setFiles([])}>{t('Choose something else')}</button>
            </div>
          </div>
        ) : (
          <Dropzone accept={EVERYTHING} multiple onFiles={setFiles}>
            <small>{t('PDF, images, Word, PowerPoint and Excel files')}</small>
          </Dropzone>
        )}
      </section>

      <div className="index" key={files.length}>
        {files.length > 0 && (
          <p className="index-note" role="status">
            {usable.length ? t('These tools can open what you added.') : t('No tool can open this combination. Try one kind of file at a time.')}
          </p>
        )}
        {GROUPS.map((group) => {
          const tools = usable.filter((tool) => tool.group === group)
          return tools.length > 0 && (
            <section key={group}>
              <h2>{t(group)}</h2>
              <ul>
                {tools.map((tool) => (
                  <li key={tool.id}>
                    <Link to={`/${tool.id}`} files={files}>
                      <Pictogram id={tool.id} />
                      <span><b>{t(tool.name)}</b><small>{t(tool.about)}</small></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </>
  )
}
