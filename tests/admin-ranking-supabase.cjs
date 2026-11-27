const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const http=require('node:http');
const {createClient}=require('@supabase/supabase-js');
const {chromium}=require('playwright');

const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const swimmer='00000000-0000-4000-8000-000000000010';
const rank={swimmer_id:swimmer,stroke:'自由形',distance:100,course:'長水路',
  ranking_year:2026,school_class:'高校',time_seconds:62.34,source:'manual'};
const password=randomBytes(24).toString('hex');

function isolatedStack(){
  const workdir=fs.realpathSync(process.env.SWIM_SUPABASE_WORKDIR||'.');
  const config=fs.readFileSync(path.join(workdir,'supabase/config.toml'),'utf8');
  const id=path.basename(workdir);
  assert.match(id,/^swim-phase5[.-][a-zA-Z0-9]+$/);
  assert.ok(config.includes('project_id = "'+id+'"'));
  assert.ok(!fs.existsSync(path.join(workdir,'supabase/.temp/project-ref')),'linked projects are excluded');
  const cli=process.env.SWIM_SUPABASE_CLI||'supabase';
  const status=JSON.parse(execFileSync(cli,['status','--workdir',workdir,'-o','json'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
  const api=new URL(status.API_URL);
  assert.ok(['127.0.0.1','localhost'].includes(api.hostname)&&api.protocol==='http:');
  const container='supabase_db_'+id;
  assert.equal(execFileSync('docker',['inspect','--format','{{.State.Running}}',container],{encoding:'utf8'}).trim(),'true');
  const sql=source=>execFileSync('docker',['exec','-i',container,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{
    input:source,encoding:'utf8'
  });
  return {api:api.origin,status,sql};
}
const options={auth:{persistSession:false,autoRefreshToken:false}};
function result({data,error}){if(error)throw Error(error.message);return data;}

async function browserChecks(api,key,accounts){
  const umd=path.join(path.dirname(require.resolve('@supabase/supabase-js')),'umd/supabase.js');
  const server=http.createServer((req,res)=>{
    const route=new URL(req.url,'http://localhost').pathname;
    const send=(data,type)=>{res.setHeader('Content-Type',type);res.end(data);};
    if(route==='/config.js')return send('window.SUPABASE_URL='+JSON.stringify(api)+';window.SUPABASE_PUBLISHABLE_KEY='+JSON.stringify(key)+';','text/javascript');
    if(route==='/supabase-test.js')return send(fs.readFileSync(umd),'text/javascript');
    if(route==='/')return send(read('index.html').replace('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2','/supabase-test.js'),'text/html; charset=utf-8');
    const file=path.resolve(root,'.'+route);
    const types={'.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.json':'application/json'};
    if(file.startsWith(root+path.sep)&&types[path.extname(file)]&&fs.existsSync(file)&&fs.statSync(file).isFile()){
      return send(fs.readFileSync(file),types[path.extname(file)]);
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});
    async function login(role){
      const page=await browser.newPage({acceptDownloads:true});
      await page.route('**/*',route=>{
        const address=new URL(route.request().url());
        return [url,api].includes(address.origin)?route.continue():route.abort();
      });
      await page.clock.setFixedTime(new Date('2026-11-26T04:00:00Z'));
      await page.goto(url);
      await page.locator('#email').fill(accounts[role].email);
      await page.locator('#password').fill(password);
      await page.getByRole('button',{name:'ログイン',exact:true}).click();
      if(role==='pending')await page.getByText(/未承認または停止中/).waitFor();
      else await page.locator('#tabs').waitFor();
      return page;
    }
    async function openAthlete(page){
      await page.locator('#tabs [data-tab=players]').click();
      await page.getByRole('button',{name:'詳細',exact:true}).click();
    }
    const a=await login('admin'), b=await login('admin');
    await openAthlete(a);
    await openAthlete(b);
    const panel=a.locator('#adminRanking');
    await panel.getByText('582 pt',{exact:true}).waitFor();
    await a.locator('#players').getByText(/JOまであと|JO突破　達成率/).first().waitFor();
    await a.locator('#players').getByText(/目標 1:01\.00/).waitFor();
    await panel.getByRole('button',{name:'画像取込・手入力'}).click();
    await panel.locator('[name=time]').fill('1:02.34');
    await panel.locator('[name=national_rank]').fill('360');
    await panel.locator('[name=verified]').check();
    await panel.getByRole('button',{name:'保存内容を確認する'}).click();
    await panel.getByRole('button',{name:'確認して保存'}).click();
    await panel.getByText('360位',{exact:true}).waitFor();
    await b.reload();
    await b.locator('#adminRanking').getByText('360位',{exact:true}).waitFor();
    await b.locator('#adminRanking').getByText('582 pt',{exact:true}).waitFor();
    await b.locator('#tabs [data-tab=home]').click();
    await b.locator('#homeManagement summary').first().click();
    b.on('dialog',dialog=>dialog.accept());
    const [download]=await Promise.all([b.waitForEvent('download'),b.locator('#backupDownloadBtn').click()]);
    const backup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(backup.counts.swimmers,1);
    assert.equal(backup.counts.swim_records,1);
    assert.equal(backup.counts.swimmer_admin_rankings,1);
    assert.equal(backup.data.swimmer_admin_rankings[0].national_rank,360);
    assert.equal(backup.data.swimmer_admin_rankings[0].swimmer_id,backup.data.swimmers[0].id);
    assert.equal(backup.data.swimmer_ranking_share_cache[0].progress.rankingCache.synthetic.rank,91);
    const coach=await login('coach');
    await openAthlete(coach);
    await coach.locator('#players').getByText(/目標 1:01\.00/).waitFor();
    const coachPanel=coach.locator('#adminRanking');
    await coachPanel.getByText('360位',{exact:true}).waitFor();
    await coachPanel.getByRole('button',{name:'再読み込み'}).click();
    await coachPanel.getByText('360位',{exact:true}).waitFor();
    assert.equal(await coachPanel.locator('[data-edit], [data-save], input[type=file]').count(),0);
    assert.equal(await coach.locator('#backupDownloadBtn').count(),0);
    const pending=await login('pending');
    assert.equal(await pending.locator('#app').isVisible(),false);
    console.log('PASS browser: real Auth sign-in, two independent sessions, save/reload, JO, goals, JSON backup and denied roles');
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}

async function run(){
  const {api,status,sql}=isolatedStack();
  const key=status.ANON_KEY||status.PUBLISHABLE_KEY;
  const secret=status.SERVICE_ROLE_KEY||status.SECRET_KEY;
  assert.ok(key&&secret,'local CLI must expose test keys');
  const service=createClient(api,secret,options);
  const accounts={};
  async function user(role){
    const email=role+'@swim-test.example';
    const {user}=result(await service.auth.admin.createUser({email,password,email_confirm:true}));
    assert.match(user.id,/^[0-9a-f-]{36}$/i);
    accounts[role]={id:user.id,email};
  }
  sql(read('tests/fixtures/admin-ranking-supabase-base.sql'));
  await user('admin');await user('coach');
  sql("insert into public.swim_share_admins values ('"+accounts.admin.id+"')");
  sql(read('supabase/setup/01-authz-foundation.sql'));
  await user('pending');
  const policies=read('supabase/setup/02-enforce-permissions.sql');
  // The legacy policy names are prerequisites of the production migration.
  // Deny-all placeholders are sufficient because that migration replaces them.
  const oldPolicies=[...policies.matchAll(/^DROP POLICY ("[^"]+") ON (public\.\w+);$/gm)]
    .map(([,name,table])=>'create policy '+name+' on '+table+' using (false);');
  sql(oldPolicies.join('\n'));
  sql(policies);
  sql(read('supabase/setup/weekly-ranking-cache.sql'));
  sql(`
    alter table public.swim_jasf_matching_config enable row level security;
    grant select on public.swim_jasf_matching_config to authenticated;
    create policy matching_test_read on public.swim_jasf_matching_config for select to authenticated
      using ((select public.is_swim_coach_approved()));
    insert into public.swim_jasf_matching_config values (1,'{}');
    insert into public.swimmers (id,name,age_group,gender,birth_date,sort_order)
      values ('${swimmer}','合成 選手','CS','男子','2009-07-12',1);
    insert into public.swim_records (swimmer_id,stroke,distance,course,time_seconds,meet_name,record_date,is_personal_best,is_jo_qualified,laps)
      values ('${swimmer}','自由形',100,'長水路',62.34,'合成大会','2026-11-01',true,false,'[]');
    insert into public.swimmer_goals (swimmer_id,stroke,distance,course,target_seconds,updated_by)
      values ('${swimmer}','自由形',100,'長水路',61,'${accounts.admin.id}');
    insert into public.swimmer_ranking_share_cache values ('same_grade_2026','{"rankingCache":{"synthetic":{"rank":91}}}',now());
    notify pgrst, 'reload schema';
  `);
  const client=async role=>{
    const db=createClient(api,key,options);
    result(await db.auth.signInWithPassword({email:accounts[role].email,password}));
    result(await db.rpc('request_coach_access'));
    return db;
  };
  const [admin,other,coach,pending]=await Promise.all(['admin','admin','coach','pending'].map(client));
  const anon=createClient(api,key,options);
  assert.equal(result(await admin.rpc('is_swim_share_admin')),true);
  assert.equal(result(await coach.rpc('is_swim_coach_approved')),true);
  assert.equal(result(await coach.rpc('is_swim_share_admin')),false);
  assert.equal(result(await pending.rpc('is_swim_coach_approved')),false);
  const readRows=async(db,table)=>result(await db.from(table).select('*'));
  const existing=['swimmers','swim_records','swimmer_goals','swimmer_ranking_share_cache'];
  const snapshot=()=>Promise.all(existing.map(table=>readRows(admin,table)));
  const before=await snapshot();
  sql(read('supabase/migrations/20261125063347_admin_swimmer_rankings.sql'));
  sql(read('supabase/migrations/20261127061312_approved_coach_ranking_read.sql'));
  await new Promise(resolve=>setTimeout(resolve,1000));
  const save=(db,entry)=>db.rpc('save_swimmer_admin_ranking',{p_entry:{...rank,...entry}});
  const first=result(await save(admin,{yamanashi_school_rank:3,national_school_rank:128,national_rank:356,aqua_points:582}));
  assert.equal(first.national_rank,356);
  const [left,right]=await Promise.all([save(admin,{national_rank:358}),save(other,{yamanashi_school_rank:4,aqua_points:null})]);
  result(left);result(right);
  const [row]=await readRows(other,'swimmer_admin_rankings');
  assert.equal(row.national_rank,358);
  assert.equal(row.yamanashi_school_rank,4);
  assert.equal(row.aqua_points,582);
  assert.equal(Date.parse(result(await save(other,{national_rank:358})).updated_at),Date.parse(row.updated_at));
  assert.equal((await readRows(admin,'swimmer_admin_rankings')).length,1);
  assert.deepEqual(await readRows(coach,'swim_records'),before[1]);
  assert.deepEqual(await readRows(pending,'swim_records'),[]);
  assert.deepEqual(await readRows(coach,'swimmer_admin_rankings'),[row]);
  assert.deepEqual(await readRows(pending,'swimmer_admin_rankings'),[]);
  assert.deepEqual(result(await coach.from('swimmer_admin_rankings').update({national_rank:1}).eq('swimmer_id',swimmer).select()),[]);
  for(const client of [coach,pending]){
    assert.equal((await save(client,{national_rank:1})).error?.code,'42501');
    assert.equal((await client.from('swimmer_admin_rankings').insert({...rank,national_rank:1})).error?.code,'42501');
  }
  assert.equal((await anon.from('swimmer_admin_rankings').select('*')).error?.code,'42501');
  assert.equal((await save(anon,{national_rank:1})).error?.code,'42501');
  assert.deepEqual(await snapshot(),before);
  console.log('PASS REST: real Auth JWT, actual authorization migrations, concurrent sparse updates, duplicate, denied roles and existing rows');
  await browserChecks(api,key,accounts);
  assert.deepEqual(await snapshot(),before);
}
run().catch(error=>{console.error(error);process.exitCode=1;});
