const assert=require('node:assert/strict');
const {test}=require('node:test');
globalThis.ScreenshotImport=require('../screenshot-import.js');
const {nameKey}=ScreenshotImport;
const {parse,parseRecognition,makePatch,schoolFor,cards,identityError}=require('../admin-ranking.js');

const imageText=`選手名：合成 選手
競技者番号：1234567
学種：高校
性別：男子
種目：100m自由形
水路：長水路
年度：2026年度
記録：1:02.34
山梨 高校総合順位：３位
全国 高校総合：128位
全国 総合：356位
アクアPt.：582 pt`;

test('explicit labels extract all ranking data',()=>{
  assert.deepEqual(parse(imageText),{
    name:'合成選手',athleteId:'1234567',school:'高校',gender:'男子',stroke:'自由形',
    distance:'100',course:'長水路',year:'2026',time:'1:02.34',yamanashi_school_rank:'3',
    national_school_rank:'128',national_rank:'356',aqua_points:'582',ambiguous:false
  });
});

test('missing, unreadable, conflicting and grade-level numbers remain blank',()=>{
  const draft=parse(`学種:中学
全国 中学2年 総合 404位
山梨 同学年 1位
全国 総合 3S6位
アクアPt.
0 pt`);
  assert.equal(draft.national_school_rank,'');
  assert.equal(draft.yamanashi_school_rank,'');
  assert.equal(draft.national_rank,'');
  assert.equal(draft.aqua_points,'0');
  assert.equal(parse('全国総合:23位\n全国総合:24位').national_rank,'');
  assert.equal(parse('全国総合:1 23位').national_rank,'');
  assert.equal(parse('全国総合:・1,234 位').national_rank,'1234');
  assert.equal(parse('全国総合:3,56位').national_rank,'');
  assert.equal(parse('長水路\n短水路').ambiguous,true);
  assert.equal(parse('年度:2026\n2025年度').ambiguous,true);
  assert.equal(parse('種目:50m自由形\n距離:100m').ambiguous,true);
  assert.equal(parse('学種:高校\n山梨 中学総合 3位').ambiguous,true);
  assert.equal(parse(imageText+'\n種目:50m自由形').ambiguous,true);
  assert.equal(parse(imageText+'\n選手名:別の選手').ambiguous,true);
});

test('Japanese school cohorts and four card labels',()=>{
  assert.equal(schoolFor({birth_date:'2015-04-01'},2026),'小学');
  assert.equal(schoolFor({birth_date:'2014-04-01'},2026),'中学');
  assert.equal(schoolFor({birth_date:'2014-04-02'},2026),'小学');
  assert.equal(schoolFor({birth_date:'2011-04-01'},2026),'高校');
  assert.equal(schoolFor({birth_date:'2011-04-02'},2026),'中学');
  assert.equal(schoolFor({},2026),'');
  for(const school of ['小学','中学','高校']){
    const markup=cards(school,{yamanashi_school_rank:3,national_school_rank:128,national_rank:356,aqua_points:582});
    assert.ok(markup.includes('山梨 '+school+'総合')&&markup.includes('全国 '+school+'総合'));
    assert.match(markup,/全国 総合.*356/);
    assert.match(markup,/アクアPt\..*582<small> pt/);
  }
  assert.equal((cards('',null).match(/—/g)||[]).length,4);
  assert.equal((cards('高校',{gradeRank:3,prefRank:1}).match(/—/g)||[]).length,4);
});

test('identity checks name, gender and unique registered ID, including inactive matches',()=>{
  const player={id:1,name:'合成 選手',gender:'男子',ids:['1234567']};
  const inactive={...player,id:2,active:false,ids:['7654321']};
  const draft={name:'合成選手',gender:'男子',athleteId:''};
  const check=(value,others=[])=>identityError(value,player,[player,...others],p=>p.ids,nameKey);
  assert.equal(check(draft),'');
  assert.match(check({...draft,name:'別 選手'}),/選手名/);
  assert.match(check({...draft,gender:'女子'}),/性別/);
  assert.match(check(draft,[inactive]),/同姓同名/);
  assert.match(check({...draft,athleteId:'7654321'},[inactive]),/競技者ID/);
  assert.equal(check({...draft,athleteId:'1234567'},[inactive]),'');
  assert.match(check({...draft,athleteId:'1234567'},[{...inactive,ids:player.ids}]),/一意/);
});

