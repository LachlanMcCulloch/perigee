import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LookupResult,Sense } from './index.ts'

const root:string=createRequire(import.meta.url)('wordnet-db').path
const files={noun:'noun',verb:'verb',adj:'adjective',adv:'adverb'} as const
type File=keyof typeof files
const indexes=new Map<File,string[]>()
const data=new Map<File,Buffer>()

function offsets(file:File,key:string) {
  let lines=indexes.get(file)
  if(!lines){
    lines=readFileSync(join(root,'index.'+file),'utf8').split('\n').filter(s=>s && s[0]!==' ')
    indexes.set(file,lines)
  }
  let low=0, high=lines.length
  while(low<high){
    const mid=(low+high)>>>1
    if(lines[mid]<key+' ') low=mid+1
    else high=mid
  }
  const line=lines[low]
  if(!line?.startsWith(key+' ')) return []
  const fields=line.trim().split(/ +/)
  return fields.slice(-Number(fields[2]))
}

function sense(file:File,offset:string):Sense {
  let bytes=data.get(file)
  if(!bytes){
    bytes=readFileSync(join(root,'data.'+file))
    data.set(file,bytes)
  }
  const start=Number(offset)
  const line=bytes.toString('utf8',start,bytes.indexOf(10,start))
  const [header,gloss]=line.split(' | ')
  const fields=header.split(' ')
  if(fields[0]!==offset || !gloss) throw Error('Invalid WordNet data offset')
  const synonyms=Array.from({length:parseInt(fields[3],16)},(_,i)=>fields[4+2*i].replaceAll('_',' '))
  const [definition,...examples]=gloss.trim().split(/; (?=")/)
  return {id:'wn31-'+file+'-'+offset,definition,partOfSpeech:files[file],synonyms,examples}
}

const irregular=new Map(Object.entries({mice:'mouse',feet:'foot',children:'child',teeth:'tooth',ran:'run',went:'go',leaves:'leaf'}))
export function lookupEnglish(surface:string):LookupResult|undefined {
  const key=surface.trim().normalize().toLowerCase().replace(/\s+/g,'_')
  if(!key) return
  const stems=[irregular.get(key)]
  if(key.length>4 && (key.endsWith('ing') || key.endsWith('ed'))){
    const stem=key.replace(/(ing|ed)$/,'')
    const verbs=[stem,stem+'e',stem.replace(/(.)\1$/,'$1')]
    stems.push(...verbs.filter(v=>offsets('verb',v).length))
  }
  stems.push(key)
  if(key.endsWith('ies')) stems.push(key.slice(0,-3)+'y')
  if(key.endsWith('s')) stems.push(key.slice(0,-1))
  if(key.endsWith('es')) stems.push(key.slice(0,-2))
  for(const candidate of new Set(stems)){
    if(!candidate) continue
    const senses=(Object.keys(files) as File[]).flatMap(file=>offsets(file,candidate).map(offset=>sense(file,offset)))
    if(senses.length) return {lemma:candidate.replaceAll('_',' '),senses}
  }
}
