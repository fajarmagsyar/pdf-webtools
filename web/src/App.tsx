import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { Home } from './Home'
import { lang, setLang, t, type Lang } from './i18n'
import { ToolPage } from './ToolPage'
import { TOOLS } from './tools'

/** Files on their way from one screen to another, such as a result opened in the next tool. */
let handoff: File[] = []
export const takeHandoff = () => handoff

export function go(path: string, files: File[] = []) {
  handoff = files
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
  scrollTo(0, 0)
}

export function Link({ to, files, className, children }: { to: string; files?: File[]; className?: string; children: ReactNode }) {
  const click = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return
    e.preventDefault()
    go(to, files)
  }
  return <a href={to} className={className} onClick={click}>{children}</a>
}

export function App() {
  const [visit, setVisit] = useState({ path: location.pathname, n: 0 })
  useEffect(() => {
    const change = (e: PopStateEvent) => {
      if (e.isTrusted) handoff = [] // back and forward start clean
      setVisit((v) => ({ path: location.pathname, n: v.n + 1 }))
    }
    addEventListener('popstate', change)
    return () => removeEventListener('popstate', change)
  }, [])

  const [language, setLanguage] = useState<Lang>(lang)
  const choose = (next: Lang) => {
    setLang(next)
    setLanguage(next)
  }

  const tool = TOOLS.find((t) => `/${t.id}` === visit.path)
  useEffect(() => {
    document.title = tool ? `${t(tool.name)} – Suka PDF` : 'Suka PDF'
  }, [tool, language])

  return (
    <>
      <header className="top">
        <Link to="/" className="brand">Suka PDF</Link>
        <nav>
          {tool && <Link to="/">{t('All tools')}</Link>}
          <div className="languages" role="group" aria-label={t('Language')}>
            <button lang="id" title="Bahasa Indonesia" aria-pressed={language === 'id'} onClick={() => choose('id')}>ID</button>
            <button lang="en" title="English" aria-pressed={language === 'en'} onClick={() => choose('en')}>EN</button>
          </div>
        </nav>
      </header>
      <main>
        {tool ? <ToolPage key={visit.n} tool={tool} /> : <Home key={visit.n} missing={visit.path !== '/'} />}
      </main>
      <footer>
        <p>{t('Files are processed in memory only and never saved on the server.')}</p>
        <p>© {new Date().getFullYear()} ATG. {t('Made with love by ATG')}</p>
      </footer>
    </>
  )
}
