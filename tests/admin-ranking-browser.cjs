const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const directory=process.env.RANKING_SCREENSHOTS||'/tmp/swim-ranking-screenshots';
const ocrModules=process.env.RANKING_OCR_MODULES;
const playerId='00000000-0000-0000-0000-000000000010';
const makeRecord=(id,stroke,distance,course,time)=>({
  id,swimmer_id:playerId,stroke,distance,course,time_seconds:time,record_date:'2026-10-10',
  meet_name:'合成記録会',is_personal_best:true,laps:[]
});
const records=[
  makeRecord('1','自由形',100,'長水路',62.34),
  makeRecord('2','自由形',100,'短水路',61.34),
  makeRecord('3','背泳ぎ',50,'長水路',30)
];
const player={id:playerId,name:'合成 選手',gender:'男子',birth_date:'2009-07-12',team:'合成水泳クラブ',
  age_group:'CS',athlete_id:'1234567',active:true};
const ranking={
  swimmer_id:playerId,stroke:'自由形',distance:100,course:'長水路',ranking_year:2026,school_class:'高校',
  time_seconds:62.34,yamanashi_school_rank:3,national_school_rank:128,national_rank:356,aqua_points:582,
  source:'screenshot',updated_at:'2026-11-25T02:00:00Z'
};
const goals=[{swimmer_id:playerId,stroke:'自由形',distance:100,course:'長水路',target_seconds:60}];
const shareToken='12345678-1234-4234-8234-123456789abc';
const imageText=`選手名：合成 選手
競技者番号：1234567
学種：高校
性別：男子
種目：100m自由形
水路：長水路
年度：2026年度
記録：1:02.34
山梨 高校総合：3位
全国 高校総合：128位
全国 総合：356位
アクアPt.：582 pt`;

function stub(){
  const state=window.rankingTest;
  const match=(record,key)=>Object.entries(key).every(([field,value])=>record[field]===value);
  const keyFields=['swimmer_id','stroke','distance','course','ranking_year','school_class'];
  const keyOf=entry=>Object.fromEntries(keyFields.map(key=>[key,entry[key]]));
  const response=data=>({data,error:null});
  async function sharedRequest(method,entry){
    const response=await fetch('/preview-rankings?role='+(state.guest?'guest':state.admin?'admin':'coach'),{
      method,...(entry?{headers:{'Content-Type':'application/json'},body:JSON.stringify(entry)}:{})
    });
    return response.json();
  }
  function from(table){
    let key={};
    const rows=()=>{
      if(table==='swimmers')return [state.player,...state.extras].filter(row=>match(row,key));
      if(table==='swim_records')return state.records;
      if(table==='swimmer_ranking_observations')return [{id:'synthetic-history',swimmer_id:state.player.id}].filter(row=>match(row,key));
      if(table==='swimmer_goals')return state.goals;
      if(table==='swim_jasf_matching_config')return [{config:{}}];
      if(table==='swimmer_admin_rankings')return state.rankings.filter(row=>match(row,key));
      if(table==='swimmer_ranking_share_cache')return [{job_key:'same_grade_2026',progress:{rankingCache:{}}}].filter(row=>match(row,key));
      return [];
    };
    const query={
      select:()=>query, order:()=>query,
      eq(field,value){key[field]=value;return query;},
      match(value){key=value;return query;},
      async range(start,end){
        if(state.shared&&table==='swimmer_admin_rankings'){
          const {data,error}=await sharedRequest('GET');
          return error?{error}:{data:data.filter(row=>match(row,key)).slice(start,end+1),count:data.filter(row=>match(row,key)).length};
        }
        return {...response(rows().slice(start,end+1)),count:rows().length};
      },
      single:async()=>response(rows()[0]||null),
      maybeSingle:async()=>{
        if(table==='swimmer_admin_rankings'&&state.failRead)throw Error('合成通信エラー');
        if(state.shared&&table==='swimmer_admin_rankings'){
          const {data,error}=await sharedRequest('GET');
          return error?{error}:response(data.find(row=>match(row,key))||null);
        }
        return response(rows()[0]||null);
      },
      then(resolve){resolve(response(rows()));}
    };
    return query;
  }
  window.supabase={
    createClient:()=>({
      auth:{
        getSession:async()=>response({session:state.guest?null:{access_token:'synthetic-only',user:{id:'synthetic-admin'}}}),
        onAuthStateChange(){}
      },
      from,
      async rpc(name,payload){
        if(name==='is_swim_share_admin')return response(state.admin);
        if(name==='is_swim_coach_approved'||name==='request_coach_access')return response(true);
        assertMock(name==='save_swimmer_admin_ranking');
        if(state.failWrite)return {error:Error('合成保存エラー')};
        const entry=payload.p_entry,key=keyOf(entry);
        if(state.shared)return sharedRequest('POST',entry);
        state.writes.push(entry);
        const old=state.rankings.find(row=>match(row,key));
        const saved={...old,...entry,updated_at:'2026-11-25T02:00:00Z'};
        state.rankings=state.rankings.filter(row=>!match(row,key)).concat(saved);
        return response(saved);
      }
    })
  };
  function assertMock(check){if(!check)throw Error('テストで未定義のRPC');}
  localStorage.setItem('swimCloudViewState',JSON.stringify({tab:'players',playerId:state.player.id}));
  localStorage.setItem('nationalRank|2026|'+state.player.id+'|自由形|100|長水路',JSON.stringify({
    found:true,gradeRank:91,prefRank:11,prefName:'山梨'
  }));
  if(new URLSearchParams(location.search).has('mockOCR')){
    window.Tesseract={recognize:async()=>{
      if(state.failOcr)throw Error('合成OCRエラー');
      return {data:{text:state.ocr}};
    }};
  }
}

