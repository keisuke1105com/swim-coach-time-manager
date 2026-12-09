const assert=require('node:assert/strict');
const fs=require('node:fs');
global.ScreenshotImport=require('../screenshot-import.js');
const results=require('../bulk-meet-results.js');
const {readImages}=require('../bulk-meet-zip.js');

const rows=results.parsePaste([
  '男子 100m 自由形 予選',
  '順位\t名前ではない列\t氏名\t所属\tタイム\t1位との差\t50m通過\t100m通過',
  '2\t3\t 泳者　太郎 \t架空クラブ\t1:05.53\t0:01.26\t31.12\t1:05.53',
  '男子 100m 自由形 決勝',
  '1\t4\t泳者 太郎\t架空クラブ\t1:04.52\t0:00.00\t30.90\t1:04.52',
  '棄権\t5\t泳者 次郎\t架空クラブ\t-',
  '失 格\t6\t泳者 三郎\t架空クラブ\t1:10.02',
].join('\n'));
assert.equal(rows.length,4);
assert.deepEqual(rows.map(row=>[row.time,row.round,row.status]),[
  ['1:05.53','予選','記録'],['1:04.52','決勝','記録'],['','決勝','棄権'],['','決勝','失格'],
]);
assert.equal(results.lapPoints(rows[0].lapText,100,65.53,'長水路').length,2);
assert.deepEqual(results.lapPoints('25m 15.01\n50m 31.12',50,31.12,'短水路').map(l=>l.distance),[25,50]);
assert.throws(()=>results.lapPoints('25m 35.25\n50m 31.12',50,31.12,'短水路'));
assert.deepEqual(results.parsePaste('氏名\tタイム\n泳者 太郎\t42.79').map(r=>[r.stroke,r.distance,r.gender]),[['','','']]);

const blankEvent=results.parsePaste('男子 50m 自由形 予選\n氏名\t種目\t距離\t性別\t区分\tタイム\n泳者 太郎\t\t\t男子\t予選\t42.79')[0];
assert.equal(blankEvent.stroke,'');
assert.equal(blankEvent.distance,'');

const roster=[
  {id:'1',name:'泳者　太郎',gender:'男子',active:true},
  {id:'2',name:'髙橋　花',gender:'女子',active:true},
  {id:'3',name:'泳者 太郎',gender:'女子',active:true},
];
assert.equal(results.candidates(rows[0],roster).selected.id,'1');
assert.equal(results.candidates({...rows[0],gender:''},roster).selected,null);
const variant={name:'高橋 花',gender:'女子',team:'架空クラブ'};
assert.equal(results.candidates(variant,roster).selected,null);
assert.equal(results.candidates(variant,roster).suggestions[0].id,'2');
const aliases={[results.aliasKey(variant)]:'2'};
assert.equal(results.candidates(variant,roster,aliases).selected.id,'2');
assert.equal(results.candidates({...variant,team:'別クラブ'},roster,aliases).selected,null);
assert.deepEqual(results.eventHeading('女子 5om 平泳ぎ 準決勝'),{gender:'女子',distance:50,stroke:'平泳ぎ',round:'準決勝'});
assert.equal(results.eventHeading('女子 4×50m 自由形リレー'),null);

(async()=>{
  await assert.rejects(()=>readImages([new File(['broken'],'bad.zip')]),/ZIP/);
  const image=new File(['png bytes'],'direct.png');
  assert.equal((await readImages([image]))[0].blob,image);
  if(process.argv[2]){
    const images=await readImages([new File([fs.readFileSync(process.argv[2])],'meet.zip')]);
    assert.equal(images.length,5);
    assert.equal((await images[0].blob.arrayBuffer()).byteLength,805249);
  }
  console.log('Bulk meet result parsing, matching, splits and ZIP checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
