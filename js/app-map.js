const GARLAND_BULB_PALETTE = [
  { color: '#f59e0b', core: '#fef3c7', glow: 'rgba(251, 191, 36, 0.72)' },
  { color: '#fbbf24', core: '#fffbeb', glow: 'rgba(253, 224, 71, 0.72)' },
  { color: '#fb7185', core: '#ffe4e6', glow: 'rgba(251, 113, 133, 0.65)' },
  { color: '#34d399', core: '#d1fae5', glow: 'rgba(52, 211, 153, 0.62)' },
  { color: '#fb923c', core: '#ffedd5', glow: 'rgba(251, 146, 60, 0.70)' }
];

function drawRoundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text ?? '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  const ellipsis = '…';
  let end = str.length;
  while (end > 1 && ctx.measureText(`${str.slice(0, end).trimEnd()}${ellipsis}`).width > maxWidth) {
    end -= 1;
  }
  return `${str.slice(0, end).trimEnd()}${ellipsis}`;
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return;

  const lines = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const remaining = [current, ...words.slice(i + 1)].join(' ');
        lines.push(truncateText(ctx, remaining, maxWidth));
        current = '';
        break;
      }
    }
  }

  if (current) {
    lines.push(truncateText(ctx, current, maxWidth));
  }

  lines.slice(0, maxLines).forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });
}

