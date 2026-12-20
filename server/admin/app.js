'use strict';

/* ---------- tiny helpers (DOM built with textContent only — no HTML injection) ---------- */
const $ = (sel) => document.querySelector(sel);
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2600);
}
const fmtDate = (d) => (d ? new Date(d).toLocaleString() : '—');
const initials = (n) => n.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

let token = sessionStorage.getItem('adminToken');

async function api(method, url, body, isForm) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body && !isForm ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401 && url !== '/admin/login') {
    signOut();
    throw new Error('Session expired');
  }
  if (!res.ok) throw new Error((data && data.message) || `Request failed (${res.status})`);
  return data;
}

/* ---------------------------------- auth ---------------------------------- */
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-error').textContent = '';
  try {
    const r = await api('POST', '/admin/login', { pin: $('#login-pin').value });
    token = r.token;
    sessionStorage.setItem('adminToken', token);
    $('#login-pin').value = '';
    showApp();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});

function signOut() {
  if (token) fetch('/admin/logout', { method: 'POST', headers: { authorization: `Bearer ${token}` } }).catch(() => {});
  token = null;
  sessionStorage.removeItem('adminToken');
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
}
$('#logout').addEventListener('click', signOut);

// Auto sign-out after 15 minutes of inactivity.
let idleTimer;
function bumpIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => token && signOut(), 15 * 60 * 1000);
}
['click', 'keydown'].forEach((ev) => document.addEventListener(ev, bumpIdle));

/* ---------------------------------- tabs ---------------------------------- */
let currentTab = 'users';
document.querySelectorAll('.tab').forEach((b) =>
  b.addEventListener('click', () => {
    currentTab = b.dataset.tab;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
    ['users', 'orgs', 'groups', 'audit'].forEach((t) => ($(`#tab-${t}`).hidden = t !== currentTab));
    refresh();
  }),
);
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

let orgs = [];
let users = [];

async function showApp() {
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  bumpIdle();
  await refresh();
}

async function refresh() {
  try {
    const ov = await api('GET', '/admin/overview');
    $('#app-name').textContent = `${ov.appName} · Admin`;
    document.title = `${ov.appName} Admin`;
    $('#stats').replaceChildren(
      stat(ov.active_users, `active of ${ov.users} users`),
      stat(ov.organisations, 'organisations'),
      stat(ov.groups, 'groups'),
      stat(ov.live_messages, 'live messages'),
      ...(ov.last_reset ? [stat('Reset', `system reset ${fmtDate(ov.last_reset)}`)] : []),
    );
    orgs = await api('GET', '/admin/organisations');
    if (currentTab === 'users') await renderUsers();
    if (currentTab === 'orgs') renderOrgs();
    if (currentTab === 'groups') await renderGroups();
    if (currentTab === 'audit') await renderAudit();
  } catch (err) {
    toast(err.message);
  }
}
const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, n), h('span', {}, label));

/* ---------------------------------- users ---------------------------------- */
async function renderUsers() {
  users = await api('GET', '/admin/users');
  const body = $('#users-body');
  if (!users.length) {
    body.replaceChildren(h('tr', {}, h('td', { colspan: 7, class: 'empty' }, 'No users yet. Create organisations first, then add users.')));
    return;
  }
  body.replaceChildren(
    ...users.map((u) =>
      h(
        'tr',
        {},
        h('td', {}, u.avatarUrl ? h('img', { class: 'avatar', src: u.avatarUrl, alt: '' }) : h('span', { class: 'avatar' }, initials(u.fullName))),
        h('td', {}, u.fullName, u.platform ? h('div', { class: 'muted' }, `${u.platform} · last seen ${fmtDate(u.lastSeen)}`) : null),
        h('td', {}, u.phone),
        h('td', {}, u.designation || '—'),
        h('td', {}, u.organisations.length ? u.organisations.map((o) => h('span', { class: 'badge' }, o.name)) : h('span', { class: 'muted' }, 'none')),
        h(
          'td',
          {},
          h('span', { class: `badge ${u.status === 'active' ? 'ok' : 'off'}` }, u.status),
          u.awaitingFirstLogin ? h('span', { class: 'badge warn' }, 'awaiting first login') : null,
          u.locked ? h('span', { class: 'badge off' }, 'locked') : null,
        ),
        h(
          'td',
          { class: 'actions' },
          h('button', { class: 'small', onclick: () => openUserDialog(u) }, 'Edit'),
          h('button', { class: 'small', onclick: () => resetPin(u) }, 'Reset PIN'),
          u.locked ? h('button', { class: 'small', onclick: () => unlock(u) }, 'Unlock') : null,
          h(
            'button',
            { class: 'small', onclick: () => setStatus(u, u.status === 'active' ? 'disabled' : 'active') },
            u.status === 'active' ? 'Disable' : 'Enable',
          ),
          h('button', { class: 'small danger', onclick: () => deleteUser(u) }, 'Delete'),
        ),
      ),
    ),
  );
}

