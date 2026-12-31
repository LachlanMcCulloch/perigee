/** A local, synthetic dictionary sense used to define the adapter contract. */
export interface Sense {
  readonly id: string
  readonly definition: string
  readonly partOfSpeech: 'noun' | 'verb' | 'adjective' | 'adverb'
  readonly examples?: readonly string[]
  readonly synonyms?: readonly string[]
}

export interface LookupResult {
  readonly lemma: string
  readonly senses: readonly Sense[]
}

// Synthetic fixtures keep the adapter deterministic and free of bundled third-party data.
const entries: Readonly<Record<string, LookupResult>> = {
  bank: {
    lemma: 'bank',
    senses: [
      { id: 'bank.n.1', definition: 'Land beside a body of water.', partOfSpeech: 'noun', examples: ['They sat on the river bank.'], synonyms: ['shore'] },
      { id: 'bank.n.2', definition: 'An institution that keeps and lends money.', partOfSpeech: 'noun', examples: ['She visited the bank.'] },
      { id: 'bank.v.1', definition: 'To rely on or expect something.', partOfSpeech: 'verb', examples: ['We bank on your help.'] },
    ],
  },
  run: {
    lemma: 'run',
    senses: [
      { id: 'run.v.1', definition: 'Move swiftly on foot.', partOfSpeech: 'verb', examples: ['They run every morning.'] },
      { id: 'run.n.1', definition: 'A continuous period or sequence.', partOfSpeech: 'noun', examples: ['A long run of good luck.'] },
    ],
  },
  mouse: {
    lemma: 'mouse',
    senses: [
      { id: 'mouse.n.1', definition: 'A small rodent.', partOfSpeech: 'noun' },
      { id: 'mouse.n.2', definition: 'A hand-operated device for controlling a computer.', partOfSpeech: 'noun' },
    ],
  },
}

// These fixture mappings model a few irregular and regular surface forms. Lookup never
// rewrites the caller's captured spelling; it only supplies a canonical lemma and senses.
const forms: Readonly<Record<string, string>> = {
  banks: 'bank', banked: 'bank', banking: 'bank',
  runs: 'run', ran: 'run', running: 'run',
  mice: 'mouse',
}

/** Resolve a word or known inflected surface form using the bundled local fixture. */
export function lookup(word: string): LookupResult | undefined {
  if (typeof word !== 'string') return undefined
  const normalized = word.trim().toLocaleLowerCase('en-US')
  if (!normalized) return undefined
  const lemma = Object.hasOwn(forms, normalized) ? forms[normalized] : normalized
  return Object.hasOwn(entries, lemma) ? entries[lemma] : undefined
}
