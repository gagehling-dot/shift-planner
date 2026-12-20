// Import events from a calendar file (.ics), e.g. exported from Outlook, Apple or Google Calendar.
// Timed events become planner events, all-day ones all-day events. Simple repeats (daily,
// weekly, every 2 weeks, monthly) stay repeats; other repeat rules import only the first date.
// Each imported item remembers its calendar UID, so importing the same file again adds nothing new.
import { getState, update, uid, blockType } from './store.js';
import { addDays, iso, parse, today, fmtDay, fmtDayNum } from './dates.js';
import { guessCategory } from './gcal.js';
import { h } from './ui.js';

const TZ = 'Europe/Berlin';

// ----- reading the file -----

const unescapeText = (v) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// One line "NAME;PARAM=x:value" → { name, params, value }.
function parseLine(line) {
  let i = 0;
  let quoted = false;
  for (; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ':' && !quoted) break;
  }
  const [name, ...rest] = line.slice(0, i).split(';');
  const params = Object.fromEntries(rest.map((p) => { const [k, ...v] = p.split('='); return [k.toUpperCase(), v.join('=').replace(/^"|"$/g, '')]; }));
  return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}

// Offset of a time zone from UTC at a moment, in ms (throws for unknown zones).
function zoneOffset(zone, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
}

// A moment (ms) as Berlin date and time.
function inBerlin(ms) {
  const d = new Date(ms + zoneOffset(TZ, ms));
  const pad = (n) => String(n).padStart(2, '0');
  return { date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, hm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, ms };
}

// DTSTART/DTEND/EXDATE value → { date, hm?, allDay, ms }.
function readTime(value, params) {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!m) return null;
  const [, y, mo, d, hh, mi, ss = '00', z] = m;
  if (!hh || params.VALUE === 'DATE') return { date: `${y}-${mo}-${d}`, allDay: true, ms: Date.UTC(y, mo - 1, d) };
  const wall = Date.UTC(y, mo - 1, d, hh, mi, ss);
  if (z) return { ...inBerlin(wall), allDay: false };
  let zone = params.TZID || TZ;
  try { zoneOffset(zone, wall); } catch { zone = TZ; } // unknown zone name (e.g. from Outlook): take it as Berlin time
  let utc = wall - zoneOffset(zone, wall);
  utc = wall - zoneOffset(zone, utc); // second pass gets the summer/winter time change right
  return { ...inBerlin(utc), allDay: false };
}

const ymd = (v) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;

// RRULE → the planner's repeat, or null with a note when it can't be kept.
function readRepeat(rule, start) {
  const p = Object.fromEntries(rule.split(';').map((kv) => kv.split('=')));
  const n = Number(p.INTERVAL || 1);
  const multiDay = p.BYDAY && p.BYDAY.split(',').length > 1;
  const every = multiDay || p.BYSETPOS || (p.FREQ === 'MONTHLY' && p.BYDAY) ? null
    : p.FREQ === 'DAILY' && n === 1 ? 'day' : p.FREQ === 'WEEKLY' && n === 1 ? 'week'
      : p.FREQ === 'WEEKLY' && n === 2 ? '2weeks' : p.FREQ === 'MONTHLY' && n === 1 ? 'month' : null;
  if (!every) return { repeat: null, lost: true };
  let until = p.UNTIL ? ymd(p.UNTIL) : '';
  if (!until && p.COUNT) {
    const c = Number(p.COUNT) - 1;
    const d = parse(start);
    if (every === 'month') d.setMonth(d.getMonth() + c);
    else d.setDate(d.getDate() + c * (every === 'day' ? 1 : every === 'week' ? 7 : 14));
    until = iso(d);
  }
  return { repeat: { every, until }, lost: false };
}

