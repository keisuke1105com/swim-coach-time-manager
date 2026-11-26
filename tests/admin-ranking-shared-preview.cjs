const {createHash,timingSafeEqual}=require('node:crypto');
const {openRankingDatabase}=require('./admin-ranking-db-fixture.cjs');
const {serve,ranking}=require('./admin-ranking-browser.cjs');

async function startSharedPreview({port=0,host='127.0.0.1',password}={}){
  if(host!=='127.0.0.1'&&(!password||password.length<16))throw Error('LAN公開には16文字以上のテスト専用パスワードが必要です。');
  const {db,admin,coach}=await openRankingDatabase();
  const hash=value=>createHash('sha256').update(value).digest();
  const expected=password&&hash('Basic '+Buffer.from('preview:'+password).toString('base64'));
  const authorized=req=>!expected||timingSafeEqual(expected,hash(req.headers.authorization||''));
  const asUser=(role,action)=>db.transaction(async tx=>{
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[role==='admin'?admin:coach]);
    return action(tx);
  });
  const write=(tx,entry)=>tx.query('select public.save_swimmer_admin_ranking($1::jsonb) as row',[JSON.stringify(entry)]);
  try{
    await asUser('admin',tx=>write(tx,ranking));
    const shared={
      authorized,
      async handle(req,res,url){
        const send=(status,body)=>{
          res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
          res.end(JSON.stringify(body));
        };
        const role=url.searchParams.get('role');
        if(!['admin','coach'].includes(role))return send(403,{error:{message:'テスト用ログインが必要です。'}});
        try{
          if(req.method==='GET'){
            const {rows}=await asUser(role,tx=>tx.query('select * from public.swimmer_admin_rankings order by swimmer_id,stroke,distance,course,ranking_year,school_class'));
            return send(200,{data:rows});
          }
          if(req.method!=='POST'||req.headers['content-type']!=='application/json'||
            req.headers.origin!=='http://'+req.headers.host)return send(403,{error:{message:'無効な操作です。'}});
          let body='';
          for await(const chunk of req){
            body+=chunk;
            if(body.length>8192)return send(413,{error:{message:'保存データが大きすぎます。'}});
          }
          const entry=JSON.parse(body);
          const {rows}=await asUser(role,tx=>write(tx,entry));
          return send(200,{data:rows[0].row});
        }catch(error){
          return send(error.code==='42501'?403:400,{error:{message:error.message}});
        }
      }
    };
    const preview=await serve({host,port,shared});
    return {...preview,async close(){
      await new Promise(resolve=>preview.server.close(resolve));
      await db.close();
    }};
  }catch(error){
    await db.close();
    throw error;
  }
}

module.exports={startSharedPreview};
if(require.main===module){
  const host=process.env.SWIM_PREVIEW_HOST||'127.0.0.1';
  startSharedPreview({host,port:Number(process.env.PORT||4173),password:process.env.SWIM_PREVIEW_PASSWORD})
    .then(({server,url})=>console.log(host==='127.0.0.1'?url:'MacのLANアドレスで接続してください。ポート '+server.address().port))
    .catch(error=>{console.error(error.message);process.exitCode=1;});
}
