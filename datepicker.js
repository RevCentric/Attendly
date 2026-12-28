/* RevCentric Workspace · Modern Drop-In Date & Month Picker
 * Automatically enhances all <input type="date"> and <input type="month"> fields
 * (including Alpine x-if views and modals) without altering DOM structure or bindings.
 */
(() => {
  'use strict';

  const MONTHS_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const MONTHS_SHORT = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];
  const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  const RANGE_PAIRS = [
    ['prodRangeStart', 'prodRangeEnd'],
    ['logStartDate', 'logEndDate'],
    ['summaryStartDate', 'summaryEndDate'],
    ['payslipFeeder.startDate', 'payslipFeeder.endDate'],
    ['newLeave.startDate', 'newLeave.endDate'],
    ['profileForm.effectiveFrom', 'profileForm.effectiveTo']
  ];

  const nativeValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  )?.set;

  const pad2 = (n) => (n < 10 ? '0' + n : String(n));
  const fmtDate = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
  const fmtMonth = (y, m) => `${y}-${pad2(m + 1)}`;

  function parseISO(str) {
    if (!str || typeof str !== 'string') return null;
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
    if (dm) {
      const y = +dm[1], m = +dm[2] - 1, d = +dm[3];
      const dt = new Date(y, m, d);
      if (dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) {
        return { y, m, d };
      }
      return null;
    }
    const mm = /^(\d{4})-(\d{2})$/.exec(str.trim());
    if (mm) {
      const y = +mm[1], m = +mm[2] - 1;
      if (m >= 0 && m <= 11) return { y, m, d: 1 };
    }
    return null;
  }

  function todayParts() {
    const now = new Date();
    return { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() };
  }

  function isTargetInput(el) {
    if (!el || el.tagName !== 'INPUT') return false;
    const t = el.type;
    if (t !== 'date' && t !== 'month') return false;
    if (el.disabled || el.readOnly) return false;
    if (el.closest('[inert]')) return false;
    return true;
  }

  function findRangeBounds(input) {
    if (!input || input.type !== 'date') return null;
    const model = input.getAttribute('x-model') || '';
    if (!model) return null;
    const pair = RANGE_PAIRS.find(([a, b]) => a === model || b === model);
    if (!pair) return null;
    const scope =
      input.closest('form, .ra-range, .ws-toolbar, .rc-card, .rc-leave-panel, aside, section') ||
      document;
    const startEl = scope.querySelector(`input[type="date"][x-model="${pair[0]}"]`);
    const endEl = scope.querySelector(`input[type="date"][x-model="${pair[1]}"]`);
    if (!startEl || !endEl) return null;
    const s = startEl.value && parseISO(startEl.value) ? startEl.value : '';
    const e = endEl.value && parseISO(endEl.value) ? endEl.value : '';
    if (s && e && s <= e) return { start: s, end: e };
    return null;
  }

  function isDateDisabled(iso, input) {
    if (!input) return false;
    const min = input.min ? input.min.slice(0, 10) : '';
    const max = input.max ? input.max.slice(0, 10) : '';
    if (min && iso < min) return true;
    if (max && iso > max) return true;
    return false;
  }

  function isMonthDisabled(ym, input) {
    if (!input) return false;
    const min = input.min ? input.min.slice(0, 7) : '';
    const max = input.max ? input.max.slice(0, 7) : '';
    if (min && ym < min) return true;
    if (max && ym > max) return true;
    return false;
  }

  function commitValue(input, val) {
    if (!input) return;
    if (nativeValueSetter) nativeValueSetter.call(input, val);
    else input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // State
  let pop = null;
  let activeInput = null;
  let mode = 'date';        // 'date' | 'month'
  let view = 'days';        // 'days' | 'months' | 'years'
  let viewYear = 2026;
  let viewMonth = 0;        // 0-11
  let decadeStart = 2020;
  let focusISO = '';        // Keyboard-focused date/month
  let rafPos = 0;
  let justHandledMouseDown = false;

  const CHEV_L = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
  const CHEV_R = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

  function ensurePopover() {
    if (pop) return pop;
    pop = document.createElement('div');
    pop.className = 'rc-dp';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    pop.setAttribute('hidden', '');

    // Keep focus on the bound input so @focusout handlers (like .ra-bar) never close parent panels
    pop.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    // Stop click propagation so Alpine @click.outside / @click.away never close parent panels
    pop.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('button[data-act]');
      if (!btn || btn.disabled) return;
      handleAction(btn.dataset.act, btn.dataset.val);
    });

    document.body.appendChild(pop);
    return pop;
  }

  function handleAction(act, val) {
    if (!activeInput) return;

    if (act === 'prev') {
      if (view === 'days') {
        viewMonth--;
        if (viewMonth < 0) { viewMonth = 11; viewYear--; }
      } else if (view === 'months') {
        viewYear--;
      } else {
        decadeStart -= 12;
      }
      render();
      return;
    }

    if (act === 'next') {
      if (view === 'days') {
        viewMonth++;
        if (viewMonth > 11) { viewMonth = 0; viewYear++; }
      } else if (view === 'months') {
        viewYear++;
      } else {
        decadeStart += 12;
      }
      render();
      return;
    }

    if (act === 'switch-view') {
      if (view === 'days') {
        view = 'months';
      } else if (view === 'months') {
        decadeStart = Math.floor(viewYear / 12) * 12;
        view = 'years';
      } else {
        view = mode === 'month' ? 'months' : 'days';
      }
      render();
      return;
    }

    if (act === 'pick-year') {
      viewYear = +val;
      view = 'months';
      render();
      return;
    }

    if (act === 'pick-month') {
      const m = +val;
      if (mode === 'month') {
        const ym = fmtMonth(viewYear, m);
        if (!isMonthDisabled(ym, activeInput)) {
          commitValue(activeInput, ym);
          close();
        }
      } else {
        viewMonth = m;
        view = 'days';
        render();
      }
      return;
    }

    if (act === 'pick-day') {
      if (!isDateDisabled(val, activeInput)) {
        commitValue(activeInput, val);
        close();
      }
      return;
    }

    if (act === 'today') {
      const t = todayParts();
      if (mode === 'month') {
        const ym = fmtMonth(t.y, t.m);
        if (!isMonthDisabled(ym, activeInput)) {
          commitValue(activeInput, ym);
          close();
        }
      } else {
        const iso = fmtDate(t.y, t.m, t.d);
        if (!isDateDisabled(iso, activeInput)) {
          commitValue(activeInput, iso);
          close();
        }
      }
      return;
    }

    if (act === 'clear') {
      commitValue(activeInput, '');
      close();
    }
  }

  function render() {
    if (!pop || !activeInput) return;
    const t = todayParts();
    const todayISO = fmtDate(t.y, t.m, t.d);
    const todayYM = fmtMonth(t.y, t.m);
    const curVal = (activeInput.value || '').trim();
    const canClear = !activeInput.required;

    let headingText = '';
    let headingTitle = '';
    if (view === 'days') {
      headingText = `${MONTHS_FULL[viewMonth]} ${viewYear}`;
      headingTitle = 'Select month and year';
    } else if (view === 'months') {
      headingText = String(viewYear);
      headingTitle = 'Select year';
    } else {
      headingText = `${decadeStart} – ${decadeStart + 11}`;
      headingTitle = 'Back to calendar';
    }

    let bodyHTML = '';

    if (view === 'days') {
      const range = findRangeBounds(activeInput);
      const firstDow = new Date(viewYear, viewMonth, 1).getDay();
      const daysInCur = new Date(viewYear, viewMonth + 1, 0).getDate();
      const daysInPrev = new Date(viewYear, viewMonth, 0).getDate();

      const cells = [];
      for (let i = 0; i < 42; i++) {
        let cy = viewYear, cm = viewMonth, cd = 0, outside = false;
        if (i < firstDow) {
          outside = true;
          cm = viewMonth - 1;
          if (cm < 0) { cm = 11; cy--; }
          cd = daysInPrev - firstDow + i + 1;
        } else if (i >= firstDow + daysInCur) {
          outside = true;
          cm = viewMonth + 1;
          if (cm > 11) { cm = 0; cy++; }
          cd = i - firstDow - daysInCur + 1;
        } else {
          cd = i - firstDow + 1;
        }

        const iso = fmtDate(cy, cm, cd);
        const disabled = isDateDisabled(iso, activeInput);
        const selected = curVal === iso;
        const isToday = todayISO === iso;
        const isFocused = focusISO === iso;
        const inRange = !!(range && iso > range.start && iso < range.end);
        const isRangeEdge = !!(range && (iso === range.start || iso === range.end));

        const cls = ['rc-dp-day'];
        if (outside) cls.push('is-out');
        if (isToday) cls.push('is-today');
        if (inRange) cls.push('is-range');
        if (isRangeEdge) cls.push('is-edge');
        if (selected) cls.push('is-sel');
        if (isFocused) cls.push('is-kbd');

        cells.push(
          `<button type="button" class="${cls.join(' ')}" data-act="pick-day" data-val="${iso}"` +
          `${disabled ? ' disabled' : ''}` +
          `${selected ? ' aria-selected="true"' : ''}` +
          `${isToday ? ' aria-current="date"' : ''}` +
          ` aria-label="${MONTHS_FULL[cm]} ${cd}, ${cy}">${cd}</button>`
        );
      }

      bodyHTML =
        `<div class="rc-dp-wk" aria-hidden="true">${WEEKDAYS.map(w => `<span>${w}</span>`).join('')}</div>` +
        `<div class="rc-dp-days" role="grid">${cells.join('')}</div>`;
    } else if (view === 'months') {
      const selParts = parseISO(curVal);
      const items = MONTHS_SHORT.map((label, m) => {
        const ym = fmtMonth(viewYear, m);
        const disabled = mode === 'month' && isMonthDisabled(ym, activeInput);
        const selected = selParts && selParts.y === viewYear && selParts.m === m;
        const isCur = t.y === viewYear && t.m === m;
        const cls = ['rc-dp-cell'];
        if (isCur) cls.push('is-today');
        if (selected) cls.push('is-sel');
        return `<button type="button" class="${cls.join(' ')}" data-act="pick-month" data-val="${m}"${disabled ? ' disabled' : ''}${selected ? ' aria-selected="true"' : ''}>${label}</button>`;
      });
      bodyHTML = `<div class="rc-dp-grid">${items.join('')}</div>`;
    } else {
      const selParts = parseISO(curVal);
      const items = [];
      for (let y = decadeStart; y < decadeStart + 12; y++) {
        const selected = selParts && selParts.y === y;
        const isCur = t.y === y;
        const cls = ['rc-dp-cell'];
        if (isCur) cls.push('is-today');
        if (selected) cls.push('is-sel');
        items.push(`<button type="button" class="${cls.join(' ')}" data-act="pick-year" data-val="${y}"${selected ? ' aria-selected="true"' : ''}>${y}</button>`);
      }
      bodyHTML = `<div class="rc-dp-grid">${items.join('')}</div>`;
    }

    const todayDisabled = mode === 'month'
      ? isMonthDisabled(todayYM, activeInput)
      : isDateDisabled(todayISO, activeInput);

    pop.innerHTML =
      `<div class="rc-dp-head">` +
        `<button type="button" class="rc-dp-nav" data-act="prev" aria-label="Previous">${CHEV_L}</button>` +
        `<button type="button" class="rc-dp-title" data-act="switch-view" title="${headingTitle}">${headingText}</button>` +
        `<button type="button" class="rc-dp-nav" data-act="next" aria-label="Next">${CHEV_R}</button>` +
      `</div>` +
      bodyHTML +
      `<div class="rc-dp-foot">` +
        `<button type="button" class="rc-dp-btn rc-dp-today" data-act="today"${todayDisabled ? ' disabled' : ''}>${mode === 'month' ? 'This Month' : 'Today'}</button>` +
        (canClear ? `<button type="button" class="rc-dp-btn rc-dp-clear" data-act="clear"${curVal ? '' : ' disabled'}>Clear</button>` : '') +
      `</div>`;

    position();
  }

  function position() {
    if (!pop || !activeInput || pop.hasAttribute('hidden')) return;
    if (!document.body.contains(activeInput)) { close(); return; }

    const rect = activeInput.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) { close(); return; }

    const margin = 10;
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pw = pop.offsetWidth || 284;
    const ph = pop.offsetHeight || 312;

    let left = rect.left;
    if (left + pw > vw - margin) left = Math.max(margin, rect.right - pw);
    if (left < margin) left = margin;

    let top = rect.bottom + gap;
    if (top + ph > vh - margin && rect.top - gap - ph >= margin) {
      top = rect.top - gap - ph;
    } else if (top + ph > vh - margin) {
      top = Math.max(margin, vh - ph - margin);
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function schedulePosition() {
    if (!activeInput || rafPos) return;
    rafPos = requestAnimationFrame(() => {
      rafPos = 0;
      position();
    });
  }

  function open(input) {
    if (!isTargetInput(input)) return;
    ensurePopover();

    activeInput = input;
    mode = input.type === 'month' ? 'month' : 'date';
    view = mode === 'month' ? 'months' : 'days';

    const parsed = parseISO(input.value) || parseISO(input.min) || todayParts();
    viewYear = parsed.y;
    viewMonth = parsed.m;
    decadeStart = Math.floor(viewYear / 12) * 12;
    focusISO = input.value || (mode === 'month' ? fmtMonth(parsed.y, parsed.m) : fmtDate(parsed.y, parsed.m, parsed.d));

    pop.setAttribute('aria-label', mode === 'month' ? 'Choose month' : 'Choose date');
    pop.removeAttribute('hidden');
    activeInput.classList.add('rc-dp-active');
    render();
  }

  function close() {
    if (activeInput) {
      activeInput.classList.remove('rc-dp-active');
      activeInput = null;
    }
    if (pop) pop.setAttribute('hidden', '');
    if (rafPos) { cancelAnimationFrame(rafPos); rafPos = 0; }
  }

  // Capture-phase interaction hooks on all native date/month inputs
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const input = e.target && e.target.tagName === 'INPUT' ? e.target : null;
    if (input && isTargetInput(input)) {
      e.preventDefault();
      justHandledMouseDown = true;
      setTimeout(() => { justHandledMouseDown = false; }, 350);
      if (activeInput === input && pop && !pop.hasAttribute('hidden')) {
        close();
      } else {
        input.focus({ preventScroll: true });
        open(input);
      }
      return;
    }
    if (activeInput && pop && !pop.hasAttribute('hidden') && !pop.contains(e.target)) {
      close();
    }
  }, true);

  document.addEventListener('click', (e) => {
    const input = e.target && e.target.tagName === 'INPUT' ? e.target : null;
    if (input && isTargetInput(input)) {
      e.preventDefault();
      if (justHandledMouseDown) {
        justHandledMouseDown = false;
        return;
      }
      if (activeInput === input && pop && !pop.hasAttribute('hidden')) {
        close();
      } else {
        input.focus({ preventScroll: true });
        open(input);
      }
    }
  }, true);

  // Keyboard support (Escape closes picker only, arrows move date, Enter commits)
  window.addEventListener('keydown', (e) => {
    const targetIsPickerInput = isTargetInput(e.target);

    if (!activeInput || !pop || pop.hasAttribute('hidden')) {
      if (targetIsPickerInput && (e.key === 'ArrowDown' || e.key === ' ' || e.key === 'Enter')) {
        if (e.key === 'Enter' && e.target.form) return; // Allow normal form submit if already filled
        e.preventDefault();
        open(e.target);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      return;
    }

    if (e.key === 'Tab') {
      close();
      return;
    }

    if (mode === 'date' && view === 'days') {
      const stepMap = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7
      };
      if (e.key in stepMap) {
        e.preventDefault();
        const base = parseISO(focusISO) || parseISO(activeInput.value) || todayParts();
        const next = new Date(base.y, base.m, base.d + stepMap[e.key]);
        viewYear = next.getFullYear();
        viewMonth = next.getMonth();
        focusISO = fmtDate(viewYear, viewMonth, next.getDate());
        render();
        return;
      }
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        handleAction(e.key === 'PageUp' ? 'prev' : 'next');
        return;
      }
      if (e.key === 'Enter' && focusISO && !isDateDisabled(focusISO, activeInput)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        commitValue(activeInput, focusISO);
        close();
      }
    }
  }, true);

  window.addEventListener('scroll', schedulePosition, true);
  window.addEventListener('resize', schedulePosition, { passive: true });
})();