let editing = null;
$('#add-user').addEventListener('click', () => openUserDialog(null));

function openUserDialog(user) {
  editing = user;
  const f = $('#user-form');
  f.reset();
  $('#user-error').textContent = '';
  $('#user-dialog-title').textContent = user ? `Edit ${user.fullName}` : 'Add user';
  if (user) {
    f.fullName.value = user.fullName;
    f.phone.value = user.phone;
    f.designation.value = user.designation || '';
    f.status.value = user.status;
  }
  const selected = new Set((user?.organisations || []).map((o) => o.id));
  $('#user-orgs').replaceChildren(
    ...(orgs.length
      ? orgs.map((o) =>
          h('label', {}, h('input', { type: 'checkbox', value: o.id, checked: selected.has(o.id) }), o.name + (o.active ? '' : ' (disabled)')),
        )
      : [h('span', { class: 'muted' }, 'Create an organisation first.')]),
  );
  $('#user-dialog').showModal();
}

$('#user-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const payload = {
    fullName: f.fullName.value.trim(),
    phone: f.phone.value.trim(),
    designation: f.designation.value.trim() || null,
    status: f.status.value,
    organisationIds: [...document.querySelectorAll('#user-orgs input:checked')].map((i) => i.value),
  };
  try {
    let id;
    let tempPin;
    if (editing) {
      id = (await api('PATCH', `/admin/users/${editing.id}`, payload)).id;
    } else {
      const r = await api('POST', '/admin/users', payload);
      id = r.user.id;
      tempPin = r.temporaryPin;
    }
    const file = f.avatar.files[0];
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      await api('POST', `/admin/users/${id}/avatar`, fd, true);
    }
    $('#user-dialog').close();
    if (tempPin) showPin(payload.fullName, tempPin);
    else toast('Saved');
    refresh();
  } catch (err) {
    $('#user-error').textContent = err.message;
  }
});

function showPin(name, pin) {
  $('#pin-for').textContent = `For ${name}`;
  $('#pin-value').textContent = pin;
  $('#pin-dialog').showModal();
}

async function resetPin(u) {
  if (!confirm(`Reset PIN for ${u.fullName}? They will be signed out and must log in again with a new temporary PIN (on any phone).`)) return;
  try {
    const r = await api('POST', `/admin/users/${u.id}/reset-pin`);
    showPin(u.fullName, r.temporaryPin);
    refresh();
  } catch (err) {
    toast(err.message);
  }
}
async function unlock(u) {
  await api('POST', `/admin/users/${u.id}/unlock`).catch((e) => toast(e.message));
  refresh();
}
async function setStatus(u, status) {
  await api('PATCH', `/admin/users/${u.id}`, { status }).catch((e) => toast(e.message));
  refresh();
}
async function deleteUser(u) {
  if (!confirm(`Permanently delete ${u.fullName}? Their messages and files are deleted too.`)) return;
  await api('DELETE', `/admin/users/${u.id}`).catch((e) => toast(e.message));
  refresh();
}

