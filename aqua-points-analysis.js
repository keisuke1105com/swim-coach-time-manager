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

  const medals = {1: '🥇', 2: '🥈', 3: '🥉'};
  const formatPoints = new Intl.NumberFormat('ja-JP');

  function mount(host, {state, authorize, load, formatTime}) {
    const current = () => host.isConnected && authorize();
    if (!current()) return;
    host.innerHTML = `
      <div class="aqua-hero">
        <div>
          <p class="aqua-kicker" lang="en">SWIM PERFORMANCE RANKING</p>
          <h3>最高アクアPt.ランキング</h3>
        </div>
        <dl class="aqua-summary" aria-live="polite" aria-atomic="true">
          <div><dt>最高アクアPt.</dt><dd data-aqua-best>—</dd></div>
          <div><dt>登録済み選手</dt><dd data-aqua-count>—</dd></div>
        </dl>
      </div>
      <div class="aqua-filters">
        <label>年度<input name="year" type="number" min="1900" max="9999" required inputmode="numeric"></label>
        ${filters.map(([name, label, options]) => `<label>${label}<select name="${name}">
          ${options.map((option, index) => `<option value="${index ? option : ''}">${option}</option>`).join('')}
        </select></label>`).join('')}
      </div>
      <p class="aqua-status small muted" role="status"></p>
      <button type="button" class="secondary" hidden>再読み込み</button>
      <div class="aqua-scale" hidden><span>0</span><span data-aqua-limit></span></div>
      <ol id="aqua-ranking-results" class="aqua-results" role="list" aria-label="最高アクアPt.ランキング結果"></ol>
      <button type="button" class="secondary aqua-toggle" aria-controls="aqua-ranking-results" aria-expanded="false" hidden></button>`;

    const yearField = host.querySelector('[name="year"]');
    const status = host.querySelector('[role="status"]');
    const retry = host.querySelector('button');
    const best = host.querySelector('[data-aqua-best]');
    const count = host.querySelector('[data-aqua-count]');
    const scale = host.querySelector('.aqua-scale');
    const limit = host.querySelector('[data-aqua-limit]');
    const results = host.querySelector('ol');
    const toggle = host.querySelector('.aqua-toggle');
    let remaining = [];

    function setExpanded(expanded) {
      if (expanded) results.append(...remaining);
      else remaining.forEach(item => item.remove());
      toggle.hidden = remaining.length === 0;
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded
        ? `折りたたむ（${remaining.length}人） ▲`
        : `残り${remaining.length}人を表示 ▼`;
    }
    toggle.addEventListener('click', () => {
      if (!current()) return;
      const expanding = toggle.getAttribute('aria-expanded') !== 'true';
      setExpanded(expanding);
      if (!expanding) toggle.scrollIntoView({block: 'nearest'});
    });

    let loadNumber = 0;
    let rows = null;
    yearField.value = state.year;

    function display() {
      if (!current() || rows === null) return;
      const ranked = rank(rows, state);
      const highest = ranked[0]?.points;
      const maximum = Math.max(1000, Math.ceil((highest ?? 0) / 100) * 100);
      best.textContent = highest === undefined ? '—' : `${formatPoints.format(highest)} Pt.`;
      count.textContent = `${formatPoints.format(ranked.length)}人`;
      status.textContent = ranked.length ? '' : '条件に一致する登録済みアクアPt.はありません。';
      scale.hidden = ranked.length === 0;
      limit.textContent = `${formatPoints.format(maximum)} Pt.`;

      const items = ranked.map(row => {
        const item = document.createElement('li');
        item.innerHTML = `
          <span class="aqua-place"><span class="aqua-medal" aria-hidden="true" hidden></span><span class="aqua-place-label"></span></span>
          <div class="aqua-swimmer"><b></b><div class="aqua-event"></div></div>
          <div class="aqua-score"><strong></strong></div>
          <div class="aqua-track" aria-hidden="true"><div class="aqua-fill"></div></div>`;
        const medal = item.querySelector('.aqua-medal');
        if (medals[row.place]) {
          medal.textContent = medals[row.place];
          medal.hidden = false;
        }
        item.querySelector('.aqua-place-label').textContent = `${row.place}位`;
        item.querySelector('b').textContent = row.swimmers.name;
        item.querySelector('.aqua-event').textContent =
          `${row.school_class}・${row.stroke} ${row.distance}m・${row.course}・${formatTime(row.time_seconds)}`;
        item.querySelector('strong').textContent = `${formatPoints.format(row.points)} Pt.`;
        item.querySelector('.aqua-fill').style.width = `${row.points / maximum * 100}%`;
        return item;
      });
      const firstHidden = ranked.findIndex(row => row.place > 3);
      remaining = firstHidden < 0 ? [] : items.splice(firstHidden);
      results.replaceChildren(...items);
      setExpanded(false);
    }

    async function refresh() {
      if (!current()) return;
      const request = ++loadNumber;
      rows = null;
      results.replaceChildren();
      remaining = [];
      setExpanded(false);
      retry.hidden = true;
      scale.hidden = true;
      best.textContent = count.textContent = '—';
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
