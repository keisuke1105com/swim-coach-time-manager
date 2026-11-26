const assert=require('node:assert/strict');const {appRankingContext,tasksFor,cacheResult,retryTasks,lookupOutcome,outcomeCounts}=require('../scripts/weekly-rankings.cjs');
const fs=require('node:fs'),vm=require('node:vm');
(async()=>{
const player={id:'p',name:'テスト',birth_date:'2012-10-10',gender:'女子',athlete_ids:['11111111']};
let calls=0;const context=appRankingContext(async()=>{calls++;return [{ranking:3,swimmers:{swimmer_code:'3333333',swimmer_name:'テスト',school_class:{code:2},school_grade:2},record:{record:'1:02.20'}}]},{JASF_PROFILE_TO_RANKING_CODES:{'11111111':['3333333']}});
const record={swimmer_id:'p',stroke:'自由形',distance:100,course:'長水路',time_seconds:62.2};
const tasks=tasksFor([player],[record,{...record,time_seconds:65},{...record,course:'短水路'},{...record,swimmer_id:'inactive'},{...record,time_seconds:0}],context);
assert.equal(tasks.length,2);assert.ok(tasks[0].key.endsWith('|長水路'));assert.ok(tasks[1].key.endsWith('|短水路'));
const q=await context.fetchJasfRankingForPlayer(player,'自由形',100,'長水路',2026);assert.equal(q.gradeRank,3);assert.equal(calls,1);
assert.equal(cacheResult({gradeMatched:[]},'now'),null,'unconfirmed never erases success');
const cache=cacheResult(q,'2026-10-22T12:17:00Z');assert.equal(cache.found,true);assert.equal(cache.swimmerCode,'3333333');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new vm.Script(m[1]);
// The weekly progress widget was removed when ranking actions moved out of Analysis.
assert.doesNotMatch(html,/function weeklyRankingStatusHtml\(/);
assert.match(html,/data-tab="analysis"/);
const events=['old','fresh','new'].map(key=>({key}));
const previous={pending:events,outcomes:{old:{checkedAt:'2026-10-01',reason:'not_listed'},fresh:{checkedAt:'2026-10-30',reason:'pref_not_found'}}};
assert.deepEqual(retryTasks(events,previous).map(t=>t.key),['new','old','fresh']);
assert.deepEqual(outcomeCounts(events,previous.outcomes),{not_listed:1,pref_not_found:1,unprocessed:1});
assert.equal(lookupOutcome({status:'grade_unavailable'}),'grade_unavailable');
assert.equal(lookupOutcome({status:'not_listed'}),'not_listed');
for(const [status,reason] of Object.entries({found:'confirmed',too_deep:'pref_search_limit',pref_unknown:'pref_unknown',not_found:'pref_not_found',error:'pref_request_failed'}))assert.equal(lookupOutcome({gradeMatched:[{}],prefStatus:status}),reason);
console.log('PASS: shared swimmer identity, event deduplication, active targets, failure preservation, Analysis route, JS syntax');
})().catch(e=>{console.error(e);process.exitCode=1});

