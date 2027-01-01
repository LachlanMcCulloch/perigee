import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Capture, Entry } from './api'

type Book = NonNullable<Capture['book']>
type Source = { authors: string[]; cover?: string; link: string; priority: number }
type Shelf = {
  connections: {id:string}[]
  connectionId?: string
  items: {id:string; book:Book; match:
    {status:'unmatched'|'ambiguous'} |
    {status:'matched'; by:'confirmation'|'identifier'|'title-author'|'title'; book:{authors:string[]; deepLink:string; hasCover:boolean}}
  }[]
}
const Sources = createContext(new Map<string,Source>())
export const bookKey = (book:Book) => JSON.stringify([book.title,book.author,book.externalId])

// A meaning can have several captures. Keep the passage from the chosen book.
export function sourceBooks(items:Entry[]) {
  const groups = new Map<string,{book:Book; entries:Entry[]}>()
  for (const entry of items) {
    if (entry.status==='trash') continue
    const seen = new Set<string>()
    for (const capture of [entry.capture,...entry.occurrences]) {
      const book=capture.book
      if (!book) continue
      const key=bookKey(book)
      if (seen.has(key)) continue
      seen.add(key)
      const group=groups.get(key) ?? {book,entries:[]}
      group.entries.push({...entry,capture})
      groups.set(key,group)
    }
  }
  return [...groups.values()]
}

export function BookSources({readerId,signature,children}:{readerId:string;signature:string;children:ReactNode}) {
  const [sources,setSources]=useState(new Map<string,Source>())
  useEffect(()=>{
    if(!signature) { setSources(new Map()); return }
    const controller=new AbortController()
    const {signal}=controller
    async function fetchShelf(query=''):Promise<Shelf> {
      const response=await fetch('/api/v1/books'+query,{headers:{'X-Perigee-Reader':readerId},signal})
      if(!response.ok) throw Error('Books unavailable')
      return response.json()
    }
    async function refresh() {
      const first=await fetchShelf()
      const found=new Map<string,Source>()
      const conflicts=new Set<string>()
      function merge(shelf:Shelf) {
        if(!shelf.connectionId) return
        for(const {id,book,match} of shelf.items) {
          if(match.status!=='matched') continue
          const key=bookKey(book)
          const priority={confirmation:4,identifier:3,'title-author':2,title:1}[match.by]
          const previous=found.get(key)
          if(previous && previous.priority>priority) continue
          if(previous?.priority===priority) {
            if(previous.link!==match.book.deepLink) conflicts.add(key)
            continue
          }
          conflicts.delete(key)
          found.set(key,{priority,link:match.book.deepLink,authors:match.book.authors,
            cover:match.book.hasCover ? '/api/v1/books/'+id+'/cover?connection='+encodeURIComponent(shelf.connectionId) : undefined})
        }
      }
      merge(first)
      for (const connection of first.connections) {
        if(signal.aborted) return
        if(connection.id===first.connectionId) continue
        try { merge(await fetchShelf('?connection='+encodeURIComponent(connection.id))) }
        catch { /* Keep the other libraries usable. */ }
      }
      for(const key of conflicts) found.delete(key)
      if(!signal.aborted) setSources(found)
    }
    const update=()=>{void refresh().catch(()=>{/* Local book titles remain available offline. */})}
    update()
    window.addEventListener('online',update)
    return ()=>{controller.abort();window.removeEventListener('online',update)}
  },[readerId,signature])
  return <Sources.Provider value={sources}>{children}</Sources.Provider>
}

export function CoverArt({book,mini=false}:{book:Book;mini?:boolean}) {
  const src=useContext(Sources).get(bookKey(book))?.cover
  const [failed,setFailed]=useState('')
  return <span className={'cover'+(mini?' miniature':'')} aria-hidden="true">
    {mini ? book.title.slice(0,1) : book.title}
    {src && src!==failed && <img src={src} loading="lazy" alt="" onError={()=>setFailed(src)}/>}
  </span>
}

export function BookSource({book,link=false}:{book?:Book;link?:boolean}) {
  const sources=useContext(Sources)
  if(!book) return null
  const source=sources.get(bookKey(book))
  const author=book.author || source?.authors.join(', ')
  return <div className="reading-source">
    <CoverArt book={book} mini/>
    <div><span className="eyebrow">From your reading</span>
      <strong>{book.title}</strong>
      {author && <small>{author}</small>}
    </div>
    {link && source && <a className="book-link" href={source.link} target="_blank" rel="noreferrer"
      aria-label={`Open ${book.title} in BookOrbit (new tab)`} title="Open in BookOrbit">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13 4h7v7m0-7L10 14M9 5H4v15h15v-5"/>
      </svg>
    </a>}
  </div>
}
