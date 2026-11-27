const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {startSharedPreview}=require('./admin-ranking-shared-preview.cjs');
const {ranking}=require('./admin-ranking-browser.cjs');

async function run(){
  const password='synthetic-test-only-password';
  const {url,close}=await startSharedPreview({password});
  try{
    assert.equal((await fetch(url)).status,401);
    const auth='Basic '+Buffer.from('preview:'+password).toString('base64');
    const post=(role,entry)=>fetch(url+'/preview-rankings?role='+role,{
      method:'POST',headers:{authorization:auth,'content-type':'application/json',origin:url},body:JSON.stringify(entry)
    });
    assert.equal((await post('coach',ranking)).status,403);
    assert.equal((await post('guest',ranking)).status,403);
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',args:['--no-sandbox']});
    try{
      const page=()=>browser.newPage({httpCredentials:{username:'preview',password}});
      const a=await page(),b=await page();
      for(const client of [a,b]){
        await client.clock.setFixedTime(new Date('2026-11-26T04:15:00Z'));
        await client.goto(url);
        await client.locator('#adminRanking').getByText('356位',{exact:true}).waitFor();
      }
      const panel=a.locator('#adminRanking');
      await panel.getByRole('button',{name:'画像取込・手入力'}).click();
      await panel.locator('[name=time]').fill('1:02.34');
      await panel.locator('[name=national_rank]').fill('357');
      await panel.locator('[name=verified]').check();
      await panel.getByRole('button',{name:'保存内容を確認する'}).click();
      await panel.getByRole('button',{name:'確認して保存'}).click();
      await panel.getByText('357位',{exact:true}).waitFor();
      await b.reload();
      await b.locator('#adminRanking').getByText('357位',{exact:true}).waitFor();
      await b.locator('#adminRanking').getByText('582 pt',{exact:true}).waitFor();

      const {yamanashi_school_rank,national_school_rank,national_rank,aqua_points,...scope}=ranking;
      const updates=await Promise.all([post('admin',{...scope,national_rank:358}),post('admin',{...scope,aqua_points:583})]);
      assert.deepEqual(updates.map(result=>result.status),[200,200]);
      const list=role=>fetch(url+'/preview-rankings?role='+role,{headers:{authorization:auth}}).then(r=>r.json());
      const {data}=await list('admin');
      assert.equal(data.length,1);
      assert.equal(data[0].national_rank,358);
      assert.equal(data[0].aqua_points,583);
      assert.equal(data[0].national_school_rank,national_school_rank);
      const identical=await post('admin',{...scope,aqua_points:583});
      assert.equal(Date.parse((await identical.json()).data.updated_at),Date.parse(data[0].updated_at));
      assert.deepEqual((await list('coach')).data,data);
      console.log('PASS: protected preview, two browser contexts, reload, disjoint writes, duplicate and SQL authorization');
    }finally{await browser.close();}
  }finally{await close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
