export const readers=['a','b'].map(id=>({v:1,id,role:'reader',timezone:'Australia/Sydney'}))
export const devices=readers.map(({id})=>({v:1,id:'device-'+id,readerId:id,name:'Kindle'}))
const lookup={v:1,id:'one',word:'leaves',source:'koreader',capturedAt:'2026-01-01T09:00:00Z'}
export const items=[lookup,{...lookup,id:'two',context:{before:'The ',after:' fell.'}}]
export const review={v:1,id:'evt-42',type:'review',entityId:'sense-9',occurredAt:'2026-01-01T10:00:00Z',baseRevision:3,payload:{rating:'good',mode:'scheduled',schedulerVersion:'5.2.3'}}
export const crossOwner={readerId:'a',deviceId:devices[1].id}