/* ---------------------------------- organisations ---------------------------------- */
function renderOrgs() {
  const body = $('#orgs-body');
  if (!orgs.length) {
    body.replaceChildren(h('tr', {}, h('td', { colspan: 4, class: 'empty' }, 'No organisations yet.')));
    return;
  }
  body.replaceChildren(
    ...orgs.map((o) =>
      h(
        'tr',
        {},
        h('td', {}, o.name),
        h('td', {}, o.members),
        h('td', {}, h('span', { class: `badge ${o.active ? 'ok' : 'off'}` }, o.active ? 'active' : 'disabled')),
        h(
          'td',
          { class: 'actions' },
          h('button', { class: 'small', onclick: () => renameOrg(o) }, 'Rename'),
          h('button', { class: 'small', onclick: () => toggleOrg(o) }, o.active ? 'Disable' : 'Enable'),
          h('button', { class: 'small danger', onclick: () => deleteOrg(o) }, 'Delete'),
        ),
      ),
    ),
  );
}
$('#org-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('POST', '/admin/organisations', { name: $('#org-name').value.trim() });
    $('#org-name').value = '';
    refresh();
  } catch (err) {
    toast(err.message);
  }
});
async function renameOrg(o) {
  const name = prompt('New name', o.name);
  if (!name || name === o.name) return;
  await api('PATCH', `/admin/organisations/${o.id}`, { name }).catch((e) => toast(e.message));
  refresh();
}
async function toggleOrg(o) {
  await api('PATCH', `/admin/organisations/${o.id}`, { active: !o.active }).catch((e) => toast(e.message));
  refresh();
}
async function deleteOrg(o) {
  if (!confirm(`Delete organisation "${o.name}"? Users lose access to people they only shared through it.`)) return;
  await api('DELETE', `/admin/organisations/${o.id}`).catch((e) => toast(e.message));
  refresh();
}

/* ---------------------------------- groups ---------------------------------- */
const EXPIRY = { '24h': '24 hours', seen: 'After seen', '1w': '1 week', lifetime: 'Lifetime' };
async function renderGroups() {
  const groups = await api('GET', '/admin/groups');
  const list = $('#groups-list');
  if (!groups.length) {
    list.replaceChildren(h('div', { class: 'empty' }, 'No groups yet.'));
    return;
  }
  list.replaceChildren(
    ...groups.map((g) =>
      h(
        'div',
        { class: 'group' },
        h(
          'div',
          { class: 'group-head' },
          h(
            'div',
            {},
            h('strong', {}, g.name),
            ' ',
            h('span', { class: `badge ${g.disabled ? 'off' : 'ok'}` }, g.disabled ? 'disabled' : 'active'),
            h('span', { class: 'badge' }, `disappear: ${EXPIRY[g.expiryMode]}`),
            h('div', { class: 'muted' }, `Created by ${g.createdBy || 'deleted user'} · ${fmtDate(g.createdAt)}`),
          ),
          h(
            'div',
            {},
            h('button', { class: 'small', onclick: () => toggleGroup(g) }, g.disabled ? 'Enable' : 'Disable'),
            ' ',
            h('button', { class: 'small danger', onclick: () => deleteGroup(g) }, 'Delete'),
          ),
        ),
        h(
          'div',
          { class: 'members' },
          g.members.map((m) =>
            h(
              'span',
              { class: 'member' },
              m.fullName + (m.role === 'admin' ? ' (admin)' : ''),
              h('button', { title: 'Remove from group', onclick: () => removeMember(g, m) }, '×'),
            ),
          ),
        ),
      ),
    ),
  );
}
async function toggleGroup(g) {
  await api('PATCH', `/admin/groups/${g.id}`, { disabled: !g.disabled }).catch((e) => toast(e.message));
  refresh();
}
async function deleteGroup(g) {
  if (!confirm(`Delete group "${g.name}" and all of its messages and files?`)) return;
  await api('DELETE', `/admin/groups/${g.id}`).catch((e) => toast(e.message));
  refresh();
}
async function removeMember(g, m) {
  if (!confirm(`Remove ${m.fullName} from "${g.name}"?`)) return;
  await api('DELETE', `/admin/groups/${g.id}/members/${m.id}`).catch((e) => toast(e.message));
  refresh();
}

/* ---------------------------------- audit ---------------------------------- */
async function renderAudit() {
  const rows = await api('GET', '/admin/audit?limit=200');
  const names = new Map(users.map((u) => [u.id, u.fullName]));
  const actor = (a) => (a.startsWith('user:') ? names.get(a.slice(5)) || 'deleted user' : a);
  $('#audit-body').replaceChildren(
    ...(rows.length
      ? rows.map((r) => h('tr', {}, h('td', {}, fmtDate(r.at)), h('td', {}, actor(r.actor)), h('td', {}, r.event)))
      : [h('tr', {}, h('td', { colspan: 3, class: 'empty' }, 'No activity.'))]),
  );
}

if (token) showApp();
