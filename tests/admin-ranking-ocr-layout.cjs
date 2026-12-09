const assert=require('node:assert/strict');
const {test}=require('node:test');
const {parseRecognition,profileRegions}=require('../admin-ranking.js');

const word=(text,x0,y0,x1,y1)=>({text,bbox:{x0,y0,x1,y1}});
const frame=[
  word('種目別成績',310,820,525,858),word('50m自由形',335,1038,510,1067),
  word('短水路',730,1038,807,1067),word('2026年度自己ベスト',312,1277,654,1312),
  word('タイム',315,1358,397,1385),word('山梨高校総合',690,1358,860,1385),
  word('全国高校総合',1103,1358,1274,1385),word('全国総合',1603,1358,1724,1385),
  word('24.66',314,1412,453,1473),word('7位/39人',689,1412,853,1473),
  word('665位/4636人',1100,1412,1360,1473),
  word('競技者番号',1043,359,1182,385),word('****123',1243,359,1342,385),
  word('GOUSEI SENSHU',554,454,781,473)
];
test('overlapping rank boxes and split Aqua heading preserve profile values',()=>{
  const words=[...frame,
    word('World',2012,1275,2114,1317),word('Aquatics',2126,1271,2277,1331),
    word('Points',2015,1313,2122,1341),word('アク',2198,1308,2331,1344),
    word('1396',1606,1412,1915,1473),word('位',1745,1408,1810,1487),
    word('24186人',1809,1412,1915,1473),word('525pt',2134,1491,2267,1538)
  ];
  const input={text:'',words,regionalText:{name:'合成 選手'}};
  const result=parseRecognition(input);
  assert.deepEqual(result,{
    name:'合成選手',athleteId:'',school:'高校',gender:'',stroke:'自由形',distance:'50',
    course:'短水路',year:'2026',time:'24.66',yamanashi_school_rank:'7',
    national_school_rank:'665',national_rank:'1396',aqua_points:'525',ambiguous:false
  });
  const withoutRank={...input,words:words.filter(w=>w.text!=='1396')};
  assert.equal(parseRecognition(withoutRank).national_rank,'');
  assert.ok(profileRegions(withoutRank).national_rank);
  const competingPoints={...input,words:[...words,word('526pt',2140,1552,2260,1586)]};
  assert.equal(parseRecognition(competingPoints).aqua_points,'');
});
