const {openRankingDatabase}=require('./admin-ranking-db-fixture.cjs');
const assert=require('node:assert/strict');

async function run(){
  const {db,swimmer,admin,coach,pending}=await openRankingDatabase();
  try{
    const become=async(role,user='')=>{
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
      await db.exec('set role '+role);
    };
    const entry={swimmer_id:swimmer,stroke:'自由形',distance:100,course:'長水路',ranking_year:2026,
      school_class:'高校',time_seconds:62.34,yamanashi_school_rank:3,national_school_rank:128,
      national_rank:356,aqua_points:582,source:'screenshot'};
    const write=async patch=>(await db.query('select public.save_swimmer_admin_ranking($1::jsonb) as row',[JSON.stringify(patch)])).rows[0].row;
    const list=async()=> (await db.query('select * from public.swimmer_admin_rankings')).rows;

    await become('anon');
    await assert.rejects(list,/permission denied/);
    await assert.rejects(()=>write(entry),/permission denied/);
    await become('authenticated',coach);
    assert.deepEqual(await list(),[]);
    await assert.rejects(()=>write(entry),{code:'42501'});
    await assert.rejects(()=>db.query(`
      insert into public.swimmer_admin_rankings (swimmer_id,stroke,distance,course,ranking_year,school_class,time_seconds,national_rank,source)
      values ($1,'自由形',100,'長水路',2026,'高校',62.34,356,'manual')`,[swimmer]),{code:'42501'});
    await become('authenticated',admin);

    const original=await write(entry);
    assert.equal(original.aqua_points,582);
    assert.deepEqual(await write(entry),original,'duplicate image does not change timestamp or create rows');
    const {yamanashi_school_rank,national_school_rank,national_rank,aqua_points,...keyAndTime}=entry;
    await Promise.all([
      write({...keyAndTime,national_rank:359}),
      write({...keyAndTime,aqua_points:583})
    ]);
    const [merged]=await list();
    assert.equal(merged.national_rank,359);
    assert.equal(merged.aqua_points,583);
    await write(entry);
    const corrected=await write({...keyAndTime,national_rank:357,aqua_points:null,source:'manual'});
    assert.equal(corrected.national_rank,357);
    assert.equal(corrected.aqua_points,aqua_points);
    assert.equal(corrected.yamanashi_school_rank,yamanashi_school_rank);
    assert.equal(corrected.national_school_rank,national_school_rank);
    assert.equal(corrected.source,'manual');
    await assert.rejects(()=>write({...keyAndTime,national_rank:1,time_seconds:60}),/記録タイムを変更/);
    await assert.rejects(()=>write({...entry,national_rank:0}),{code:'23514'});
    await assert.rejects(()=>write({...entry,stroke:'個人メドレー'}),{code:'23514'});

    for(const different of [{course:'短水路'},{stroke:'背泳ぎ'},{distance:200},{ranking_year:2025},{school_class:'中学'}]){
      await write({...entry,...different,national_rank:401});
    }
    const rows=await list();
    assert.equal(rows.length,6);
    assert.equal(rows.filter(r=>r.national_rank===401).length,5);
    assert.equal(rows.filter(r=>r.national_rank===357).length,1);
    const legacy=(await db.query("select public.merge_swimmer_ranking_cache('same_grade_2026','{}') as data")).rows[0].data;
    assert.equal(legacy.rankingCache['nationalRank|synthetic'].gradeRank,9);
    await become('authenticated',coach);
    assert.deepEqual((await list()).map(r=>r.national_rank).sort(),rows.map(r=>r.national_rank).sort());
    assert.equal((await db.query('update public.swimmer_admin_rankings set aqua_points=0')).affectedRows,0);
    await become('authenticated',pending);
    assert.deepEqual(await list(),[]);
    await assert.rejects(()=>write(entry),{code:'42501'});
    console.log('PASS: PostgreSQL migration, RLS roles, sparse merge, duplicate, key separation and legacy RPC');
  }finally{
    await db.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