function drawPillBadge(ctx, text, x, y, options = {}) {
  const {
    font = '600 17px system-ui, -apple-system, sans-serif',
    padX = 16,
    height = 36,
    bg = 'rgba(245, 158, 11, 0.16)',
    border = 'rgba(251, 191, 36, 0.42)',
    color = '#fde68a',
    alignRight = false
  } = options;

  ctx.save();
  ctx.font = font;
  const textWidth = ctx.measureText(text).width;
  const width = Math.ceil(textWidth + padX * 2);
  const drawX = alignRight ? x - width : x;

  drawRoundedRect(ctx, drawX, y, width, height, height / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, drawX + padX, y + height / 2 + 0.5);
  ctx.restore();

  return width;
}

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

  renderGarlandResultPreview() {
    const preview = document.getElementById('final-garland-preview');
    const model = window.GarlandModel;
    if (!preview || !model) return;

    const total = this.state.activeQuiz ? this.state.activeQuiz.questions.length : 10;
    const state = this.state.garlandState || model.createGarlandState(total);
    const markup = this.buildGarlandMarkup(state, { animate: false });
    preview.innerHTML = `<div class="garland-stage garland-stage--preview">${markup}</div>`;
  },

  downloadGarlandCard() {
    const model = window.GarlandModel;
    if (!model) return;

    const quiz = this.state.activeQuiz;
    const total = quiz?.questions?.length || 10;
    const garlandState = this.state.garlandState || model.createGarlandState(total);
    const summary = model.getGarlandResultSummary(garlandState);
    const bulbs = model.getGarlandBulbs(garlandState);
    const playerName = (this.state.username || 'Гость').trim() || 'Гость';
    const quizTitle = quiz?.title || 'Уютный интерактив';
    const showSpeedBadge =
      this.state.playMode === 'speed' &&
      typeof this.state.quizElapsedSec === 'number' &&
      Number.isFinite(this.state.quizElapsedSec);

    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Cozy autumn/winter dark gradient backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 680);
    bgGrad.addColorStop(0, '#111827');
    bgGrad.addColorStop(0.55, '#221814');
    bgGrad.addColorStop(1, '#11241b');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1200, 680);

    // Warm ambient radial glow
    const ambientGlow = ctx.createRadialGradient(600, 190, 40, 600, 260, 560);
    ambientGlow.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
    ambientGlow.addColorStop(0.55, 'rgba(217, 119, 6, 0.05)');
    ambientGlow.addColorStop(1, 'rgba(17, 24, 39, 0)');
    ctx.fillStyle = ambientGlow;
    ctx.fillRect(0, 0, 1200, 680);

    // Subtle decorative corner sparkles
    const sparkles = [
      { x: 1120, y: 46, r: 2.2, a: 0.45 },
      { x: 1142, y: 66, r: 1.6, a: 0.35 },
      { x: 1094, y: 58, r: 1.4, a: 0.3 },
      { x: 74, y: 626, r: 2, a: 0.35 },
      { x: 96, y: 638, r: 1.4, a: 0.28 },
      { x: 1138, y: 612, r: 1.8, a: 0.32 }
    ];
    sparkles.forEach(star => {
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(253, 224, 71, ${star.a})`;
      ctx.fill();
    });

    // Golden outer frame & subtle inner frame
    drawRoundedRect(ctx, 18, 18, 1164, 644, 26);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.46)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    drawRoundedRect(ctx, 28, 28, 1144, 624, 20);
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 2. Header: score pill (+ optional speed badge) on right, player name & quiz title on left
    const scorePillWidth = drawPillBadge(
      ctx,
      `Зажжено: ${summary.litCount} из ${summary.totalBulbs}`,
      1144,
      54,
      {
        font: '700 19px system-ui, -apple-system, sans-serif',
        padX: 18,
        height: 40,
        bg: 'rgba(245, 158, 11, 0.18)',
        border: 'rgba(251, 191, 36, 0.48)',
        color: '#fde68a',
        alignRight: true
      }
    );

    let rightReservedWidth = scorePillWidth + 24;
    if (showSpeedBadge) {
      const speedText = `⚡ ${this.state.quizElapsedSec.toFixed(1)}с`;
      const speedPillWidth = drawPillBadge(ctx, speedText, 1144, 102, {
        font: '700 17px ui-monospace, SFMono-Regular, Menlo, monospace',
        padX: 15,
        height: 34,
        bg: 'rgba(14, 165, 233, 0.18)',
        border: 'rgba(56, 189, 248, 0.46)',
        color: '#7dd3fc',
        alignRight: true
      });
      rightReservedWidth = Math.max(rightReservedWidth, speedPillWidth + 24);
    }

    const headerMaxWidth = Math.max(460, 1144 - 56 - rightReservedWidth);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(truncateText(ctx, `${summary.emoji} Открытка игрока: ${playerName}`, headerMaxWidth), 56, 86);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateText(ctx, quizTitle, headerMaxWidth), 56, 124);

    // 3. Garland stage box
    const stageX = 56;
    const stageY = 160;
    const stageW = 1088;
    const stageH = 300;

    drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 22);
    const stageGrad = ctx.createLinearGradient(0, stageY, 0, stageY + stageH);
    stageGrad.addColorStop(0, 'rgba(15, 23, 42, 0.88)');
    stageGrad.addColorStop(1, 'rgba(29, 19, 15, 0.94)');
    ctx.fillStyle = stageGrad;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
    ctx.stroke();

    const rows = this.getGarlandRows(bulbs, false);
    const rowCount = Math.max(1, rows.length);
    const maxRowLen = rows.reduce((max, row) => Math.max(max, row.length), 1);

    const wireStartX = stageX + 34;
    const wireEndX = stageX + stageW - 34;
    const wireSpan = wireEndX - wireStartX;

    const rx = rowCount === 1
      ? Math.max(15, Math.min(24, Math.floor(220 / Math.max(maxRowLen, 6))))
      : Math.max(13, Math.min(18, Math.floor(220 / Math.max(maxRowLen, 10))));
    const ry = Math.round(rx * 1.28);
    const socketW = Math.max(10, Math.round(rx * 0.68));
    const socketH = Math.max(7, Math.round(rx * 0.42));
    const sagMax = rowCount === 1 ? 32 : 22;

    rows.forEach((row, rowIdx) => {
      const wireY = rowCount === 1
        ? stageY + 96
        : stageY + 52 + rowIdx * 136;

      // Hanging wire (quadratic Bezier with exact midpoint sag = sagMax)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(wireStartX, wireY);
      ctx.quadraticCurveTo(wireStartX + wireSpan / 2, wireY + sagMax * 2, wireEndX, wireY);
      ctx.strokeStyle = 'rgba(214, 175, 130, 0.48)';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      row.forEach((bulb, posIdx) => {
        const u = (posIdx + 1) / (row.length + 1);
        const bx = wireStartX + u * wireSpan;
        const wireYAtU = wireY + 4 * u * (1 - u) * sagMax;
        const socketTopY = wireYAtU - 1;
        const bulbCenterY = socketTopY + socketH + ry * 0.88;
        const isLit = bulb.state === model.BULB_STATES.LIT;
        const palette = GARLAND_BULB_PALETTE[bulb.index % GARLAND_BULB_PALETTE.length];

        // Outer ambient glow for lit bulbs
        if (isLit) {
          const glowRadius = ry * 2.55;
          const glowGrad = ctx.createRadialGradient(bx, bulbCenterY, rx * 0.2, bx, bulbCenterY, glowRadius);
          glowGrad.addColorStop(0, palette.glow);
          glowGrad.addColorStop(0.45, palette.glow.replace(/[\d.]+\)\s*$/, '0.24)'));
          glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = glowGrad;
          ctx.beginPath();
          ctx.arc(bx, bulbCenterY, glowRadius, 0, Math.PI * 2);
          ctx.fill();
        }

        // Socket
        drawRoundedRect(ctx, bx - socketW / 2, socketTopY, socketW, socketH, 3);
        const socketGrad = ctx.createLinearGradient(0, socketTopY, 0, socketTopY + socketH);
        socketGrad.addColorStop(0, '#8c837c');
        socketGrad.addColorStop(1, '#292524');
        ctx.fillStyle = socketGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Glass bulb body
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(bx, bulbCenterY, rx, ry, 0, 0, Math.PI * 2);

        if (isLit) {
          const glassGrad = ctx.createRadialGradient(
            bx - rx * 0.12,
            bulbCenterY - ry * 0.2,
            rx * 0.12,
            bx,
            bulbCenterY,
            ry * 1.15
          );
          glassGrad.addColorStop(0, palette.core);
          glassGrad.addColorStop(0.58, palette.color);
          glassGrad.addColorStop(1, 'rgba(120, 53, 15, 0.88)');
          ctx.fillStyle = glassGrad;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 251, 235, 0.78)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        } else {
          const unlitGrad = ctx.createRadialGradient(
            bx - rx * 0.18,
            bulbCenterY - ry * 0.25,
            rx * 0.1,
            bx,
            bulbCenterY,
            ry * 1.15
          );
          unlitGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
          unlitGrad.addColorStop(0.55, 'rgba(41, 37, 36, 0.76)');
          unlitGrad.addColorStop(1, 'rgba(18, 14, 13, 0.95)');
          ctx.fillStyle = unlitGrad;
          ctx.fill();
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // Glass specular highlight
        ctx.beginPath();
        ctx.ellipse(
          bx - rx * 0.34,
          bulbCenterY - ry * 0.26,
          Math.max(2, rx * 0.18),
          Math.max(3, ry * 0.28),
          -0.3,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = isLit ? 'rgba(255, 255, 255, 0.52)' : 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
        ctx.restore();
      });
    });

    // 4. Footer stats pills & wrapped conclusion
    const litPillWidth = drawPillBadge(
      ctx,
      `✨ Зажжено: ${summary.litLabel}`,
      56,
      484,
      {
        font: '700 17px system-ui, -apple-system, sans-serif',
        padX: 16,
        height: 36,
        bg: 'rgba(245, 158, 11, 0.16)',
        border: 'rgba(251, 191, 36, 0.38)',
        color: '#fcd34d'
      }
    );

    drawPillBadge(
      ctx,
      `Ошибок: ${summary.mistakesLabel}`,
      56 + litPillWidth + 14,
      484,
      {
        font: '700 17px system-ui, -apple-system, sans-serif',
        padX: 16,
        height: 36,
        bg: 'rgba(244, 63, 94, 0.15)',
        border: 'rgba(251, 113, 133, 0.36)',
        color: '#fda4af'
      }
    );

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fef3c7';
    ctx.font = '19px system-ui, -apple-system, sans-serif';
    drawWrappedText(ctx, summary.conclusion, 56, 554, 1088, 28, 2);

    // Subtle branding footer
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(254, 243, 199, 0.56)';
    ctx.font = '600 15px Georgia, serif';
    ctx.fillText('🍂 Уютные интерактивы', 1144, 636);

    const safeName = playerName.replace(/[^a-zA-Zа-яА-ЯёЁ0-9_-]/g, '_') || 'player';
    const link = document.createElement('a');
    link.download = `garland-card-${safeName}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    this.showToast('Открытка с гирляндой сохранена в PNG!', '📥');
  }
});