/** Reads the events in an .ics file. Returns planner-ready items (not yet saved). */
export function parseIcs(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const raw = [];
  let cur = null;
  let depth = 0; // skip VALARM etc. inside an event
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; depth = 0; continue; }
    if (!cur) continue;
    if (line.startsWith('BEGIN:')) { depth++; continue; }
    if (line.startsWith('END:') && depth) { depth--; continue; }
    if (line === 'END:VEVENT') { raw.push(cur); cur = null; continue; }
    if (depth) continue;
    const { name, params, value } = parseLine(line);
    if (name === 'SUMMARY') cur.title = unescapeText(value);
    else if (name === 'LOCATION') cur.place = unescapeText(value);
    else if (name === 'DESCRIPTION') cur.info = unescapeText(value);
    else if (name === 'UID') cur.uid = value.trim();
    else if (name === 'STATUS') cur.status = value.trim().toUpperCase();
    else if (name === 'DTSTART') cur.start = readTime(value, params);
    else if (name === 'DTEND') cur.end = readTime(value, params);
    else if (name === 'DURATION') cur.duration = value.trim();
    else if (name === 'RRULE') cur.rrule = value.trim();
    else if (name === 'RECURRENCE-ID') cur.recurrenceId = readTime(value, params);
    else if (name === 'EXDATE') cur.exdates.push(...value.split(',').map((v) => readTime(v, params)).filter(Boolean));
  }

  const items = [];
  for (const e of raw) {
    if (!e.start || e.status === 'CANCELLED') continue;
    const title = e.title || 'Untitled';
    const key = e.uid ? e.uid + (e.recurrenceId ? `@${e.recurrenceId.date}` : '') : `${title}|${e.start.date}|${e.start.hm || ''}`;
    const base = { key, title, place: e.place || '', info: e.info || '', seriesUid: e.recurrenceId ? e.uid : null, origDate: e.recurrenceId?.date };
    if (e.start.allDay) {
      const endEx = e.end?.allDay ? e.end.date : iso(addDays(parse(e.start.date), 1));
      const end = iso(addDays(parse(endEx), -1));
      items.push({ ...base, allDay: true, date: e.start.date, endDate: end < e.start.date ? e.start.date : end });
      continue;
    }
    let endMs = e.end?.ms;
    if (endMs == null && e.duration) {
      const m = e.duration.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/) || [];
      endMs = e.start.ms + (((Number(m[1] || 0) * 24 + Number(m[2] || 0)) * 60 + Number(m[3] || 0)) * 60000);
    }
    if (endMs == null) endMs = e.start.ms + 3600000;
    const end = inBerlin(endMs);
    if (endMs - e.start.ms >= 24 * 3600000) {
      // A day or longer: an all-day event over those dates.
      const last = end.hm === '00:00' ? iso(addDays(parse(end.date), -1)) : end.date;
      items.push({ ...base, allDay: true, date: e.start.date, endDate: last });
      continue;
    }
    // Events stay within their first day.
    const item = { ...base, allDay: false, date: e.start.date, start: e.start.hm, end: end.date === e.start.date ? end.hm : '00:00' };
    if (e.rrule) {
      const { repeat, lost } = readRepeat(e.rrule, e.start.date);
      if (repeat) item.repeat = repeat;
      item.repeatLost = lost;
      item.skip = e.exdates.map((x) => x.date);
    }
    items.push(item);
  }
  return items.sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
}

// ----- saving -----

const alreadyThere = (s) => new Set([...s.blocks, ...s.allDay].map((x) => x.icsUid).filter(Boolean));

function save(items) {
  update((st) => {
    for (const it of items) {
      if (it.allDay) {
        st.allDay.push({ id: uid(), title: it.title, start: it.date, end: it.endDate, typeId: it.typeId, icsUid: it.key });
        continue;
      }
      // A changed single date of a repeating event: take that date out of the series.
      if (it.seriesUid) {
        const series = st.blocks.find((b) => b.icsUid === it.seriesUid);
        if (series) series.skip = [...(series.skip || []), it.origDate];
      }
      const cat = blockType(it.typeId);
      const activity = cat.activities?.find((a) => a.name.toLowerCase() === it.title.toLowerCase());
      st.blocks.push({
        id: uid(), date: it.date, typeId: it.typeId, activityId: activity?.id || '', title: activity?.name || '', note: activity ? '' : it.title,
        start: it.start, end: it.end, place: it.place, info: it.info, icsUid: it.key,
        ...(it.repeat ? { repeat: it.repeat } : {}), ...(it.repeat && it.skip?.length ? { skip: it.skip } : {}),
      });
    }
  });
}

// ----- the preview window -----

