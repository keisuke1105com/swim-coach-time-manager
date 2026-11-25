const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');

async function run(){
  const db=new PGlite();
  const swimmer='00000000-0000-0000-0000-000000000010';
  const admin='00000000-0000-0000-0000-000000000001';
  const coach='00000000-0000-0000-0000-000000000002';
  try{
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      grant usage on schema auth to anon,authenticated,service_role;
      create function auth.uid() returns uuid language sql stable as
        'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      create function auth.role() returns text language sql stable as 'select current_user::text';
      create table public.swimmers(id uuid primary key);
      create table public.swim_share_admins(user_id uuid primary key);
      create function public.is_swim_share_admin() returns boolean language sql stable security definer set search_path='' as
        'select exists (select 1 from public.swim_share_admins where user_id=(select auth.uid()))';
      insert into public.swimmers values ('${swimmer}');
      insert into public.swim_share_admins values ('${admin}');
      create table public.swimmer_ranking_share_cache(job_key text primary key, progress jsonb, updated_at timestamptz);
      alter table public.swimmer_ranking_share_cache enable row level security;
      grant select,insert,update on public.swimmer_ranking_share_cache to authenticated;
      create policy legacy_admin on public.swimmer_ranking_share_cache to authenticated using (public.is_swim_share_admin());
      insert into public.swimmer_ranking_share_cache values
        ('same_grade_2026','{"rankingCache":{"nationalRank|synthetic":{"found":true,"gradeRank":9}}}',now());
    `);
    await db.exec(readFileSync('supabase/setup/weekly-ranking-cache.sql','utf8'));
    await db.exec(readFileSync('supabase/migrations/20261125063347_admin_swimmer_rankings.sql','utf8'));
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
    assert.deepEqual(await list(),[]);
    assert.equal((await db.query('update public.swimmer_admin_rankings set aqua_points=0')).affectedRows,0);
    console.log('PASS: PostgreSQL migration, RLS roles, sparse merge, duplicate, key separation and legacy RPC');
  }finally{
    await db.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
