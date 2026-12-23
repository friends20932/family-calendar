// ============================================================
// calendar.js — Calendar rendering (month / week / day views)
// ============================================================

import { getEventsForMonth, getEventsForDate, loadEvents, toDateStr } from './events.js';
import { loadMembers } from './members.js';
import { getCategoryColor } from './categories.js';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const MONTHS_ZH = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];

export class CalendarRenderer {
  constructor({ container, onDateClick, onEventClick, onNewEvent, onEventDrop }) {
    this.container = container;
    this.onDateClick = onDateClick;
    this.onEventClick = onEventClick;
    this.onNewEvent = onNewEvent;
    this.onEventDrop = onEventDrop;
    this.view = 'month'; // month | week | day
    this.today = new Date();
    this.cursor = new Date(); // currently viewed date
    this._shouldScrollToNow = true;
    this._savedScrollTop = null;
    
    // Drag state (empty-cell selection to create new event)
    this.dragState = {
      isDragging: false,
      startType: null, // 'month-day' | 'week-allday' | 'week-time'
      startVal: null,
      currentVal: null,
    };

    // Event drag / resize state
    this.eventDrag = null;
    this._suppressNextClick = false;
    
    // Bind global listeners
    window.addEventListener('mouseup', this._onMouseUp.bind(this));
    window.addEventListener('pointermove', this._onEventPointerMove.bind(this));
    window.addEventListener('pointerup', this._onEventPointerUp.bind(this));
    window.addEventListener('pointercancel', this._onEventPointerCancel.bind(this));
    window.addEventListener('touchmove', (e) => {
      if (this.eventDrag?.activated) e.preventDefault();
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.eventDrag) {
        this._cancelEventDrag();
      }
    });
  }

  isEventDragging() {
    return Boolean(this.eventDrag?.activated);
  }

  get year() { return this.cursor.getFullYear(); }
  get month() { return this.cursor.getMonth(); }

  setView(view) {
    if (this.view !== view) {
      this._shouldScrollToNow = true;
      this._savedScrollTop = null;
    }
    this.view = view;
    this.render();
  }

  navigate(dir) {
    // dir: -1 (prev) | 1 (next)
    if (this.view === 'month') {
      this.cursor.setMonth(this.cursor.getMonth() + dir);
    } else if (this.view === 'week') {
      this.cursor.setDate(this.cursor.getDate() + dir * 7);
    } else {
      this.cursor.setDate(this.cursor.getDate() + dir);
    }
    this.render();
  }

  goToday() {
    this.cursor = new Date();
    this._shouldScrollToNow = true;
    this.render();
  }

  goToDate(dateStr) {
    this.cursor = new Date(dateStr + 'T12:00:00');
    this.render();
  }

  render() {
    // Preserve scroll position in week/day views across re-renders
    const prevBody = this.container.querySelector('.cal-week-body, .cal-day-body');
    if (prevBody && !this._shouldScrollToNow) {
      this._savedScrollTop = prevBody.scrollTop;
    }
    this.container.innerHTML = '';
    if (this.view === 'month') this._renderMonth();
    else if (this.view === 'week') this._renderWeek();
    else this._renderDay();
  }

  // ── MONTH VIEW ─────────────────────────────────────────────
  _renderMonth() {
    const year = this.year;
    const month = this.month;
    const events = getEventsForMonth(year, month);
    const members = loadMembers();

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevDays = new Date(year, month, 0).getDate();

    const grid = document.createElement('div');
    grid.className = 'cal-month-grid';

    // Weekday headers
    WEEKDAYS.forEach((d, i) => {
      const hd = document.createElement('div');
      hd.className = 'cal-weekday-header' + (i === 0 ? ' sunday' : i === 6 ? ' saturday' : '');
      hd.textContent = d;
      grid.appendChild(hd);
    });

    // Previous month's trailing days
    for (let i = firstDay - 1; i >= 0; i--) {
      const dropDate = toDateStr(new Date(year, month - 1, prevDays - i));
      const cell = this._createDayCell(prevDays - i, null, true, false, [], [], dropDate);
      grid.appendChild(cell);
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = toDateStr(new Date(year, month, d));
      const dayEvents = events.filter((e) => e._displayDate === dateStr).sort((a, b) => {
        if (a.allDay && !b.allDay) return -1;
        if (!a.allDay && b.allDay) return 1;
        const timeA = a.datetime.slice(11) || "00:00";
        const timeB = b.datetime.slice(11) || "00:00";
        return timeA.localeCompare(timeB);
      });
      const isToday = dateStr === toDateStr(this.today);
      const cell = this._createDayCell(d, dateStr, false, isToday, dayEvents, members, dateStr);
      grid.appendChild(cell);
    }

    // Next month's leading days
    const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;
    for (let i = 1; i <= totalCells - firstDay - daysInMonth; i++) {
      const dropDate = toDateStr(new Date(year, month + 1, i));
      const cell = this._createDayCell(i, null, true, false, [], [], dropDate);
      grid.appendChild(cell);
    }

    this.container.appendChild(grid);
  }

  _createDayCell(day, dateStr, faded, isToday = false, events = [], members = [], dropDate = null) {
    const cell = document.createElement('div');
    cell.className = 'cal-day-cell' + (faded ? ' faded' : '') + (isToday ? ' today' : '');
    if (dropDate || dateStr) {
      cell.dataset.dropDate = dropDate || dateStr;
    }
    if (dateStr) {
      cell.dataset.date = dateStr;
      cell.addEventListener('click', (e) => {
        if (e.target === cell || e.target.classList.contains('cal-day-num')) {
          this.onDateClick?.(dateStr);
        }
      });
      this._setupDrag(cell, 'month-day', dateStr);
    }

    const numEl = document.createElement('span');
    numEl.className = 'cal-day-num';
    numEl.textContent = day;
    cell.appendChild(numEl);

    const evContainer = document.createElement('div');
    evContainer.className = 'cal-day-events';

    const maxVisible = 3;
    events.slice(0, maxVisible).forEach((ev) => {
      const pill = this._createEventPill(ev, members, true);
      evContainer.appendChild(pill);
    });

    if (events.length > maxVisible) {
      const more = document.createElement('div');
      more.className = 'cal-event-more';
      more.textContent = `+${events.length - maxVisible} 更多`;
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onDateClick?.(dateStr);
      });
      evContainer.appendChild(more);
    }

    cell.appendChild(evContainer);

    // Double-click to add event
    if (dateStr) {
      cell.addEventListener('dblclick', () => this.onNewEvent?.(dateStr));
    }

    return cell;
  }

  _createEventPill(ev, members, enableDrag = false) {
    const pill = document.createElement('div');
    pill.className = 'cal-event-pill' + (enableDrag ? ' ev-draggable' : '');
    const evMembers = members.filter((m) => ev.memberIds?.includes(m.id));
    const firstMember = evMembers[0];
    const color = ev.color || firstMember?.color || getCategoryColor(ev.category);
    pill.style.setProperty('--ev-color', color);

    if (!ev.allDay) {
      const time = formatTime(ev.datetime);
      pill.innerHTML = `<span class="ev-dot"></span><span class="ev-time">${time}</span><span class="ev-title">${escapeHtml(ev.title)}</span>`;
    } else {
      pill.innerHTML = `<span class="ev-title">${escapeHtml(ev.title)}</span>`;
    }

    if (enableDrag) {
      pill.addEventListener('mousedown', (e) => e.stopPropagation());
      pill.addEventListener('pointerdown', (e) => {
        this._startEventDrag(e, { mode: 'month-move', ev, el: pill });
      });
    }

    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._suppressNextClick) {
        this._suppressNextClick = false;
        return;
      }
      this.onEventClick?.(ev);
    });
    pill.addEventListener('dblclick', e => e.stopPropagation());
    return pill;
  }

  // ── WEEK VIEW ──────────────────────────────────────────────
  _renderWeek() {
    const startOfWeek = new Date(this.cursor);
    startOfWeek.setDate(this.cursor.getDate() - this.cursor.getDay());
    const members = loadMembers();

    const wrapper = document.createElement('div');
    wrapper.className = 'cal-week-wrapper';

    const header = document.createElement('div');
    header.className = 'cal-week-header';

    const timeLabelSpacer = document.createElement('div');
    timeLabelSpacer.className = 'cal-time-spacer';
    header.appendChild(timeLabelSpacer);

    const cols = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek);
      d.setDate(startOfWeek.getDate() + i);
      const dateStr = toDateStr(d);
      const isToday = dateStr === toDateStr(this.today);

      const col = document.createElement('div');
      col.className = 'cal-week-day-header' + (isToday ? ' today' : '');
      col.innerHTML = `<div class="week-day-name">${WEEKDAYS[i]}</div><div class="week-day-num ${isToday ? 'today-badge' : ''}">${d.getDate()}</div>`;
      col.addEventListener('click', () => this.onDateClick?.(dateStr));
      header.appendChild(col);
      cols.push({ dateStr, isToday });
    }

    // ── All-day strip ──
    const allDayRow = this._buildWeekAllDayStrip(cols, members);

    const body = document.createElement('div');
    body.className = 'cal-week-body';

    // Time slots
    const timeCol = document.createElement('div');
    timeCol.className = 'cal-time-col';
    for (let h = 0; h < 24; h++) {
      const slot = document.createElement('div');
      slot.className = 'cal-time-label';
      slot.textContent = h === 0 ? '' : `${String(h).padStart(2, '0')}:00`;
      timeCol.appendChild(slot);
    }
    body.appendChild(timeCol);

    cols.forEach(({ dateStr, isToday }) => {
      const dayEvents = getEventsForDate(dateStr).filter((e) => !e.allDay);
      const dayCol = document.createElement('div');
      dayCol.className = 'cal-week-day-col' + (isToday ? ' today-col' : '');
      dayCol.dataset.date = dateStr;
      dayCol.addEventListener('dblclick', (e) => {
        const rect = dayCol.getBoundingClientRect();
        const relY = e.clientY - rect.top;
        const hour = Math.floor((relY / rect.height) * 24);
        const dt = `${dateStr}T${String(hour).padStart(2, '0')}:00`;
        this.onNewEvent?.(dateStr, dt);
      });

      // Hour lines
      for (let h = 0; h < 24; h++) {
        const line = document.createElement('div');
        line.className = 'cal-hour-line time-slot-cell';
        line.dataset.date = dateStr;
        line.dataset.hour = h;
        this._setupDrag(line, 'week-time', { dateStr, hour: h });
        dayCol.appendChild(line);
      }

      // Event blocks
      dayEvents.forEach((ev) => {
        const block = this._createWeekEventBlock(ev, members, dateStr);
        dayCol.appendChild(block);
      });

      body.appendChild(dayCol);
    });

    // Current time indicator
    const nowLine = document.createElement('div');
    nowLine.className = 'cal-now-line';
    const nowPct = ((this.today.getHours() * 60 + this.today.getMinutes()) / 1440) * 100;
    nowLine.style.top = `${nowPct}%`;

    const todayColEl = body.querySelector('.today-col');
    if (todayColEl) todayColEl.appendChild(nowLine);

    wrapper.appendChild(header);
    if (allDayRow) wrapper.appendChild(allDayRow);
    wrapper.appendChild(body);
    this.container.appendChild(wrapper);

    // Restore scroll position or scroll to current time on initial view open
    this._applyTimeBodyScroll(body, nowPct);
  }

  _buildWeekAllDayStrip(cols, members) {
    // Use midnight for all boundaries — avoids Math.round(3.9999) → 4 bug
    const weekStart = new Date(cols[0].dateStr + 'T00:00:00');
    const weekEnd   = new Date(cols[6].dateStr + 'T00:00:00');

    // Collect all-day events (non-repeating) that overlap this week
    const items = [];
    const seenIds = new Set();

    loadEvents().filter(ev => ev.allDay && (ev.repeat === 'none' || !ev.repeat)).forEach(ev => {
      const evStart = new Date(ev.datetime.slice(0, 10) + 'T00:00:00');
      // If no endDatetime, treat as same day (midnight of start day)
      const evEndStr = ev.endDatetime ? ev.endDatetime.slice(0, 10) : ev.datetime.slice(0, 10);
      const evEnd = new Date(evEndStr + 'T00:00:00');

      // Overlap check: event ends before week starts OR event starts after week ends
      if (evEnd < weekStart || evStart > weekEnd) return;

      const clampedStart = evStart < weekStart ? weekStart : evStart;
      const clampedEnd   = evEnd   > weekEnd   ? weekEnd   : evEnd;

      // Math.floor is safe since all values are exact midnight boundaries
      const startCol = Math.floor((clampedStart - weekStart) / 86400000);
      const endCol   = Math.floor((clampedEnd   - weekStart) / 86400000);
      const span = Math.max(1, endCol - startCol + 1);
      seenIds.add(ev.id);
      items.push({
        ev,
        startCol,
        span,
        clampedLeft: evStart < weekStart,
        clampedRight: evEnd > weekEnd,
      });
    });

    // Also pick up repeating all-day events (each occurrence = 1 day)
    cols.forEach(({ dateStr }, colIdx) => {
      getEventsForDate(dateStr)
        .filter(ev => ev.allDay && ev.repeat && ev.repeat !== 'none' && !seenIds.has(ev.id))
        .forEach(ev => {
          seenIds.add(ev.id + '_' + colIdx);
          items.push({
            ev,
            startCol: colIdx,
            span: 1,
            clampedLeft: false,
            clampedRight: false,
          });
        });
    });

    if (!items.length) return null;

    // Greedy row stacking (no overlaps)
    items.sort((a, b) => a.startCol - b.startCol || b.span - a.span);
    const rows = [];
    items.forEach(item => {
      let placed = false;
      for (let r = 0; r < rows.length; r++) {
        const conflict = rows[r].some(it =>
          !(it.startCol + it.span <= item.startCol || item.startCol + item.span <= it.startCol)
        );
        if (!conflict) { item.row = r; rows[r].push(item); placed = true; break; }
      }
      if (!placed) { item.row = rows.length; rows.push([item]); }
    });

    const ROW_H = 22;
    const PAD   = 3;
    const totalH = rows.length * ROW_H + PAD * 2;

    const strip = document.createElement('div');
    strip.className = 'cal-week-allday-row';

    const label = document.createElement('div');
    label.className = 'cal-time-spacer cal-allday-label';
    label.textContent = '整天';
    strip.appendChild(label);

    const grid = document.createElement('div');
    grid.className = 'cal-allday-grid';
    grid.style.minHeight = totalH + 'px';

    // Background day columns
    cols.forEach(({ dateStr, isToday }) => {
      const bg = document.createElement('div');
      bg.className = 'cal-allday-bg-cell' + (isToday ? ' today-col' : '');
      bg.dataset.date = dateStr;
      bg.addEventListener('dblclick', () => this.onNewEvent?.(dateStr));
      this._setupDrag(bg, 'week-allday', dateStr);
      grid.appendChild(bg);
    });

    // Spanning event bars
    items.forEach(({ ev, startCol, span, row, clampedLeft, clampedRight }) => {
      const evMembers = members.filter(m => ev.memberIds?.includes(m.id));
      const firstMember = evMembers[0];
      const color  = ev.color || firstMember?.color || getCategoryColor(ev.category);
      const bar = document.createElement('div');
      bar.className = 'cal-allday-event-bar ev-draggable';
      bar.style.cssText = [
        `left: calc(${startCol} / 7 * 100% + 2px)`,
        `width: calc(${span} / 7 * 100% - 6px)`,
        `top: ${PAD + row * ROW_H}px`,
        `--ev-color: ${color}`,
      ].join(';');

      const isRepeating = ev.repeat && ev.repeat !== 'none';
      const showLeftHandle = !isRepeating && !clampedLeft;
      const showRightHandle = !isRepeating && !clampedRight;

      bar.innerHTML = `
        ${showLeftHandle ? '<div class="ev-allday-resize ev-allday-resize-left" data-resize="left" title="拖曳調整開始日期"></div>' : ''}
        <span class="ev-allday-title">${escapeHtml(ev.title)}</span>
        ${showRightHandle ? '<div class="ev-allday-resize ev-allday-resize-right" data-resize="right" title="拖曳調整結束日期"></div>' : ''}
      `;
      bar.title = ev.title;

      bar.addEventListener('mousedown', (e) => e.stopPropagation());
      bar.addEventListener('pointerdown', (e) => {
        const handle = e.target.closest('.ev-allday-resize');
        const mode = handle
          ? (handle.dataset.resize === 'left' ? 'allday-resize-left' : 'allday-resize-right')
          : 'allday-move';
        this._startEventDrag(e, {
          mode,
          ev,
          el: bar,
          grid,
          cols,
          startCol,
          span,
          clampedLeft,
          clampedRight,
        });
      });

      bar.addEventListener('click', e => {
        e.stopPropagation();
        if (this._suppressNextClick) {
          this._suppressNextClick = false;
          return;
        }
        this.onEventClick?.(ev);
      });
      bar.addEventListener('dblclick', e => e.stopPropagation());
      grid.appendChild(bar);
    });

    strip.appendChild(grid);
    return strip;
  }

  _createWeekEventBlock(ev, members, dateStr) {
    const { startMin, endMin } = getTimedRangeMinutes(ev);
    const topPct = (startMin / 1440) * 100;
    const heightPct = Math.max(((endMin - startMin) / 1440) * 100, (15 / 1440) * 100);

    const evMembers = members.filter((m) => ev.memberIds?.includes(m.id));
    const firstMember = evMembers[0];
    const color = ev.color || firstMember?.color || getCategoryColor(ev.category);

    const block = document.createElement('div');
    block.className = 'cal-week-event ev-draggable';
    block.style.top = `${topPct}%`;
    block.style.height = `${heightPct}%`;
    block.style.setProperty('--ev-color', color);
    block.innerHTML = `
      <div class="ev-resize-handle ev-resize-top" data-resize="top" title="拖曳調整開始時間"></div>
      <div class="we-title">${escapeHtml(ev.title)}</div>
      <div class="we-time">${formatTime(ev.datetime)}</div>
      <div class="ev-resize-handle ev-resize-bottom" data-resize="bottom" title="拖曳調整結束時間"></div>
    `;

    block.addEventListener('mousedown', (e) => e.stopPropagation());
    block.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.ev-resize-handle');
      const mode = handle
        ? (handle.dataset.resize === 'top' ? 'time-resize-top' : 'time-resize-bottom')
        : 'time-move';
      this._startEventDrag(e, {
        mode,
        ev,
        el: block,
        origDateStr: dateStr,
        origStartMin: startMin,
        origEndMin: endMin,
      });
    });

    block.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this._suppressNextClick) {
        this._suppressNextClick = false;
        return;
      }
      this.onEventClick?.(ev);
    });
    block.addEventListener('dblclick', e => e.stopPropagation());
    return block;
  }

  // ── DAY VIEW ───────────────────────────────────────────────
  _renderDay() {
    const dateStr = toDateStr(this.cursor);
    const dayEvents = getEventsForDate(dateStr);
    const allDayEvents = dayEvents.filter((e) => e.allDay);
    const timedEvents = dayEvents.filter((e) => !e.allDay);
    const members = loadMembers();

    const wrapper = document.createElement('div');
    wrapper.className = 'cal-day-wrapper';

    // All-day section
    if (allDayEvents.length) {
      const allDay = document.createElement('div');
      allDay.className = 'cal-day-allday';
      allDayEvents.forEach((ev) => {
        const pill = this._createEventPill(ev, members);
        pill.classList.add('allday-pill');
        allDay.appendChild(pill);
      });
      wrapper.appendChild(allDay);
    }

    const body = document.createElement('div');
    body.className = 'cal-day-body';

    const timeCol = document.createElement('div');
    timeCol.className = 'cal-time-col';
    const evCol = document.createElement('div');
    evCol.className = 'cal-day-ev-col';
    evCol.dataset.date = dateStr;

    for (let h = 0; h < 24; h++) {
      const label = document.createElement('div');
      label.className = 'cal-time-label';
      label.textContent = h === 0 ? '' : `${String(h).padStart(2, '0')}:00`;
      timeCol.appendChild(label);

      const row = document.createElement('div');
      row.className = 'cal-hour-row time-slot-cell';
      row.dataset.date = dateStr;
      row.dataset.hour = h;
      row.addEventListener('dblclick', () => {
        const dt = `${dateStr}T${String(h).padStart(2, '0')}:00`;
        this.onNewEvent?.(dateStr, dt);
      });
      this._setupDrag(row, 'week-time', { dateStr, hour: h });
      evCol.appendChild(row);
    }

    timedEvents.forEach((ev) => {
      const block = this._createWeekEventBlock(ev, members, dateStr);
      block.style.width = '95%';
      evCol.appendChild(block);
    });

    // Now line
    if (dateStr === toDateStr(this.today)) {
      const nowLine = document.createElement('div');
      nowLine.className = 'cal-now-line';
      const nowPct = ((this.today.getHours() * 60 + this.today.getMinutes()) / 1440) * 100;
      nowLine.style.top = `${nowPct}%`;
      evCol.appendChild(nowLine);
    }

    body.appendChild(timeCol);
    body.appendChild(evCol);
    wrapper.appendChild(body);
    this.container.appendChild(wrapper);

    const nowPct = ((this.today.getHours() * 60 + this.today.getMinutes()) / 1440) * 100;
    this._applyTimeBodyScroll(body, nowPct);
  }

  _applyTimeBodyScroll(body, nowPct) {
    if (this._shouldScrollToNow || this._savedScrollTop === null) {
      this._shouldScrollToNow = false;
      setTimeout(() => {
        const scrollTo = (nowPct / 100) * body.scrollHeight - 100;
        body.scrollTop = Math.max(0, scrollTo);
        this._savedScrollTop = body.scrollTop;
      }, 50);
    } else {
      body.scrollTop = this._savedScrollTop;
    }
  }

  // ── DRAG EVENTS ────────────────────────────────────────────
  _setupDrag(cell, type, val) {
    // type: 'month-day' (val = dateStr)
    //       'week-allday' (val = dateStr)
    //       'week-time' (val = { dateStr, hour })
    
    cell.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; // only left click
      this.dragState = {
        isDragging: true,
        startType: type,
        startVal: val,
        currentVal: val
      };
      this._updateDragSelection();
    });

    cell.addEventListener('mouseenter', () => {
      if (!this.dragState.isDragging || this.dragState.startType !== type) return;
      this.dragState.currentVal = val;
      this._updateDragSelection();
    });
  }

  _updateDragSelection() {
    // Clear all existing selection
    document.querySelectorAll('.drag-selecting').forEach(el => el.classList.remove('drag-selecting'));
    if (!this.dragState.isDragging) return;

    const { startType, startVal, currentVal } = this.dragState;
    if (startType === 'month-day' || startType === 'week-allday') {
      const start = startVal < currentVal ? startVal : currentVal;
      const end = startVal < currentVal ? currentVal : startVal;
      
      const selector = startType === 'month-day' ? '.cal-day-cell' : '.cal-allday-bg-cell';
      document.querySelectorAll(selector).forEach(cell => {
        const d = cell.dataset.date;
        if (d && d >= start && d <= end) {
          cell.classList.add('drag-selecting');
        }
      });
    } else if (startType === 'week-time') {
      // Need same date to simplify UI (no cross-day time dragging for now)
      if (startVal.dateStr !== currentVal.dateStr) return;
      const startH = Math.min(startVal.hour, currentVal.hour);
      const endH = Math.max(startVal.hour, currentVal.hour);
      const dateStr = startVal.dateStr;
      
      document.querySelectorAll('.time-slot-cell').forEach(cell => {
        if (cell.dataset.date === dateStr) {
          const h = parseInt(cell.dataset.hour, 10);
          if (h >= startH && h <= endH) {
            cell.classList.add('drag-selecting');
          }
        }
      });
    }
  }

  _onMouseUp() {
    if (!this.dragState.isDragging) return;
    const { startType, startVal, currentVal } = this.dragState;
    this.dragState.isDragging = false;
    this._updateDragSelection(); // clear selection

    if (!startVal || !currentVal) return;

    if (startType === 'month-day' || startType === 'week-allday') {
      if (startVal === currentVal) return; // single click, do nothing here (handled by click/dblclick)
      const start = startVal < currentVal ? startVal : currentVal;
      const end = startVal < currentVal ? currentVal : startVal;
      // All day event: start to end
      this.onNewEvent?.(start, start + 'T00:00', end + 'T00:00', true);
    } else if (startType === 'week-time') {
      if (startVal.dateStr === currentVal.dateStr) {
        if (startVal.hour === currentVal.hour) return; // single slot, do nothing here
        const dateStr = startVal.dateStr;
        const startH = Math.min(startVal.hour, currentVal.hour);
        const endH = Math.max(startVal.hour, currentVal.hour) + 1; // span to end of the hour
        const startDt = `${dateStr}T${String(startH).padStart(2, '0')}:00`;
        const endDt = `${dateStr}T${String(endH).padStart(2, '0')}:00`;
        this.onNewEvent?.(dateStr, startDt, endDt, false);
      }
    }
  }

  // ── EVENT DRAG & RESIZE ────────────────────────────────────
  _startEventDrag(e, opts) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    // Prevent native text selection / browser drag while pressing mouse on an event
    if (e.pointerType === 'mouse') e.preventDefault();

    // Cancel any leftover empty-cell drag selection
    if (this.dragState.isDragging) {
      this.dragState.isDragging = false;
      this._updateDragSelection();
    }

    const rect = opts.el.getBoundingClientRect();
    const state = {
      ...opts,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      origRect: rect,
      origParent: opts.el.parentElement,
      origTop: opts.el.style.top,
      origHeight: opts.el.style.height,
      origLeft: opts.el.style.left,
      origWidth: opts.el.style.width,
      origTimeHtml: opts.el.querySelector('.we-time')?.innerHTML ?? null,
      activated: false,
      longPressTimer: null,
      ghost: null,
      targetDate: opts.origDateStr || opts.ev._displayDate || opts.ev.datetime.slice(0, 10),
      targetStartMin: opts.origStartMin ?? 0,
      targetEndMin: opts.origEndMin ?? 60,
      deltaCols: 0,
      targetStartCol: opts.startCol ?? 0,
      targetEndCol: (opts.startCol ?? 0) + (opts.span ?? 1) - 1,
      startPointerCol: 0,
    };

    if (opts.grid) {
      const gRect = opts.grid.getBoundingClientRect();
      state.startPointerCol = Math.max(0, Math.min(6, Math.floor(((e.clientX - gRect.left) / gRect.width) * 7)));
    }

    this.eventDrag = state;

    // On touch devices, use a short long-press so vertical scrolling isn't hijacked
    if (e.pointerType === 'touch') {
      state.longPressTimer = setTimeout(() => {
        if (this.eventDrag === state && !state.activated) {
          this._activateEventDrag(state);
        }
      }, 220);
    }
  }

  _activateEventDrag(state) {
    state.activated = true;
    clearTimeout(state.longPressTimer);
    state.longPressTimer = null;

    const { mode, el } = state;

    if (mode === 'month-move') {
      document.body.classList.add('is-event-dragging');
      el.classList.add('is-dragging-source');

      const ghost = el.cloneNode(true);
      ghost.classList.remove('is-dragging-source');
      ghost.classList.add('cal-drag-ghost');
      ghost.style.width = `${state.origRect.width}px`;
      ghost.style.left = `${state.lastX - state.offsetX}px`;
      ghost.style.top = `${state.lastY - state.offsetY}px`;
      document.body.appendChild(ghost);
      state.ghost = ghost;
    } else if (mode === 'time-move') {
      document.body.classList.add('is-event-dragging');
      el.classList.add('is-dragging');
      const timeEl = el.querySelector('.we-time');
      if (timeEl) {
        timeEl.textContent = `${minutesToTimeStr(state.targetStartMin)}–${minutesToTimeStr(state.targetEndMin)}`;
      }
    } else if (mode === 'time-resize-top' || mode === 'time-resize-bottom') {
      document.body.classList.add('is-event-resizing-v');
      el.classList.add('is-resizing');
      const timeEl = el.querySelector('.we-time');
      if (timeEl) {
        timeEl.textContent = `${minutesToTimeStr(state.targetStartMin)}–${minutesToTimeStr(state.targetEndMin)}`;
      }
    } else if (mode === 'allday-move') {
      document.body.classList.add('is-event-dragging');
      el.classList.add('is-dragging');
    } else if (mode === 'allday-resize-left' || mode === 'allday-resize-right') {
      document.body.classList.add('is-event-resizing-h');
      el.classList.add('is-resizing');
    }
  }

  _onEventPointerMove(e) {
    const state = this.eventDrag;
    if (!state || e.pointerId !== state.pointerId) return;

    state.lastX = e.clientX;
    state.lastY = e.clientY;

    const dist = Math.hypot(e.clientX - state.startX, e.clientY - state.startY);

    if (!state.activated) {
      if (state.pointerType === 'touch') {
        // User is scrolling before long-press fired -> cancel pending drag
        if (dist > 8) {
          this._cancelEventDrag();
        }
        return;
      }
      if (dist < 5) return;
      this._activateEventDrag(state);
    }

    const { mode } = state;

    if (mode === 'month-move') {
      this._moveMonthEvent(state, e.clientX, e.clientY);
    } else if (mode === 'time-move') {
      this._moveTimeEvent(state, e.clientX, e.clientY);
    } else if (mode === 'time-resize-top' || mode === 'time-resize-bottom') {
      this._resizeTimeEvent(state, e.clientY);
    } else if (mode === 'allday-move') {
      this._moveAllDayEvent(state, e.clientX);
    } else if (mode === 'allday-resize-left' || mode === 'allday-resize-right') {
      this._resizeAllDayEvent(state, e.clientX);
    }
  }

  _moveMonthEvent(state, clientX, clientY) {
    if (state.ghost) {
      state.ghost.style.left = `${clientX - state.offsetX}px`;
      state.ghost.style.top = `${clientY - state.offsetY}px`;
    }

    document.querySelectorAll('.cal-day-cell.drop-target').forEach(c => c.classList.remove('drop-target'));

    const hitEls = document.elementsFromPoint(clientX, clientY);
    const cell = hitEls.find(el => el.classList?.contains('cal-day-cell') && el.dataset.dropDate);
    if (cell) {
      cell.classList.add('drop-target');
      state.targetDate = cell.dataset.dropDate;
    } else {
      state.targetDate = null;
    }
  }

  _autoScrollTimeBody(clientY) {
    const scrollBody = this.container.querySelector('.cal-week-body, .cal-day-body');
    if (!scrollBody) return;
    const rect = scrollBody.getBoundingClientRect();
    const edge = 44;
    if (clientY < rect.top + edge) {
      scrollBody.scrollTop -= Math.max(4, Math.round((rect.top + edge - clientY) / 3));
    } else if (clientY > rect.bottom - edge) {
      scrollBody.scrollTop += Math.max(4, Math.round((clientY - (rect.bottom - edge)) / 3));
    }
  }

  _moveTimeEvent(state, clientX, clientY) {
    this._autoScrollTimeBody(clientY);

    // Find target day column (7 columns in week view, 1 column in day view)
    const cols = [...this.container.querySelectorAll('.cal-week-day-col[data-date], .cal-day-ev-col[data-date]')];
    if (!cols.length) return;

    let targetCol = cols[0];
    for (const col of cols) {
      const r = col.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right) {
        targetCol = col;
        break;
      }
      if (clientX > r.right) targetCol = col;
    }

    if (state.el.parentElement !== targetCol) {
      targetCol.appendChild(state.el);
    }

    const colRect = targetCol.getBoundingClientRect();
    const durationMin = Math.max(15, state.origEndMin - state.origStartMin);
    const relY = clientY - colRect.top - state.offsetY;
    const rawMin = (relY / colRect.height) * 1440;
    const snappedStart = Math.max(0, Math.min(1440 - durationMin, Math.round(rawMin / 15) * 15));
    const snappedEnd = snappedStart + durationMin;

    state.targetDate = targetCol.dataset.date;
    state.targetStartMin = snappedStart;
    state.targetEndMin = snappedEnd;

    state.el.style.top = `${(snappedStart / 1440) * 100}%`;
    const timeEl = state.el.querySelector('.we-time');
    if (timeEl) {
      timeEl.textContent = `${minutesToTimeStr(snappedStart)}–${minutesToTimeStr(snappedEnd)}`;
    }
  }

  _resizeTimeEvent(state, clientY) {
    this._autoScrollTimeBody(clientY);

    const col = state.el.parentElement;
    if (!col) return;
    const colRect = col.getBoundingClientRect();
    const rawMin = ((clientY - colRect.top) / colRect.height) * 1440;
    const snappedMin = Math.round(rawMin / 15) * 15;

    let newStart = state.origStartMin;
    let newEnd = state.origEndMin;

    if (state.mode === 'time-resize-bottom') {
      newEnd = Math.max(state.origStartMin + 15, Math.min(1440, snappedMin));
    } else {
      newStart = Math.max(0, Math.min(state.origEndMin - 15, snappedMin));
    }

    state.targetStartMin = newStart;
    state.targetEndMin = newEnd;

    state.el.style.top = `${(newStart / 1440) * 100}%`;
    state.el.style.height = `${Math.max(((newEnd - newStart) / 1440) * 100, (15 / 1440) * 100)}%`;

    const timeEl = state.el.querySelector('.we-time');
    if (timeEl) {
      timeEl.textContent = `${minutesToTimeStr(newStart)}–${minutesToTimeStr(newEnd)}`;
    }
  }

  _moveAllDayEvent(state, clientX) {
    const gRect = state.grid.getBoundingClientRect();
    const hoveredCol = Math.max(0, Math.min(6, Math.floor(((clientX - gRect.left) / gRect.width) * 7)));
    const deltaCols = hoveredCol - state.startPointerCol;
    state.deltaCols = deltaCols;

    const rawStart = state.startCol + deltaCols;
    const rawEnd = state.startCol + state.span - 1 + deltaCols;
    const visStart = Math.max(0, Math.min(6, rawStart));
    const visEnd = Math.max(visStart, Math.min(6, rawEnd));
    const visSpan = visEnd - visStart + 1;

    state.el.style.left = `calc(${visStart} / 7 * 100% + 2px)`;
    state.el.style.width = `calc(${visSpan} / 7 * 100% - 6px)`;

    state.grid.querySelectorAll('.cal-allday-bg-cell').forEach((cell, idx) => {
      cell.classList.toggle('drop-target', idx >= visStart && idx <= visEnd);
    });
  }

  _resizeAllDayEvent(state, clientX) {
    const gRect = state.grid.getBoundingClientRect();
    const hoveredCol = Math.max(0, Math.min(6, Math.floor(((clientX - gRect.left) / gRect.width) * 7)));
    const origEndCol = state.startCol + state.span - 1;

    if (state.mode === 'allday-resize-right') {
      state.targetStartCol = state.startCol;
      state.targetEndCol = Math.max(state.startCol, hoveredCol);
    } else {
      state.targetStartCol = Math.min(origEndCol, hoveredCol);
      state.targetEndCol = origEndCol;
    }

    const visSpan = state.targetEndCol - state.targetStartCol + 1;
    state.el.style.left = `calc(${state.targetStartCol} / 7 * 100% + 2px)`;
    state.el.style.width = `calc(${visSpan} / 7 * 100% - 6px)`;

    state.grid.querySelectorAll('.cal-allday-bg-cell').forEach((cell, idx) => {
      cell.classList.toggle('drop-target', idx >= state.targetStartCol && idx <= state.targetEndCol);
    });
  }

  _cleanupEventDragVisuals(state, restoreEl = false) {
    clearTimeout(state.longPressTimer);
    document.body.classList.remove('is-event-dragging', 'is-event-resizing-v', 'is-event-resizing-h');
    document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
    if (state.ghost) {
      state.ghost.remove();
      state.ghost = null;
    }
    if (state.el) {
      state.el.classList.remove('is-dragging-source', 'is-dragging', 'is-resizing');
      if (restoreEl) {
        if (state.origParent && state.el.parentElement !== state.origParent) {
          state.origParent.appendChild(state.el);
        }
        state.el.style.top = state.origTop;
        state.el.style.height = state.origHeight;
        state.el.style.left = state.origLeft;
        state.el.style.width = state.origWidth;
        const timeEl = state.el.querySelector('.we-time');
        if (timeEl && state.origTimeHtml !== null) {
          timeEl.innerHTML = state.origTimeHtml;
        }
      }
    }
  }

  _cancelEventDrag() {
    const state = this.eventDrag;
    if (!state) return;
    this.eventDrag = null;
    this._cleanupEventDragVisuals(state, true);
  }

  _onEventPointerCancel(e) {
    if (this.eventDrag && e.pointerId === this.eventDrag.pointerId) {
      this._cancelEventDrag();
    }
  }

  _onEventPointerUp(e) {
    const state = this.eventDrag;
    if (!state || e.pointerId !== state.pointerId) return;
    this.eventDrag = null;

    if (!state.activated) {
      clearTimeout(state.longPressTimer);
      return;
    }

    // Suppress the synthetic click event that immediately follows mouseup
    this._suppressNextClick = true;
    setTimeout(() => { this._suppressNextClick = false; }, 100);

    const { mode, ev } = state;
    const isRepeating = Boolean(ev.repeat && ev.repeat !== 'none');

    if (mode === 'month-move') {
      this._cleanupEventDragVisuals(state, true);
      const sourceDate = ev._displayDate || ev.datetime.slice(0, 10);
      const targetDate = state.targetDate;
      if (!targetDate || targetDate === sourceDate) return;

      const deltaDays = diffDaysDateStr(sourceDate, targetDate);
      let newDatetime, newEndDatetime;
      if (isRepeating) {
        newDatetime = targetDate + ev.datetime.slice(10);
        if (ev.endDatetime) {
          const spanDays = diffDaysDateStr(ev.datetime.slice(0, 10), ev.endDatetime.slice(0, 10));
          newEndDatetime = addDaysToDateStr(targetDate, spanDays) + ev.endDatetime.slice(10);
        } else {
          newEndDatetime = null;
        }
      } else {
        newDatetime = addDaysToDateStr(ev.datetime.slice(0, 10), deltaDays) + ev.datetime.slice(10);
        newEndDatetime = ev.endDatetime
          ? addDaysToDateStr(ev.endDatetime.slice(0, 10), deltaDays) + ev.endDatetime.slice(10)
          : null;
      }
      this.onEventDrop?.(ev, { datetime: newDatetime, endDatetime: newEndDatetime, mode: 'move' });
      return;
    }

    if (mode === 'time-move' || mode === 'time-resize-top' || mode === 'time-resize-bottom') {
      const changed =
        state.targetDate !== state.origDateStr ||
        state.targetStartMin !== state.origStartMin ||
        state.targetEndMin !== state.origEndMin;

      if (!changed) {
        this._cleanupEventDragVisuals(state, true);
        return;
      }

      this._cleanupEventDragVisuals(state, false);
      const newDatetime = `${state.targetDate}T${minutesToTimeStr(state.targetStartMin)}`;
      const newEndDatetime = `${state.targetDate}T${minutesToTimeStr(state.targetEndMin)}`;
      this.onEventDrop?.(ev, {
        datetime: newDatetime,
        endDatetime: newEndDatetime,
        mode: mode === 'time-move' ? 'move' : 'resize',
      });
      return;
    }

    if (mode === 'allday-move') {
      const deltaDays = state.deltaCols;
      if (!deltaDays) {
        this._cleanupEventDragVisuals(state, true);
        return;
      }
      this._cleanupEventDragVisuals(state, false);

      let newDatetime, newEndDatetime;
      if (isRepeating) {
        const sourceDate = ev._displayDate || state.cols[state.startCol].dateStr;
        const targetDate = addDaysToDateStr(sourceDate, deltaDays);
        newDatetime = targetDate + 'T00:00';
        if (ev.endDatetime) {
          const spanDays = diffDaysDateStr(ev.datetime.slice(0, 10), ev.endDatetime.slice(0, 10));
          newEndDatetime = spanDays > 0 ? addDaysToDateStr(targetDate, spanDays) + 'T00:00' : null;
        } else {
          newEndDatetime = null;
        }
      } else {
        newDatetime = addDaysToDateStr(ev.datetime.slice(0, 10), deltaDays) + 'T00:00';
        newEndDatetime = ev.endDatetime
          ? addDaysToDateStr(ev.endDatetime.slice(0, 10), deltaDays) + 'T00:00'
          : null;
      }
      this.onEventDrop?.(ev, { datetime: newDatetime, endDatetime: newEndDatetime, mode: 'move' });
      return;
    }

    if (mode === 'allday-resize-left' || mode === 'allday-resize-right') {
      const origEndCol = state.startCol + state.span - 1;
      if (state.targetStartCol === state.startCol && state.targetEndCol === origEndCol) {
        this._cleanupEventDragVisuals(state, true);
        return;
      }
      this._cleanupEventDragVisuals(state, false);

      const newStartDate = state.clampedLeft
        ? ev.datetime.slice(0, 10)
        : state.cols[state.targetStartCol].dateStr;
      const newEndDate = state.clampedRight
        ? (ev.endDatetime || ev.datetime).slice(0, 10)
        : state.cols[state.targetEndCol].dateStr;

      const newDatetime = newStartDate + 'T00:00';
      const newEndDatetime = newEndDate !== newStartDate ? newEndDate + 'T00:00' : null;
      this.onEventDrop?.(ev, { datetime: newDatetime, endDatetime: newEndDatetime, mode: 'resize' });
    }
  }
}

// ── Helpers ────────────────────────────────────────────────
function addDaysToDateStr(dateStr, deltaDays) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + deltaDays);
  return toDateStr(d);
}

function diffDaysDateStr(a, b) {
  const da = new Date(a + 'T12:00:00');
  const db = new Date(b + 'T12:00:00');
  return Math.round((db - da) / 86400000);
}

function minutesToTimeStr(mins) {
  const clamped = Math.max(0, Math.min(1439, Math.round(mins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getTimedRangeMinutes(ev) {
  const start = new Date(ev.datetime);
  const startMin = start.getHours() * 60 + start.getMinutes();
  if (ev.endDatetime) {
    const end = new Date(ev.endDatetime);
    if (ev.endDatetime.slice(0, 10) !== ev.datetime.slice(0, 10)) {
      const dur = Math.max(15, Math.round((end - start) / 60000));
      return { startMin, endMin: Math.min(1440, startMin + dur) };
    }
    let endMin = end.getHours() * 60 + end.getMinutes();
    if (endMin <= startMin) endMin = Math.min(1440, startMin + 60);
    return { startMin, endMin };
  }
  return { startMin, endMin: Math.min(1440, startMin + 60) };
}
export function formatTime(datetime) {
  const d = new Date(datetime);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