test('preserve blanks and reject invalid number or time until corrected',()=>{
  const scope={swimmer_id:'synthetic',stroke:'自由形',distance:100,course:'長水路',ranking_year:2026,school_class:'高校'};
  const draft={time:'1:02.34',source:'manual',national_rank:'3S6',aqua_points:'0'};
  assert.throws(()=>makePatch(draft,scope),/整数/);
  assert.throws(()=>makePatch({...draft,national_rank:'0'},scope),/整数/);
  assert.throws(()=>makePatch({...draft,national_rank:'356',time:'1:72.34'},scope),/記録タイム/);
  assert.deepEqual(makePatch({...draft,national_rank:'356',national_school_rank:''},scope),
    {...scope,time_seconds:62.34,source:'manual',national_rank:356,aqua_points:0});
});


test('profile layout pairs left-aligned values with their explicit column and ignores denominators',()=>{
  const word=(text,x0,y0,w,h=24)=>({text,bbox:{x0,y0,x1:x0+w,y1:y0+h}});
  const fixed=[
    word('合成 選手',338,116,170,38),word('GOUSEI SENSHU',337,167,186,17),
    word('競技者番号',742,88,110),word('****248',910,88,84),
    word('種目別成績',140,476,168,30),word('50m 自由形',155,650,143),
    word('長水路',480,651,80),word('2026年度自己ベスト',140,846,275,29),
    word('タイム',140,912,68),word('山梨 高校総合',437,911,151),
    word('全国 高校総合',782,911,150),word('全国 総合',1204,911,102),
    word('Points (アクアPt.)',1542,873,269),
    word('25.74',140,965,116,39),word('10位',435,964,99,40),word('/38人',540,987,58,24),
    word('2434位/28641人',1203,965,220,39),word('536pt',1642,1025,110,40)
  ];
  const nationalSchool=word('1149位/7667人',781,965,220,39);
  const original=parseRecognition({text:'',words:[...fixed,nationalSchool]});
  assert.deepEqual(Object.fromEntries(['name','year','school','stroke','distance','course','time','yamanashi_school_rank','national_school_rank','national_rank','aqua_points','athleteId','gender'].map(key=>[key,original[key]])),
    {name:'合成選手',year:'2026',school:'高校',stroke:'自由形',distance:'50',course:'長水路',time:'25.74',
      yamanashi_school_rank:'10',national_school_rank:'1149',national_rank:'2434',aqua_points:'536',athleteId:'',gender:''});
  const partial=parseRecognition({text:'',words:fixed});
  assert.equal(partial.national_school_rank,'');
  assert.equal(partial.national_rank,'2434');
});

test('recovers split rank markers while discarding the misread denominators',()=>{
  const word=(text,x0,y0,x1,y1)=>({text,bbox:{x0,y0,x1,y1}});
  const words=[
    word('種目別成績',170,570,370,610),word('2026年度自己ベスト',170,1023,508,1055),
    word('山梨高校総合',532,1106,709,1133),word('全国高校総合',947,1106,1129,1133),
    word('全国総合',1459,1106,1580,1133),
    word('ーー',607,1157,649,1188),word('10',533,1169,552,1212),word('位',610,1160,664,1219),
    word('ム',696,1191,726,1221),word('1149',950,1169,1083,1212),word('位',1085,1179,1171,1219),
    word('ハム',1172,1191,1238,1221),word('2434',1460,1160,1599,1217),
    word('位',1601,1179,1685,1219),word('いひ',1740,1191,1771,1221)
  ];
  const parse=words=>parseRecognition({text:'',words});
  const result=parse(words);
  assert.equal(result.yamanashi_school_rank,'10');
  assert.equal(result.national_school_rank,'1149');
  assert.equal(result.national_rank,'2434');
  assert.equal(parse(words.filter(word=>word.bbox.x0!==1085)).national_school_rank,'');
  assert.equal(parse([...words,word('11',533,1230,570,1264),word('位',574,1230,607,1264)]).yamanashi_school_rank,'');
});
