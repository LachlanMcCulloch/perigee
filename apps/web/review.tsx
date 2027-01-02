import { addedTitle } from './dates'
import { BookSource, CoverArt, sourceBooks, bookKey } from './sources'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { Entry } from './api'
import { Icon, Orbit } from './visuals'

export type Rating = 'again' | 'good'
const curve = 'cubic-bezier(.2,.7,.3,1)'
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function Passage({ entry }: { entry: Entry }) {
  const { context } = entry.capture
  if (!context?.before && !context?.after) return null
  return <blockquote>{context.before}<mark>{entry.capture.word}</mark>{context.after}</blockquote>
}

interface ReviewProps {
  backLabel: string
  entries: Entry[]
  step: number
  previous: Rating | undefined
  leave: () => void
  rate: (rating: Rating) => void
  undo: () => void
  next: () => void
  today: number
  goal: number
  more: boolean
  practice: boolean
}

export function Review({ backLabel, entries, step, previous, leave, rate, undo, next, today, goal, more, practice }: ReviewProps) {
  const entry = entries[step]
  const [face, setFace] = useState<'prompt' | 'answer'>( 'prompt')
  const [hint, setHint] = useState(false)
  const [armed, setArmed] = useState<Rating>()
  const stage = useRef<HTMLDivElement>(null)
  const animated = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const pendingMotion = useRef<{ action: 'rate' | 'undo' | 'reveal'; rating?: Rating }>(null)
  const pointer = useRef<{ id: number; x: number; y: number; moving: boolean; node: HTMLDivElement }>(null)
  const applied = useRef(false)

  function clearMotion() {
    overlay.current?.replaceChildren()
    animated.current?.getAnimations({ subtree: true }).forEach(animation => animation.cancel())
  }

  function resetPointer() {
    const current = pointer.current
    pointer.current = null
    if (current?.node.hasPointerCapture(current.id)) current.node.releasePointerCapture(current.id)
    if (animated.current) animated.current.style.transform = ''
    setArmed(undefined)
  }

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    function cancel() {
      resetPointer()
      clearMotion()
    }
    window.addEventListener('blur', cancel)
    preference.addEventListener('change', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      preference.removeEventListener('change', cancel)
    }
  }, [])

  useLayoutEffect(() => {
    applied.current = false
    const motion = pendingMotion.current
    pendingMotion.current = null
    const node = animated.current
    if (!motion || !node || reduced()) return
    if (motion.action === 'reveal') {
      node.querySelectorAll('.reveal-content, .actions').forEach(content => {
        content.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 180, easing: curve })
      })
    } else if (motion.action === 'undo') {
      const offset = Math.min(node.offsetWidth * .12, 64) * (motion.rating === 'again' ? -1 : 1)
      node.animate([{ opacity: 0, translate: offset + 'px' }, { opacity: 1, translate: '0' }], { duration: 200, easing: curve })
    } else {
      node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: 50, fill: 'backwards', easing: curve })
    }
  }, [face, step, entries])

  function reveal() {
    if (face === 'answer') return
    clearMotion()
    pendingMotion.current = { action: 'reveal' }
    setHint(false)
    setFace('answer')
    stage.current?.focus({ preventScroll: true })
  }

  function apply(rating: Rating) {
    if (!entry || face !== 'answer' || applied.current) return
    applied.current = true
    clearMotion()
    const node = animated.current
    if (!reduced() && node && overlay.current) {
      const rect = node.getBoundingClientRect()
      const copy = node.cloneNode(true) as HTMLDivElement
      copy.inert = true
      copy.setAttribute('aria-hidden', 'true')
      copy.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;margin:0;`
      overlay.current.appendChild(copy)
      const offset = Math.min(rect.width * .52, 240) * (rating === 'again' ? -1 : 1)
      copy.animate([{ opacity: 1, translate: '0' }, { opacity: 0, translate: offset + 'px' }], { duration: 200, easing: curve }).finished.then(() => copy.remove(), () => copy.remove())
    }
    resetPointer()
    pendingMotion.current = { action: 'rate' }
    setHint(false)
    setFace('prompt')
    rate(rating)
    stage.current?.focus({ preventScroll: true })
  }

  function restore() {
    if (!previous) return
    clearMotion()
    resetPointer()
    pendingMotion.current = { action: 'undo', rating: previous }
    setHint(false)
    setFace('answer')
    undo()
    stage.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (!entry || !matchMedia('(min-width:761px)').matches ||
        event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
        (event.target instanceof Element && event.target.closest('button,summary,input,select,textarea,a,[contenteditable]'))) return
      const rating = event.key === 'ArrowLeft' ? 'again' : event.key === 'ArrowRight' ? 'good' : undefined
      if (face === 'prompt' && event.code === 'Space') {
        event.preventDefault()
        if (!event.repeat) reveal()
      } else if (face === 'answer' && rating) {
        event.preventDefault()
        if (!event.repeat) apply(rating)
      }
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  })

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!matchMedia('(max-width:760px)').matches || !event.isPrimary || event.button !== 0 || pointer.current ||
      (event.target instanceof Element && event.target.closest('button,summary,input,select,textarea,a'))) return
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moving: false, node: event.currentTarget }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function threshold(dx: number, dy: number, width: number) {
    return Math.abs(dx) >= Math.max(60, width * .18) && Math.abs(dx) >= 2 * Math.abs(dy)
      ? dx < 0 ? 'again' : 'good' : undefined
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const tracked = pointer.current
    if (!tracked || tracked.id !== event.pointerId) return
    const dx = event.clientX - tracked.x
    const dy = event.clientY - tracked.y
    const width = tracked.node.offsetWidth
    if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx)) return cancel()
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) tracked.moving = true
    if (!tracked.moving) return
    if (!reduced() && animated.current) {
      animated.current.style.transform = `translateX(${Math.sign(dx) * Math.min(Math.abs(dx) * .85, width * .6)}px)`
    }
    setArmed(threshold(dx, dy, width))
  }

  function cancel() {
    if (!pointer.current) return
    const node = animated.current
    const transform = node?.style.transform
    resetPointer()
    if (node && transform && !reduced()) {
      node.animate([{ transform }, { transform: 'none' }], { duration: 150, easing: curve })
    }
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    const tracked = pointer.current
    if (!tracked || tracked.id !== event.pointerId) return
    const rating = tracked.moving && threshold(event.clientX - tracked.x, event.clientY - tracked.y, tracked.node.offsetWidth)
    if (rating) apply(rating)
    else cancel()
  }

  const revisited = entry ? [] : sourceBooks(entries)
  const hasContext = entry?.capture.context && Boolean(entry.capture.context.before || entry.capture.context.after)
  return <div className="review" ref={stage} tabIndex={-1}>
    <div className="session-head">
      <button onClick={leave}>‹　{backLabel}</button>
      {practice ? <span className="eyebrow">Free practice</span> : <div className="steps">
        {entries.map((word, index) => <i key={word.id} aria-hidden="true" className={index < step ? 'done' : index === step ? 'now' : ''} />)}
        <span>{Math.min(step + 1, entries.length)} of {entries.length}</span>
      </div>}
      {previous ? <button className="link" onClick={restore}>↶ Undo</button> : <span />}
    </div>
    <div className="motion-layer" ref={overlay} aria-hidden="true" />
    <div className="review-face" ref={animated}>
      {entry ? <>
        <section className={face === 'prompt' ? 'sheet prompt' : 'sheet'} key={entry.id}>
          {face === 'prompt' ? <>
            <Orbit />
            <div className="front">
              <span className="eyebrow desktop-review">Recall</span>
              <h1 className="term">{entry.lemma}</h1>
              <p className="recall desktop-review">What does this word mean?</p>
            </div>
            <button className="mobile-reveal" onClick={reveal}>Tap to reveal</button>
            {(hasContext || entry.capture.book) && <div className="hint-guard">
              <button className="context-toggle" aria-expanded={hint} onClick={() => setHint(!hint)}>
                <Icon name="library" />
                <span>{hint ? 'Hide' : 'Show'} {entry.capture.book ? 'book hint' : 'context'}</span>
                <span className="chevron"><Icon name="chevron" /></span>
              </button>
              <div className="passage-body"><div>{hint && <><BookSource book={entry.capture.book}/><Passage entry={entry} /></>}</div></div>
            </div>}
          </> : <div className="answer" onPointerDown={start} onPointerMove={move} onPointerUp={release} onPointerCancel={cancel} onLostPointerCapture={cancel}>
            <Orbit />
            <span className="eyebrow desktop-review">Recall</span>
            <h1 className="term">{entry.lemma}</h1>
            <div className="reveal-content">
              {entry.partOfSpeech && <span className="eyebrow">{entry.partOfSpeech}</span>}
              <p className="definition">{entry.definition || 'No definition available.'}</p>
              {practice && entry.addedAt && <time className="added-date" dateTime={entry.addedAt}>Added {addedTitle(entry.addedAt)}</time>}
              <Passage entry={entry} />
              <BookSource book={entry.capture.book}/>
            </div>
          </div>}
        </section>
        <div className="actions">
          {face === 'answer' ? <>
            <button className={'secondary' + (armed === 'again' ? ' armed' : '')} onClick={() => apply('again')}>Still learning <kbd>←</kbd></button>
            <button className={'primary' + (armed === 'good' ? ' armed' : '')} onClick={() => apply('good')}>Got it <kbd>→</kbd></button>
          </> : <button className="primary desktop-review" onClick={reveal}>Reveal meaning <kbd>Space</kbd></button>}
        </div>
      </> : <>
        <section className="end">
          <Orbit className="end-orbit" />
          <span className="eyebrow">{practice ? 'Practice complete' : 'Batch complete'}</span>
          <h1>{step} {step === 1 ? 'word' : 'words'} {practice ? 'practised' : 'reviewed'}</h1>
          {revisited.length>0 && <div className="revisited"><span className="eyebrow">Books revisited</span>
            {revisited.map(({book})=><div key={bookKey(book)}><CoverArt mini book={book}/>{book.title}</div>)}
          </div>}
          {!practice && <p>{today} of {goal} today</p>}
        </section>
        <div className="actions">
          <button className="secondary" onClick={leave}>Finish</button>
          {more && <button className="primary" onClick={next}>Continue reviewing →</button>}
        </div>
      </>}
    </div>
  </div>
}