const when = (it) => {
  const d = parse(it.date);
  const day = `${fmtDay(d)} ${fmtDayNum(d)} ${d.getFullYear()}`;
  if (it.allDay) return it.endDate !== it.date ? `${day} – ${fmtDayNum(parse(it.endDate))}` : `${day} · all day`;
  return `${day} · ${it.start}–${it.end}`;
};

/** Opens a file picker, then shows what's in the file so you can choose what to import. */
export function importIcsFile() {
  const input = h('input', { type: 'file', accept: '.ics,text/calendar', hidden: true });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.remove();
    if (!file) return;
    let items;
    try {
      items = parseIcs(await file.text());
    } catch (err) {
      return alert(`Could not read this file: ${err.message}`);
    }
    if (!items.length) return alert('No events found in this file.');
    showPreview(items, file.name);
  });
  document.body.append(input);
  input.click();
}

function showPreview(items, fileName) {
  const s = getState();
  const known = alreadyThere(s);
  const now = iso(today());
  const fresh = items.filter((it) => !known.has(it.key));
  const dupes = items.length - fresh.length;
  for (const it of fresh) {
    it.typeId = it.allDay ? '' : guessCategory(s, { summary: it.title }).typeId;
    it.past = (it.repeat ? (it.repeat.until || '9999') : it.endDate || it.date) < now;
    it.pick = !it.past;
  }
  let hidePast = true;

  const list = h('ul', { class: 'ics-list' });
  const count = h('span', {});
  const go = h('button', { type: 'submit', class: 'btn primary' }, count);
  const refresh = () => {
    const n = fresh.filter((it) => it.pick && (!hidePast || !it.past)).length;
    count.textContent = `Import ${n}`;
    go.disabled = !n;
  };
  const drawList = () => {
    const shown = fresh.filter((it) => !hidePast || !it.past);
    list.replaceChildren(...(shown.length ? shown.map((it) => {
      const cat = h('select', { class: 'ics-cat', onchange: (e) => { it.typeId = e.target.value; } },
        it.allDay ? h('option', { value: '' }, 'No category') : null,
        s.blockTypes.map((c) => h('option', { value: c.id }, c.name)));
      cat.value = it.typeId;
      return h('li', { class: 'ics-row' },
        h('input', { type: 'checkbox', checked: it.pick, onchange: (e) => { it.pick = e.target.checked; refresh(); } }),
        h('div', { class: 'ics-main' },
          h('div', { class: 'ics-title' }, it.title),
          h('div', { class: 'muted small' }, when(it),
            it.repeat ? ` · repeats every ${{ day: 'day', week: 'week', '2weeks': '2 weeks', month: 'month' }[it.repeat.every]}` : '',
            it.repeatLost ? ' · repeats (only this date)' : '',
            it.place ? ` · 📍 ${it.place}` : '')),
        cat);
    }) : [h('li', { class: 'muted small' }, hidePast && fresh.some((it) => it.past) ? 'Nothing new, apart from past events.' : 'Nothing new in this file.')]));
    refresh();
  };
  drawList();

  const dlg = h('dialog', { class: 'dialog ics-dialog' });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(h('form', {
    method: 'dialog',
    onsubmit: (e) => {
      e.preventDefault();
      const chosen = fresh.filter((it) => it.pick && (!hidePast || !it.past));
      save(chosen);
      close();
      alert(`${chosen.length} event${chosen.length === 1 ? '' : 's'} imported.`);
    },
  },
  h('h2', {}, 'Import calendar file'),
  h('p', { class: 'dialog-note' }, fileName, ` · ${items.length} event${items.length === 1 ? '' : 's'}`, dupes ? ` · ${dupes} already imported` : ''),
  h('div', { class: 'ics-tools' },
    h('label', { class: 'check-row' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { hidePast = e.target.checked; drawList(); } }), h('span', {}, 'Skip past events')),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'link-btn', onclick: () => { fresh.forEach((it) => (it.pick = true)); drawList(); } }, 'All'),
    h('button', { type: 'button', class: 'link-btn', onclick: () => { fresh.forEach((it) => (it.pick = false)); drawList(); } }, 'None')),
  list,
  s.settings.gcalOn ? h('p', { class: 'dialog-note' }, 'Imported events are also copied to your Shift Planner calendar in Google.') : null,
  h('div', { class: 'dialog-actions' },
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'),
    go)));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  document.body.append(dlg);
  dlg.showModal();
}
