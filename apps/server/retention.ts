import type {DatabaseSync} from 'node:sqlite'
import {transaction} from './database.ts'

const retention=30*86400000
export function purgeExpired(db:DatabaseSync,now=Date.now()){
  return transaction(db,()=>{
    const expired=db.prepare(`SELECT s.reader_id,s.meaning_id,m.entry_id FROM meaning_state s
      JOIN meanings m ON m.reader_id=s.reader_id AND m.id=s.meaning_id
      WHERE s.status='trash' AND s.trash_at<=?`).all(now-retention)
    for(const {reader_id:owner,meaning_id:id,entry_id:entry} of expired){
      db.prepare("INSERT INTO tombstones VALUES(?,'meaning',?,?)").run(owner,id,now)
      db.prepare(`INSERT INTO tombstones SELECT reader_id,'event',event_id,? FROM events
        WHERE reader_id=? AND entity_id=?`).run(now,owner,id)
      db.prepare(`DELETE FROM legacy_rows WHERE reader_id=? AND event_id IN
        (SELECT event_id FROM events WHERE reader_id=? AND entity_id=?)`).run(owner,owner,id)
      db.prepare('DELETE FROM events WHERE reader_id=? AND entity_id=?').run(owner,id)
      db.prepare('DELETE FROM schedules WHERE reader_id=? AND meaning_id=?').run(owner,id)
      db.prepare(`DELETE FROM regroupings WHERE reader_id=? AND EXISTS
        (SELECT 1 FROM json_each(moves) WHERE json_extract(value,'$.meaningId')=?)`).run(owner,id)
      db.prepare('DELETE FROM meanings WHERE reader_id=? AND id=?').run(owner,id)
      db.prepare(`DELETE FROM entries WHERE reader_id=? AND id=? AND NOT EXISTS
        (SELECT 1 FROM meanings WHERE reader_id=? AND entry_id=?)`).run(owner,entry,owner,entry)
      db.prepare('DELETE FROM sync_positions WHERE reader_id=?').run(owner)
    }
    return expired.length
  })
}
