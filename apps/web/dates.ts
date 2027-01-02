export function addedLabel(value:string,now=new Date()) {
  const date=new Date(value)
  const days=Math.floor((Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())-
    Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()))/86400000)
  if(days===0) return 'today'
  return days>0 ? `${days}d ago` : `in ${-days}d`
}

export function addedTitle(value:string) {
  return new Intl.DateTimeFormat(undefined,{dateStyle:'medium'}).format(new Date(value))
}
