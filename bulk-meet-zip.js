(function(root){
  const maxBytes=64*1024*1024;
  const maxImages=30;
  const imageType=name=>({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'})[name.split('.').pop().toLowerCase()];
  async function inflate(bytes,size){
    let stream;
    try{stream=new DecompressionStream('deflate-raw');}
    catch{throw Error('このブラウザでは圧縮ZIPを展開できません。解凍後、画像をまとめて選択してください。');}
    const reader=new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const output=new Uint8Array(size);
    let offset=0;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        if(offset+value.length>size)throw Error('ZIPの展開サイズが一致しません。');
        output.set(value,offset);offset+=value.length;
      }
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    if(offset!==size)throw Error('ZIPの展開サイズが一致しません。');
    return output;
  }
  async function unzip(file){
    const bytes=new Uint8Array(await file.arrayBuffer());
    const view=new DataView(bytes.buffer);
    const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
    let end=bytes.length-22;
    while(end>=Math.max(0,bytes.length-65557)&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==bytes.length))end--;
    if(end<Math.max(0,bytes.length-65557)||u16(end+4)||u16(end+6))throw Error('ZIPの形式を確認してください。');
    const count=u16(end+10);
    let pos=u32(end+16),total=0;
    const entries=[];
    for(let i=0;i<count;i++){
      if(pos+46>end||u32(pos)!==0x02014b50)throw Error('ZIPの一覧を読み取れません。');
      const nameLength=u16(pos+28),next=pos+46+nameLength+u16(pos+30)+u16(pos+32);
      if(next>end)throw Error('ZIPの一覧を読み取れません。');
      const name=new TextDecoder().decode(bytes.subarray(pos+46,pos+46+nameLength));
      const type=imageType(name);
      if(type&&!/(^|\/)(__MACOSX|\._[^/]*)(\/|$)/.test(name)){
        const size=u32(pos+24),compressed=u32(pos+20),local=u32(pos+42),method=u16(pos+10);
        total+=size;
        if(entries.length>=maxImages||total>maxBytes)throw Error('画像は30枚、展開後64MBまで取り込めます。');
        if((u16(pos+8)&1)||![0,8].includes(method)||local+30>=pos||u32(local)!==0x04034b50)throw Error('このZIPの圧縮形式には対応していません。');
        const start=local+30+u16(local+26)+u16(local+28);
        if(start+compressed>u32(end+16))throw Error('ZIPの画像データが壊れています。');
        entries.push({name,type,size,method,bytes:bytes.subarray(start,start+compressed)});
      }
      pos=next;
    }
    const images=[];
    for(const entry of entries){
      const data=entry.method===8?await inflate(entry.bytes,entry.size):entry.bytes;
      if(data.length!==entry.size)throw Error('ZIPの画像サイズが一致しません。');
      images.push({name:entry.name,blob:new Blob([data],{type:entry.type})});
    }
    return images;
  }
  async function readImages(files){
    if(files.reduce((n,file)=>n+file.size,0)>maxBytes)throw Error('合計64MBまで選択できます。');
    const images=[];
    for(const file of files){
      if(/\.zip$/i.test(file.name))images.push(...await unzip(file));
      else if(imageType(file.name))images.push({name:file.name,blob:file});
      else throw Error('PNG、JPEG、WebP、ZIPを選択してください。');
      if(images.length>maxImages||images.reduce((n,i)=>n+i.blob.size,0)>maxBytes)throw Error('画像は30枚、展開後64MBまで取り込めます。');
    }
    if(!images.length)throw Error('取り込める画像がありません。');
    return images;
  }
  const api={readImages};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.BulkMeetZip=api;
})(typeof window!=='undefined'?window:globalThis);
