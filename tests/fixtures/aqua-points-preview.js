// Local preview only. All data and permissions are simulated in this browser tab.
(() => {
  const roles = {admin:'管理者', coach:'承認済みコーチ', pending:'未承認コーチ', anonymous:'匿名'};
  const url = new URL(location.href);
  const role = Object.hasOwn(roles, url.searchParams.get('role')) ? url.searchParams.get('role') : 'admin';
  const allowed = role === 'admin' || role === 'coach';
  const players = [
    ['a', '合成 遥', '女子', '2012-10-01'],
    ['b', '合成 湊', '男子', '2009-10-01'],
    ['c', '合成 光', '女子', '2015-10-01'],
    ['d', '合成 空', '男子', '2013-10-01'],
    ['e', '合成 海', '女子', '2009-08-01']
  ].map(([id,name,gender,birth_date]) => ({id,name,gender,birth_date,active:true,age_group:'CS',team:'合成クラブ'}));
  const rankings = [
    ['a', '自由形', 100, '長水路', '中学', 620, 62.34],
    ['a', '自由形', 50, '短水路', '中学', 710, 27.81],
    ['a', '背泳ぎ', 100, '短水路', '中学', 710, 66.32],
    ['a', '自由形', 100, '長水路', '中学', 800, 60.22, 2025],
    ['b', '自由形', 100, '長水路', '高校', 710, 57.24],
    ['c', '自由形', 100, '長水路', '小学', 450, 68.28],
    ['d', '自由形', 100, '長水路', '中学', null, 69.22]
  ].map(([swimmer_id,stroke,distance,course,school_class,aqua_points,time_seconds,ranking_year=2026]) => ({
    swimmer_id,stroke,distance,course,school_class,aqua_points,time_seconds,ranking_year,
    national_rank:353,updated_at:'2026-10-10T02:00:00Z',source:'manual'
  }));
  const large = url.searchParams.get('sample') === 'large';
  if (large) {
    const podium = [1180, 1100, 1050, 1050];
    for (let i = 0; i < 45; i++) {
      const id = `large-${i + 1}`;
      players.push({...players[1], id, name: `合成 選手${String(i + 1).padStart(2, '0')}`});
      rankings.push({...rankings[4], swimmer_id:id, aqua_points:podium[i] ?? 444 - i});
    }
  }
  const records = rankings.filter(row=>row.ranking_year===2026&&!row.swimmer_id.startsWith('large-')).map((row,i)=>({
    ...row,id:String(i+1),record_date:'2026-10-10',meet_name:'合成記録会',is_personal_best:true,
    laps:row.distance===100?[{distance:50,time_seconds:29.42},{distance:100,time_seconds:row.time_seconds}]:[]
  }));
  const shares = [{swimmer_id:'a',share_token:'12345678-1234-4234-8234-123456789abc',is_enabled:true,consent_confirmed_at:'2026-10-10'}];
  const goals = [{swimmer_id:'a',stroke:'自由形',distance:100,course:'長水路',target_seconds:61}];
  const ok = data => ({data,error:null});
  const denied = () => ({data:null,error:new Error('合成データ：権限がありません。')});
  const keyFields = ['swimmer_id','stroke','distance','course','school_class','ranking_year'];
  const requests = [];
  window.aquaPreviewRequests = requests;
  window.SUPABASE_URL = 'https://synthetic.invalid';
  window.SUPABASE_PUBLISHABLE_KEY = 'local-preview-only';
  window.SWIM_BULK_RESULTS_WRITE_ENABLED = false;
  window.fetch = async input => {
    const target = new URL(input instanceof Request ? input.url : input, location.href);
    if (target.pathname.endsWith('/jasf-identity-map') && allowed) {
      return Response.json({JASF_ATHLETE_IDS:{},JASF_PROFILE_TO_RANKING_CODES:{},JASF_ATHLETE_IDENTITIES:{}});
    }
    if (target.pathname.endsWith('/swimmer-public-profile')) {
      return Response.json({swimmer:players[0],records:records.filter(row=>row.swimmer_id==='a')});
    }
    return new Response(null,{status:404});
  };
  window.supabase = {
    createClient: () => ({
      auth: {
        getSession: async () => ok({session:role==='anonymous'?null:{access_token:'synthetic',user:{id:role}}}),
        onAuthStateChange(){},
        signOut: async () => ok(null)
      },
      async rpc(name, {p_entry:entry}={}) {
        if (name==='request_coach_access') return ok(true);
        if (name==='is_swim_coach_approved') return ok(allowed);
        if (name==='is_swim_share_admin') return ok(role==='admin');
        if (name==='save_swimmer_admin_ranking') {
          if (role!=='admin') return denied();
          requests.push({write:name});
          const index = rankings.findIndex(row=>keyFields.every(key=>row[key]===entry[key]));
          const row = {...rankings[index],...entry,updated_at:new Date().toISOString()};
          if (index<0) rankings.push(row);
          else rankings[index]=row;
          return ok(row);
        }
        return denied();
      },
      from(table) {
        const conditions = [];
        let join = false;
        const rows = () => {
          if (!allowed) return denied();
          let data = ({swimmers:players,swimmer_admin_rankings:rankings,swim_records:records,swimmer_goals:goals,swimmer_public_shares:shares})[table] || [];
          data = data.filter(row=>conditions.every(test=>test(row)));
          if (table==='swimmer_admin_rankings') requests.push({table,join});
          if (join) data = data.map(row=>({...row,swimmers:players.find(p=>p.id===row.swimmer_id)}));
          return ok(data);
        };
        const query = {
          select(columns){join=columns.includes('swimmers(');return query},
          eq(key,value){conditions.push(row=>row[key]===value);return query},
          match(values){for(const [key,value] of Object.entries(values))query.eq(key,value);return query},
          not(key,operator,value){if(operator==='is')conditions.push(row=>row[key]!==value);return query},
          order(){return query},
          async range(start,end){const {data,error}=rows();return {data:data?.slice(start,end+1),error}},
          async maybeSingle(){const {data,error}=rows();return {data:data?.[0]||null,error}},
          then(resolve){resolve(rows())}
        };
        return query;
      }
    })
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const bar=document.createElement('aside');
    bar.style.cssText='padding:10px 16px;background:#fff4ca;color:#3d3000;display:flex;flex-wrap:wrap;align-items:center;gap:8px';
    const text=document.createElement('strong');
    text.textContent='合成データ確認版（保存はこのタブ内のみ）';
    const label=document.createElement('label');
    label.textContent='確認する権限 ';
    const select=document.createElement('select');
    for(const [name,title] of Object.entries(roles))select.add(new Option(title,name));
    select.value=role;
    select.onchange=()=>{url.searchParams.delete('share');url.searchParams.set('role',select.value);location.href=url.href};
    label.append(select);
    const share=document.createElement('a');
    const publicUrl=new URL(location.href);
    publicUrl.searchParams.set('share','12345678-1234-4234-8234-123456789abc');
    share.href=publicUrl.href;
    share.textContent='選手用公開画面';
    const sample = document.createElement('a');
    const sampleUrl = new URL(location.href);
    sampleUrl.searchParams.delete('share');
    if (large) sampleUrl.searchParams.delete('sample');
    else sampleUrl.searchParams.set('sample','large');
    sample.href = sampleUrl.href;
    sample.textContent = large ? '基本サンプル' : '48名サンプル';
    bar.append(text,label,share,sample);
    document.body.prepend(bar);
  });
})();
