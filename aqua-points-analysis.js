(function (root) {
  const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const compareEvent = (a, b) =>
    compareText(a.stroke, b.stroke) || a.distance - b.distance ||
    compareText(a.course, b.course) || compareText(a.school_class, b.school_class);

  function rank(rows, {year, gender, school, course}) {
    const bySwimmer = new Map();
    for (const row of rows) {
      if (!row.swimmers || Number(row.ranking_year) !== year ||
          (gender && row.swimmers.gender !== gender) ||
          (school && row.school_class !== school) ||
          (course && row.course !== course) ||
          row.aqua_points == null || row.aqua_points === '') continue;
      const points = Number(row.aqua_points);
      if (!Number.isInteger(points) || points < 0) continue;
      const previous = bySwimmer.get(row.swimmer_id);
      if (!previous || points > previous.points ||
          (points === previous.points && compareEvent(row, previous) < 0)) {
        bySwimmer.set(row.swimmer_id, {...row, points});
      }
    }

    const sorted = [...bySwimmer.values()].sort((a, b) =>
      b.points - a.points || a.swimmers.name.localeCompare(b.swimmers.name, 'ja') ||
      compareText(a.swimmer_id, b.swimmer_id));
    let place = 0;
    return sorted.map((row, index) => {
      if (index === 0 || row.points !== sorted[index - 1].points) place = index + 1;
      return {...row, place};
    });
  }

  const filters = [
    ['gender', '性別', ['男女総合', '男子', '女子']],
    ['school', '学種', ['全学種', '小学', '中学', '高校']],
    ['course', '水路', ['両水路', '長水路', '短水路']]
  ];

  function mount(host, {state, authorize, load, formatTime}) {
    const current = () => host.isConnected && authorize();
    if (!current()) return;
    host.innerHTML = `
      <h3>最高アクアPt.ランキング</h3>
      <div class="aqua-filters">
        <label>年度<input name="year" type="number" min="1900" max="9999" required inputmode="numeric"></label>
        ${filters.map(([name, label, options]) => `<label>${label}<select name="${name}">
          ${options.map((option, index) => `<option value="${index ? option : ''}">${option}</option>`).join('')}
        </select></label>`).join('')}
      </div>
      <p class="small muted" role="status"></p>
      <button type="button" class="secondary" hidden>再読み込み</button>
      <ol class="aqua-results" role="list" aria-label="最高アクアPt.ランキング結果"></ol>`;

    const yearField = host.querySelector('[name="year"]');
    const status = host.querySelector('[role="status"]');
    const retry = host.querySelector('button');
    const results = host.querySelector('ol');
    let loadNumber = 0;
    let rows = null;
    yearField.value = state.year;

    function display() {
      if (!current() || rows === null) return;
      const ranked = rank(rows, state);
      status.textContent = ranked.length ? `${ranked.length}人（アクアPt.登録済み）` : '条件に一致する登録済みアクアPt.はありません。';
      results.replaceChildren(...ranked.map(row => {
        const item = document.createElement('li');
        item.innerHTML = '<span class="aqua-place"></span><div class="aqua-swimmer"><b></b><div class="small muted"></div></div><div class="aqua-score"><strong></strong><span class="small muted">登録済み</span></div>';
        item.querySelector('.aqua-place').textContent = `${row.place}位`;
        item.querySelector('b').textContent = row.swimmers.name;
        item.querySelector('.aqua-swimmer div').textContent =
          `${row.school_class}・${row.stroke} ${row.distance}m・${row.course}・${formatTime(row.time_seconds)}`;
        item.querySelector('strong').textContent = `${row.points} Pt.`;
        return item;
      }));
    }

    async function refresh() {
      if (!current()) return;
      const request = ++loadNumber;
      rows = null;
      results.replaceChildren();
      retry.hidden = true;
      if (!yearField.validity.valid) {
        status.textContent = '1900〜9999の年度を入力してください。';
        return;
      }
      const year = state.year = yearField.valueAsNumber;
      status.textContent = '読み込み中…';
      try {
        const loaded = await load(year, () => current() && request === loadNumber);
        if (!current() || request !== loadNumber) return;
        rows = loaded;
        display();
      } catch {
        if (!current() || request !== loadNumber) return;
        status.textContent = 'ランキングを取得できませんでした。';
        retry.hidden = false;
      }
    }

    yearField.addEventListener('change', refresh);
    retry.addEventListener('click', refresh);
    host.addEventListener('aqua-points-saved', refresh);
    for (const [name] of filters) {
      const select = host.querySelector(`[name="${name}"]`);
      select.value = state[name];
      select.addEventListener('change', () => {
        state[name] = select.value;
        display();
      });
    }
    refresh();
  }

  const api = {rank, mount};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AquaPointsAnalysis = api;
})(globalThis);
