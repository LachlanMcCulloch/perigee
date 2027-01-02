import { useState } from 'react'

type Counts = { entries: number; meanings: number; events: number }
type Preview = { v: 1; mode: 'preview'; canRestore: boolean; counts: Counts }
type Restore = { v: 1; mode: 'restore'; counts: Counts }

async function responseError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null)
  return body?.message ?? body?.error?.message ?? 'The server could not complete the request.'
}

function countsLabel(counts: Counts) {
  return `${counts.entries} entries, ${counts.meanings} meanings, and ${counts.events} events`
}

export function Transfer({ refresh, readerId }: { refresh: () => Promise<unknown>; readerId: string }) {
  const [personalFile, setPersonalFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [snapshotFile, setSnapshotFile] = useState<File | null>(null)
  const [sourceBackup, setSourceBackup] = useState<{ jobId: string; added: number; skipped: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  function choosePersonal(file: File | null) {
    setPersonalFile(file)
    setPreview(null)
    setNotice('')
  }

  async function previewBackup() {
    if (!personalFile) return
    setBusy(true)
    setNotice('')
    try {
      const backup: unknown = JSON.parse(await personalFile.text())
      const response = await fetch('/api/v1/imports/personal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId },
        body: JSON.stringify({ mode: 'preview', backup }),
      })
      if (!response.ok) throw new Error(await responseError(response))
      setPreview(await response.json() as Preview)
    } catch (error) {
      setPreview(null)
      setNotice(error instanceof SyntaxError ? 'Choose a valid Perigee JSON backup.' : error instanceof Error ? error.message : 'Could not preview this backup.')
    } finally {
      setBusy(false)
    }
  }

  async function restoreBackup() {
    if (!personalFile || !preview?.canRestore) return
    if (!confirm(`Restore ${countsLabel(preview.counts)}? This can only run on an empty library.`)) return
    setBusy(true)
    setNotice('')
    try {
      const backup: unknown = JSON.parse(await personalFile.text())
      const response = await fetch('/api/v1/imports/personal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Perigee-Reader': readerId },
        body: JSON.stringify({ mode: 'restore', backup }),
      })
      if (!response.ok) throw new Error(await responseError(response))
      const result = await response.json() as Restore
      await refresh()
      setNotice(`Restored ${countsLabel(result.counts)}.`)
      setPreview(null)
      setPersonalFile(null)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not restore this backup.')
    } finally {
      setBusy(false)
    }
  }

  async function importSnapshot() {
    if (!snapshotFile) return
    setBusy(true)
    setNotice('')
    setSourceBackup(null)
    try {
      const data = new FormData()
      data.append('snapshot', snapshotFile)
      const response = await fetch('/api/v1/imports/koreader', {
        method: 'POST',
        headers: { 'X-Perigee-Reader': readerId },
        body: data,
      })
      if (!response.ok) throw new Error(await responseError(response))
      const { jobId } = await response.json() as { jobId: string }
      const statusResponse = await fetch(`/api/v1/imports/${encodeURIComponent(jobId)}`)
      if (!statusResponse.ok) throw new Error(await responseError(statusResponse))
      const status = await statusResponse.json() as { added: number; skipped: number }
      setSourceBackup({ jobId, ...status })
      await refresh()
      setNotice(`Imported ${status.added} words; skipped ${status.skipped}.`)
      setSnapshotFile(null)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not import this snapshot.')
    } finally {
      setBusy(false)
    }
  }

  return <section>
    <h2>Export and restore</h2>
    <p>Keep a personal copy of your library and review history.</p>
    <p><a href="/api/v1/exports/json">Download Perigee JSON</a>　<a href="/api/v1/exports/csv">Download CSV</a></p>

    <h3>Restore a Perigee backup</h3>
    <p>Restore includes entries, meanings, and review history. It requires an empty library.</p>
    <label>Personal JSON backup<input type="file" accept="application/json,.json" onChange={event => choosePersonal(event.currentTarget.files?.[0] ?? null)} /></label>
    <button className="secondary" disabled={busy || !personalFile} onClick={() => void previewBackup()}>Preview backup</button>
    {preview && <div className="notice" role="status">
      <p>This backup contains {countsLabel(preview.counts)}.</p>
      {preview.canRestore
        ? <button className="secondary" disabled={busy} onClick={() => void restoreBackup()}>Restore to empty library</button>
        : <p>Restore is unavailable because this library is not empty.</p>}
    </div>}

    <h3>Import a KOReader snapshot</h3>
    <p>Choose the vocabulary SQLite snapshot exported by KOReader.</p>
    <label>Vocabulary snapshot<input type="file" accept=".sqlite,.db,application/vnd.sqlite3,application/octet-stream" onChange={event => { setSnapshotFile(event.currentTarget.files?.[0] ?? null); setSourceBackup(null); setNotice('') }} /></label>
    <button className="secondary" disabled={busy || !snapshotFile} onClick={() => void importSnapshot()}>Import snapshot</button>
    {sourceBackup && <p>Source snapshot: <a href={`/api/v1/imports/${encodeURIComponent(sourceBackup.jobId)}/snapshot`}>Download original KOReader backup</a></p>}
    {notice && <p role="status">{notice}</p>}
  </section>
}
