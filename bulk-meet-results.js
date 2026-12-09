(function(root){
  const normalize=value=>String(value??'').normalize('NFKC').trim();
  const compact=value=>normalize(value).replace(/\s+/g,'');
  const strokes=['自由形','背泳ぎ','平泳ぎ','バタフライ','個人メドレー'];
  const distances=[25,50,100,200,400,800,1500];
  const rounds=['予選','準決勝','決勝','タイム決勝','スイムオフ'];
  const variant=value=>compact(value).replace(/[・･]/g,'').replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96)).replace(/[髙﨑邊邉齋齊澤龍]/g,c=>({髙:'高',﨑:'崎',邊:'辺',邉:'辺',齋:'斎',齊:'斉',澤:'沢',龍:'竜'})[c]);
  function candidates(row,players,aliases={}){
    const key=compact(row.name), similar=variant(row.name);
    const eligible=players.filter(p=>p.active!==false&&(!row.gender||p.gender===row.gender));
    const alias=eligible.find(p=>String(p.id)===String(aliases[aliasKey(row)]??''));
    const exact=eligible.filter(p=>compact(p.name)===key);
    const alternatives=eligible.map(p=>{
      const name=variant(p.name);
      const sameLength=name.length===similar.length&&name.length>=3;
      const mismatches=[...name].filter((c,i)=>c!==similar[i]).length;
      return {p,score:name===similar?3:sameLength&&mismatches===1?2:similar.length>=4&&name.length>=4&&(name.slice(0,2)===similar.slice(0,2)||name.slice(-2)===similar.slice(-2))?1:0};
    }).filter(x=>x.score).sort((a,b)=>b.score-a.score).slice(0,6).map(x=>x.p);
    return { suggestions:[...new Set([alias,...exact,...alternatives].filter(Boolean))], selected:alias||(exact.length===1?exact[0]:null) };
  }
  const aliasKey=row=>JSON.stringify([compact(row.name),row.gender||'',compact(row.team)]);
  function eventHeading(value){
    const text=compact(value).replace(/([\dSs])[oO](?=m(?:平泳ぎ|自由形|背泳ぎ|バタフライ|個人メドレー))/g,(_,d)=>(/[Ss]/.test(d)?'5':d)+'0');
    const match=text.match(/(?:(男子|女子))?(\d{2,4})m(個人メドレー|自由形|背泳ぎ|平泳ぎ|バタフライ)/i);
    if(!match||/リレー|[×x]\d/i.test(text))return null;
    const round=[...rounds].sort((a,b)=>b.length-a.length).find(r=>text.includes(r))||'';
    return {gender:match[1]||'',distance:Number(match[2]),stroke:match[3],round};
  }
  function parse(lines,source){
    let event={}, columns=null, current=null;
    const rows=[];
    for(const [i,raw] of lines.entries()){
      const cells=raw.map(normalize);
      const text=cells.filter(Boolean).join(' ');
      const heading=eventHeading(text);
      if(heading&&!cells.some(c=>/^\d+[:.]\d{2}$/.test(c))){
        event=heading;current=null;continue;
      }
      if(/リレー/.test(text)&&/\d+\s*m/i.test(text)){event={relay:true};current=null;continue;}
      const header=cells.map(compact);
      const person=header.findIndex(c=>/^(氏名|選手名|競技者名)$/.test(c));
      const time=header.findIndex(c=>/^(タイム|記録|結果|今回のタイム)$/.test(c));
      if(person>=0&&time>=0){
        const find=pattern=>header.findIndex(c=>pattern.test(c));
        columns={person,time,team:find(/^所属(名)?$/),gender:find(/^性別$/),event:find(/^種目$/),distance:find(/^距離$/),round:find(/^(区分|ラウンド)$/),status:find(/^(順位|状態|備考)$/),laps:find(/^ラップ$/),splits:header.map((label,index)=>({index,match:label.match(/^(\d+)m(?:通過)?$/i)})).filter(cell=>cell.match)};
        current=null;continue;
      }
      const lap=text.match(/^(\d+)\s*m\s+((?:\d+:)?\d{1,2}\.\d{2})$/i);
      if(lap&&current&&current.status==='記録'){
        current.lapText+=[current.lapText?'\n':'',lap[1],'m ',lap[2]].join('');continue;
      }
      if(!columns||event.relay)continue;
      current=null;
      const name=cells[columns.person]||'';
      const value=compact(cells[columns.time]);
      const japaneseState=compact(text).match(/途中棄権|棄権|失格/)?.[0];
      const state=japaneseState||text.match(/\b(?:DNS|DSQ|DQ|DNF)\b/i)?.[0].toUpperCase();
      const validTime=Number.isFinite(root.ScreenshotImport.seconds(value));
      if(!name||!/^[-ー・\p{L}\p{Zs}]+$/u.test(name)||(!state&&!validTime&&!(value==='-'&&cells[columns.team])))continue;
      const status=state?(/失格|DQ|DSQ/.test(state)?'失格':/DNF|途中/.test(state)?'途中棄権':'棄権'):validTime?'記録':'要確認';
      const rowEvent=columns.event>=0?(eventHeading(cells[columns.event])||{}):event;
      const rawGender=columns.gender>=0?cells[columns.gender]:rowEvent.gender;
      const gender=/^(男|男性|男子|M)$/i.test(rawGender)?'男子':/^(女|女性|女子|F)$/i.test(rawGender)?'女子':'';
      const stroke=strokes.includes(cells[columns.event])?cells[columns.event]:rowEvent.stroke||'';
      const distance=columns.distance>=0?(Number(compact(cells[columns.distance]).replace(/m$/i,''))||''):(rowEvent.distance||'');
      const round=(columns.round>=0?cells[columns.round]:rowEvent.round)||'';
      const splitText=columns.splits.filter(({index})=>cells[index]).map(({index,match})=>match[1]+'m '+cells[index]);
      const lapText=[cells[columns.laps],...splitText].filter(Boolean).join('\n');
      current={name,team:cells[columns.team]||'',gender,stroke,distance,round,time:status==='記録'?value:'',status,lapText,source,line:i+1,playerId:'',verified:false};
      rows.push(current);
    }
    return rows;
  }
  const parsePaste=text=>parse(String(text).split(/\r?\n/).map(line=>line.split('\t')),'貼り付け');
  function fromOcr(data,source){
    const words=data.words||[];
    const bands=[];
    for(const word of [...words].sort((a,b)=>a.bbox.y0-b.bbox.y0)){
      const {x0,x1,y0,y1}=word.bbox;
      const y=(y0+y1)/2;
      let band=bands.find(b=>Math.abs(b.y-y)<=Math.max(5,Math.min(24,Math.max(b.height,y1-y0)*.45)));
      if(!band){band={y,height:y1-y0,words:[]};bands.push(band);}
      band.words.push({x:x0,end:x1,text:word.text});
    }
    const sorted=bands.sort((a,b)=>a.y-b.y).map(b=>b.words.sort((a,b)=>a.x-b.x));
    const layoutOf=band=>{
      const patterns=['順位','氏名','所属','学年','タイム','1位との差','備考'];
      const anchors={};
      for(const [i,w] of band.entries()){
        let label='';
        for(let j=i;j<Math.min(i+5,band.length);j++){
          label+=compact(band[j].text);
          if(patterns.includes(label)){anchors[label]=w.x;break;}
          if(!patterns.some(pattern=>pattern.startsWith(label)))break;
        }
      }
      return anchors['順位']!==undefined&&anchors['所属']!==undefined&&anchors['学年']!==undefined&&anchors['タイム']!==undefined&&anchors['1位との差']!==undefined?anchors:null;
    };
    const layouts=sorted.map(layoutOf);
    const first=layouts.find(layout=>layout?.['氏名']!==undefined)||layouts.find(Boolean);
    if(!first)return [];
    // A damaged name header can be recovered from the other column positions.
    // It only supplies a crop boundary. The athlete still requires review.
    if(first['氏名']===undefined)first['氏名']=first['所属']-(first['学年']-first['所属'])*.76;
    let layout=first;
    const columns=['順位','氏名','所属','学年','タイム','1位との差','備考'];
    const lines=[columns];
    for(const [index,band] of sorted.entries()){
      if(layouts[index]){layout={...first,...layouts[index]};lines.push(columns);continue;}
      const text=band.map(w=>w.text).join(' ');
      if(eventHeading(text)||/リレー/.test(text)||/^\d+\s*m\s+\d/.test(text)){lines.push([text]);continue;}
      const slack=Math.max(6,(layout['所属']-layout['氏名'])*.055);
      const cells=columns.map(()=>[]);
      for(const w of band){
        const col=columns.findIndex((_,i)=>i===columns.length-1||w.x<(layout[columns[i+1]]??Infinity)-(columns[i+1]==='タイム'?slack*2.2:slack));
        if(col>=0)cells[col].push(w.text);
      }
      const value=cells.map(c=>c.join(' '));
      if(!value[2]||!/(小学|中学|高校|大学|一般|幼児|歳|年齢)/.test(compact(value[3])))continue;
      if(!compact(value[4])&&band.some(w=>compact(w.text)==='-'))value[4]='-';
      lines.push(value);
    }
    return parse(lines,source);
  }
  function lapPoints(text,distance,time,course){
    if(course!=='短水路')return root.ScreenshotImport.laps(text,distance,time);
    const checkpoints=[];
    let previous={distance:0,time:0};
    for(const line of String(text||'').split(/\r?\n/).filter(value=>value.trim())){
      const match=normalize(line).match(/^(\d+)\s*m?\s*[:：,、\s]\s*((?:\d+:)?\d{1,2}\.\d{1,2})$/i);
      const point=match&&{distance:Number(match[1]),time:root.ScreenshotImport.seconds(match[2])};
      if(!point||![25,50].includes(point.distance-previous.distance)||point.distance>distance||!(point.time>previous.time)||point.time>time){
        throw Error('短水路の通過距離とタイムを原本で確認してください。');
      }
      if(point.distance===distance&&Math.abs(point.time-time)>.011)throw Error('最終通過タイムと今回のタイムが一致していません。');
      checkpoints.push({distance:point.distance,cumulative_time:match[2],split_time:(point.time-previous.time).toFixed(2)});
      previous=point;
    }
    return checkpoints;
  }
  const api={aliasKey,candidates,parsePaste,fromOcr,strokes,distances,rounds,eventHeading,lapPoints};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.BulkMeetResults=api;
})(typeof window!=='undefined'?window:globalThis);
