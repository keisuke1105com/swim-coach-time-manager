const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const source=html.slice(html.indexOf('async function fetchBackupRows('),html.indexOf('// 管理者向け手動バックアップ'));
function fixture(tables,intercept=page=>page){
  const context=vm.createContext({sb:{from(table){
    const keys=[];
    const query={
      select(columns,options){assert.equal(options.count,'exact');return query;},
      order(key){keys.push(key);return query;},
      async range(from,to){
        const rows=tables[table]||[];
        assert.ok(keys.length);
        return intercept({data:rows.slice(from,Math.min(to+1,from+2)),count:rows.length},table,from);
      }
    };
    return query;
  }}});
  vm.runInContext(source,context);
  return context;
}
const ranking={swimmer_id:'inactive',stroke:'自由形',course:'長水路',distance:50,ranking_year:2026,school_class:'高校'};

test('exports version 1 with counted pages, inactive swimmers, and both ranking tables',async()=>{
  const tables={swimmers:[{id:'inactive',active:false}],swimmer_admin_rankings:[ranking,{...ranking,distance:100},{...ranking,distance:200}],
    swimmer_ranking_share_cache:[{job_key:'same_grade_2026',progress:{rankingCache:{old:4}}}]};
  const exported=JSON.parse(JSON.stringify(await fixture(tables).collectSwimBackup()));
  assert.equal(exported.format_version,1);
  assert.equal(exported.counts.swimmer_admin_rankings,3);
  assert.deepEqual(exported.data.swimmer_admin_rankings,tables.swimmer_admin_rankings);
  assert.deepEqual(exported.data.swimmer_ranking_share_cache,tables.swimmer_ranking_share_cache);
});
test('rejects duplicate keys, truncated pages, changing counts, and invalid swimmer links',async()=>{
  await assert.rejects(fixture({x:[{id:1},{id:1}]}).fetchBackupRows('x',['id']),/重複/);
  await assert.rejects(fixture({},()=>({data:[],count:1})).fetchBackupRows('x',['id']),/一致/);
  await assert.rejects(fixture({x:[{id:1},{id:2},{id:3}]},(page,table,from)=>({...page,count:from?4:3})).fetchBackupRows('x',['id']),/件数が変わりました/);
  await assert.rejects(fixture({swimmer_admin_rankings:[ranking]}).collectSwimBackup(),/対象選手/);
});
