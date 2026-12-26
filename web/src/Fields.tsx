import { t } from './i18n'
import type { Field, Options } from './tools'

export function Fields({ fields, options, onChange }: { fields: Field[]; options: Options; onChange: (o: Options) => void }) {
  const set = (key: string, value: string | number | boolean) => onChange({ ...options, [key]: value })
  return fields.filter((f) => !f.when || f.when(options)).map((f) => {
    const id = `option-${f.key}`
    if (f.type === 'choice') {
      return (
        <fieldset key={f.key}>
          <legend>{t(f.label)}</legend>
          {f.choices.map((c) => (
            <label key={c.value} className="choice">
              <input type="radio" name={id} checked={options[f.key] === c.value} onChange={() => set(f.key, c.value)} />
              <span>{t(c.label)}{c.hint && <small>{t(c.hint)}</small>}</span>
            </label>
          ))}
        </fieldset>
      )
    }
    if (f.type === 'check') {
      return (
        <label key={f.key} className="choice">
          <input type="checkbox" checked={Boolean(options[f.key])} onChange={(e) => set(f.key, e.target.checked)} />
          <span>{t(f.label)}</span>
        </label>
      )
    }
    return (
      <div key={f.key} className="field">
        <label htmlFor={id}>{t(f.label)}</label>
        {f.type === 'number' ? (
          <div className="with-suffix">
            <input
              id={id} type="number" min={f.min} max={f.max} value={options[f.key] as number}
              onChange={(e) => set(f.key, e.target.value)}
              onBlur={(e) => set(f.key, Math.min(f.max, Math.max(f.min, Math.round(Number(e.target.value)) || f.min)))}
            />
            {f.suffix && <span>{f.suffix}</span>}
          </div>
        ) : (
          <input
            id={id} type={f.type} value={options[f.key] as string} placeholder={f.placeholder}
            autoComplete={f.type === 'password' ? 'new-password' : 'off'} onChange={(e) => set(f.key, e.target.value)}
          />
        )}
        {'hint' in f && f.hint && <small>{t(f.hint)}</small>}
      </div>
    )
  })
}
