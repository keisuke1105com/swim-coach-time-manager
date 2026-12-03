(function(root){
  'use strict';
  const fields=['yamanashi_school_rank','national_school_rank','national_rank','aqua_points'];
  const schools=['小学','中学','高校','大学','一般'];
  const courses=['長水路','短水路'];
  const clean=value=>String(value??'').normalize('NFKC').trim();
  const compact=value=>clean(value).replace(/\s+/g,'');
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fiscalYear=date=>date.getMonth()<3?date.getFullYear()-1:date.getFullYear();

  function schoolFor(player,year){
    const birth=clean(player.birth_date);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(birth))return '';
    // The Japanese school cohort runs from April 2 through April 1.
    const cohort=year-Number(birth.slice(0,4))-(birth.slice(5)>'04-01'?1:0);
    if(cohort>=6&&cohort<=11)return '小学';
    if(cohort>=12&&cohort<=14)return '中学';
    if(cohort>=15&&cohort<=17)return '高校';
    return '';
  }

  function integer(value,min,max){
    const text=clean(value);
    if(!/^\d+$/.test(text))return null;
    const number=Number(text);
    return number>=min&&number<=max?number:null;
  }

  // Only use explicit labels. Ambiguous values and grade-specific ranks need manual entry.
  function parse(text){
    const lines=String(text||'').split(/\r?\n/).map(clean).filter(Boolean);
    const rows=lines.map(line=>line.replace(/\s+/g,(spaces,index)=>
      /\d/.test(line[index-1]||'')&&/\d/.test(line[index+spaces.length]||'')?' ':''));
    const separator=/^[:・]+/;
    function values(label,pattern){
      return [...new Set(rows.flatMap((line,i)=>{
        const match=line.match(label);
        if(!match)return [];
        const tail=line.slice(match[0].length).replace(separator,'');
        const value=(tail||rows[i+1]||'').match(pattern);
        return value?[value[1]]:[];
      }))];
    }
    let contextConflict=false;
    const unique=(label,pattern,context=false)=>{
      const matches=values(label,pattern);
      if(context&&matches.length>1)contextConflict=true;
      return matches.length===1?matches[0]:'';
    };
    const names=values(/^(?:選手名|氏名)/,/^(.{2,40})$/);
    const ids=values(/^(?:競技者ID|競技者番号|競技者コード)/,/^(\d+)$/);
    const eventMatches=[...new Set(rows.flatMap(line=>{
      const m=line.match(/^(?:種目[:・]?)?(?:(自由形|背泳ぎ|平泳ぎ|バタフライ|個人メドレー)(\d{2,4})m?|(\d{2,4})m?(自由形|背泳ぎ|平泳ぎ|バタフライ|個人メドレー))$/);
      return m?[JSON.stringify([m[1]||m[4],m[2]||m[3]])]:[];
    }))];
    const [stroke,distance]=eventMatches.length===1?JSON.parse(eventMatches[0]):['',''];
    const years=[...new Set([...values(/^(?:ランキング対象年度|対象年度|年度)[:・]?/,/^(\d{4})(?:年度)?$/),
      ...values(/^/,/^(\d{4})年度$/)])];
    const labelledDistance=unique(/^距離[:・]?/,/^(\d{2,4})m?$/,true);
    const school=unique(/^(?:学種|学校区分)[:・]?/,/^(小学|中学|高校|大学|一般)(?:校|生)?(?:[1-6]年)?$/,true);
    const rank=label=>unique(label,/^((?:[1-9]\d{0,2}(?:,\d{3})+|\d+))位?$/).replaceAll(',','');
    const result={
      name:names.length===1?names[0]:'',
      athleteId:ids.length===1?ids[0]:'',
      school,
      gender:unique(/^(?:性別[:・]?)?/,/^(男子|女子)$/,true),
      stroke,distance:distance||labelledDistance,
      course:unique(/^(?:(?:水路|プール)[:・]?)?/,/^(長水路|短水路)$/,true),
      year:years.length===1?years[0]:'',
      time:unique(/^(?:記録タイム|記録|タイム)[:・]?/,/^((?:\d{1,3}:)?\d{1,2}\.\d{1,2})$/,true),
      yamanashi_school_rank:'',
      national_school_rank:'',
      national_rank:rank(/^全国総合(?:順位)?(?=[:・]|\d|$)/),
      aqua_points:unique(/^(?:アクアPt\.?|AquaPoints?|AQUAPt\.?)(?=[:・]|\d|$)/i,/^(\d+)(?:pt)?$/i),
      ambiguous:contextConflict||Boolean(distance&&labelledDistance&&distance!==labelledDistance)||years.length>1||names.length>1||ids.length>1||eventMatches.length>1
    };
    // A school heading and its rank label must agree.
    for(const [prefix,field] of [['山梨(?:県)?','yamanashi_school_rank'],['全国','national_school_rank']]){
      const explicit=schools.map(label=>[label,rank(new RegExp('^'+prefix+label+'総合(?:順位)?(?=[:・]|\\d|$)'))]).filter(([,value])=>value);
      if(explicit.length===1&&(!school||school===explicit[0][0])){
        result[field]=explicit[0][1];
        if(!result.school)result.school=explicit[0][0];
        else if(result.school!==explicit[0][0])result.ambiguous=true;
      }else if(explicit.length)result.ambiguous=true;
      if(!explicit.length&&school)result[field]=rank(new RegExp('^'+prefix+'学種別総合(?:順位)?(?=[:・]|\\d|$)'));
    }
    return result;
  }

  function parseProfile(words){
    const boxes=words.filter(word=>word.bbox&&compact(word.text)).map(word=>{
      const {x0,x1,y0,y1}=word.bbox;
      return {text:compact(word.text),x0,x1,y0,y1,x:(x0+x1)/2,y:(y0+y1)/2,h:y1-y0};
    });
    const groups=[];
    for(const box of boxes.sort((a,b)=>a.y-b.y)){
      const group=groups.find(row=>Math.abs(row.y-box.y)<=Math.max(row.h,box.h)*.38);
      if(group)group.boxes.push(box);
      else groups.push({y:box.y,h:box.h,boxes:[box]});
    }
    const rows=groups.map(row=>{
      const parts=[];
      for(const box of row.boxes.sort((a,b)=>a.x0-b.x0)){
        const previous=parts.at(-1);
        if(previous&&box.x0-previous.x1<=Math.max(previous.h,box.h)*.95){
          previous.text+=box.text;
          previous.x1=box.x1;
          previous.h=Math.max(previous.h,box.h);
        }else parts.push({...box});
      }
      return {...row,parts};
    });
    const all=rows.flatMap(row=>row.parts);
    const yearHeaders=all.filter(part=>/^\d{4}年度自己ベスト$/.test(part.text));
    if(yearHeaders.length!==1||!all.some(part=>part.text==='種目別成績'))return null;
    const yearHeader=yearHeaders[0], candidates=all.filter(part=>part.y>yearHeader.y);
    const headers=candidates.flatMap(part=>{
      const school=part.text.match(/^(山梨(?:県)?|全国)(小学|中学|高校|大学|一般)総合$/);
      if(school)return [{part,field:school[1]==='全国'?'national_school_rank':'yamanashi_school_rank',school:school[2]}];
      if(part.text==='全国総合')return [{part,field:'national_rank'}];
      if(part.text==='タイム')return [{part,field:'time'}];
      return [];
    });
    const headerRow=headers.filter(header=>header.part.y-yearHeader.y<yearHeader.h*4)
      .sort((a,b)=>a.part.x0-b.part.x0);
    const result={year:yearHeader.text.slice(0,4)};
    const schoolValues=[...new Set(headerRow.map(header=>header.school).filter(Boolean))];
    if(schoolValues.length>1)result.ambiguous=true;
    if(schoolValues.length===1)result.school=schoolValues[0];
    for(const [i,{part,field}] of headerRow.entries()){
      if(headerRow.filter(header=>header.field===field).length!==1)continue;
      const next=headerRow[i+1]?.part;
      const startLimit=part.x0+part.h*2;
      const right=next?Math.min(startLimit,next.x0-part.h):startLimit;
      const pattern=field==='time'?/^((?:\d{1,3}:)?\d{1,2}\.\d{1,2})$/:/^(\d+)位(?:[/／]\d+人?)?$/;
      const inColumn=value=>value.y>part.y+part.h*.55&&value.y<part.y+part.h*5&&
        value.x0>=part.x0-part.h&&value.x0<right;
      const matches=new Map(candidates.filter(inColumn).flatMap(value=>{
        const match=value.text.match(pattern);
        return match?[[value.x0+':'+value.y0,match[1]]]:[];
      }));
      if(field!=='time'){
        // A smaller denominator can disrupt the OCR line. Only recover an
        // explicit rank marker beside digits in the same column.
        for(const number of boxes.filter(box=>inColumn(box)&&/^\d+$/.test(box.text))){
          const markers=boxes.filter(marker=>/^位(?:[/／]\d+人?)?$/.test(marker.text)&&
            (!next||marker.x1<next.x0)&&marker.x0>=number.x1-3&&marker.x0-number.x1<=Math.max(number.h,marker.h)*1.25&&
            Math.min(number.y1,marker.y1)-Math.max(number.y0,marker.y0)>=Math.min(number.h,marker.h)*.6);
          if(markers.length===1)matches.set(number.x0+':'+number.y0,number.text);
        }
      }
      if(matches.size===1)result[field]=matches.values().next().value;
    }
    const aqua=candidates.filter(part=>/アクアPt\./i.test(part.text));
    if(aqua.length===1){
      const [label]=aqua;
      const values=candidates.filter(part=>part.y>label.y&&part.y<label.y+label.h*10&&
        part.x0>=label.x0-label.h&&part.x0<=label.x1+label.h*2)
        .flatMap(part=>part.text.match(/^(\d+)pt$/i)?.slice(1)||[]);
      if(values.length===1)result.aqua_points=values[0];
    }
    const above=all.filter(part=>part.y<yearHeader.y);
    const eventText=[...new Set(above.map(part=>part.text.replace(/^[^0-9]+(?=\d+m)/i,'').replace(/[▼▾]$/,''))
      .filter(text=>/^\d{2,4}m(?:自由形|背泳ぎ|平泳ぎ|バタフライ|個人メドレー)$/.test(text)))];
    if(eventText.length===1){
      const [,distance,stroke]=eventText[0].match(/^(\d+)m(.+)$/);
      Object.assign(result,{distance,stroke});
    }
    if(eventText.length>1)result.ambiguous=true;
    const coursesFound=[...new Set(above.map(part=>part.text.replace(/[▼▾]$/,'')).filter(text=>courses.includes(text)))];
    if(coursesFound.length===1)result.course=coursesFound[0];
    if(coursesFound.length>1)result.ambiguous=true;

    const idLabel=above.find(part=>part.text.includes('競技者番号'));
    if(idLabel){
      result.athleteId='';
      const names=above.filter(part=>part.x1<idLabel.x0&&part.y>=idLabel.y-idLabel.h&&part.y-idLabel.y<part.h*2)
        .map(part=>part.text.replace(/、/g,''))
        .filter(name=>/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{2,20}$/u.test(name));
      if(names.length===1)result.name=names[0];
    }
    return result;
  }

  function parseRecognition(recognition){
    const parsed=parse(typeof recognition==='string'?recognition:recognition.text);
    const profile=parseProfile(recognition.words||[]);
    if(!profile)return parsed;
    for(const field of fields)parsed[field]='';
    for(const [key,value] of Object.entries(profile)){
      if(key==='athleteId'&&!value){parsed.athleteId='';continue;}
      if(key==='ambiguous'){parsed.ambiguous||=value;continue;}
      if(parsed[key]&&parsed[key]!==value){
        parsed.ambiguous=true;
      }else parsed[key]=value;
    }
    return parsed;
  }

  function makePatch(draft,scope){
    const patch={};
    for(const field of fields){
      if(!clean(draft[field]))continue;
      const number=integer(draft[field],field==='aqua_points'?0:1,2147483647);
      if(number===null)throw Error('順位とポイントは整数で入力してください。');
      patch[field]=number;
    }
    if(!Object.keys(patch).length)throw Error('順位またはポイントを1項目以上入力してください。');
    const time=root.ScreenshotImport.seconds(draft.time);
    if(!Number.isFinite(time))throw Error('記録タイムを「24.57」「1:02.34」の形式で入力してください。');
    return {...scope,time_seconds:time,source:draft.source,...patch};
  }

  function identityError(draft,player,roster,athleteIds,nameKey){
    if(nameKey(draft.name)!==nameKey(player.name))return '画像・資料の選手名が登録先と一致しません。';
    if(draft.gender!==player.gender)return '性別が登録先と一致しません。';
    const id=compact(draft.athleteId);
    if(id&&(!/^\d+$/.test(id)||!athleteIds(player).includes(id)||
      roster.some(other=>String(other.id)!==String(player.id)&&athleteIds(other).includes(id)))){
      return '競技者IDが登録先に一意に一致しません。';
    }
    if(!id&&roster.some(other=>String(other.id)!==String(player.id)&&nameKey(other.name)===nameKey(player.name))){
      return '同姓同名の選手がいます。画像・資料で確認した競技者IDが必要です。';
    }
    return '';
  }

  function cards(school,row){
    const labels=[`山梨 ${school||'学種別'}総合`,`全国 ${school||'学種別'}総合`,'全国 総合','アクアPt.'];
    return fields.map((field,i)=>{
      const value=row?.[field];
      return `<div class="admin-ranking-tile"><span>${labels[i]}</span><strong>${value==null?'—':Number(value).toLocaleString('ja-JP')}${value==null?'':`<small>${i===3?' pt':'位'}</small>`}</strong></div>`;
    }).join('');
  }

  function mount(host,{player,events,records,read,save,loadRoster,authorize,canEdit,athleteIds,recognize}){
    const year=fiscalYear(new Date());
    const knownEvent=records.find(r=>events.some(e=>e.stroke===r.stroke&&e.distance===Number(r.distance))&&courses.includes(r.course));
    const eventIndex=knownEvent?events.findIndex(e=>e.stroke===knownEvent.stroke&&e.distance===Number(knownEvent.distance)):0;
    const options=values=>values.map(value=>`<option>${value}</option>`).join('');
    host.innerHTML=`
      <h3>ランキング</h3>
      <div class="admin-ranking-controls">
        <label>対象年度<input name="year" type="number" min="1900" max="9999" value="${year}"></label>
        <label>学種<select name="school"><option value="">選択してください</option>${options(schools)}</select></label>
        <label>種目・距離<select name="event">${events.map((e,i)=>`<option value="${i}">${escape(e.stroke)} ${e.distance}m</option>`).join('')}</select></label>
        <label>水路<select name="course">${options(courses)}</select></label>
      </div>
      <div class="admin-ranking-grid" data-cards></div>
      <p class="muted small" data-updated></p>
      <p class="muted small" data-status role="status"></p>
      <div class="actions">
        <button type="button" class="secondary" data-reload>再読み込み</button>
        ${canEdit()?'<button type="button" data-edit>画像取込・手入力</button>':''}
      </div>
      <div data-editor></div>`;
    const get=name=>host.querySelector(`[name="${name}"]`);
    const find=key=>host.querySelector(`[data-${key}]`);
    const controls=[get('year'),get('school'),get('event'),get('course')];
    const editor=find('editor'),status=find('status'),edit=find('edit');
    let generation=0,readOk=false,busy=false;
    get('event').value=eventIndex;
    get('course').value=knownEvent?.course||courses[0];
    get('school').value=schoolFor(player,year);
    const scope=()=>{
      const event=events[Number(get('event').value)];
      return {
        swimmer_id:player.id,stroke:event.stroke,distance:event.distance,course:get('course').value,
        ranking_year:integer(get('year').value,1900,9999),school_class:get('school').value
      };
    };
    const active=()=>host.isConnected&&authorize();
    function show(row=null){
      find('cards').innerHTML=cards(get('school').value,row);
      const stamp=row?new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeZone:'Asia/Tokyo'}).format(new Date(row.updated_at)):'—';
      const time=Number(row?.time_seconds);
      const minutes=Math.floor(time/60);
      const seconds=(time%60).toFixed(2).padStart(minutes?5:4,'0');
      find('updated').textContent=`更新日 ${stamp}${row?` ・ 最終更新元 ${row.source==='screenshot'?'画像取込':'手入力'} ・ 記録 ${minutes?minutes+':':''}${seconds}`:''}`;
    }
    async function reload(){
      if(busy||!active())return;
      const event=events[Number(get('event').value)];
      const shortOnly=event.stroke==='個人メドレー'&&event.distance===100;
      get('course').options[0].disabled=shortOnly;
      if(shortOnly)get('course').value='短水路';
      const request=++generation;
      editor.replaceChildren();
      show();
      readOk=false;
      if(edit)edit.disabled=true;
      const key=scope();
      if(!key.ranking_year||!key.school_class){
        status.textContent='対象年度と学種を指定してください。';
        return;
      }
      status.textContent='ランキングを読み込み中…';
      try{
        const row=await read(key);
        if(!active()||request!==generation)return;
        show(row);
        status.textContent='';
        if(edit)edit.disabled=!canEdit();
        readOk=true;
      }catch(error){
        if(active()&&request===generation)status.textContent='ランキングを読み込めませんでした。再読み込みしてください。 '+error.message;
      }
    }
    controls.forEach(control=>control.addEventListener('change',()=>{
      if(control===get('year'))get('school').value=schoolFor(player,Number(control.value));
      reload();
    }));
    find('reload').onclick=reload;
    if(!edit){reload();return;}
    edit.onclick=()=>{
      if(!readOk||busy||!active()||!canEdit()||editor.childElementCount)return;
      const key=scope(), nameKey=root.ScreenshotImport.nameKey;
      let source='manual',scan=0,reading=false,scopeMismatch=false;
      editor.innerHTML=`
        <form class="result admin-ranking-editor">
          <h4>ランキングの登録・修正</h4>
          <p>${escape(player.name)} ・ ${escape(player.gender)} ・ ${key.ranking_year}年度 ・ ${key.school_class} ・ ${escape(key.stroke)} ${key.distance}m ・ ${key.course}</p>
          <label>ランキング画像<input name="file" type="file" accept="image/*"></label>
          <div class="actions">
            <button type="button" class="secondary" data-ocr>画像を読み取る</button>
            <button type="button" class="secondary" data-manual hidden>手入力に切り替える</button>
          </div>
          <img data-image hidden alt="取り込むランキング画像">
          <p class="small" data-recognized hidden></p>
          <details data-raw hidden><summary>読み取ったテキスト</summary><pre></pre></details>
          <div class="admin-ranking-controls">
            <label>資料の選手名<input name="name" required value="${escape(player.name)}"></label>
            <label>資料の性別<select name="gender" required><option value=""></option><option>男子</option><option>女子</option></select></label>
            <label>資料の競技者ID<input name="athleteId" inputmode="numeric"></label>
            <label>記録タイム<input name="time" required inputmode="decimal" placeholder="1:02.34"></label>
            ${fields.map((field,i)=>`<label>${[`山梨 ${key.school_class}総合`,`全国 ${key.school_class}総合`,'全国 総合','アクアPt.'][i]}<input name="${field}" inputmode="numeric"></label>`).join('')}
          </div>
          <p class="muted small">空欄の順位・ポイントは現在値を保持します。</p>
          <label class="admin-ranking-check"><input type="checkbox" name="verified" required>資料と選手・学種・種目・距離・水路・年度・順位区分を照合しました</label>
          <p role="status" data-message></p>
          <div class="actions">
            <button type="submit">保存内容を確認する</button>
            <button type="button" class="secondary" data-cancel>キャンセル</button>
          </div>
          <div data-review></div>
        </form>`;
      const form=editor.querySelector('form'), input=name=>form.elements.namedItem(name);
      const part=id=>form.querySelector(`[data-${id}]`);
      const review=part('review'),message=part('message');
      input('gender').value=player.gender;
      function invalidate(){review.replaceChildren();message.textContent='';}
      form.addEventListener('input',event=>{
        if(review.contains(event.target))return;
        invalidate();
        if(event.target!==input('verified'))input('verified').checked=false;
      });
      const resetImage=()=>{
        ++scan;
        reading=false;
        scopeMismatch=false;
        part('manual').hidden=true;
        part('ocr').disabled=false;
        source='manual';
        part('image').hidden=true;
        part('image').removeAttribute('src');
        part('recognized').hidden=true;
        part('raw').hidden=true;
        part('raw').querySelector('pre').textContent='';
        input('name').value=player.name;
        input('gender').value=player.gender;
        for(const name of ['athleteId','time',...fields])input(name).value='';
      };
      input('file').addEventListener('change',resetImage);
      part('manual').onclick=()=>{
        input('file').value='';
        input('verified').checked=false;
        invalidate();
        resetImage();
        input('time').focus();
      };
      part('cancel').onclick=()=>{++scan;editor.replaceChildren();};
      part('ocr').onclick=async()=>{
        const file=input('file').files[0];
        if(!file){message.textContent='画像を選択してください。';return;}
        invalidate();
        resetImage();
        const attempt=scan;
        source='screenshot';
        reading=true;
        part('ocr').disabled=true;
        input('verified').checked=false;
        message.textContent='端末内で画像を読み取り中…';
        try{
          if(file.size>20*1024*1024)throw Error('20 MB以下の画像を選択してください。');
          const image=await new Promise((resolve,reject)=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(reader.result);
            reader.onerror=()=>reject(Error('画像ファイルを読み込めませんでした。'));
            reader.readAsDataURL(file);
          });
          if(!active()||!form.isConnected||attempt!==scan)return;
          part('image').src=image;
          part('image').hidden=false;
          const recognition=await recognize(file);
          if(!active()||!form.isConnected||attempt!==scan)return;
          const parsed=parseRecognition(recognition);
          part('raw').querySelector('pre').textContent=typeof recognition==='string'?recognition:recognition.text;
          part('raw').hidden=false;
          part('recognized').textContent='読み取り結果：'+[
            parsed.year&&parsed.year+'年度',parsed.school,parsed.stroke,
            parsed.distance&&parsed.distance+'m',parsed.course
          ].filter(Boolean).join(' ・ ');
          part('recognized').hidden=false;
          scopeMismatch=parsed.ambiguous||[
            ['school',key.school_class],['stroke',key.stroke],['distance',key.distance],['course',key.course],['year',key.ranking_year]
          ].some(([field,value])=>parsed[field]&&String(value)!==parsed[field]);
          part('manual').hidden=!scopeMismatch;
          for(const field of ['name','gender','athleteId','time',...fields]){
            input(field).value=scopeMismatch&&fields.includes(field)?'':parsed[field]||'';
          }
          message.textContent=scopeMismatch
            ? '複数の候補があるか、画像の学種・種目・距離・水路・年度が登録先と一致しません。登録先を選び直すか、手入力に切り替えてください。'
            : '画像と読み取り結果を照合し、必要に応じて修正してください。';
        }catch(error){
          if(active()&&form.isConnected&&attempt===scan){source='manual';message.textContent='画像を読み取れませんでした。再試行するか手入力してください。 '+error.message;}
        }finally{
          if(attempt===scan){
            reading=false;
            part('ocr').disabled=false;
          }
        }
      };
      form.onsubmit=async event=>{
        event.preventDefault();
        if(busy||reading||!input('verified').checked||!active()||!canEdit())return;
        invalidate();
        if(scopeMismatch){
          message.textContent='画像と登録先を照合できません。登録先を選び直すか、手入力に切り替えてください。';
          return;
        }
        const reviewScan=scan;
        const draft=Object.fromEntries(new FormData(form));
        draft.source=source;
        const scopeControls=[...controls,find('reload')];
        try{
          busy=true;
          scopeControls.forEach(element=>{element.disabled=true;});
          const roster=await loadRoster();
          if(!active()||!form.isConnected||scan!==reviewScan||source!==draft.source||[...new FormData(form)].some(([field,value])=>field!=='file'&&draft[field]!==value))return;
          const conflict=identityError(draft,player,roster,athleteIds,nameKey);
          if(conflict)throw Error(conflict);
          const patch=makePatch(draft,key);
          const comparable=records.filter(r=>r.stroke===key.stroke&&Number(r.distance)===key.distance&&r.course===key.course&&
            /^\d{4}-\d{2}-\d{2}$/.test(r.record_date||'')&&fiscalYear(new Date(r.record_date+'T12:00:00'))===key.ranking_year);
          const warning=comparable.length&&!comparable.some(r=>Math.round(Number(r.time_seconds)*100)===Math.round(patch.time_seconds*100))
            ? '登録済みの同年度・同種目・同水路の記録タイムと一致しません。'
            : comparable.length?'':'同年度・同種目・同水路の比較用タイムがありません。';
          review.innerHTML=`<h4>保存内容の確認</h4>
            <p>記録 ${escape(draft.time)} ・ ${source==='screenshot'?'画像取込':'手入力'}</p>
            <div class="admin-ranking-grid">${cards(key.school_class,patch)}</div>
            <p class="muted small">「—」の項目は現在値を保持します。</p>
            ${warning?`<label class="admin-ranking-check"><input type="checkbox" data-warning> ${warning} 資料の記録タイムを確認しました</label>`:''}
            <button type="button" data-save>確認して保存</button>`;
          const confirmButton=part('save'), warningBox=part('warning');
          if(warningBox){
            confirmButton.disabled=true;
            warningBox.onchange=()=>{confirmButton.disabled=!warningBox.checked;};
          }
          confirmButton.onclick=async()=>{
            if(busy||!active()||!canEdit()||(warningBox&&!warningBox.checked))return;
            busy=true;
            const inputs=[...form.elements,...controls,find('reload')];
            inputs.forEach(element=>{element.disabled=true;});
            try{
              const row=await save(patch);
              if(!active()||!form.isConnected)return;
              show(row);
              editor.replaceChildren();
              status.textContent='ランキングを保存しました。';
            }catch(error){
              if(active()&&form.isConnected)message.textContent='ランキングを保存できませんでした。 '+error.message;
            }finally{
              busy=false;
              inputs.forEach(element=>{element.disabled=false;});
            }
          };
        }catch(error){
          if(active()&&form.isConnected)message.textContent='確認できませんでした。 '+error.message;
        }finally{
          busy=false;
          scopeControls.forEach(element=>{element.disabled=false;});
        }
      };
      input('name').focus();
    };
    reload();
  }

  const api={parse,parseRecognition,makePatch,identityError,schoolFor,cards,mount};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.AdminRanking=api;
})(typeof window!=='undefined'?window:globalThis);
