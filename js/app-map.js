const GARLAND_BULB_PALETTE = [
  { color: '#f59e0b', core: '#fef3c7', glow: 'rgba(251, 191, 36, 0.72)' },
  { color: '#fbbf24', core: '#fffbeb', glow: 'rgba(253, 224, 71, 0.72)' },
  { color: '#fb7185', core: '#ffe4e6', glow: 'rgba(251, 113, 133, 0.65)' },
  { color: '#34d399', core: '#d1fae5', glow: 'rgba(52, 211, 153, 0.62)' },
  { color: '#fb923c', core: '#ffedd5', glow: 'rgba(251, 146, 60, 0.70)' }
];

Object.assign(window.app, {
  getGarlandRows(bulbs, isMobile = false) {
    const list = Array.isArray(bulbs) ? bulbs : [];
    const total = list.length;
    if (total === 0) return [];

    const maxPerRow = isMobile ? 10 : 15;
    const rowCount = Math.max(1, Math.ceil(total / maxPerRow));
    const baseSize = Math.floor(total / rowCount);
    const extra = total % rowCount;

    const rows = [];
    let offset = 0;
    for (let r = 0; r < rowCount; r += 1) {
      const size = baseSize + (r < extra ? 1 : 0);
      rows.push(list.slice(offset, offset + size));
      offset += size;
    }
    return rows;
  },

  buildGarlandMarkup(garlandState, options = {}) {
    const model = window.GarlandModel;
    if (!model) return '';

    const bulbs = model.getGarlandBulbs(garlandState);
    const progress = model.getGarlandProgress(garlandState);
    const isMobile = typeof options.isMobile === 'boolean' ? options.isMobile : window.innerWidth < 640;
    const animate = Boolean(options.animate);
    const outcome = options.outcome || garlandState?.lastOutcome || null;

    let justLitIndex = -1;
    let mistakeIndex = -1;

    if (animate && outcome === 'correct' && progress.litCount > 0) {
      justLitIndex = progress.litCount - 1;
    } else if (animate && outcome === 'wrong') {
      if (typeof garlandState?.activeIndex === 'number') {
        mistakeIndex = garlandState.activeIndex;
      } else {
        mistakeIndex = progress.litCount < progress.totalBulbs
          ? progress.litCount
          : progress.totalBulbs - 1;
      }
    }

    const rows = this.getGarlandRows(bulbs, isMobile);
    const maxSag = isMobile ? 7 : 9;

    const rowsHtml = rows.map(row => {
      const isDense = isMobile ? row.length >= 8 : row.length > 12;
      const bulbsHtml = row.map((bulb, posIdx) => {
        const u = (posIdx + 1) / (row.length + 1);
        const sagPx = Math.round(4 * u * (1 - u) * maxSag * 10) / 10;
        const palette = GARLAND_BULB_PALETTE[bulb.index % GARLAND_BULB_PALETTE.length];

        const classes = ['garland-bulb', `garland-bulb--${bulb.state}`];
        if (bulb.index === justLitIndex) classes.push('garland-bulb--just-lit');
        if (bulb.index === mistakeIndex) classes.push('garland-bulb--mistake');

        const styleVars = bulb.state === model.BULB_STATES.LIT
          ? `--bulb-color:${palette.color};--bulb-core:${palette.core};--bulb-glow:${palette.glow};`
          : '';

        return `
          <div class="garland-bulb-slot" style="--bulb-sag:${sagPx}px;">
            <span
              class="${classes.join(' ')}"
              data-bulb-index="${bulb.index}"
              data-bulb-state="${bulb.state}"
              ${styleVars ? `style="${styleVars}"` : ''}
              aria-hidden="true"
            >
              <span class="garland-socket"></span>
              <span class="garland-glass">
                <span class="garland-highlight"></span>
              </span>
            </span>
          </div>
        `;
      }).join('');

      return `
        <div class="garland-row${isDense ? ' garland-row--dense' : ''}">
          <svg class="garland-wire" viewBox="0 0 1000 32" preserveAspectRatio="none" aria-hidden="true">
            <path d="M 0 4 Q 500 28 1000 4" fill="none" stroke="rgba(180, 140, 100, 0.42)" stroke-width="2.2" stroke-linecap="round" />
          </svg>
          <div class="garland-bulbs">${bulbsHtml}</div>
        </div>
      `;
    }).join('');

    const ariaLabel = `Гирлянда: зажжено ${progress.litCount} из ${progress.totalBulbs}`;
    return `<div class="garland-rows" role="img" aria-label="${this.escapeHtml(ariaLabel)}">${rowsHtml}</div>`;
  },

  renderGarland(options = {}) {
    const model = window.GarlandModel;
    if (!model) return;

    const total = this.state.activeQuiz ? this.state.activeQuiz.questions.length : 10;
    if (!this.state.garlandState) {
      this.state.garlandState = model.createGarlandState(total);
    }

    const progress = model.getGarlandProgress(this.state.garlandState);
    const counterEl = document.getElementById('garland-counter');
    if (counterEl) {
      counterEl.textContent = `Зажжено: ${progress.litCount} из ${progress.totalBulbs}`;
    }

    const stage = document.getElementById('quiz-garland-stage');
    if (!stage) return;
    stage.innerHTML = this.buildGarlandMarkup(this.state.garlandState, options);
  },

  getMapWaypoints(total, isMobile) {
    const pts = [];
    for (let s = 0; s <= total; s++) {
      const t = total > 0 ? s / total : 0;
      if (isMobile) {
        if (s === 0 || s === total) {
          const y = s === 0 ? 505 : 75;
          pts.push({ main: { x: 210, y }, detour: { x: 210, y } });
        } else {
          const y = Math.round(505 - t * 430);
          const zig = s % 2 === 1 ? -55 : 50;
          pts.push({
            main: { x: 210 + zig, y },
            detour: { x: s % 2 === 1 ? 318 : 102, y: y + 5 }
          });
        }
      } else if (s === 0) {
        pts.push({ main: { x: 85, y: 360 }, detour: { x: 85, y: 360 } });
      } else if (s === total) {
        pts.push({ main: { x: 1130, y: 105 }, detour: { x: 1130, y: 105 } });
      } else {
        const x = Math.round(85 + t * 1045);
        const wave = Math.sin(t * Math.PI * 3.2) * 42;
        const mainY = Math.round(335 - t * 215 - wave);
        pts.push({
          main: { x, y: mainY },
          detour: { x: x - 10, y: Math.min(415, mainY + 145) }
        });
      }
    }
    return pts;
  },

  renderJourneyMap(options = {}) {
    this.renderGarland({ animate: false, ...options });
  },

  formatStepsCount(count) {
    const m10 = count % 10;
    const m100 = count % 100;
    if (m10 === 1 && m100 !== 11) return `${count} шаг`;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${count} шага`;
    return `${count} шагов`;
  },

  getRouteStats() {
    const steps = this.state.routeHistory.slice(1);
    const yellowSteps = steps.filter(s => s.lane === 'main').length;
    const blueSteps = steps.filter(s => s.lane === 'detour').length;
    const total = steps.length || 10;
    const yStr = this.formatStepsCount(yellowSteps);
    const bStr = this.formatStepsCount(blueSteps);

    let emoji = '🍂';
    let conclusion = '';

    if (yellowSteps === 0) {
      emoji = '❄️';
      conclusion = `Все ${bStr} ушли на синие обходы, а жёлтая тропа (${yStr}) осталась нетронутой — зато маршрут получился самым непредсказуемым! Отличный повод поболтать по душам за какао! ☕❄️`;
    } else if (blueSteps === 0) {
      emoji = '🎄';
      conclusion = `Абсолютная точность: ${yStr} по жёлтому пути и ни одного синего поворота (${bStr}). Ты прошёл всю карту с первой попытки — браво! 🎄✨`;
    } else if (yellowSteps > blueSteps && blueSteps <= 2) {
      emoji = '🕯️';
      conclusion = `Почти идеальный маршрут: ${yStr} по жёлтой тропе против всего ${bStr} по синей. Небольшой морозный занос только добавил азарта! 🕯️✨`;
    } else if (yellowSteps > blueSteps) {
      emoji = '🍂';
      conclusion = `Уверенный перевес в пользу верного пути: ${yStr} по жёлтой тропе и ${bStr} по синей. Большинство развилок разгадано чётко, а парочка синих крюков лишь украсила карту! 🍂🕯️`;
    } else if (yellowSteps === blueSteps) {
      emoji = '⚖️';
      conclusion = `Идеальный баланс на развилках: ровно ${yStr} по жёлтому пути и ${bStr} по синему. Половина — точные попадания, половина — смелые обходные манёвры! ⚖️🧣`;
    } else if (yellowSteps >= 2) {
      emoji = '🧭';
      conclusion = `Извилистая экспедиция: ${yStr} по жёлтой тропе и ${bStr} по синей. Синие тропы оказались длиннее, но каждый жёлтый шаг был на вес золота — до ёлки всё равно дошли! 🧭🎄`;
    } else {
      emoji = '🌨️';
      conclusion = `Редкий золотой след среди метели: всего ${yStr} по жёлтой тропе и целых ${bStr} по синей. Зато теперь точно есть что обсудить у тёплого очага! 🌨️☕`;
    }

    return { yellowSteps, blueSteps, total, conclusion, emoji };
  },

  renderFinalMapPreview() {
    const preview = document.getElementById('final-map-preview');
    const model = window.GarlandModel;
    if (!preview || !model) return;

    const total = this.state.activeQuiz ? this.state.activeQuiz.questions.length : 10;
    const state = this.state.garlandState || model.createGarlandState(total);
    const markup = this.buildGarlandMarkup(state, { animate: false });
    preview.innerHTML = `<div class="garland-stage garland-stage--preview">${markup}</div>`;
  },

  downloadRouteMap() {
    const quiz = this.state.activeQuiz;
    const stats = this.getRouteStats();
    const total = quiz ? quiz.questions.length : 10;
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');

    const bgGrad = ctx.createLinearGradient(0, 0, 0, 680);
    bgGrad.addColorStop(0, '#111827');
    bgGrad.addColorStop(0.55, '#221814');
    bgGrad.addColorStop(1, '#11261d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1200, 680);

    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(16, 16, 1168, 648);

    ctx.fillStyle = 'rgba(41, 29, 24, 0.9)';
    ctx.beginPath();
    ctx.moveTo(0, 420);
    ctx.quadraticCurveTo(300, 290, 620, 390);
    ctx.quadraticCurveTo(920, 480, 1200, 320);
    ctx.lineTo(1200, 680);
    ctx.lineTo(0, 680);
    ctx.fill();

    ctx.fillStyle = 'rgba(25, 51, 38, 0.88)';
    ctx.beginPath();
    ctx.moveTo(0, 510);
    ctx.quadraticCurveTo(400, 410, 780, 495);
    ctx.quadraticCurveTo(1020, 540, 1200, 440);
    ctx.lineTo(1200, 680);
    ctx.lineTo(0, 680);
    ctx.fill();

    const playerName = this.state.username || 'Гость';
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(`Маршрут игрока: ${playerName}`, 48, 68);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '600 22px sans-serif';
    ctx.fillText(`${quiz ? quiz.title : 'Интерактив'} — Итог: ${this.state.currentScore} из ${total}`, 48, 104);

    const rawPts = this.getMapWaypoints(total, false);
    const waypoints = rawPts.map(pt => ({
      main: { x: Math.round(70 + (pt.main.x / 1200) * 1050), y: Math.round(160 + (pt.main.y / 460) * 340) },
      detour: { x: Math.round(70 + (pt.detour.x / 1200) * 1050), y: Math.min(545, Math.round(160 + (pt.detour.y / 460) * 340)) }
    }));

    const getPt = (step, lane) => {
      const idx = Math.min(step, waypoints.length - 1);
      return lane === 'detour' ? waypoints[idx].detour : waypoints[idx].main;
    };

    for (let i = 1; i < this.state.routeHistory.length; i++) {
      const prev = getPt(this.state.routeHistory[i - 1].step, this.state.routeHistory[i - 1].lane);
      const curr = getPt(this.state.routeHistory[i].step, this.state.routeHistory[i].lane);
      const isDetour = this.state.routeHistory[i].lane === 'detour';
      const ctrlX = (prev.x + curr.x) / 2;
      const ctrlY = isDetour ? Math.max(prev.y, curr.y) + 24 : Math.min(prev.y, curr.y) - 24;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, curr.x, curr.y);
      ctx.strokeStyle = isDetour ? '#38bdf8' : '#fbbf24';
      ctx.shadowColor = isDetour ? '#38bdf8' : '#fbbf24';
      ctx.shadowBlur = 14;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.state.routeHistory.forEach(item => {
      if (item.step > total) return;
      const pt = getPt(item.step, item.lane);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 16, 0, Math.PI * 2);
      ctx.fillStyle = item.lane === 'detour' ? '#38bdf8' : '#fbbf24';
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#1c120d';
      ctx.stroke();

      ctx.fillStyle = '#1c120d';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(item.step === 0 ? '★' : String(item.step), pt.x, pt.y + 1);
    });

    ctx.font = '44px sans-serif';
    ctx.fillText('🌙', 1115, 78);
    ctx.fillText('🏡', 65, 515);
    ctx.font = '56px sans-serif';
    ctx.fillText('🎄', 1125, 165);

    ctx.textAlign = 'left';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`● По жёлтому (верно): ${this.formatStepsCount(stats.yellowSteps)}`, 48, 600);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`● По синему (неверно): ${this.formatStepsCount(stats.blueSteps)}`, 390, 600);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(stats.conclusion, 48, 634);

    const link = document.createElement('a');
    link.download = `route-map-${playerName.replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    this.showToast('Карта маршрута сохранена в PNG!', '📥');
  }
});