function serve({before,port=0,host='127.0.0.1',shared,appRoot=root}={}){
  const legacy=before?execFileSync('git',['show','d891f83:index.html'],{cwd:root,encoding:'utf8'}):null;
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(shared&&!shared.authorized(req)){
      res.writeHead(401,{'WWW-Authenticate':'Basic realm="Swim ranking test"'});
      return res.end();
    }
    if(shared&&url.pathname==='/preview-rankings')return shared.handle(req,res,url);
    let relative=url.pathname==='/'?'index.html':url.pathname.slice(1);
    const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.jpg':'image/jpeg','.json':'application/json'};
    const send=(body,type)=>{res.setHeader('Content-Type',type);res.end(body);};
    if(ocrModules&&relative.startsWith('test-ocr/')){
      const asset=relative.slice('test-ocr/'.length);
      if(asset==='tesseract.js'){
        const engine=fs.readFileSync(path.join(ocrModules,'tesseract.js/dist/tesseract.min.js'));
        const bridge=`\n;{const recognize=Tesseract.recognize;
          Tesseract.recognize=(file,language,options)=>recognize(file,language,{
            ...options,
            workerPath:location.origin+'/test-ocr/worker.min.js',
            corePath:location.origin+'/test-ocr',
            langPath:location.origin+'/test-ocr',
            workerBlobURL:false,
            cacheMethod:'none'
          });}`;
        return send(Buffer.concat([engine,Buffer.from(bridge)]),types['.js']);
      }
      let file;
      if(asset==='worker.min.js')file=path.join(ocrModules,'tesseract.js/dist',asset);
      if(/^tesseract-core(?:-simd)?(?:-lstm)?\.wasm\.js$/.test(asset))file=path.join(ocrModules,'tesseract.js-core',asset);
      const lang=asset.match(/^(jpn|eng)\.traineddata\.gz$/);
      if(lang)file=path.join(ocrModules,'@tesseract.js-data',lang[1],'4.0.0_best_int',asset);
      if(file)return send(fs.readFileSync(file),lang?'application/octet-stream':types['.js']);
    }
    if(relative==='config.js')return send('window.SUPABASE_URL=location.origin;window.SUPABASE_PUBLISHABLE_KEY="synthetic";',types['.js']);
    if(relative==='ranking-fixture.js'){
      const init={player,records,goals,rankings:[ranking],extras:[],admin:url.searchParams.get('role')!=='coach',
        guest:url.searchParams.get('role')==='guest',writes:[],ocr:imageText,shared:!!shared};
      return send('window.rankingTest='+JSON.stringify(init)+';('+stub.toString()+')();',types['.js']);
    }
    if(relative==='functions/v1/jasf-identity-map'){
      return send(JSON.stringify({JASF_ATHLETE_IDS:{},JASF_PROFILE_TO_RANKING_CODES:{},JASF_ATHLETE_IDENTITIES:{}}),types['.json']);
    }
    if(relative==='functions/v1/swimmer-public-profile'&&url.searchParams.get('token')===shareToken){
      return send(JSON.stringify({swimmer:player,records,goals,rankings:{
        '自由形|100|長水路':{found:true,gradeRank:91,prefRank:11,prefName:'山梨'}
      }}),types['.json']);
    }
    if(relative==='before'&&legacy)relative='index.html';
    if(relative==='index.html'){
      const html=url.pathname==='/before'&&legacy?legacy:fs.readFileSync(path.join(appRoot,relative),'utf8');
      const role=encodeURIComponent(url.searchParams.get('role')||'admin');
      const app=html.replace('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2','/ranking-fixture.js?role='+role);
      const page=before?app:app.replace('<main class="wrap">','<main class="wrap"><p class="notice">合成データのテスト版 ・ 保存結果は'+(shared?'サーバー起動中に端末間で共有':'このページ内のみ')+'</p>');
      return send(ocrModules?page.replace('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js','/test-ocr/tesseract.js'):page,types['.html']);
    }
    const file=path.resolve(appRoot,relative);
    if(!file.startsWith(appRoot+path.sep)||!types[path.extname(file)]||!fs.existsSync(file)||!fs.statSync(file).isFile()){
      res.writeHead(404);return res.end();
    }
    send(fs.readFileSync(file),types[path.extname(file)]);
  });
  return new Promise(resolve=>server.listen(port,host,()=>resolve({server,url:'http://127.0.0.1:'+server.address().port})));
}

