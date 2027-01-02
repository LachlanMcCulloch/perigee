import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { describe } from './api'
import type { Capture, Entry } from './api'

type Status = 'active' | 'known' | 'suspended' | 'ignored' | 'trash'
type Patch = { definition: string; tags: string[]; status: Status }

export function MeaningEditor({ item, save }: { item: Entry; save: (patch: Patch) => Promise<void> }) {
  const [definition, setDefinition] = useState(item.definition)
  const [tagsText, setTagsText] = useState(item.tags.join(', '))
  const [status, setStatus] = useState<Status>(item.status)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sense, setSense] = useState('custom')

  useEffect(() => {
    setDefinition(item.definition)
    setTagsText(item.tags.join(', '))
    setStatus(item.status)
    setSense('custom')
    setError('')
    setBusy(false)
  }, [item])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await save({ definition: definition.trim(), tags: [...new Set(tagsText.split(',').map(tag => tag.trim()).filter(Boolean))], status })
    } catch (reason) {
      setError(describe(reason))
    } finally {
      setBusy(false)
    }
  }

  function chooseSense(value: string) {
    setSense(value)
    if (value !== 'custom') setDefinition(item.senses[Number(value)]?.definition ?? '')
  }

  return <section className="form-page meaning-editor">
    <span className="eyebrow">Meaning &amp; details</span>
    <h2 className="term">{item.lemma}</h2>
    <form onSubmit={submit}>
      {item.senses.length > 0 && <label>WordNet sense
        <select value={sense} onChange={event => chooseSense(event.target.value)}>
          <option value="custom">Custom definition</option>
          {item.senses.map((entry, index) => <option key={`${index}-${entry.definition}`} value={String(index)}>{entry.partOfSpeech}: {entry.definition}</option>)}
        </select>
      </label>}
      <label>Definition<textarea value={definition} onChange={event => { setDefinition(event.target.value); setSense('custom') }} rows={3} maxLength={8192} /></label>
      <label>Tags <small>comma separated</small><input value={tagsText} onChange={event => setTagsText(event.target.value)} maxLength={1024} /></label>
      <label>Lifecycle status
        <select value={status} onChange={event => setStatus(event.target.value as Status)}>
          <option value="active">Active</option><option value="known">Known</option><option value="suspended">Suspended</option>
          <option value="ignored">Ignored</option><option value="trash">Trash</option>
        </select>
      </label>
      {status === 'trash' && <p className="dim">This word is in Trash. You can restore it by choosing Active, Known, Suspended, or Ignored and saving.</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save details'}</button>
    </form>
    <section className="prior-contexts" aria-label="Prior reading contexts">
      <h3>Prior contexts</h3>
      {item.occurrences.length ? item.occurrences.map((capture: Capture, index: number) => <article key={capture.id}>
        {capture.context && <p>{capture.context.before}<strong>{capture.word}</strong>{capture.context.after}</p>}
        {capture.book?.title && <cite>{capture.book.title}</cite>}
        <small>{new Date(capture.capturedAt).toLocaleDateString()}</small>
      </article>) : <p className="dim">No prior contexts recorded.</p>}
    </section>
  </section>
}
