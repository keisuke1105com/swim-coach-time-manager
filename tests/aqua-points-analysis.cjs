const assert = require('node:assert/strict');
const {test} = require('node:test');
const {rank} = require('../aqua-points-analysis.js');

const filters = {year:2026,gender:'',school:'',course:''};
const entry = (swimmer_id, aqua_points, overrides = {}) => ({
  swimmer_id, aqua_points, ranking_year:2026, school_class:'中学', course:'長水路',
  stroke:'自由形', distance:100, swimmers:{name:'同姓 同名',gender:'女子'}, ...overrides
});

test('filters ranking rows before choosing each swimmer maximum', () => {
  const rows = [
    entry('a', 600),
    entry('a', 750, {school_class:'高校'}),
    entry('a', 800, {course:'短水路'}),
    entry('a', 999, {ranking_year:2025}),
    entry('b', 700, {swimmers:{name:'別の選手',gender:'男子'}}),
    entry('c', 900, {swimmers:null})
  ];
  assert.deepEqual(rank(rows, filters).map(row => row.points), [800,700]);
  assert.deepEqual(rank(rows, {...filters,gender:'女子',school:'中学',course:'長水路'}).map(row => row.points), [600]);
  assert.deepEqual(rank(rows, {...filters,year:2025}).map(row => row.points), [999]);
});

test('ties are deterministic and zero points count as registered', () => {
  const rows = [
    entry('a', 700),
    entry('a', '700', {distance:50}),
    entry('b', 700),
    entry('c', 0),
    entry('d', null),
    entry('e', ''),
    entry('f', undefined)
  ];
  const summary = list => rank(list,filters).map(row => [row.swimmer_id,row.points,row.place,row.distance]);
  assert.deepEqual(summary(rows), [['a',700,1,50],['b',700,1,100],['c',0,3,100]]);
  assert.deepEqual(summary([...rows].reverse()), summary(rows));
});
