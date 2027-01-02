export function Orbit({ className = 'orbit' }: { className?: string }) {
  return <svg aria-hidden="true" className={className} viewBox="0 0 220 210" fill="none" stroke="currentColor">
    <g transform="rotate(-35 110 105)">
      <ellipse cx="110" cy="105" rx="107" ry="46" />
      <ellipse cx="110" cy="105" rx="94" ry="78" opacity=".4" />
      <circle cx="110" cy="105" r="33" fill="currentColor" opacity=".22" />
      <path d="M110 72a33 33 0 0 0 0 66a24 33 0 0 1 0-66" fill="currentColor" />
      <circle cx="110" cy="59" r="6" fill="currentColor" />
    </g>
    <path d="M60 30v16m-8-8h16M160 144v12m-6-6h12" />
  </svg>
}

const paths = {
  today: 'M3 11 12 3l9 8v10h-6v-6H9v6H3Z',
  library: 'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20',
  activity: 'M3 20h18M6 17v-5m6 5V5m6 12V9',
  capture: 'M12 3v18M3 12h18',
  settings: 'M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8 2 2m0-12-2 2m-8 8-2 2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  account: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20 15A8 8 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1m0-14-1 1M6 18l-1 1m12-7a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  chevron: 'm6 9 6 6 6-6',
}

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
