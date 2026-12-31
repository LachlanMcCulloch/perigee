import sqlite3, tempfile
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    source = sqlite3.connect(Path(tmp)/'live')
    source.execute('pragma journal_mode=wal')
    source.executescript("""
    create table title(id integer primary key,name text);
    create table vocabulary(word text primary key,title_id integer,prev_context text, next_context text,review_count integer);
    insert into title values(1,'The Glass Coast');
    insert into vocabulary values('liminal',1,'a','shore',8),('tide',null,null,null,2);
    """)
    snapshot = sqlite3.connect(Path(tmp)/'snapshot')
    source.backup(snapshot)
    assert snapshot.execute('pragma integrity_check').fetchone()==('ok',)
    store = sqlite3.connect(':memory:')
    store.execute('create table history(reader,device,word,title,prior,following,reviews,primary key(reader,device,word))')
    for reader in ('a','a','b'):
        rows = snapshot.execute('select word,name,prev_context,next_context,review_count from vocabulary left join title on title.id=title_id')
        store.executemany('insert or ignore into history values(?,?,?,?,?,?,?)',[(reader,'kindle',*row) for row in rows])
    assert store.execute('select reader,count(*),sum(reviews) from history group by reader order by reader').fetchall()==[('a',2,10),('b',2,10)]
    assert store.execute("select title,prior,following from history where word='liminal'").fetchone()==('The Glass Coast','a','shore')
    print('Synthetic snapshot and retry probe passed')
