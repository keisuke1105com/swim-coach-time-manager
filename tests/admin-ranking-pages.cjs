const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const {serve}=require('./admin-ranking-browser.cjs');
const appRoot=path.resolve(process.argv[2]||'');
const baseline='db1a8706b1883e6b454af6ce89577742afb3a808';
function git(...args){return execFileSync('git',['-C',appRoot,...args]);}

async function run(){
  const existing=git('ls-tree','-r','--name-only',baseline).toString().trim().split('\n');
  for(const name of existing.filter(name=>name!=='index.html')){
    assert.deepEqual(fs.readFileSync(path.join(appRoot,name)),git('show',baseline+':'+name),name);
  }
  const html=fs.readFileSync(path.join(appRoot,'index.html'),'utf8');
  const old=git('show',baseline+':index.html').toString();
  const strip=value=>value
    .replace(/^      \$\{coachApproved\?'<div class="card" id="adminRanking"><\/div>':''\}\n/m,'')
    .replace(/^  const rankingHost=\$\('#adminRanking'\);\n  if\(rankingHost\)mountAdminRanking\(rankingHost,p,rs\);\n/m,'')
    .replace(/let adminRankingUiLoad;[\s\S]*?(?=  function swimFiscalYear)/,'');
  const withoutBackup=value=>value.replace(/(?:async function fetchBackupRows\(|\/\/ 管理者向け手動バックアップ)[\s\S]*?(?=function uniqueJoQualifiedRecords\()/,'');
  assert.equal(withoutBackup(strip(html)),withoutBackup(old),'existing app and QR behavior must be exact outside the ranking addition');
  const {server,url}=await serve({appRoot});
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',args:['--no-sandbox']});
    for(const role of ['admin','coach','guest']){
      const page=await browser.newPage({acceptDownloads:true});
      try{
        await page.route('**/*',route=>route.request().url().startsWith(url+'/')?route.continue():route.abort());
        await page.clock.setFixedTime(new Date('2026-11-26T04:00:00Z'));
        await page.goto(url+'/?role='+role);
        if(role==='guest'){
          await page.locator('#auth').getByRole('button',{name:'ログイン',exact:true}).waitFor();
          assert.equal(await page.locator('#adminRanking').count(),0);
          continue;
        }
        await page.locator('#tabs [data-tab=players]').click();
        await page.getByRole('button',{name:'詳細',exact:true}).click();
        const panel=page.locator('#adminRanking');
        await panel.getByText('582 pt',{exact:true}).waitFor();
        await panel.getByRole('button',{name:'再読み込み'}).click();
        await panel.getByText('582 pt',{exact:true}).waitFor();
        await page.locator('#players').getByText(/目標 1:00\.00/).waitFor();
        if(role==='coach'){
          assert.equal(await panel.locator('[data-edit], [data-save]').count(),0);
          continue;
        }
        await panel.getByRole('button',{name:'画像取込・手入力'}).click();
        await panel.locator('[name=time]').fill('1:02.34');
        await panel.locator('[name=national_rank]').fill('360');
        await panel.locator('[name=verified]').check();
        await panel.getByRole('button',{name:'保存内容を確認する'}).click();
        await panel.getByRole('button',{name:'確認して保存'}).click();
        await panel.getByText('360位',{exact:true}).waitFor();
        await page.locator('#tabs [data-tab=home]').click();
        await page.locator('#homeManagement summary').first().click();
        page.on('dialog',dialog=>dialog.accept());
        const [download]=await Promise.all([page.waitForEvent('download'), page.locator('#backupDownloadBtn').click()]);
        const backup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
        assert.equal(backup.counts.swimmer_admin_rankings,1);
        assert.equal(backup.counts.swimmer_ranking_observations,1);
        assert.equal(backup.data.swimmer_ranking_observations[0].swimmer_id,backup.data.swimmers[0].id);
      }finally{await page.close();}
    }
    console.log('PASS: Pages existing assets, code and QR preserved; ranking administrator save, coach reload and anonymous UI denial');
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
