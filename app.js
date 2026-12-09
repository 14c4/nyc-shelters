/* NYC Shelters × Global Displacement — charts and interactions.
   Data comes from data/data.js (window.DATA), built by scripts/build_data.py. */
(() => {
  'use strict';

  const D = window.DATA;
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DUR = REDUCED ? 0 : 650;

  const C = {
    ink: '#0b0d12',
    cobalt: '#2f5bff',
    coral: '#ff6b4a',
    slate: '#a3a9b6',
    violet: '#8a5cf6',
    teal: '#12a594',
  };

  /* ---------------- formatting ---------------- */
  const comma = d3.format(',');
  const trim = (v, d) => {
    const s = v.toFixed(d);
    return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
  };
  const compact = (v) => {
    if (v == null || isNaN(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e6) return trim(v / 1e6, 1) + 'M';
    if (a >= 1e3) return trim(v / 1e3, a >= 1e5 ? 0 : 1) + 'K';
    return String(Math.round(v));
  };
  const pct = (v) => (v == null ? '—' : Math.round(v * 100) + '%');
  const signedPct = (v) => (v >= 0 ? '+' : '−') + Math.abs(Math.round(v * 100)) + '%';
  const monthFmt = d3.utcFormat('%b %Y');
  const dayFmt = d3.utcFormat('%b %-d, %Y');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const monthDate = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, 15)); };
  const dayDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const fracYear = (s) => { const dt = dayDate(s); const y = dt.getUTCFullYear(); return y + (dt - Date.UTC(y, 0, 1)) / (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)); };
  const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;

  /* ---------------- derived data ---------------- */
  const nyc = D.nyc.map((r) => ({ ...r, date: monthDate(r.month) }));
  const nycYear = (y, f) => mean(nyc.filter((r) => r.month.startsWith(String(y)) && f(r) != null).map(f));
  const usGroup = (g, y) => D.usGroups.find((r) => r.group === g && r.year === y).value;
  const venYear = (y) => D.venezuela.find((r) => r.year === y).value;

  /* ---------------- tooltip ---------------- */
  const tip = document.getElementById('tip');
  function showTip(html, cx, cy) {
    tip.innerHTML = html;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let x = cx + 18, y = cy + 18;
    if (x + r.width > window.innerWidth - 8) x = cx - r.width - 18;
    if (y + r.height > window.innerHeight - 8) y = cy - r.height - 18;
    tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  }
  const hideTip = () => { tip.hidden = true; };
  const tipRow = (color, name, value) =>
    `<div class="tip-row">${color ? `<i style="background:${color}"></i>` : ''}<span>${esc(name)}</span><b>${esc(value)}</b></div>`;

  /* ---------------- finding text ---------------- */
  function setFinding(id, html) {
    const el = document.getElementById(id);
    if (!el.dataset.ready || REDUCED) { el.innerHTML = html; el.dataset.ready = '1'; return; }
    if (el.innerHTML === html) return;
    el.classList.add('is-swapping');
    setTimeout(() => { el.innerHTML = html; el.classList.remove('is-swapping'); }, 180);
  }

  /* ---------------- shared chart helpers ---------------- */
  function measure(svg, texts, cls = 'axis') {
    const g = svg.append('g').attr('class', cls).attr('opacity', 0);
    let w = 0;
    texts.forEach((t) => {
      const n = g.append('text').text(t).node();
      w = Math.max(w, n.getComputedTextLength());
    });
    g.remove();
    return Math.ceil(w);
  }

  // Animated y-axis: gridlines and labels glide to new positions.
  function drawYGrid(g, y, ticks, x0, x1, fmt, prevY, animate) {
    const t = g.selectAll('g.tick').data(ticks, (d) => d);
    const enter = t.enter().append('g').attr('class', 'tick').attr('opacity', 0)
      .attr('transform', (d) => `translate(0,${(prevY || y)(d)})`);
    enter.append('line');
    enter.append('text').attr('dy', '0.32em').attr('text-anchor', 'end');
    const all = enter.merge(t);
    all.select('line').attr('class', 'grid-line').attr('x1', x0).attr('x2', x1).attr('stroke', 'rgb(11 13 18 / 0.08)');
    all.select('text').attr('x', x0 - 10).text(fmt);
    const tr = (sel) => (animate ? sel.transition().duration(DUR).ease(d3.easeCubicOut) : sel);
    tr(all).attr('opacity', 1).attr('transform', (d) => `translate(0,${y(d)})`);
    tr(t.exit()).attr('opacity', 0).attr('transform', (d) => `translate(0,${y(d)})`).remove();
  }

  // Draw-in for lines the first time a chart scrolls into view.
  function drawIn(paths, delay = 0) {
    if (REDUCED) return;
    paths.each(function () {
      const len = this.getTotalLength();
      if (!len) return;
      d3.select(this)
        .attr('stroke-dasharray', `${len} ${len}`)
        .attr('stroke-dashoffset', len)
        .transition().delay(delay).duration(1300).ease(d3.easeCubicOut)
        .attr('stroke-dashoffset', 0)
        .on('end', function () { d3.select(this).attr('stroke-dasharray', null).attr('stroke-dashoffset', null); });
    });
  }

  // Keep end labels from overlapping.
  function dodge(items, minGap, top, bottom) {
    items.sort((a, b) => a.y - b.y);
    for (let k = 0; k < 6; k++) {
      for (let i = 1; i < items.length; i++) {
        const d = items[i].y - items[i - 1].y;
        if (d < minGap) { const s = (minGap - d) / 2; items[i - 1].y -= s; items[i].y += s; }
      }
      items.forEach((it) => { it.y = Math.max(top, Math.min(bottom, it.y)); });
    }
    return items;
  }

  // Subway-style numbered bullets for events.
  function drawBullets(g, list, xPos, top, bottom, animate) {
    let lastX = -1e9, row = 0;
    const placed = list.map((e, i) => {
      const px = xPos(e);
      row = px - lastX < 24 ? (row + 1) % 2 : 0;
      lastX = px;
      return { ...e, n: i + 1, px, cy: top + 11 + row * 24 };
    });
    const b = g.selectAll('g.bullet').data(placed, (d) => d.id);
    b.exit().remove();
    const enter = b.enter().append('g').attr('class', 'bullet');
    enter.append('line');
    enter.append('circle').attr('r', 10);
    enter.append('text').attr('text-anchor', 'middle').attr('dy', '0.35em');
    const all = enter.merge(b);
    all.attr('transform', (d) => `translate(${d.px},0)`);
    all.select('line').attr('y1', (d) => d.cy + 10).attr('y2', bottom);
    all.select('circle').attr('cy', (d) => d.cy);
    all.select('text').attr('y', (d) => d.cy).text((d) => d.n);
    all.on('pointermove', (ev, d) => {
      ev.stopPropagation();
      showTip(`<div class="tip-title">${esc(dayFmt(dayDate(d.date)))}</div><div class="tip-event">${esc(d.event)}</div><div class="tip-src">${esc(d.source)} ↗</div>`, ev.clientX, ev.clientY);
    }).on('pointerleave', hideTip)
      .on('click', (ev, d) => { if (/^https:\/\//.test(d.url)) window.open(d.url, '_blank', 'noopener'); });
    if (animate && !REDUCED) {
      all.attr('opacity', 0).transition().delay((d, i) => 900 + i * 110).duration(380).ease(d3.easeBackOut.overshoot(2))
        .attr('opacity', 1);
      all.select('circle').attr('r', 0).transition().delay((d, i) => 900 + i * 110).duration(420).ease(d3.easeBackOut.overshoot(2)).attr('r', 10);
    } else {
      all.attr('opacity', 1);
    }
  }

  /* ================= Line chart ================= */
  // series: [{id, name, color, label, values:[{x, y, raw?}]}]
  function lineChart(el, opts) {
    const svg = d3.select(el).append('svg').attr('role', 'img');
    const gGrid = svg.append('g').attr('class', 'axis');
    const gX = svg.append('g').attr('class', 'axis');
    const gRef = svg.append('g');
    const gMarks = svg.append('g');
    const gSeries = svg.append('g');
    const gHover = svg.append('g').style('pointer-events', 'none');
    const overlay = svg.append('rect').attr('fill', 'transparent');
    const st = { series: [], markers: [], ref: null, revealed: false, prevY: null, label: '' };

    function render(animate) {
      const W = el.clientWidth, H = el.clientHeight;
      if (!W || !H) return;
      svg.attr('viewBox', `0 0 ${W} ${H}`).attr('aria-label', st.label);
      const all = st.series.flatMap((s) => s.values.filter((v) => v.y != null));
      const xs = all.map((v) => +v.x);
      const x = (opts.time ? d3.scaleUtc() : d3.scaleLinear()).domain(d3.extent(xs));
      const yMax = d3.max(all, (v) => v.y) || 1;
      const y = d3.scaleLinear().domain([0, Math.max(yMax, st.ref || 0) * 1.06]).nice();
      const ticks = y.ticks(H < 320 ? 4 : 5);
      const ml = measure(svg, ticks.map(opts.yFmt)) + 14;
      const labeled = st.series.filter((s) => s.label);
      const narrow = W < 560;
      const mr = labeled.length && !narrow ? Math.min(170, measure(svg, labeled.map((s) => s.label), 'end-label') + 22) : 12;
      const mt = st.markers.length ? 62 : 12, mb = 28;
      x.range([ml, W - mr]);
      y.range([H - mb, mt]);

      drawYGrid(gGrid, y, ticks, ml, W - mr, opts.yFmt, st.prevY, animate);
      st.prevY = y.copy();

      // x axis
      gX.selectAll('*').remove();
      let xt;
      if (opts.time) {
        const [a, b] = x.domain();
        const years = d3.range(a.getUTCFullYear() + 1, b.getUTCFullYear() + 1).map((yy) => new Date(Date.UTC(yy, 0, 1)));
        const step = Math.ceil(years.length / Math.max(2, Math.floor((W - ml - mr) / 56)));
        xt = years.filter((d, i) => i % step === 0);
        gX.selectAll('text').data(xt).join('text').attr('x', (d) => x(d)).attr('y', H - 6).attr('text-anchor', 'middle').text((d) => d.getUTCFullYear());
      } else {
        const [a, b] = x.domain();
        const years = d3.range(a, b + 1);
        const step = Math.ceil(years.length / Math.max(2, Math.floor((W - ml - mr) / 46)));
        xt = years.filter((d, i) => i % step === 0);
        gX.selectAll('text').data(xt).join('text').attr('x', (d) => x(d)).attr('y', H - 6).attr('text-anchor', 'middle').text((d) => d);
      }
      gX.append('line').attr('class', 'baseline').attr('x1', ml).attr('x2', W - mr).attr('y1', H - mb).attr('y2', H - mb);

      // reference line
      gRef.selectAll('*').remove();
      if (st.ref != null) {
        gRef.append('line').attr('class', 'ref-line').attr('x1', ml).attr('x2', W - mr).attr('y1', y(st.ref)).attr('y2', y(st.ref));
      }

      // event bullets
      drawBullets(gMarks, st.markers, (e) => x(opts.time ? dayDate(e.date) : fracYear(e.date)), 6, H - mb, animate && !st.revealed ? false : false);

      // series
      const line = d3.line().defined((v) => v.y != null).x((v) => x(v.x)).y((v) => y(v.y)).curve(d3.curveMonotoneX);
      const sg = gSeries.selectAll('g.series').data(st.series, (s) => s.id);
      sg.exit().transition().duration(animate ? DUR / 2 : 0).attr('opacity', 0).remove();
      const se = sg.enter().append('g').attr('class', 'series').attr('opacity', animate && st.revealed ? 0 : 1);
      se.append('path');
      se.append('text').attr('class', 'end-label').attr('dy', '0.32em');
      const sAll = se.merge(sg);
      sAll.each(function (s) { this.parentNode.appendChild(this); });
      gSeries.selectAll('g.series').sort((a, b) => (a.front ? 1 : 0) - (b.front ? 1 : 0));
      const tr = (sel) => (animate && st.revealed ? sel.transition().duration(DUR).ease(d3.easeCubicInOut) : sel);
      tr(sAll).attr('opacity', 1);
      tr(sAll.select('path').attr('stroke', (s) => s.color)).attr('d', (s) => line(s.values));

      // end labels
      const items = sAll.data().map((s) => {
        const last = [...s.values].reverse().find((v) => v.y != null);
        return { s, y: last ? y(last.y) : -999, x: last ? x(last.x) : 0 };
      });
      dodge(items.filter((it) => it.s.label), 17, mt, H - mb);
      const posBy = new Map(items.map((it) => [it.s.id, it]));
      tr(sAll.select('text.end-label'))
        .attr('x', (s) => posBy.get(s.id).x + 10)
        .attr('y', (s) => posBy.get(s.id).y)
        .attr('fill', (s) => s.color)
        .attr('opacity', narrow ? 0 : 1)
        .text((s) => s.label || '');

      // hover
      const xVals = [...new Set(xs)].sort((a, b) => a - b);
      overlay.attr('x', ml).attr('y', mt - 10).attr('width', Math.max(0, W - mr - ml)).attr('height', H - mb - mt + 10);
      overlay.on('pointermove', (ev) => {
        const [px, py] = d3.pointer(ev, svg.node());
        const xv = +x.invert(px);
        const xi = xVals[d3.minIndex(xVals, (v) => Math.abs(v - xv))];
        const rows = st.series.map((s) => ({ s, v: s.values.find((v) => +v.x === xi) })).filter((r) => r.v && r.v.y != null);
        if (!rows.length) { clearHover(); return; }
        const near = d3.least(rows, (r) => Math.abs(y(r.v.y) - py));
        const hot = near && Math.abs(y(near.v.y) - py) < 26 && rows.length > 1 ? near.s.id : null;
        sAll.classed('is-hot', (s) => s.id === hot).classed('is-dim', (s) => hot && s.id !== hot);
        gHover.selectAll('line').data([xi]).join('line').attr('class', 'guide').attr('x1', x(xi)).attr('x2', x(xi)).attr('y1', mt - 6).attr('y2', H - mb);
        gHover.selectAll('circle').data(rows, (r) => r.s.id).join('circle').attr('class', 'hover-dot')
          .attr('cx', x(xi)).attr('cy', (r) => y(r.v.y)).attr('r', (r) => (r.s.id === hot ? 6 : 4.5)).attr('fill', (r) => r.s.color);
        const sorted = [...rows].sort((a, b) => b.v.y - a.v.y);
        showTip(`<div class="tip-title">${esc(opts.tipTitle(xi))}</div>` +
          sorted.map((r) => tipRow(rows.length > 1 ? r.s.color : null, r.s.name, opts.tipVal(r.v, r.s))).join(''), ev.clientX, ev.clientY);
      }).on('pointerleave', clearHover);

      function clearHover() {
        gHover.selectAll('*').remove();
        sAll.classed('is-hot', false).classed('is-dim', false);
        hideTip();
      }
    }

    return {
      set(series, extra = {}) {
        st.series = series;
        st.markers = extra.markers || [];
        st.ref = extra.ref ?? null;
        st.label = extra.label || '';
        render(true);
      },
      resize() { render(false); },
      reveal() {
        if (st.revealed) return;
        st.revealed = true;
        drawIn(gSeries.selectAll('g.series path'));
        if (st.markers.length && !REDUCED) {
          gMarks.selectAll('g.bullet').attr('opacity', 0).transition().delay((d, i) => 900 + i * 110).duration(300).attr('opacity', 1);
          gMarks.selectAll('g.bullet circle').attr('r', 0).transition().delay((d, i) => 900 + i * 110).duration(420).ease(d3.easeBackOut.overshoot(2.2)).attr('r', 10);
        }
      },
    };
  }

  /* ================= Section 1: When did it change? ================= */
  const TYPE_LABEL = { all: 'All shelters', families: 'Families with children', singles: 'Single adults', adult_families: 'Adult families' };
  const usNycEvents = D.events.filter((e) => (e.kind === 'NYC' || e.kind === 'US policy') && e.date >= '2015-07').sort((a, b) => a.date.localeCompare(b.date));
  const whenChart = lineChart(document.getElementById('when-chart'), {
    time: true,
    yFmt: compact,
    tipTitle: (x) => monthFmt(new Date(x)),
    tipVal: (v) => comma(v.y),
  });
  function updateWhen() {
    const key = document.getElementById('when-type').value;
    const values = nyc.map((r) => ({ x: r.date, y: r[key] }));
    whenChart.set([{ id: 'census', name: TYPE_LABEL[key], color: C.cobalt, values }], {
      markers: usNycEvents,
      label: `${TYPE_LABEL[key]}, average nightly census by month`,
    });
    const pre = nyc.filter((r) => r.month >= '2021-01' && r.month <= '2022-07');
    const low = d3.least(pre, (r) => r[key]);
    const peak = d3.greatest(nyc.filter((r) => r.month > low.month), (r) => r[key]);
    const change = peak[key] / low[key] - 1;
    setFinding('when-finding',
      `${esc(TYPE_LABEL[key])}: <b>${comma(low[key])}</b> in ${monthFmt(low.date)} → <b class="hl">${comma(peak[key])}</b> at the peak, ${monthFmt(peak.date)} <b>(${signedPct(change)})</b>`);
  }
  document.getElementById('when-type').addEventListener('change', updateWhen);

  /* ================= Section 2: Who changed? ================= */
  const RACES = [
    ['hispanic', 'Hispanic'],
    ['black', 'Black'],
    ['white', 'White'],
    ['asian_pi', 'Asian / PI'],
    ['other_unknown', 'Other / unknown'],
  ];
  const whoState = { group: 'fam', race: 'hispanic' };
  const whoChart = lineChart(document.getElementById('who-chart'), {
    time: true,
    yFmt: (v) => Math.round(v * 100) + '%',
    tipTitle: (x) => monthFmt(new Date(x)),
    tipVal: (v) => (v.y * 100).toFixed(1) + '%',
  });
  function updateWho() {
    const { group, race } = whoState;
    const series = RACES.map(([k, name]) => ({
      id: k,
      name,
      label: name,
      front: k === race,
      color: k === race ? C.cobalt : C.slate,
      values: nyc.map((r) => ({ x: r.date, y: r[group] ? r[group][k] : null })),
    }));
    whoChart.set(series, { label: `Share of ${group === 'fam' ? 'family heads of household' : 'single adults'} by race and ethnicity` });
    const rows = nyc.filter((r) => r[group]);
    const start = rows.find((r) => r.month === '2022-06');
    const after = rows.filter((r) => r.month > '2022-06');
    const s0 = start[group][race];
    const ext = d3.greatest(after, (r) => Math.abs(r[group][race] - s0));
    const up = ext[group][race] >= s0;
    const who = group === 'fam' ? 'family heads of household' : 'single adults';
    const name = RACES.find(([k]) => k === race)[1];
    setFinding('who-finding',
      `${esc(name)}: <b>${pct(start[group][race])}</b> of ${who} in Jun 2022 → <b class="hl">${pct(ext[group][race])}</b> at its ${up ? 'peak' : 'low'}, ${monthFmt(ext.date)}`);
  }
  const seg = document.getElementById('who-group');
  const thumb = seg.querySelector('.seg-thumb');
  function moveThumb() {
    const on = seg.querySelector('[aria-selected="true"]');
    thumb.style.width = on.offsetWidth + 'px';
    thumb.style.transform = `translateX(${on.offsetLeft}px)`;
  }
  seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    if (b.getAttribute('aria-selected') === 'true') return;
    seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    moveThumb();
    whoState.group = b.dataset.value;
    updateWho();
  }));
  document.getElementById('who-race').addEventListener('change', (e) => { whoState.race = e.target.value; updateWho(); });

  /* ================= Section 3: Where are people coming from? ================= */
  const fromYears = [...new Set(D.usOrigins.map((r) => r.year))].sort();
  const yearSel = document.getElementById('from-year');
  fromYears.slice().reverse().forEach((y) => yearSel.append(new Option(String(y), String(y))));
  const fromEl = document.getElementById('from-chart');
  const fromSvg = d3.select(fromEl).append('svg').attr('role', 'img');
  const gBars = fromSvg.append('g').attr('class', 'bars');
  const fromMax = d3.max(D.usOrigins, (r) => r.value);
  let fromRevealed = false;

  function renderFrom(animate) {
    const year = +yearSel.value;
    const W = fromEl.clientWidth, H = fromEl.clientHeight;
    if (!W) return;
    fromSvg.attr('viewBox', `0 0 ${W} ${H}`).attr('aria-label', `US asylum seekers by country of origin, ${year}`);
    const rows = D.usOrigins.filter((r) => r.year === year).sort((a, b) => b.value - a.value);
    const lw = measure(fromSvg, rows.map((r) => r.origin), 'bar-label') + 18;
    const vw = measure(fromSvg, [comma(fromMax)], 'bar-value') + 16;
    const x = d3.scaleLinear().domain([0, fromMax]).range([lw, W - vw]);
    const band = d3.scaleBand().domain(rows.map((r) => r.origin)).range([4, H - 4]).paddingInner(0.32);
    const leader = rows[0].origin;
    const tr = (sel) => (animate && fromRevealed ? sel.transition().duration(DUR + 100).ease(d3.easeCubicInOut) : sel);

    const bars = gBars.selectAll('g.bar').data(rows, (r) => r.origin);
    const be = bars.enter().append('g').attr('class', 'bar').attr('transform', (r) => `translate(0,${band(r.origin)})`);
    be.append('rect').attr('x', lw).attr('rx', 7).attr('width', fromRevealed || REDUCED ? 0 : 0);
    be.append('text').attr('class', 'bar-label').attr('text-anchor', 'end').attr('dy', '0.35em');
    be.append('text').attr('class', 'bar-value').attr('dy', '0.35em');
    const all = be.merge(bars);
    tr(all).attr('transform', (r) => `translate(0,${band(r.origin)})`);
    all.select('.bar-label').attr('x', lw - 12).attr('y', band.bandwidth() / 2).text((r) => r.origin);
    const rects = all.select('rect').attr('height', band.bandwidth()).attr('fill', (r) => (r.origin === leader ? C.cobalt : 'rgb(47 91 255 / 0.22)'));
    const vals = all.select('.bar-value').attr('y', band.bandwidth() / 2).attr('fill', (r) => (r.origin === leader ? C.cobalt : C.ink)).text((r) => comma(r.value));
    if (fromRevealed) {
      tr(rects).attr('width', (r) => x(r.value) - lw);
      tr(vals).attr('x', (r) => x(r.value) + 10);
    } else {
      rects.attr('width', REDUCED ? (r) => x(r.value) - lw : 0);
      vals.attr('x', REDUCED ? (r) => x(r.value) + 10 : lw + 10).attr('opacity', REDUCED ? 1 : 0);
    }
    fromEl._grow = () => {
      rects.transition().delay((d, i) => i * 70).duration(900).ease(d3.easeCubicOut).attr('width', (r) => x(r.value) - lw);
      vals.transition().delay((d, i) => i * 70).duration(900).ease(d3.easeCubicOut).attr('x', (r) => x(r.value) + 10).attr('opacity', 1);
    };

    all.on('pointerenter', function (ev, r) {
      gBars.classed('has-hover', true);
      all.classed('is-hot', (d) => d.origin === r.origin);
    }).on('pointermove', (ev, r) => {
      const prev = D.usOrigins.find((d) => d.origin === r.origin && d.year === year - 1);
      showTip(`<div class="tip-title">${year}</div>` + tipRow(null, r.origin, comma(r.value)) +
        (prev ? tipRow(null, `vs ${year - 1}`, signedPct(r.value / prev.value - 1)) : ''), ev.clientX, ev.clientY);
    }).on('pointerleave', () => { gBars.classed('has-hover', false); all.classed('is-hot', false); hideTip(); });

    const share = usGroup('Latin America & Caribbean', year) / (usGroup('Latin America & Caribbean', year) + usGroup('Rest of world', year));
    setFinding('from-finding',
      `<b class="hl">${esc(leader)}</b> leads with <b>${comma(rows[0].value)}</b> · Latin America &amp; Caribbean is <b>${pct(share)}</b> of all US asylum seekers`);
  }
  yearSel.addEventListener('change', () => renderFrom(true));

  /* ================= Section 4: What's driving it globally? ================= */
  const ORDER = ['VEN', 'UKR', 'SDN', 'AFG', 'SYR', 'MMR', 'ETH'];
  const countrySel = document.getElementById('drivers-country');
  ORDER.forEach((iso) => {
    const c = D.countries.find((d) => d.iso3 === iso);
    if (c) countrySel.append(new Option(c.name, iso));
  });
  const drEl = document.getElementById('drivers-chart');
  const drSvg = d3.select(drEl).append('svg').attr('role', 'img');
  const drGrid = drSvg.append('g').attr('class', 'axis');
  const drGrid2 = drSvg.append('g').attr('class', 'axis');
  const drX = drSvg.append('g').attr('class', 'axis');
  const drLabels = drSvg.append('g');
  const drDeaths = drSvg.append('g').attr('class', 'deaths');
  const drMarks = drSvg.append('g');
  const drSeries = drSvg.append('g');
  const drHover = drSvg.append('g').style('pointer-events', 'none');
  const drOverlay = drSvg.append('rect').attr('fill', 'transparent');
  const drState = { revealed: false, prevY: null, prevY2: null };

  function renderDrivers(animate) {
    const iso = countrySel.value;
    const c = D.countries.find((d) => d.iso3 === iso);
    const W = drEl.clientWidth, H = drEl.clientHeight;
    if (!W) return;
    drSvg.attr('viewBox', `0 0 ${W} ${H}`).attr('aria-label', `${c.name}: people displaced and conflict deaths, 2008 to 2025`);
    const yrs = c.years;
    const evs = D.events.filter((e) => e.country === iso).sort((a, b) => a.date.localeCompare(b.date));
    const series = [
      { id: 'abroad', name: 'Fled abroad', color: C.cobalt, values: yrs.map((r) => ({ x: r.year + 0.95, y: r.abroad, year: r.year })) },
      { id: 'inside', name: 'Displaced inside', color: C.coral, values: yrs.map((r) => ({ x: r.year + 0.95, y: r.inside || null, year: r.year })) },
    ];
    const visible = series.filter((s) => s.values.some((v) => v.y));
    const narrow = W < 560;
    const mt = evs.length ? 62 : 16, gap = 46, mb = 28;
    const bottomH = Math.round((H - mt - mb - gap) * 0.26);
    const b1 = H - mb - bottomH - gap, t2 = b1 + gap, b2 = H - mb;
    const y = d3.scaleLinear().domain([0, (d3.max(visible.flatMap((s) => s.values), (v) => v.y) || 1) * 1.06]).nice().range([b1, mt]);
    const y2 = d3.scaleLinear().domain([0, Math.max(10, d3.max(yrs, (r) => r.deaths) || 0)]).nice().range([b2, t2 + 14]);
    const t1 = y.ticks(4), tk2 = y2.ticks(2);
    const ml = measure(drSvg, [...t1, ...tk2].map(compact)) + 14;
    const mr = narrow ? 12 : measure(drSvg, ['Displaced inside'], 'end-label') + 22;
    const x = d3.scaleLinear().domain([2008, 2026]).range([ml, W - mr]);
    const tr = (sel) => (animate && drState.revealed ? sel.transition().duration(DUR).ease(d3.easeCubicInOut) : sel);

    drawYGrid(drGrid, y, t1, ml, W - mr, compact, drState.prevY, animate && drState.revealed);
    drawYGrid(drGrid2, y2, tk2, ml, W - mr, compact, drState.prevY2, animate && drState.revealed);
    drState.prevY = y.copy(); drState.prevY2 = y2.copy();

    drX.selectAll('*').remove();
    const years = d3.range(2008, 2026);
    const step = Math.ceil(years.length / Math.max(2, Math.floor((W - ml - mr) / 46)));
    drX.selectAll('text').data(years.filter((d, i) => i % step === 0)).join('text')
      .attr('x', (d) => x(d + 0.5)).attr('y', H - 6).attr('text-anchor', 'middle').text((d) => d);
    [b1, b2].forEach((yy) => drX.append('line').attr('class', 'baseline').attr('x1', ml).attr('x2', W - mr).attr('y1', yy).attr('y2', yy));
    drLabels.selectAll('*').remove();
    drLabels.append('text').attr('class', 'panel-label').attr('x', ml).attr('y', t2 - 2).text('Conflict deaths');

    const bw = Math.max(3, Math.min(26, (x(1) - x(0)) * 0.56));
    const bars = drDeaths.selectAll('rect').data(yrs, (r) => r.year);
    const be = bars.enter().append('rect').attr('rx', 3).attr('y', b2).attr('height', 0);
    tr(be.merge(bars).attr('x', (r) => x(r.year + 0.5) - bw / 2).attr('width', bw))
      .attr('y', (r) => y2(r.deaths || 0)).attr('height', (r) => b2 - y2(r.deaths || 0));

    drawBullets(drMarks, evs, (e) => x(fracYear(e.date)), 6, b2, false);

    const line = d3.line().defined((v) => v.y != null).x((v) => x(v.x)).y((v) => y(v.y)).curve(d3.curveMonotoneX);
    const sg = drSeries.selectAll('g.series').data(series, (s) => s.id);
    const se = sg.enter().append('g').attr('class', 'series');
    se.append('path');
    se.append('text').attr('class', 'end-label').attr('dy', '0.32em');
    const sAll = se.merge(sg);
    sAll.select('path').attr('stroke', (s) => s.color);
    tr(sAll).attr('opacity', (s) => (visible.includes(s) ? 1 : 0));
    tr(sAll.select('path')).attr('d', (s) => line(s.values.map((v) => (visible.includes(s) ? v : { ...v, y: 0 }))));
    const items = visible.map((s) => { const last = [...s.values].reverse().find((v) => v.y != null); return { s, y: y(last.y), x: x(last.x) }; });
    dodge(items, 17, mt, b1);
    const pos = new Map(items.map((it) => [it.s.id, it]));
    tr(sAll.select('text.end-label'))
      .attr('x', (s) => (pos.get(s.id) ? pos.get(s.id).x + 10 : W - mr + 10))
      .attr('y', (s) => (pos.get(s.id) ? pos.get(s.id).y : b1))
      .attr('fill', (s) => s.color).attr('opacity', narrow ? 0 : 1).text((s) => s.name);

    drOverlay.attr('x', ml).attr('y', mt - 10).attr('width', Math.max(0, W - mr - ml)).attr('height', b2 - mt + 10);
    drOverlay.on('pointermove', (ev) => {
      const [px] = d3.pointer(ev, drSvg.node());
      const yr = Math.max(2008, Math.min(2025, Math.floor(x.invert(px))));
      const r = yrs.find((d) => d.year === yr);
      const pts = visible.map((s) => ({ s, v: s.values.find((v) => v.year === yr) })).filter((p) => p.v && p.v.y != null);
      drHover.selectAll('line').data([yr]).join('line').attr('class', 'guide').attr('x1', x(yr + 0.95)).attr('x2', x(yr + 0.95)).attr('y1', mt - 6).attr('y2', b2);
      drHover.selectAll('circle').data(pts, (p) => p.s.id).join('circle').attr('class', 'hover-dot')
        .attr('cx', (p) => x(p.v.x)).attr('cy', (p) => y(p.v.y)).attr('r', 4.5).attr('fill', (p) => p.s.color);
      showTip(`<div class="tip-title">End of ${yr}</div>` +
        pts.map((p) => tipRow(p.s.color, p.s.name, comma(p.v.y))).join('') +
        tipRow(C.slate, 'Conflict deaths', r && r.deaths != null ? comma(r.deaths) : '—'), ev.clientX, ev.clientY);
    }).on('pointerleave', () => { drHover.selectAll('*').remove(); hideTip(); });

    drEl._reveal = () => {
      if (drState.revealed) return;
      drState.revealed = true;
      drawIn(drSeries.selectAll('g.series path'));
      if (!REDUCED) {
        drDeaths.selectAll('rect').attr('y', b2).attr('height', 0).transition().delay((d, i) => 200 + i * 35).duration(700).ease(d3.easeCubicOut)
          .attr('y', (r) => y2(r.deaths || 0)).attr('height', (r) => b2 - y2(r.deaths || 0));
        drMarks.selectAll('g.bullet circle').attr('r', 0).transition().delay((d, i) => 1000 + i * 120).duration(420).ease(d3.easeBackOut.overshoot(2.2)).attr('r', 10);
      }
    };

    const since = yrs.filter((r) => r.year >= 2018);
    const a0 = since[0].abroad, a1 = since[since.length - 1].abroad;
    const deaths = d3.sum(since, (r) => r.deaths || 0);
    setFinding('drivers-finding',
      `${esc(c.name)} · fled abroad: <b>${compact(a0)}</b> in 2018 → <b class="hl">${compact(a1)}</b> in 2025 · conflict deaths since 2018: <b>${comma(deaths)}</b>`);
  }
  countrySel.addEventListener('change', () => renderDrivers(true));

  /* ================= Section 5: Do the trends move together? ================= */
  const YRS = d3.range(2018, 2025);
  const TOGETHER = [
    { id: 'nyc', name: 'NYC shelter census', color: C.cobalt, on: true, v: (y) => nycYear(y, (r) => r.all) },
    { id: 'hisp', name: 'NYC Hispanic family heads', color: C.violet, on: false, v: (y) => nycYear(y, (r) => r.fam_hispanic) },
    { id: 'latam', name: 'US asylum seekers, Latin America', color: C.coral, on: true, v: (y) => usGroup('Latin America & Caribbean', y) },
    { id: 'row', name: 'US asylum seekers, rest of world', color: C.teal, on: false, v: (y) => usGroup('Rest of world', y) },
    { id: 'ven', name: 'Venezuelans displaced abroad', color: C.ink, on: false, v: (y) => venYear(y) },
  ];
  TOGETHER.forEach((s) => {
    const base = s.v(2018);
    s.values = YRS.map((y) => ({ x: y, y: (s.v(y) / base) * 100, raw: s.v(y) }));
  });
  const chipBox = document.getElementById('together-series');
  TOGETHER.forEach((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.style.setProperty('--c', s.color);
    b.setAttribute('aria-pressed', String(s.on));
    b.innerHTML = `<i></i>${esc(s.name)}`;
    b.addEventListener('click', () => {
      if (s.on && TOGETHER.filter((t) => t.on).length === 1) return;
      s.on = !s.on;
      b.setAttribute('aria-pressed', String(s.on));
      updateTogether();
    });
    chipBox.append(b);
  });
  const togetherChart = lineChart(document.getElementById('together-chart'), {
    time: false,
    yFmt: (v) => String(v),
    tipTitle: (x) => String(x),
    tipVal: (v) => `${Math.round(v.y)} · ${compact(v.raw)}`,
  });
  function updateTogether() {
    const on = TOGETHER.filter((s) => s.on);
    togetherChart.set(on.map((s) => ({ id: s.id, name: s.name, color: s.color, label: s.name.replace('US asylum seekers, ', 'Asylum, '), values: s.values })),
      { ref: 100, label: 'Selected series indexed to 2018 = 100' });
    const parts = on.map((s) => ({ s, m: s.values[s.values.length - 1].y / 100 })).sort((a, b) => b.m - a.m);
    const fmtM = (m) => '×' + trim(m, 1);
    const lead = parts.map((p) => `${esc(p.s.name)} <b${p === parts[0] ? ' class="hl"' : ''}>${fmtM(p.m)}</b>`).join(' · ');
    setFinding('together-finding', `2018 → 2024: ${lead}${on.length > 1 ? '. Rising together is not proof that one caused the other.' : ''}`);
  }

  /* ================= Tiles ================= */
  const tiles = {
    shelter: { v0: nycYear(2018, (r) => r.all), v1: nycYear(2024, (r) => r.all), fmt: (v) => comma(Math.round(v)), kind: 'pct' },
    hispanic: { v0: nycYear(2018, (r) => (r.fam ? r.fam.hispanic : null)), v1: nycYear(2024, (r) => (r.fam ? r.fam.hispanic : null)), fmt: pct, kind: 'pts' },
    latam: { v0: usGroup('Latin America & Caribbean', 2018), v1: usGroup('Latin America & Caribbean', 2024), fmt: compact, kind: 'pct' },
    venezuela: { v0: venYear(2018), v1: venYear(2024), fmt: compact, kind: 'pct' },
  };
  Object.entries(tiles).forEach(([k, t]) => {
    const el = document.querySelector(`[data-tile="${k}"]`);
    t.valueEl = el.querySelector('.tile-value');
    t.valueEl.textContent = REDUCED ? t.fmt(t.v1) : t.fmt(0);
    el.querySelector('.tile-delta').innerHTML = t.kind === 'pts'
      ? `<b>from ${pct(t.v0)}</b> in 2018`
      : `<b>${signedPct(t.v1 / t.v0 - 1)}</b> 2018 → 2024`;
    el.addEventListener('pointermove', (ev) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${ev.clientX - r.left}px`);
      el.style.setProperty('--my', `${ev.clientY - r.top}px`);
    });
    el._count = () => {
      if (REDUCED) return;
      const start = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - start) / 1200);
        t.valueEl.textContent = t.fmt(t.v1 * d3.easeCubicOut(p));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
  });
  document.getElementById('src-context').innerHTML =
    `<a href="${D.context.peak_census.url}" target="_blank" rel="noopener">NYC Comptroller</a> — Asylum Seeker Census (context only)`;

  /* ================= First render, reveal and resize ================= */
  updateWhen();
  updateWho();
  renderFrom(false);
  renderDrivers(false);
  updateTogether();
  requestAnimationFrame(moveThumb);

  const onReveal = {
    when: () => whenChart.reveal(),
    who: () => whoChart.reveal(),
    from: () => { if (!fromRevealed) { fromRevealed = true; fromEl._grow(); } },
    drivers: () => drEl._reveal(),
    together: () => togetherChart.reveal(),
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const el = en.target;
      el.classList.add('is-in');
      if (el.dataset.tile && el._count) el._count();
      if (onReveal[el.id]) onReveal[el.id]();
      io.unobserve(el);
    });
  }, { threshold: 0.18 });
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

  let rz;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      whenChart.resize();
      whoChart.resize();
      renderFrom(false);
      renderDrivers(false);
      togetherChart.resize();
      moveThumb();
    }, 120);
  });
  document.addEventListener('scroll', hideTip, { passive: true });
})();