async function checkRealOcr(browser,url){
  const page=await browser.newPage({viewport:{width:960,height:900}});
  const requests=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('requestfailed',request=>errors.push(request.url()+' '+request.failure()?.errorText));
  try{
    await page.route('**/*',route=>{
      requests.push([route.request().method(),route.request().url()]);
      return route.request().url().startsWith(url+'/')?route.continue():route.abort();
    });
    await page.setContent('<pre lang="ja" style="font: 36px/1.65 sans-serif; padding: 28px; margin: 0; background: white; color: black"></pre>');
    await page.locator('pre').evaluate((el,text)=>{el.textContent=text;},imageText);
    const png=await page.locator('pre').screenshot({path:path.join(directory,'synthetic-ocr-input.png')});
    await page.clock.setFixedTime(new Date('2026-11-25T02:00:00Z'));
    await page.goto(url);
    const host=page.locator('#adminRanking');
    const button=name=>host.getByRole('button',{name,exact:true});
    await button('画像取込・手入力').click();
    await host.locator('[name=file]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
    await button('画像を読み取る').click();
    try{
      await host.locator('[data-raw]').waitFor({timeout:15000});
    }catch(error){
      throw Error(await host.locator('[data-message]').innerText()+'\n'+JSON.stringify({errors,requests}),{cause:error});
    }
    const raw=await host.locator('[data-raw] pre').textContent();
    assert.match(await host.locator('[data-recognized]').innerText(),/2026年度.*高校.*自由形.*100m.*長水路/);
    assert.equal(await host.locator('[name=name]').inputValue(),'合成選手',raw);
    assert.equal(await host.locator('[name=gender]').inputValue(),'男子',raw);
    assert.equal(await host.locator('[name=time]').inputValue(),'1:02.34',raw);
    assert.equal(await host.locator('[name=yamanashi_school_rank]').inputValue(),'3',raw);
    assert.equal(await host.locator('[name=national_school_rank]').inputValue(),'128',raw);
    assert.equal(await host.locator('[name=national_rank]').inputValue(),'356',raw);
    assert.equal(await host.locator('[name=aqua_points]').inputValue(),'582',raw);
    assert.equal(await page.evaluate(()=>rankingTest.writes.length),0);
    assert.ok(requests.every(([method,address])=>method==='GET'&&address.startsWith(url+'/')));
    const layout=await browser.newPage({viewport:{width:2048,height:1156}});
    try{
      await layout.setContent('<main style="position:relative;width:2048px;height:1156px;background:white;color:#222;font-family:sans-serif"></main>');
      await layout.locator('main').evaluate((main,items)=>{
        document.body.style.margin='0';
        for(const [text,x,y,size,color] of items){
          const label=document.createElement('div');
          label.textContent=text;
          Object.assign(label.style,{position:'absolute',left:x+'px',top:y+'px',fontSize:size+'px',
            fontWeight:size>30?'bold':'normal',color:color||'#222'});
          main.append(label);
        }
      },[
        ['合成 選手',338,105,40],['GOUSEI SENSHU',338,165,20],['競技者番号',742,84,24],['****248',910,84,24],
        ['種目別成績',140,470,33],['種目・距離',140,583,24],['水路長',460,583,24],
        ['100m 自由形',155,644,30],['長水路',480,644,30],['100m 自由形',235,747,37],['2026年度自己ベスト',140,838,30],
        ['タイム',140,907,24],['山梨 高校総合',437,907,24],['全国 高校総合',782,907,24],['全国 総合',1204,907,24],
        ['World Aquatics',1542,839,31],['Points (アクアPt.)',1542,872,29],
        ['1:02.34',140,950,46,'#034391'],['10位/38人',437,950,46,'#034391'],
        ['1149位/7667人',782,950,46,'#034391'],['2434位/28641人',1204,950,46,'#034391'],
        ['536pt',1642,1010,48,'#034391']
      ]);
      const profile=await layout.locator('main').screenshot({path:path.join(directory,'synthetic-profile.png')});
      await host.locator('[name=file]').setInputFiles({name:'synthetic-profile.png',mimeType:'image/png',buffer:profile});
      await button('画像を読み取る').click();
      await host.locator('[data-raw]').waitFor({timeout:30000});
      const profileText=await host.locator('[data-raw] pre').textContent();
      for(const [name,value] of Object.entries({name:'合成選手',time:'1:02.34',yamanashi_school_rank:'10',
        national_school_rank:'1149',national_rank:'2434',aqua_points:'536',athleteId:''})){
        assert.equal(await host.locator('[name='+name+']').inputValue(),value,profileText);
      }
      console.log('PASS: Japanese OCR from a synthetic profile layout, with aligned ranks and separate Aqua points');
    }finally{await layout.close();}
    console.log('PASS: real Japanese OCR from PNG in Chromium with local assets and no image upload');
  }finally{await page.close();}
}

async function checkRegressions(browser,url){
  const page=await browser.newPage({acceptDownloads:true});
  const fetched=[];
  try{
    await page.route('**/*',route=>{
      fetched.push(route.request().url());
      return route.request().url().startsWith(url+'/')?route.continue():route.abort();
    });
    await page.clock.setFixedTime(new Date('2026-11-25T02:00:00Z'));
    let legacy;
    for(const route of ['/before','/']){
      await page.goto(url+route+'?share='+shareToken);
      const profile=page.locator('#publicProfile');
      await profile.getByText(/同学年 全国 91位/).waitFor();
      const markup=await profile.innerHTML();
      if(legacy)assert.equal(markup,legacy);
      legacy=markup;
    }
    assert.ok(fetched.filter(address=>address.includes('/functions/v1/swimmer-public-profile?token='+shareToken)).length===2);
    assert.ok(!fetched.some(address=>address.includes('/admin-ranking.')));
    await page.goto(url);
    const players=page.locator('#players');
    await players.getByRole('heading',{name:'🏆 種目別ベスト',exact:true}).waitFor();
    await players.locator('.row:has(.best-stroke-info)').getByText('1:02.34',{exact:true}).waitFor();
    await players.getByText(/目標 1:00\.00/).waitFor();
    await players.getByRole('heading',{name:'📈 タイム推移',exact:true}).waitFor();
    assert.equal(await players.getByText('合成 選手',{exact:false}).first().count(),1);

    await page.locator('#tabs [data-tab=home]').click();
    await page.locator('#homeManagement summary').first().click();
    page.on('dialog',dialog=>dialog.accept());
    const [download]=await Promise.all([
      page.waitForEvent('download'),
      page.locator('#backupDownloadBtn').click()
    ]);
    const backup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(backup.format,'swim-time-manager-backup');
    assert.equal(backup.counts.swimmers,1);
    assert.equal(backup.counts.swim_records,3);
    assert.deepEqual(Object.keys(backup.data),['swimmers','swim_records','swim_manual_laps','swim_video_analyses','swimmer_ranking_share_cache','swimmer_admin_rankings']);
    assert.equal(backup.counts.swimmer_admin_rankings,1);
    assert.equal(backup.data.swimmer_admin_rankings[0].swimmer_id,playerId);
    assert.equal(backup.data.swimmer_ranking_share_cache[0].job_key,'same_grade_2026');
    console.log('PASS: identical QR profile markup and share token, existing player detail and JSON backup');
  }finally{await page.close();}
}

async function run(){
  const {chromium,webkit}=require('playwright');
  const {server,url}=await serve({before:true});
  fs.mkdirSync(directory,{recursive:true});
  try{
    const engines=[[chromium,'chromium',{executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',args:['--no-sandbox']}]];
    if(process.env.TEST_WEBKIT==='1')engines.push([webkit,'webkit',{}]);
    for(const [type,engine,options] of engines){
      const browser=await type.launch({headless:true,...options});
      try{
        for(const [device,width,height,columns] of process.env.RANKING_OCR_ONLY?[]:[
          ['mac',1440,900,4],['iphone',390,844,2],['ipad-mini-portrait',744,1133,2],['ipad-mini-landscape',1133,744,2]
        ]){
          const page=await browser.newPage({viewport:{width,height}});
          await page.clock.setFixedTime(new Date('2026-11-25T02:00:00Z'));
          const errors=[];
          page.on('pageerror',error=>errors.push(error.message));
          await page.route('**/*',route=>route.request().url().startsWith(url+'/')?route.continue():route.abort());
          try{
            await page.goto(url+'/before');
            const old=page.getByText(/同学年 全国 91位/);
            await old.waitFor();
            if(engine==='chromium'){
              const card=page.locator('#players > .card').first();
              await card.screenshot({path:path.join(directory,'before-'+device+'.png')});
            }

            // 'mockOCR' redirects recognition to the synthetic text fixture.
            await page.goto(url+'/?mockOCR');
            const host=page.locator('#adminRanking'), tiles=host.locator('[data-cards] strong');
            const values=()=>tiles.allTextContents();
            const button=name=>host.getByRole('button',{name,exact:true});
            const set=async(name,value)=>host.locator('[name="'+name+'"]').fill(value);
            const choose=async(name,value)=>host.locator('[name="'+name+'"]').selectOption(value);
            const check=()=>host.locator('[name=verified]').check();
            const message=host.locator('[data-message]');
            const ready=()=>page.waitForFunction(()=>!document.querySelector('#adminRanking [data-edit]')?.disabled);
            await host.getByText('582 pt',{exact:true}).waitFor();
            assert.deepEqual(await values(),['3位','128位','356位','582 pt']);
            assert.match(await host.locator('[data-updated]').innerText(),/2026\/11\/25/);
            assert.equal(await host.locator('[data-cards]').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),columns);
            assert.equal(await page.getByText(/旧データ.*同学年 全国 91位/).count(),1);
            if(engine==='chromium')await host.screenshot({path:path.join(directory,'after-'+device+'.png')});
            const layout=async()=>{
              assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
              const geometry=await host.locator('input:not([type=file]),select,button,[data-cards] .admin-ranking-tile').evaluateAll(nodes=>nodes
                .map(node=>({rect:node.getBoundingClientRect().toJSON(),clipped:node.scrollWidth>node.clientWidth+1}))
                .filter(({rect})=>rect.width&&rect.height));
              assert.ok(geometry.every(({rect,clipped})=>!clipped&&rect.left>=0&&rect.right<=width+1));
              for(const [i,{rect:a}] of geometry.entries())for(const {rect:b} of geometry.slice(i+1)){
                assert.ok(a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1,'overlap');
              }
            };
            await layout();
            const heights=await host.locator(':scope > .admin-ranking-controls input, :scope > .admin-ranking-controls select')
              .evaluateAll(elements=>elements.map(element=>element.getBoundingClientRect().height));
            assert.equal(heights.length,4);
            assert.ok(Math.max(...heights)-Math.min(...heights)<=1,'filter input heights match');

            await choose('course','短水路');await ready();assert.deepEqual(await values(),['—','—','—','—']);
            await choose('course','長水路');await choose('event','0');await ready();
            assert.deepEqual(await values(),['—','—','—','—']);
            await set('year','2025');await host.locator('[name=year]').press('Tab');await ready();
            assert.deepEqual(await values(),['—','—','—','—']);
            await choose('school','中学');
            await host.getByText('山梨 中学総合',{exact:true}).waitFor();
            await choose('school','小学');
            await host.getByText('全国 小学総合',{exact:true}).waitFor();
            await set('year','2026');await host.locator('[name=year]').press('Tab');
            await choose('event','1');await host.getByText('582 pt',{exact:true}).waitFor();

            await page.evaluate(()=>{rankingTest.failRead=true;});
            await button('再読み込み').click();
            await host.getByText(/読み込めませんでした/).waitFor();
            assert.ok(await button('画像取込・手入力').isDisabled());
            await page.evaluate(()=>{rankingTest.failRead=false;});
            await button('再読み込み').click();await ready();
            await button('画像取込・手入力').click();
            await layout();
            const file={name:'ranking.png',mimeType:'image/png',buffer:Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')};
            const upload=async()=>{
              await host.locator('[name=file]').setInputFiles(file);
              await button('画像を読み取る').click();
              await host.locator('[data-raw]').waitFor();
            };
            await upload();
            assert.equal(await host.locator('[name=aqua_points]').inputValue(),'582');
            await check();
            await button('保存内容を確認する').click();
            await button('確認して保存').waitFor();
            if(width<600){
              assert.equal(await button('保存内容を確認する').evaluate(element=>{
                const text=document.createRange();
                text.selectNodeContents(element);
                return new Set(Array.from(text.getClientRects(),rect=>Math.round(rect.top))).size;
              }),1,'confirmation label stays on one line');
              const save=await button('確認して保存').boundingBox();
              const review=await host.locator('[data-review]').boundingBox();
              assert.ok(Math.abs(save.width-review.width)<=1,'final save fills the review width');
            }
            assert.equal(await page.evaluate(()=>rankingTest.writes.length),0);
            if(engine==='chromium'&&device==='iphone')await host.screenshot({path:path.join(directory,'after-iphone-review.png')});
            await button('キャンセル').click();
            assert.equal(await page.evaluate(()=>rankingTest.writes.length),0);

            await button('画像取込・手入力').click();
            await page.evaluate(text=>{rankingTest.ocr=text.replace('アクアPt.：582 pt','').replace('356位','357位')
              .replace('長水路','短水路').replace('100m自由形','50m自由形').replace('1:02.34','1:03.34');},imageText);
            await upload();
            assert.match(await message.innerText(),/登録先と一致しません/);
            assert.equal(await host.locator('[name=national_rank]').inputValue(),'');
            assert.equal(await host.locator('[name=aqua_points]').inputValue(),'');
            await check();await button('保存内容を確認する').click();
            assert.equal(await button('確認して保存').count(),0);
            await button('手入力に切り替える').click();
            await page.evaluate(text=>{rankingTest.ocr=text.replace('アクアPt.：582 pt','').replace('356位','357位')
              .replace('1:02.34','1:03.34');},imageText);
            await upload();
            assert.equal(await host.locator('[name=national_rank]').inputValue(),'357');
            assert.equal(await host.locator('[name=aqua_points]').inputValue(),'');
            await set('name','別選手');
            await set('national_rank','357');
            await check();await button('保存内容を確認する').click();
            await host.getByText(/選手名が登録先と一致しません/).waitFor();

            await page.evaluate(()=>{rankingTest.extras=[{...rankingTest.player,id:'other',active:false,athlete_id:'7654321'}];});
            await set('name','合成 選手');await set('athleteId','');
            await check();await button('保存内容を確認する').click();
            await host.getByText(/同姓同名の選手/).waitFor();
            await set('athleteId','1234567');await set('national_rank','3S7');
            await check();await button('保存内容を確認する').click();
            await host.getByText(/整数で入力/).waitFor();
            await set('national_rank','357');await check();
            await button('保存内容を確認する').click();
            const warning=host.locator('[data-warning]');
            await warning.waitFor();
            assert.ok(await button('確認して保存').isDisabled());
            await set('time','1:02.34');
            assert.equal(await button('確認して保存').count(),0);
            await check();await button('保存内容を確認する').click();
            await page.evaluate(()=>{rankingTest.failWrite=true;});
            await button('確認して保存').click();
            await host.getByText(/保存できませんでした/).waitFor();
            assert.equal(await page.evaluate(()=>rankingTest.writes.length),0);
            await page.evaluate(()=>{rankingTest.failWrite=false;});
            await button('確認して保存').click();
            await host.getByText('357位',{exact:true}).waitFor();
            assert.deepEqual(await values(),['3位','128位','357位','582 pt']);

            // Explicit manual edit and retry of an identical image.
            await button('画像取込・手入力').click();
            await set('time','1:02.34');await set('athleteId','1234567');await set('national_rank','356');
            await check();await button('保存内容を確認する').click();await button('確認して保存').click();
            await host.getByText('356位',{exact:true}).waitFor();
            assert.equal(await page.evaluate(()=>rankingTest.writes.at(-1).source),'manual');
            await button('画像取込・手入力').click();
            await page.evaluate(text=>{rankingTest.ocr=text;},imageText);
            await upload();await check();await button('保存内容を確認する').click();await button('確認して保存').click();
            await host.getByText('ランキングを保存しました。',{exact:true}).waitFor();
            assert.equal(await page.evaluate(()=>rankingTest.rankings.length),1);

            await page.goto(url+'/?role=coach');
            await page.getByText('合成 選手',{exact:false}).first().waitFor();
            await host.getByText('582 pt',{exact:true}).waitFor();
            await button('再読み込み').click();
            await host.getByText('582 pt',{exact:true}).waitFor();
            assert.equal(await host.locator('[data-edit], [data-save], input[type=file]').count(),0);
            await page.goto(url+'/?role=guest');
            await page.getByText('🔐 コーチログイン',{exact:true}).waitFor();
            assert.equal(await host.count(),0);
            assert.deepEqual(errors,[]);
            console.log('PASS:',engine,device,width+'×'+height);
          }finally{await page.close();}
        }
        if(!process.env.RANKING_OCR_ONLY)await checkRegressions(browser,url);
        if(ocrModules&&engine==='chromium')await checkRealOcr(browser,url);
      }finally{await browser.close();}
    }
  }finally{server.close();}
}

module.exports={serve,ranking};
if(require.main!==module){
  // Shared preview imports only the fixture server.
}else if(process.argv.includes('--preview')){
  serve({port:Number(process.env.PORT||4173)}).then(({url})=>console.log('合成データの管理画面 '+url));
}else{
  run().catch(error=>{console.error(error);process.exitCode=1;});
}
