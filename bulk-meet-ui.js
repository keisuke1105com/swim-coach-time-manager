(function(){
  const api=window.BulkMeetResults;
  const gate=()=>Boolean(session&&coachApproved&&shareAdmin);
  const writeEnabled=()=>window.SWIM_BULK_RESULTS_WRITE_ENABLED===true;
  const byId=id=>document.getElementById(id);
  const draft={rows:[],images:[],busy:false,owner:null,meta:{}};
  const escape=shotEscape;
  const options=(list,selected)=>'<option value="">選択</option>'+list.map(value=>`<option ${String(value)===String(selected)?'selected':''}>${escape(value)}</option>`).join('');
  const storageKey=()=>`swim-bulk-result-aliases:${session.user.id}`;
  function readAliases(){
    try{return JSON.parse(localStorage.getItem(storageKey()))||{};}catch{return {};}
  }
  function currentMeta(){
    return {meet:byId('bulkMeetName').value.trim(),date:byId('bulkMeetDate').value,course:byId('bulkMeetCourse').value};
  }
  function assessment(row,meta){
    const player=PLAYERS.find(p=>String(p.id)===String(row.playerId));
    const time=ScreenshotImport.seconds(row.time);
    const matching=records.filter(r=>String(r.swimmer_id)===String(row.playerId)&&r.stroke===row.stroke&&Number(r.distance)===Number(row.distance)&&r.course===meta.course);
    const sameDay=matching.filter(r=>r.record_date===meta.date);
    const exact=sameDay.find(r=>Math.abs(Number(r.time_seconds)-time)<.0005);
    const sameRound=sameDay.some(r=>r.memo===('大会結果一括取込 / '+row.round));
    const history=matching.filter(r=>r.record_date<meta.date).map(r=>Number(r.time_seconds)).filter(t=>t>0);
    const best=history.length&&time<Math.min(...history);
    const target=player&&meta.date&&meta.course?standard(row.playerId,row.stroke,Number(row.distance),meta.course,joMeetInfo(meta.date)?.date||null):null;
    return {player,time,exact,sameRound,conflict:sameDay.length>0&&!exact,best,jo:target!=null&&time<=target};
  }
  function initialRows(rows){
    if(draft.rows.length+rows.length>300)throw Error('確認一覧は300件までです。確定またはクリアしてから残りを追加してください。');
    const aliases=readAliases();
    draft.rows.push(...rows.map(row=>({...row,playerId:api.candidates(row,PLAYERS,aliases).selected?.id||''})));
  }
  function choice(name,list,value){return `<label>${name}<select data-field="${name}">${options(list,value)}</select></label>`;}
  function input(label,name,value){
    return `<label>${label}<input data-key="${name}" type="text" value="${escape(value)}"></label>`;
  }
  const fields={'性別':'gender','種目':'stroke','距離（m）':'distance','区分':'round','結果':'status'};
  const filters=['すべて','一致候補','要確認','確認済み','登録済み'];
  const view={filter:'すべて',expanded:new Set(),laps:new Set(),selected:new Set()};
  function clearView(){
    view.filter='すべて';
    view.expanded.clear();view.laps.clear();view.selected.clear();
  }
  function reviewRows(meta){
    const aliases=readAliases(),groups=new Map();
    const hasMeta=Boolean(meta.meet&&meta.date&&meta.course);
    const rows=draft.rows.map((row,index)=>{
      const eligible=PLAYERS.filter(p=>p.active!==false&&(!row.gender||p.gender===row.gender));
      const {suggestions}=api.candidates(row,eligible,aliases);
      const result=assessment(row,meta);
      const exactNames=eligible.filter(p=>ScreenshotImport.nameKey(p.name)===ScreenshotImport.nameKey(row.name));
      const nameClear=Boolean(row.gender&&exactNames.length===1&&exactNames[0]===result.player);
      const eventClear=api.strokes.includes(row.stroke)&&api.distances.includes(Number(row.distance))&&api.rounds.includes(row.round);
      const valid=eventClear&&Number.isFinite(result.time);
      const imported=result.exact?.memo===importMemo(row);
      const group=JSON.stringify([row.playerId,row.stroke,Number(row.distance),row.round]);
      if(row.playerId&&valid&&row.status==='記録'&&!row.excluded)groups.set(group,(groups.get(group)||0)+1);
      return {row,index,eligible,suggestions,result,nameClear,eventClear,valid,imported,group};
    });
    return rows.map(item=>{
      const {row,result,suggestions,nameClear,eventClear,valid,group}=item;
      const included=row.status==='記録'&&!row.excluded;
      const ambiguous=groups.get(group)>1;
      const candidate=nameClear&&valid&&!result.conflict&&!ambiguous;
      let bucket='要確認',state='要確認';
      if(result.exact&&included){bucket='登録済み';state='登録済み';}
      else if(row.excluded)state='除外';
      else if(row.status!=='記録')state=row.status;
      else if(row.verified){bucket='確認済み';state='確認済み';}
      else if(result.conflict)state='同日に別タイムあり';
      else if(ambiguous)state='同じ選手・種目・区分の行あり';
      else if(!result.player)state=suggestions.length?'表記違い・OCRを原本と照合':'台帳一致なし・原本の氏名を確認';
      else if(!nameClear)state='選手・性別を個別確認';
      else if(!eventClear)state='種目・区分要確認';
      else if(!valid)state='タイム要確認';
      else if(row.edited||row.lapText?.trim())state='編集・通過タイムを個別確認';
      else {bucket='一致候補';state='一致候補';}
      // Only unchanged, unambiguous source rows can be confirmed together.
      const canSelect=hasMeta&&included&&!result.exact&&!row.verified&&candidate&&!row.edited&&!row.lapText?.trim();
      return {...item,bucket,state,canSelect};
    });
  }
  function detailRow(item){
    const {row,index,eligible,suggestions,imported,result,valid}=item;
    const canVerify=valid&&result.player&&(!row.gender||row.gender===result.player.gender)&&(!result.sameRound||imported);
    const others=eligible.filter(p=>!suggestions.includes(p));
    const playerOptions=players=>players.map(p=>`<option value="${escape(p.id)}" ${String(p.id)===String(row.playerId)?'selected':''}>${escape(p.name)}</option>`).join('');
    const sourceIndex=draft.images.findIndex(image=>image.name===row.source);
    return `<tr class="bulk-meet-detail"><td colspan="7"><fieldset data-row="${index}" ${draft.busy?'disabled':''}>
      <legend>${escape(row.name||'氏名未入力')}の詳細</legend>
      <p>${escape(row.source)} ${sourceIndex>=0?`<button type="button" data-image="${sourceIndex}">原本を見る</button>`:''}</p>
      <div class="bulk-meet-grid">${input('原本の選手名','name',row.name)}${choice('性別',['男子','女子'],row.gender)}
      <label>登録先の選手<select data-key="playerId"><option value="">選手を選択</option>${suggestions.length?`<optgroup label="照合候補">${playerOptions(suggestions)}</optgroup>`:''}<optgroup label="選手台帳">${playerOptions(others)}</optgroup></select></label>
      ${choice('種目',api.strokes,row.stroke)}${choice('距離（m）',api.distances,row.distance)}${choice('区分',api.rounds,row.round)}
      ${choice('結果',['記録','棄権','失格','途中棄権','要確認','台帳未登録（確認済み）'],row.status)}${input('今回のタイム','time',row.time)}</div>
      <details data-laps="${index}" ${view.laps.has(index)?'open':''}><summary>通過タイム${row.lapText?.trim()?'（入力あり）':''}</summary>
      <label>通過タイム（例 50m 30.12）<textarea rows="2" data-key="lapText">${escape(row.lapText)}</textarea></label></details>
      <label class="bulk-meet-check"><input type="checkbox" data-key="excluded" ${row.excluded?'checked':''}> <span>この行を除外</span></label>
      <label class="bulk-meet-check"><input type="checkbox" data-key="verified" ${row.verified?'checked':''} ${!canVerify||row.excluded||row.status!=='記録'||(result.exact&&!imported)?'disabled':''}> <span>${imported?'登録済みのベスト反映を再確認':'原本と登録内容を照合済み'}</span></label>
      <button type="button" data-alias="${index}" ${!row.verified||!row.playerId||!row.name?'disabled':''}>選手の対応をこの端末に記憶</button>
    </fieldset></td></tr>`;
  }
  function updateSelection(){
    const button=byId('bulkMeetConfirmSelected');
    button.disabled=draft.busy||view.selected.size===0;
    button.textContent=view.selected.size?`選択した${view.selected.size}件を確認済みにする`:'選択行を確認済みにする';
  }
  function render(){
    const container=byId('bulkMeetRows');
    if(!gate()||!container)return;
    const rows=reviewRows(currentMeta());
    const visible=rows.filter(item=>view.filter==='すべて'||item.bucket===view.filter);
    const counts=Object.fromEntries(filters.map(filter=>[filter,0]));
    counts['すべて']=rows.length;
    for(const item of rows)counts[item.bucket]++;
    for(const index of view.selected)if(!visible.some(item=>item.index===index&&item.canSelect))view.selected.delete(index);
    byId('bulkMeetFilters').innerHTML=filters.map(filter=>`<button type="button" data-filter="${filter}" aria-pressed="${view.filter===filter}">${filter} <span>${counts[filter]}</span></button>`).join('');
    container.innerHTML=visible.length?`<table class="bulk-meet-table" aria-label="大会結果の確認一覧">
      <thead><tr><th scope="col">選択</th><th scope="col">選手名</th><th scope="col">種目</th><th scope="col">タイム</th><th scope="col">照合状態</th><th scope="col">候補</th><th scope="col">操作</th></tr></thead>
      <tbody>${visible.map(item=>{
        const {row,index,result,state,bucket,canSelect}=item;
        const name=row.name||'氏名未入力';
        const event=row.stroke&&row.distance?`${row.distance}m ${row.stroke}`:'種目未確定';
        const showBadges=row.status==='記録'&&!row.excluded&&!result.exact&&result.player&&item.valid;
        return `<tr class="bulk-meet-summary" data-summary="${index}">
          <td class="bulk-meet-select">${canSelect?`<label class="bulk-meet-check"><input type="checkbox" data-select="${index}" aria-label="${escape(name+' '+event+' '+row.time+' をまとめて確認する行に選択')}" ${view.selected.has(index)?'checked':''}></label>`:''}</td>
          <th scope="row" class="bulk-meet-name">${escape(name)}</th><td class="bulk-meet-event">${escape(event)}</td>
          <td class="bulk-meet-time">${escape(row.time||'–')}</td><td class="bulk-meet-state"><span data-bucket="${bucket}">${escape(state)}</span></td>
          <td class="bulk-meet-badges">${showBadges&&result.best?'<mark>自己ベスト更新候補</mark>':''} ${showBadges&&result.jo?'<mark>JO突破候補</mark>':''}</td>
          <td class="bulk-meet-actions"><button type="button" data-expand="${index}" aria-expanded="${view.expanded.has(index)}" aria-label="${escape(name+'の詳細')}">${view.expanded.has(index)?'閉じる':'詳細'}</button></td>
        </tr>${view.expanded.has(index)?detailRow(item):''}`;
      }).join('')}</tbody></table>`:`<p class="bulk-meet-empty">${rows.length?'この絞り込みに該当する記録はありません。':'画像や表を読み込むと、ここに記録が並びます。'}</p>`;
    const confirmed=rows.filter(item=>item.row.verified&&!item.row.excluded&&item.row.status==='記録'&&(!item.result.exact||item.imported)).length;
    byId('bulkMeetCount').textContent=`確認済み ${counts['確認済み']}件${confirmed>counts['確認済み']?` · 再確認 ${confirmed-counts['確認済み']}件`:''}`;
    byId('bulkMeetCheck').disabled=draft.busy||confirmed===0;
    updateSelection();
  }
  function status(message){const node=byId('bulkMeetStatus');if(node)node.textContent=message;}
  async function readFiles(){
    const input=byId('bulkMeetFiles'),owner=authSnapshot();
    if(!input.files.length)return status('画像またはZIPを選択してください。');
    const files=[...input.files],button=byId('bulkMeetReadFiles');
    const panel=byId('bulkMeetPanel');
    draft.busy=true;button.disabled=true;panel.disabled=true;render();
    let worker;
    try{
      const images=await BulkMeetZip.readImages(files);
      if(!authCurrent(owner)||!gate())return;
      await ensureTesseract();
      worker=await Tesseract.createWorker('jpn+eng');
      const failed=[];
      let count=0;
      for(const [i,image] of images.entries()){
        if(!authCurrent(owner)||!gate())return;
        status(`画像 ${i+1}/${images.length} を解析中…`);
        const original={...image,name:`${draft.images.length+1}. ${image.name}`};
        try{
          const {data}=await worker.recognize(image.blob);
          if(!authCurrent(owner)||!gate())return;
          const rows=api.fromOcr(data,original.name);
          initialRows(rows);
          draft.images.push(original);
          count+=rows.length;
          if(!rows.length)failed.push(original.name);
        }catch(error){failed.push(`${original.name}（${error.message}）`);}
      }
      if(count&&byId('bulkMeetInputs'))byId('bulkMeetInputs').open=false;
      status(`${count}件を追加しました。${failed.length?' 読取できなかった画像：'+failed.join('、'):''}`);
    }catch(error){status(error.message);}
    finally{
      draft.busy=false;
      button.disabled=false;panel.disabled=false;
      render();
      if(worker)await worker.terminate().catch(()=>{});
    }
  }
  async function resultId(key){
    const bytes=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('swim-bulk-meet-v1:'+key))).slice(0,16));
    bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128;
    const hex=bytes.map(b=>b.toString(16).padStart(2,'0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  const importMemo=row=>`大会結果一括取込${row.round?' / '+row.round:''}`;
  function prepare(meta){
    if(!meta.meet||!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)||!['短水路','長水路'].includes(meta.course))throw Error('大会名・開催日・水路を設定してください。');
    const payloads=new Map(),rerunEvents=[];
    for(const row of draft.rows){
      if(row.excluded||row.status!=='記録'||!row.verified)continue;
      const result=assessment(row,meta);
      if(!result.player||row.gender&&result.player.gender!==row.gender||!api.strokes.includes(row.stroke)||!api.distances.includes(Number(row.distance))||!Number.isFinite(result.time))throw Error(`${row.name} の選手、種目、距離、タイムを確認してください。`);
      if(!api.rounds.includes(row.round))throw Error(`${row.name} の区分を確認してください。`);
      if(result.conflict&&(!row.round||result.sameRound))throw Error(`${row.name} は同日に別タイムがあります。原本で区分を確認してください。`);
      const laps=api.lapPoints(row.lapText,Number(row.distance),result.time,meta.course);
      const payload={swimmer_id:result.player.id,stroke:row.stroke,distance:Number(row.distance),course:meta.course,time_seconds:result.time,meet_name:meta.meet,record_date:meta.date,memo:importMemo(row),is_personal_best:false,is_jo_qualified:result.jo,...(laps.length?{laps}:{})};
      const key=recordExactKey(payload);
      if(result.exact){
        if(result.exact.memo===payload.memo)rerunEvents.push(payload);
        continue;
      }
      if(payloads.has(key)){
        const existing=payloads.get(key);
        if(existing.memo!==payload.memo||JSON.stringify(existing.laps)!==JSON.stringify(payload.laps))throw Error(`${row.name} の同一タイムに異なる区分またはラップがあります。保存対象を確認してください。`);
        continue;
      }
      payloads.set(key,payload);
    }
    const groups=new Map();
    for(const [key,payload] of payloads){
      const group=eventKey(payload);
      const stages=groups.get(group)||[];
      if(stages.some(stage=>stage.memo===payload.memo||stage.memo==='大会結果一括取込'||payload.memo==='大会結果一括取込'))throw Error('同じ選手・種目・区分に異なるタイムがあります。原本を確認してください。');
      stages.push(payload);groups.set(group,stages);
    }
    return {payloads,rerunEvents};
  }
  const eventKey=row=>JSON.stringify([row.swimmer_id,row.stroke,Number(row.distance),row.course]);
  async function refreshBestFlags(events,owner){
    const targets=new Set(events.map(eventKey));
    const byEvent=new Map();
    for(const record of records){
      const key=eventKey(record);
      if(!targets.has(key)||!(Number(record.time_seconds)>0))continue;
      const group=byEvent.get(key)||[];
      group.push(record);byEvent.set(key,group);
    }
    const selected=[],superseded=[];
    for(const group of byEvent.values()){
      group.sort((a,b)=>Number(a.time_seconds)-Number(b.time_seconds)||String(b.record_date||'').localeCompare(String(a.record_date||'')));
      const [best,...older]=group;
      if(!best.is_personal_best)selected.push(best.id);
      superseded.push(...older.filter(row=>row.is_personal_best).map(row=>row.id));
    }
    for(const [ids,flag] of [[selected,true],[superseded,false]]){
      for(let i=0;i<ids.length;i+=100){
        if(!authCurrent(owner)||!gate())return;
        const {error}=await sb.from('swim_records').update({is_personal_best:flag}).in('id',ids.slice(i,i+100));
        if(error)throw error;
      }
    }
  }
  async function review(){
    if(draft.busy||!requireSwimAdmin())return;
    const meta=currentMeta(),panel=byId('bulkMeetPanel'),owner=authSnapshot();
    panel.disabled=true;draft.busy=true;render();
    try{
      await loadCloud({throwOnError:true});
      if(!authCurrent(owner)||!gate())return;
      const {payloads,rerunEvents}=prepare(meta);
      if(!payloads.size&&!rerunEvents.length)return status('照合済みの追加候補は0件です。');
      const summary=[...payloads.values()].map(r=>`${PLAYERS.find(p=>p.id===r.swimmer_id)?.name} ${r.distance}m${r.stroke} ${r.time_seconds.toFixed(2)}秒`);
      status(`追加候補 ${payloads.size}件。${writeEnabled()?'':' この開発版では保存を停止しています。'}`);
      if(!writeEnabled()||!confirm(`${meta.date} ${meta.meet}（${meta.course}）\n${summary.join('\n')}\n${payloads.size}件の追加処理を実行しますか？`))return;
      const entries=await Promise.all([...payloads].map(async ([key,value])=>({...value,id:await resultId(key)})));
      if(!authCurrent(owner)||!gate())return;
      if(entries.length){
        const {error}=await sb.from('swim_records').upsert(entries,{onConflict:'id',ignoreDuplicates:true});
        if(error)throw error;
      }
      await loadCloud({throwOnError:true});
      if(!authCurrent(owner)||!gate())return;
      await refreshBestFlags([...rerunEvents,...entries],owner);
      await loadCloud({throwOnError:true});
      if(!authCurrent(owner)||!gate())return;
      status('保存と最新記録の再照合が完了しました。');
      renderHome();renderPlayers();
    }catch(error){status(error.message+'。保存処理後のエラーは、確認をやり直して登録済みの行を照合してください。');}
    finally{draft.busy=false;panel.disabled=false;render();}
  }
  function open(){
    if(!requireSwimAdmin())return;
    if(draft.owner!==session.user.id){draft.rows=[];draft.images=[];draft.owner=session.user.id;draft.meta={};clearView();}
    if(byId('bulkMeetDialog'))return;
    const dialog=document.createElement('dialog');
    dialog.id='bulkMeetDialog';
    dialog.setAttribute('aria-labelledby','bulkMeetTitle');
    dialog.innerHTML=`<div class="bulk-meet-heading"><h2 id="bulkMeetTitle">大会結果の一括取込</h2><button type="button" id="bulkMeetClose">閉じる</button></div><div class="bulk-meet-scroll">
      <fieldset id="bulkMeetPanel"><details id="bulkMeetInputs" ${draft.rows.length?'':'open'}><summary>大会と原本</summary><div class="bulk-meet-grid">
      <label>大会名<input id="bulkMeetName" value="${escape(draft.meta.meet)}"></label><label>開催日<input id="bulkMeetDate" type="date" value="${escape(draft.meta.date)}"></label>
      <label>水路<select id="bulkMeetCourse">${options(['短水路','長水路'],draft.meta.course)}</select></label></div>
      <label>スクリーンショット・ZIP<input id="bulkMeetFiles" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.zip,image/png,image/jpeg,image/webp,application/zip"></label>
      <button type="button" id="bulkMeetReadFiles">画像を読み取る</button>
      <label>大会結果の表（氏名とタイムの見出しを含めて貼り付け）<textarea id="bulkMeetPaste" rows="4"></textarea></label>
      <button type="button" id="bulkMeetReadPaste">表を読み取る</button>
      <button type="button" id="bulkMeetAdd">行を手入力</button>
      <button type="button" id="bulkMeetClear">一覧をクリア</button>
      </details><div id="bulkMeetSource"></div>
      <div class="bulk-meet-toolbar"><div id="bulkMeetFilters" role="group" aria-label="照合状態で絞り込み"></div>
      <button type="button" id="bulkMeetConfirmSelected" aria-describedby="bulkMeetSelectionHint">選択行を確認済みにする</button></div>
      <p id="bulkMeetSelectionHint">原本と照合した行にチェックを入れて、まとめて確認済みにできます。</p>
      <div id="bulkMeetRows"></div></fieldset></div>
      <div class="bulk-meet-footer"><p role="status" aria-live="polite" id="bulkMeetStatus"></p>
      <div><strong id="bulkMeetCount" aria-live="polite"></strong><button type="button" id="bulkMeetCheck">${writeEnabled()?'保存内容を確認して登録':'保存内容を確認'}</button></div></div>`;
    document.body.appendChild(dialog);
    let previewUrl;
    const dispose=()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);dialog.remove();};
    dialog.onclose=dispose;
    const close=()=>{if(!draft.busy){dialog.close();dispose();}};
    dialog.oncancel=event=>{event.preventDefault();close();};
    byId('bulkMeetClose').onclick=close;
    byId('bulkMeetReadFiles').onclick=readFiles;
    byId('bulkMeetReadPaste').onclick=()=>{
      if(draft.busy)return;
      try{
        const rows=api.parsePaste(byId('bulkMeetPaste').value);
        initialRows(rows);if(rows.length)byId('bulkMeetInputs').open=false;render();status(rows.length?`${rows.length}件を追加しました。`:'氏名・タイムを含む表の見出しと行を貼り付けてください。');
      }catch(error){status(error.message);}
    };
    byId('bulkMeetAdd').onclick=()=>{if(!draft.busy){try{initialRows([{name:'',status:'記録',source:'手入力',time:'',lapText:'',edited:true}]);view.filter='すべて';view.expanded.add(draft.rows.length-1);render();}catch(error){status(error.message);}}};
    byId('bulkMeetClear').onclick=()=>{if(!draft.busy&&confirm('確認一覧をクリアしますか？')){draft.rows=[];draft.images=[];clearView();byId('bulkMeetInputs').open=true;if(previewUrl)URL.revokeObjectURL(previewUrl);byId('bulkMeetSource').replaceChildren();render();status('一覧をクリアしました。');}};
    byId('bulkMeetCheck').onclick=review;
    byId('bulkMeetFilters').onclick=event=>{
      const filter=event.target.closest('[data-filter]')?.dataset.filter;
      if(!filter||draft.busy)return;
      view.filter=filter;view.selected.clear();render();
      byId('bulkMeetFilters').querySelector('[aria-pressed="true"]')?.focus();
    };
    byId('bulkMeetConfirmSelected').onclick=()=>{
      if(draft.busy||!gate())return;
      const rows=reviewRows(currentMeta()).filter(item=>view.selected.has(item.index)&&item.canSelect);
      if(!rows.length||!confirm(`選択した${rows.length}件の選手・種目・タイムを原本と照合しましたか？`))return;
      for(const {row} of rows)row.verified=true;
      view.selected.clear();render();status(`${rows.length}件を確認済みにしました。`);
    };
    dialog.addEventListener('toggle',event=>{
      const index=event.target.dataset?.laps;
      if(index===undefined||!event.target.isConnected)return;
      if(event.target.open)view.laps.add(Number(index));else view.laps.delete(Number(index));
    },true);
    dialog.onchange=event=>{
      const target=event.target,field=target.dataset.key||fields[target.dataset.field];
      const node=target.closest('[data-row]');
      if(draft.busy)return;
      if(target.dataset.select!==undefined){
        const index=Number(target.dataset.select);
        if(target.checked)view.selected.add(index);else view.selected.delete(index);
        updateSelection();return;
      }
      if(field&&node){
        const row=draft.rows[node.dataset.row];
        row[field]=target.type==='checkbox'?target.checked:target.value;
        if(field!=='verified'){row.verified=false;row.edited=true;view.selected.delete(Number(node.dataset.row));}
        if(field==='name'||field==='gender')row.playerId=api.candidates(row,PLAYERS,readAliases()).selected?.id||'';
      }else if(!['bulkMeetName','bulkMeetDate','bulkMeetCourse'].includes(target.id))return;
      else {draft.meta=currentMeta();view.selected.clear();draft.rows.forEach(row=>row.verified=false);}
      render();
    };
    byId('bulkMeetRows').onclick=event=>{
      const {image,alias,expand}=event.target.closest('button')?.dataset||{};
      if(expand!==undefined){
        const index=Number(expand);
        if(view.expanded.has(index))view.expanded.delete(index);else view.expanded.add(index);
        render();byId('bulkMeetRows').querySelector(`[data-expand="${index}"]`)?.focus();return;
      }
      if(image!==undefined){
        if(previewUrl)URL.revokeObjectURL(previewUrl);
        const img=document.createElement('img');
        img.alt=draft.images[image].name;previewUrl=URL.createObjectURL(draft.images[image].blob);
        img.src=previewUrl;byId('bulkMeetSource').replaceChildren(img);img.scrollIntoView({block:'nearest'});
      }
      if(alias!==undefined){
        const row=draft.rows[alias];
        if(!row.verified||!assessment(row,currentMeta()).player)return;
        try{localStorage.setItem(storageKey(),JSON.stringify({...readAliases(),[api.aliasKey(row)]:row.playerId}));status('選手の対応をこの端末に記憶しました。');}
        catch{status('選手の対応をこの端末に保存できませんでした。');}
      }
    };
    render();dialog.showModal();
  }
  window.openBulkMeetResults=open;
  window.resetBulkMeetResults=()=>{draft.rows=[];draft.images=[];draft.owner=null;draft.meta={};clearView();const dialog=byId('bulkMeetDialog');if(dialog){dialog.close();dialog.remove();}};
})();
