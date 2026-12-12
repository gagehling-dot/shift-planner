// Tiny DOM helpers and a reusable form dialog.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [p, val] of Object.entries(v)) {
        if (p.startsWith('--')) el.style.setProperty(p, val);
        else el.style[p] = val;
      }
    }
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/**
 * Opens a modal form.
 * fields: [{ name, label, type: 'text'|'time'|'date'|'select'|'color'|'number', value, options: [{value,label}] }]
 * onSave(values) may return a string to show as an error and keep the dialog open.
 */
export function formDialog({ title, fields, onSave, onDelete, saveLabel = 'Save', deleteLabel = 'Delete', note }) {
  const dlg = h('dialog', { class: 'dialog' });
  const err = h('p', { class: 'dialog-error' });

  const inputs = {};
  const rows = fields.map((f) => {
    let input;
    if (f.type === 'select') {
      input = h('select', { name: f.name }, f.options.map((o) => h('option', { value: o.value }, o.label)));
      input.value = f.value ?? '';
    } else {
      input = h('input', { name: f.name, type: f.type || 'text', value: f.value ?? '', step: f.type === 'time' ? 300 : null });
    }
    inputs[f.name] = input;
    return h('label', { class: 'field' }, h('span', {}, f.label), input);
  });

  const close = () => {
    dlg.close();
    dlg.remove();
  };

  const form = h(
    'form',
    {
      method: 'dialog',
      onsubmit: (e) => {
        e.preventDefault();
        const values = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
        const problem = onSave(values);
        if (typeof problem === 'string') {
          err.textContent = problem;
          return;
        }
        close();
      },
    },
    h('h2', {}, title),
    note ? h('p', { class: 'dialog-note' }, note) : null,
    rows,
    err,
    h(
      'div',
      { class: 'dialog-actions' },
      onDelete
        ? h('button', { type: 'button', class: 'btn danger', onclick: () => { onDelete(); close(); } }, deleteLabel)
        : null,
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary' }, saveLabel)
    )
  );

  dlg.append(form);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
