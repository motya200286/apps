(function(){
'use strict';

/* ================= БАЗА ================= */
const $ = id => document.getElementById(id);
const Cap = window.Capacitor;
const PL = (Cap && Cap.Plugins) || {};
let _idn;
function IDN(){
  if (_idn !== undefined) return _idn; let I = null;
  try { if (Cap && Cap.registerPlugin) I = Cap.registerPlugin('AppIdentity'); } catch(e){}
  if (!I && Cap && Cap.Plugins && Cap.Plugins.AppIdentity) I = Cap.Plugins.AppIdentity;
  if (!I && Cap && typeof Cap.nativePromise === 'function') I = new Proxy({}, { get: (_, m) => (typeof m === 'string' && m !== 'then') ? (o => Cap.nativePromise('AppIdentity', m, o || {})) : undefined });
  return (_idn = I);
}
/* ================= ХРАНИЛИЩЕ ТОКЕНОВ В ПАМЯТИ УСТРОЙСТВА ================= */
const VAULT = 'vkd_vault.json';
const vaultOn = () => { try { const st = JSON.parse(localStorage.getItem('vkd_settings') || '{}'); return st.vault !== false; } catch(e){ return true; } };
let vaultTm = 0;
function vaultSave(){
  if ((!PL.Filesystem && !IDN()) || !vaultOn()) return; clearTimeout(vaultTm);
  vaultTm = setTimeout(() => {
    try {
      const data = JSON.stringify({ v: 1, t: Date.now(), cur: +localStorage.getItem('vkd_cur') || 0, accounts: (JSON.parse(localStorage.getItem('vkd_accounts') || '[]')).filter(a => a.token).map(a => ({ id: a.id, name: a.name, photo: a.photo, token: a.token, added: a.added })), gh: (JSON.parse(localStorage.getItem('vkd_settings') || '{}')).ghToken || '' });
      if (PL.Filesystem) PL.Filesystem.writeFile({ path: VAULT, data, directory: 'DATA', encoding: 'utf8' }).catch(() => {});
      try { const I = IDN(); if (I && I.vaultWrite) I.vaultWrite({ data }).catch(() => {}); } catch(e){}
    } catch(e){}
  }, 400);
}
async function vaultRestore(){
  if (!PL.Filesystem && !IDN()) return;
  try {
    let raw = '';
    try { const r = await Promise.race([PL.Filesystem.readFile({ path: VAULT, directory: 'DATA', encoding: 'utf8' }), new Promise((_, rej) => setTimeout(rej, 1500))]); raw = r.data; } catch(e){}
    if (!raw){ try { const I = IDN(); if (I && I.vaultRead){ const r2 = await Promise.race([I.vaultRead(), new Promise((_, rej) => setTimeout(rej, 6000))]); raw = (r2 && r2.data) || ''; } } catch(e){} }
    if (!raw) return;
    const v = JSON.parse(raw); if (!v || !v.accounts) return;
    const cur = JSON.parse(localStorage.getItem('vkd_accounts') || '[]');
    if (!cur.some(a => a.token) && v.accounts.length){ localStorage.setItem('vkd_accounts', JSON.stringify(v.accounts)); localStorage.setItem('vkd_cur', v.cur || v.accounts[0].id); }
    const st = JSON.parse(localStorage.getItem('vkd_settings') || '{}');
    if (!st.ghToken && v.gh){ st.ghToken = v.gh; localStorage.setItem('vkd_settings', JSON.stringify(st)); }
  } catch(e){}
}

const API = 'https://api.vk.com/method/', V = '5.199';
const INIT_RENDER = 50, STEP_RENDER = 40, CACHE_MAX = 3000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ic = (n, cls) => `<svg class="i${cls ? ' ' + cls : ''}"><use href="#i-${n}"/></svg>`;

let accounts = [], acc = null, token = '', me = 0, started = false;
let dialogs = [], dmap = {}, names = {}, avatars = {}, homeFriends = [];
let filter = 'all', screen = '', globalSearchActive = false, pinnedChats = {};
let accGen = 0, dlgLoaded = false, autoTimer = null, lpGen = 0, lpTimer = null, hiddenAt = 0, appActive = true;

// чат
let curChat = null, chatAll = [], renderStart = 0, chatComplete = false, chatTotal = 0;
let loadingOlder = false, loadingNewer = false, jumpMode = false, jumpAtEnd = false, chatGen = 0, saveTimer = null, syncTimer = null;

/* ================= НАСТРОЙКИ ================= */
const PRESETS = [
  ['#4b73c9','Синий'],['#6d5efc','Аврора'],['#2f6bff','Сапфир'],['#0ea5a4','Лагуна'],['#16a34a','Изумруд'],
  ['#c9973a','Шампань'],['#e0245e','Рубин'],['#8b5cf6','Аметист'],['#3f3f46','Графит']
];
const APP_BUILD = 0;
const defaults = { themeMode:'manual', oled:false, chatBg:'plain', bubStyle:'grad', bubbleR:20, msgFs:16, dens:'std', avSize:54, pvLines:1, readMode:false, markRead:false, haptic:true, appIcon:'default', appName:'', secure:false, cover:false, qhShake:false, blurPv:false, notifMode:'all', ghToken:'', dark:false, acc:'#4b73c9', font:16, notif:false, auto:true, bio:false, relock:false, vkDot:true, noTrace:true, autoLockMins:0, autoLockSecs:null, neutral:'off', neutralOnStart:true, qhTap:false, qhFlip:false, animStickers:true };
let settings = { ...defaults };
let activityTimer = null, lastActivityAt = Date.now();
function loadPins(){ try { pinnedChats = JSON.parse(localStorage.getItem('vkd_pins:' + me) || '{}'); } catch(e){ pinnedChats = {}; } }
function savePins(){ localStorage.setItem('vkd_pins:' + me, JSON.stringify(pinnedChats)); }
function togglePin(peer){ pinnedChats[peer] = !pinnedChats[peer]; if (!pinnedChats[peer]) delete pinnedChats[peer]; savePins(); dialogs.sort((a,b) => (+!!pinnedChats[b.peer] - +!!pinnedChats[a.peer]) || (b.date - a.date)); renderDialogs(); renderHome(); toast(pinnedChats[peer] ? 'Чат закреплён' : 'Чат откреплён'); }
function loadSettings(){
  try { const s = localStorage.getItem('vkd_settings'); if (s) settings = { ...defaults, ...JSON.parse(s) }; } catch(e){}
  if (settings.acc === '#3e88ec' || settings.acc === '#6d5efc') settings.acc = '#4b73c9';
  if (!settings.m47){ settings.m47 = true; settings.hero = null; settings.cover = false; settings.blurPv = false; if (settings.autoLockSecs == null) settings.autoLockSecs = (settings.autoLockMins || 0) * 60; try { localStorage.setItem('vkd_settings', JSON.stringify(settings)); } catch(e){} }
  applySettings();
}
function saveSettings(){ localStorage.setItem('vkd_settings', JSON.stringify(settings)); applySettings(); vaultSave(); }
function applySettings(){
  const r = document.documentElement;
  r.style.setProperty('--acc', settings.acc);
  r.style.setProperty('--fs', settings.font + 'px');
  applyLook();
  statusBar();
}
function statusBar(dark){
  if (!PL.StatusBar) return;
  const lockOn = !$('lock').classList.contains('hidden');
  const d = dark != null ? dark : (lockOn || isDarkNow());
  const color = dark != null ? '#000000' : (lockOn ? '#07060b' : (isDarkNow() ? (settings.oled ? '#000000' : '#08070c') : '#f4f3f8'));
  try { PL.StatusBar.setBackgroundColor({ color }); PL.StatusBar.setStyle({ style: d ? 'DARK' : 'LIGHT' }); } catch(e){}
}

/* ================= УТИЛИТЫ ================= */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decoder = document.createElement('textarea');
function decode(s){ decoder.innerHTML = String(s || '').replace(/<br\s*\/?>/gi, '\n'); return decoder.value; }
const p2 = x => (x < 10 ? '0' : '') + x;
const MONTHS = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const MONTHS_N = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const WD = ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
function fmtTime(ts){ const d = new Date(ts * 1000); return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
function fmtList(ts){
  if (!ts) return '';
  const d = new Date(ts * 1000), n = new Date();
  if (d.toDateString() === n.toDateString()) return fmtTime(ts);
  const diff = (n - d) / 864e5;
  if (diff < 6) return WD[d.getDay()];
  if (d.getFullYear() === n.getFullYear()) return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3);
  return p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2);
}
function dayKey(ts){ const d = new Date(ts * 1000); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
function dayLabel(ts){
  const d = new Date(ts * 1000), n = new Date(), y = new Date(Date.now() - 864e5);
  if (d.toDateString() === n.toDateString()) return 'Сегодня';
  if (d.toDateString() === y.toDateString()) return 'Вчера';
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() !== n.getFullYear() ? ' ' + d.getFullYear() : '');
}
function fmtDur(s){ s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + p2(m) : m) + ':' + p2(s % 60); }
function fmtSize(b){ if (b < 1024) return b + ' Б'; if (b < 1048576) return Math.round(b / 1024) + ' КБ'; return (b / 1048576).toFixed(1).replace('.', ',') + ' МБ'; }
function plural(n, a, b, c){ n = Math.abs(n) % 100; const n1 = n % 10; if (n > 10 && n < 20) return c; if (n1 > 1 && n1 < 5) return b; if (n1 === 1) return a; return c; }
const COLORS = ['#f0506e','#f08a24','#5a62f5','#20a86b','#0fa3a3','#2b8ff0','#b84ee8'];
const userColor = id => COLORS[Math.abs(id) % 7];
function avatarHTML(id, name, photo, size){
  const inner = photo ? `<img src="${esc(photo)}" loading="lazy" decoding="async" alt="">` : esc((name || '?').trim().charAt(0).toUpperCase() || '?');
  return `<div class="av c${Math.abs(id || 0) % 7}${size ? ' ' + size : ''}">${inner}</div>`;
}
let toastT = null;
function toast(t){ const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); }
function linkify(s){
  return s
    .replace(/\[(?:id|club|public)(\d+)\|([^\]]+)\]/g, '<span class="mention">$2</span>')
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"»])/g, '<a data-act="url" data-url="$1">$1</a>');
}

/* ================= ХРАНИЛИЩЕ (IndexedDB) ================= */
const DB = {
  _p: null,
  open(){
    return this._p || (this._p = new Promise((res, rej) => {
      const r = indexedDB.open('vkd', 1);
      r.onupgradeneeded = () => { const db = r.result; db.createObjectStore('chats', { keyPath:'k' }); db.createObjectStore('kv', { keyPath:'k' }); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
  },
  async run(store, mode, fn){
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode), req = fn(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  get(s, k){ return this.run(s, 'readonly', st => st.get(k)).catch(() => null); },
  put(s, v){ return this.run(s, 'readwrite', st => st.put(v)).catch(() => {}); },
  del(s, k){ return this.run(s, 'readwrite', st => st.delete(k)).catch(() => {}); },
  keys(s, prefix){ return this.run(s, 'readonly', st => st.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff'))).catch(() => []); },
  delPrefix(s, prefix){ return this.run(s, 'readwrite', st => st.delete(IDBKeyRange.bound(prefix, prefix + '\uffff'))).catch(() => {}); }
};
const ck = peer => me + ':' + peer;

/* ================= API ================= */
function jsonp(url){
  return new Promise((res, rej) => {
    const cb = 'vkcb' + Date.now() + Math.floor(Math.random() * 1e6), s = document.createElement('script');
    const t = setTimeout(() => { done(); rej(new Error('Таймаут')); }, 20000);
    function done(){ clearTimeout(t); delete window[cb]; s.remove(); }
    window[cb] = d => { done(); res(d); };
    s.onerror = () => { done(); rej(new Error('Нет связи')); };
    s.src = url + '&callback=' + cb;
    document.head.appendChild(s);
  });
}
// Запрещены только методы, которые меняют доступ к аккаунту
const READ_ONLY = /^(?!(account|auth|secure|apps|oauth)\.)[a-zA-Z]+\.[a-zA-Z]+$/;
async function api(method, params = {}, tries = 0){
  if (!READ_ONLY.test(method)) throw { error_code: -1, error_msg: 'Метод ' + method + ' запрещён' };
  const q = new URLSearchParams({ ...params, access_token: token, v: V }).toString();
  const url = API + method + '?' + q;
  let d;
  try { const r = await fetch(url); d = await r.json(); }
  catch(e){ d = await jsonp(url); }
  if (d && d.error){
    if ((d.error.error_code === 6 || d.error.error_code === 10) && tries < 4){ await sleep(400 * (tries + 1)); return api(method, params, tries + 1); }
    if (d.error.error_code === 5 && acc && token === acc.token) verifySession();
    throw d.error;
  }
  return d.response;
}
function ingest(r){
  (r.profiles || []).forEach(p => { names[p.id] = ((p.first_name || '') + ' ' + (p.last_name || '')).trim(); if (p.photo_100) avatars[p.id] = p.photo_100; });
  (r.groups || []).forEach(g => { names[-g.id] = g.name; if (g.photo_100) avatars[-g.id] = g.photo_100; });
  saveNames();
}
let namesTimer = null;
function saveNames(){ clearTimeout(namesTimer); namesTimer = setTimeout(() => DB.put('kv', { k:'names:' + me, names, avatars }), 1500); }
const firstName = id => (names[id] || '').split(' ')[0];

/* ================= АККАУНТЫ ================= */
function loadAccounts(){
  try { accounts = JSON.parse(localStorage.getItem('vkd_accounts') || '[]'); } catch(e){ accounts = []; }
  const oldTok = localStorage.getItem('vkd_token');
  if (oldTok && !accounts.some(a => a.token === oldTok)){
    accounts.push({ id: +localStorage.getItem('vkd_me') || 0, name:'', photo:'', token: oldTok, added: Date.now() });
    localStorage.setItem('vkd_cur', +localStorage.getItem('vkd_me') || 0);
  }
  localStorage.removeItem('vkd_token');
  saveAccounts();
  const cur = +localStorage.getItem('vkd_cur');
  acc = accounts.find(a => a.id === cur && a.token) || accounts.find(a => a.token && !a.expired) || null;
  if (acc && acc.expired) acc.expired = false;
}
function saveAccounts(){ localStorage.setItem('vkd_accounts', JSON.stringify(accounts)); vaultSave(); try { DB.put('kv', { k: 'accbak', accounts: accounts.filter(a => a.token), cur: +localStorage.getItem('vkd_cur') || 0 }); } catch(e){} }
function accCard(a, inSheet){
  const isCur = acc && a.id === acc.id;
  const sub = a.expired ? '<span style="color:var(--bad)">Токен устарел — войдите заново</span>' : isCur ? '<span class="cur">Текущий аккаунт</span>' : 'id' + a.id;
  return `<div class="acc-card tap" data-acc="${a.id}">
    ${avatarHTML(a.id, a.name || 'VK', a.photo)}
    <div class="nm"><b>${esc(a.name || 'Аккаунт id' + a.id)}</b><small>${sub}</small><small class="acc-cache" data-cache="${a.id}"></small></div>
    ${inSheet && isCur ? '' : `<button class="x" data-rm="${a.id}">${ic('x')}</button>`}
    ${isCur && inSheet ? `<span class="go">${ic('check')}</span>` : ''}
  </div>`;
}
async function fillAccCache(){ for (const el of document.querySelectorAll('[data-cache]')){ const k = await DB.keys('chats', el.dataset.cache + ':'); el.textContent = k.length ? ' · в кэше ' + k.length + ' ' + plural(k.length, 'чат', 'чата', 'чатов') : ''; } }
function renderSaved(){
  const has = accounts.length > 0;
  $('saved-wrap').classList.toggle('hidden', !has);
  $('add-label').textContent = has ? 'Добавить аккаунт' : 'Войти по токену';
  $('saved-list').innerHTML = accounts.map(a => accCard(a, false)).join('');
  $('sheet-list').innerHTML = accounts.map(a => accCard(a, true)).join('');
  fillAccCache();
}
async function removeAccount(id){
  const a = accounts.find(x => x.id === id); if (!a) return;
  if (!confirm('Удалить аккаунт «' + (a.name || id) + '» с устройства? Сохранённые чаты тоже будут удалены.')) return;
  accounts = accounts.filter(x => x.id !== id); saveAccounts();
  await DB.delPrefix('chats', id + ':'); await DB.delPrefix('kv', 'dlg:' + id); await DB.del('kv', 'names:' + id);
  if (acc && acc.id === id){ acc = null; stopAll(); localStorage.removeItem('vkd_cur'); showLogin(); }
  renderSaved();
}
async function addAccount(raw){
  const m = raw.match(/access_token=([^&\s#]+)/) || raw.match(/^([A-Za-z0-9._\-]{20,})$/);
  if (!m){ $('lerr').textContent = 'Не удалось найти токен в ссылке'; return; }
  const prevTok = token; token = m[1];
  $('go').disabled = true; $('go').textContent = 'Проверяем…';
  try {
    const u = (await api('users.get', { fields:'photo_200' }))[0];
    const a = { id:u.id, name:(u.first_name + ' ' + u.last_name).trim(), photo:u.photo_200 || '', token:m[1], added:Date.now() };
    accounts = accounts.filter(x => x.id !== a.id); accounts.unshift(a); saveAccounts();
    $('link').value = ''; $('lerr').textContent = '';
    switchTo(a);
  } catch(e){
    token = prevTok;
    $('lerr').textContent = 'Ошибка: ' + (e.error_msg || e.message || 'проверьте интернет');
  } finally { $('go').disabled = false; $('go').textContent = 'Войти'; }
}
function switchTo(a){
  stopAll();
  acc = a; token = a.token; me = a.id;
  localStorage.setItem('vkd_cur', a.id);
  dialogs = []; dmap = {}; names = {}; avatars = {}; curChat = null;
  closeSheet(); closePanel('settings-panel');
  startApp();
}
function stopAll(){ clearInterval(autoTimer); lpGen++; accGen++; dlgLoaded = false; clearTimeout(lpTimer); stopVoice(); }
function sessionExpired(){
  if (!acc) return;
  acc.expired = true; saveAccounts(); stopAll();
  const a = acc; acc = null; localStorage.removeItem('vkd_cur');
  showLogin(); $('lerr').textContent = 'Сессия «' + (a.name || a.id) + '» истекла. Вставьте новый токен.';
}

/* ================= НАВИГАЦИЯ ================= */
function show(id, back){
  ['login','home','main','chat'].forEach(s => { if (s !== id) $(s).classList.add('hidden'); });
  const el = $(id); el.classList.remove('hidden','enter','enter-back');
  void el.offsetWidth; el.classList.add(back ? 'enter-back' : 'enter');
  screen = id;
}
function showLogin(){ renderSaved(); $('login-back').classList.toggle('hidden', !acc); show('login'); }
function openPanel(id){ $(id).classList.add('open'); if (id === 'settings-panel') renderSettings(); if (id === 'account-stats-panel') openAccountStats(); if (id === 'friends-panel') openFriends(); if (id === 'media-library-panel') openMediaLibrary(); if (id === 'today-panel') openToday(); if (id === 'compare-panel') openCompare(); if (id === 'customization-panel') openCustomization(); }
function closePanel(id){ $(id).classList.remove('open'); }
const isOpen = id => $(id).classList.contains('open');
function openSheet(){ renderSaved(); $('backdrop').classList.add('open'); $('acc-sheet').classList.add('open'); }
function closeSheet(){ $('backdrop').classList.remove('open'); $('acc-sheet').classList.remove('open'); }
let goBack = function(){
  if (!$('vplayer').classList.contains('hidden')) return closeVideoFull();
  if (!$('viewer').classList.contains('hidden')) return closeViewer();
  if (!$('lock').classList.contains('hidden')){ if (lockMode !== 'unlock') hideLock(); else if (PL.App) PL.App.minimizeApp ? PL.App.minimizeApp() : PL.App.exitApp(); return; }
  if ($('acc-sheet').classList.contains('open')) return closeSheet();
  if (isOpen('att-panel')) return closePanel('att-panel');
  if (isOpen('chat-info-panel')) return closePanel('chat-info-panel');
  if (isOpen('profile-panel')) return closePanel('profile-panel');
  if (isOpen('account-stats-panel')) return closePanel('account-stats-panel');
  if (isOpen('media-library-panel')) return closePanel('media-library-panel');
  if (isOpen('settings-panel')) return closePanel('settings-panel');
  if ($('chat-search').classList.contains('open')) return toggleSearch(false);
  if (screen === 'chat') return leaveChat();
  if (screen === 'main') return show('home', true);
  if (screen === 'login' && acc) return show('home', true);
  if (PL.App){ if (PL.App.minimizeApp) PL.App.minimizeApp(); else PL.App.exitApp(); }
};

/* ================= БЛОКИРОВКА ================= */
let lockMode = 'unlock', pinBuf = '', pinFirst = '', afterPinSet = null, pinKey = 'vkd_pin';
const savedPin = () => localStorage.getItem('vkd_pin') || '';
function showLock(mode){
  lockMode = mode || 'unlock'; pinBuf = ''; dots();
  $('lock').classList.remove('hidden');
  $('lock-title').textContent = lockMode === 'unlock' ? 'Введите ПИН-код' : lockMode === 'set1' ? 'Придумайте ПИН-код' : 'Повторите ПИН-код';
  $('lock-sub').textContent = lockMode === 'unlock' ? (acc && acc.name ? acc.name : '') : '4 цифры';
  $('lock-cancel').classList.toggle('hidden', lockMode === 'unlock');
  const bioOk = lockMode === 'unlock' && settings.bio && !!PL.NativeBiometric;
  $('pk-bio').style.visibility = bioOk ? 'visible' : 'hidden';
  statusBar();
  if (bioOk) setTimeout(tryBio, 350);
}
function hideLock(){ $('lock').classList.add('hidden'); statusBar(); }
function dots(){ document.querySelectorAll('.pin-dot').forEach((d, i) => d.classList.toggle('on', i < pinBuf.length)); }
function shake(){ const d = $('pin-dots'); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); if (navigator.vibrate) navigator.vibrate(120); }
function pressPin(k){
  if (k === 'bio') return tryBio();
  if (k === 'del'){ pinBuf = pinBuf.slice(0, -1); return dots(); }
  if (pinBuf.length >= 4) return;
  pinBuf += k; dots();
  if (pinBuf.length < 4) return;
  setTimeout(() => {
    if (lockMode === 'unlock'){
      if (pinBuf === savedPin()) unlock();
      else { shake(); $('lock-sub').textContent = 'Неверный ПИН-код'; pinBuf = ''; dots(); }
    } else if (lockMode === 'set1'){ pinFirst = pinBuf; showLock('set2'); }
    else {
      if (pinBuf === pinFirst){ localStorage.setItem(pinKey, pinBuf); pinKey = 'vkd_pin'; hideLock(); toast('ПИН-код установлен'); renderSettings(); if (afterPinSet){ const f = afterPinSet; afterPinSet = null; f(); } }
      else { shake(); pinFirst = ''; setTimeout(() => { showLock('set1'); $('lock-sub').textContent = 'Коды не совпали, попробуйте ещё раз'; }, 300); }
    }
  }, 120);
}
function unlock(){ hideLock(); if (!started) boot2(); }
async function bioAvailable(){
  if (!PL.NativeBiometric) return { ok:false, why:'Модуль отпечатка не найден в сборке' };
  try { const r = await PL.NativeBiometric.isAvailable(); return r.isAvailable ? { ok:true } : { ok:false, why:'На устройстве не настроен отпечаток пальца' }; }
  catch(e){ return { ok:false, why:'Отпечаток недоступен на этом устройстве' }; }
}
async function tryBio(){
  const av = await bioAvailable();
  if (!av.ok){ toast(av.why); return false; }
  try {
    await PL.NativeBiometric.verifyIdentity({ reason:'Вход в Диалоги', title:'Вход в Диалоги', subtitle:'Приложите палец к сканеру', description:'', negativeButtonText:'Ввести ПИН-код', maxAttempts:5 });
    if (lockMode === 'unlock' && !$('lock').classList.contains('hidden')) unlock();
    return true;
  } catch(e){ return false; }
}

/* ================= ЗАПУСК ================= */
function startApp(){
  started = true; loadLR(); loadPins();
  loadDialogsFromCache().then(() => { renderHome(); renderDialogs(); });
  show('home'); renderHome();
  loadDialogs(); refreshProfile(); loadHomeFriends(); startLongPoll();
  clearInterval(autoTimer);
  if (settings.auto) autoTimer = setInterval(() => { if (appActive) loadDialogs(true); }, 30000);
}
async function loadHomeFriends(){
  try {
    const r = await api('friends.get', { count: 24, fields:'photo_100,online,last_seen' });
    homeFriends = (r && r.items) || [];
    ingest({ profiles: homeFriends });
    renderHome();
  } catch(e){ homeFriends = []; renderHome(); }
}
async function refreshProfile(){
  try {
    const u = (await api('users.get', { fields:'photo_200' }))[0];
    acc.name = (u.first_name + ' ' + u.last_name).trim(); acc.photo = u.photo_200 || ''; acc.id = u.id;
    if (me !== u.id){ me = u.id; loadLR(); }
    localStorage.setItem('vkd_cur', u.id);
    const i = accounts.findIndex(a => a.token === acc.token); if (i >= 0) accounts[i] = acc; saveAccounts(); renderHome();
  } catch(e){}
}

/* ================= ДИАЛОГИ ================= */
const ATT_LABEL = { photo:'Фотография', video:'Видео', audio:'Аудиозапись', audio_message:'Голосовое сообщение', video_message:'Видеосообщение', doc:'Документ', sticker:'Стикер', wall:'Запись на стене', wall_reply:'Комментарий', link:'Ссылка', gift:'Подарок', poll:'Опрос', graffiti:'Граффити', market:'Товар', call:'Звонок', story:'История', article:'Статья', podcast:'Подкаст' };
function preview(m){
  if (!m) return '';
  if (m.text) return m.text.replace(/\[(?:id|club|public)\d+\|([^\]]+)\]/g, '$1');
  if (m.attachments && m.attachments.length) return ATT_LABEL[m.attachments[0].type] || 'Вложение';
  if (m.fwd_messages && m.fwd_messages.length) return 'Пересланные сообщения';
  if (m.action) return actionText(m);
  return '';
}
function actionText(m){
  const a = m.action, who = firstName(m.from_id) || (m.from_id === me ? 'Вы' : 'Участник');
  const t = { chat_create:'создал(а) беседу', chat_title_update:'изменил(а) название беседы' + (a.text ? ' на «' + a.text + '»' : ''), chat_photo_update:'обновил(а) фото беседы', chat_photo_remove:'удалил(а) фото беседы',
    chat_invite_user: a.member_id === m.from_id ? 'вернулся(-ась) в беседу' : 'пригласил(а) ' + (names[a.member_id] || 'участника'),
    chat_kick_user: a.member_id === m.from_id ? 'вышел(-ла) из беседы' : 'исключил(а) ' + (names[a.member_id] || 'участника'),
    chat_pin_message:'закрепил(а) сообщение', chat_unpin_message:'открепил(а) сообщение', chat_invite_user_by_link:'присоединился(-ась) по ссылке', chat_screenshot:'сделал(а) скриншот' }[a.type];
  return who + ' ' + (t || 'служебное действие');
}
function buildDialogs(items, P, G){
  return items.map(it => {
    const c = it.conversation, m = it.last_message || {}, peer = c.peer;
    let name = '', photo = '';
    if (peer.type === 'user'){ const p = P[peer.id]; name = p ? (p.first_name + ' ' + p.last_name).trim() : 'Пользователь'; photo = (p && p.photo_100) || ''; }
    else if (peer.type === 'group'){ const g = G[peer.local_id] || G[-peer.id]; name = g ? g.name : 'Сообщество'; photo = (g && g.photo_100) || ''; }
    else if (peer.type === 'chat'){ const cs = c.chat_settings || {}; name = cs.title || 'Беседа'; photo = (cs.photo && (cs.photo.photo_100 || cs.photo.photo_50)) || ''; }
    else name = 'Диалог';
    return { peer: peer.id, type: peer.type, name, photo, vkUnread: c.unread_count || 0, unread: c.unread_count || 0, date: m.date || 0, text: preview(m), out: m.out === 1,
      from: m.from_id || 0, online: peer.type === 'user' && P[peer.id] ? P[peer.id].online : 0, last_seen: peer.type === 'user' && P[peer.id] ? P[peer.id].last_seen : null, outRead: c.out_read || 0, members: (c.chat_settings && c.chat_settings.members_count) || 0, lastId: m.id || 0 };
  });
}
async function loadDialogsFromCache(){
  const [d, n] = await Promise.all([DB.get('kv', 'dlg:' + me), DB.get('kv', 'names:' + me)]);
  if (n){ names = { ...n.names, ...names }; avatars = { ...n.avatars, ...avatars }; }
  if (d && d.dialogs && !dialogs.length){ dialogs = d.dialogs; indexDialogs(); }
}
/* --- локальное прочтение: в ВК ничего не отправляется --- */
let LR = {};
const lrKey = () => 'vkd_lr:' + me;
function loadLR(){ try { LR = JSON.parse(localStorage.getItem(lrKey()) || '{}'); } catch(e){ LR = {}; } }
function saveLR(){ localStorage.setItem(lrKey(), JSON.stringify(LR)); }
function effUnread(d){
  const vk = d.vkUnread != null ? d.vkUnread : (d.unread || 0), r = LR[d.peer];
  if (!vk || !r) return vk;
  if (d.lastId && d.lastId <= r.id) return 0;
  return vk >= r.u ? vk - r.u : vk;
}
function vkMarkRead(peer){
  const d = dmap[peer]; if (!settings.markRead || !d || !d.vkUnread) return;
  d.vkUnread = 0; api('messages.markAsRead', { peer_id: peer, mark_conversation_as_read: 1 }).catch(() => { d.vkUnread = d.vkUnread || 1; });
}
function markLocalRead(peer){
  const d = dmap[peer]; if (!d) return;
  if (settings.markRead && (screen === 'chat' && curChat === peer || dmap[peer])) vkMarkRead(peer);
  const lastIn = chatAll.length && curChat === peer ? chatAll[chatAll.length - 1].id : d.lastId;
  const id = Math.max(d.lastId || 0, lastIn || 0);
  const prev = LR[peer];
  if (prev && prev.id >= id && prev.u === (d.vkUnread || 0)) { d.unread = 0; return; }
  if (!d.vkUnread){ if (prev){ delete LR[peer]; saveLR(); } d.unread = 0; return; }
  LR[peer] = { id, u: d.vkUnread || 0 }; saveLR();
  d.unread = 0;
}
function indexDialogs(){ dialogs.sort((a,b) => (+!!pinnedChats[b.peer] - +!!pinnedChats[a.peer]) || (b.date - a.date)); dmap = {}; dialogs.forEach(d => { if (d.vkUnread == null) d.vkUnread = d.unread || 0; d.unread = effUnread(d); dmap[d.peer] = d; if (!names[d.peer]) names[d.peer] = d.name; if (d.photo && !avatars[d.peer]) avatars[d.peer] = d.photo; }); }
let dlgLoading = false;
async function loadDialogs(silent){
  if (dlgLoading) return; dlgLoading = true;
  if (!silent) $('sub').textContent = 'Обновление…';
  const myGen = accGen;
  try {
    let all = [], P = {}, G = {}, offset = 0, total = 0;
    do {
      const r = await api('messages.getConversations', { count:200, offset, extended:1, fields:'photo_100,online,last_seen' });
      if (myGen !== accGen) return;
      (r.profiles || []).forEach(p => { P[p.id] = p; });
      (r.groups || []).forEach(g => { G[g.id] = g; });
      ingest(r);
      all = all.concat(r.items); total = r.count; offset += 200;
      if (offset === 200){ dialogs = buildDialogs(all, P, G); indexDialogs(); renderDialogs(); renderHome(); }
    } while (all.length < total && all.length < 400);
    dialogs = buildDialogs(all, P, G); indexDialogs();
    renderDialogs(); renderHome();
    dlgLoaded = true;
    DB.put('kv', { k:'dlg:' + me, dialogs, ts: Date.now() });
  } catch(e){ if (!silent) $('sub').textContent = 'Нет связи — показаны сохранённые'; }
  finally { dlgLoading = false; updateSub(); }
}
function updateSub(){
  if (!dialogs.length) return;
  const un = dialogs.filter(d => d.unread).length;
  $('sub').textContent = dialogs.length + ' ' + plural(dialogs.length, 'диалог', 'диалога', 'диалогов') + (un ? ' · ' + un + ' ' + plural(un, 'непрочитанный', 'непрочитанных', 'непрочитанных') : '');
  $('chip-un').textContent = un ? un : '';
}
function dlgRow(d, i, anim){
  const tick = d.out ? (d.lastId <= d.outRead ? ic('check2') : ic('check')) : '';
  const pre = d.out ? '<b>Вы: </b>' : (d.type === 'chat' && d.from && firstName(d.from) ? '<b>' + esc(firstName(d.from)) + ': </b>' : '');
  return `<div class="dlg${d.unread ? ' un' : ''}${anim ? ' list-in' : ''}${chatColor(d.peer) ? ' cc' : ''}" style="--i:${Math.min(i, 14)};--cc:${chatColor(d.peer) || 'transparent'}" data-peer="${d.peer}">
    ${avatarHTML(d.peer, d.name, d.photo)}
    <div class="inf"><div class="top"><div class="nm">${esc(d.name)}${onlineDot(d)}${IMP && IMP.has(d.peer) ? '<span class="impst">★</span>' : ''}</div><div class="tm">${isMuted(d.peer) ? '<span class="mi">' + ic('bell') + '</span>' : ''}${pinnedChats[d.peer] ? '<span title="Закреплённый чат" style="color:var(--acc);font-size:12px">●</span>' : ''}${tick}${fmtList(d.date)}</div></div>
    <div class="bot"><div class="pv">${(() => { const dr = lsGet('vkd_dr:' + me + ':' + d.peer, ''); return dr && dr.trim() ? '<span class="dr">Черновик:</span> ' + esc(dr.trim().slice(0, 80)) : pre + esc(d.text); })()}</div>${d.unread ? `<div class="badge">${d.unread > 999 ? '999+' : d.unread}</div>` : d.vkUnread && !settings.markRead ? '<i class="vkdot" title="Не прочитано в ВК"></i>' : ''}</div></div>
  </div>`;
}
let listAnimated = false;
function renderDialogs(){
  const box = $('list');
  if (!dialogs.length && dlgLoaded){ box.innerHTML = '<div class="nothing">Диалогов пока нет</div>'; return; }
  if (!dialogs.length){ box.innerHTML = Array.from({ length:8 }, () => '<div class="sk"><div class="a shim"></div><div class="l"><i class="shim"></i><i class="shim"></i></div></div>').join(''); return; }
  const q = $('q').value.toLowerCase().trim();
  const list = dialogs.filter(d =>
    (filter === 'all' || (filter === 'unread' ? d.unread > 0 : d.type === filter)) &&
    (!q || d.name.toLowerCase().includes(q) || d.text.toLowerCase().includes(q)));
  const anim = !listAnimated && screen === 'main';
  if (anim) listAnimated = true;
  box.innerHTML = list.length ? list.map((d, i) => dlgRow(d, i, anim)).join('') : `<div class="nothing">${filter === 'unread' ? 'Все сообщения прочитаны' : 'Ничего не найдено'}</div>`;
  updateSub();
}
function hour(){ const h = new Date().getHours(); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'; }
async function renderHome(){
  if (!acc) return;
  const un = dialogs.filter(d => d.unread), unSum = un.reduce((s, d) => s + d.unread, 0);
  $('hero').innerHTML = `
    <div class="hero-top">
      ${avatarHTML(acc.id, acc.name || 'VK', acc.photo, 's64')}
      <div class="who"><div class="hi">${hour()},</div><div class="nm">${esc((acc.name || 'Аккаунт').split(' ')[0])}</div></div>
      <div class="acc-stack">${accounts.filter(a => !acc || a.id !== acc.id).slice(0, 3).map(a => `<span data-switch="${a.id}" title="${esc(a.name || '')}">${avatarHTML(a.id, a.name || 'VK', a.photo)}</span>`).join('')}</div><button class="sw" data-go="accounts">${ic('swap')}</button>
    </div>
    <div class="stats">
      <div class="stat tap" data-go="unread"><b>${unSum > 999 ? '999+' : unSum}</b><span>${plural(unSum, 'новое', 'новых', 'новых')}</span></div>
      <div class="stat tap" data-go="chats"><b>${dialogs.length}</b><span>${plural(dialogs.length, 'диалог', 'диалога', 'диалогов')}</span></div>
      <div class="stat tap" data-open="media-library"><b id="st-cache">·</b><span>в кэше</span></div>
    </div>`;
  if ($('t-chats')) $('t-chats').textContent = dialogs.length ? dialogs.length + ' ' + plural(dialogs.length, 'диалог', 'диалога', 'диалогов') : 'Загрузка…';
  $('t-unread').textContent = un.length ? un.length + ' ' + plural(un.length, 'чат', 'чата', 'чатов') : 'Всё прочитано';
  $('t-unread-c').textContent = un.length; $('t-unread-c').classList.toggle('hidden', !un.length);
  $('t-accs').textContent = accounts.length + ' ' + plural(accounts.length, 'сохранён', 'сохранено', 'сохранено');
  $('recent').innerHTML = dialogs.slice(0, 12).map(d => `<div class="rc tap${d.unread ? ' un' : ''}" data-peer="${d.peer}">${avatarHTML(d.peer, d.name, d.photo)}<span>${esc(d.name.split(' ')[0])}</span></div>`).join('')
    || Array.from({ length:5 }, () => '<div class="rc"><div class="av shim" style="background:none"></div><span class="shim" style="height:10px;border-radius:5px"></span></div>').join('');
  if (settings.orbit !== false && homeFriends.length && typeof orbitHTML === 'function') $('home-friends').innerHTML = orbitHTML(); else
  $('home-friends').innerHTML = homeFriends.length ? homeFriends.slice(0, 12).map(f => `<div class="rc tap" data-profile="${f.id}" title="${esc(onlineText(f))}">${avatarHTML(f.id, (f.first_name || '') + ' ' + (f.last_name || ''), f.photo_100)}<span>${esc(f.first_name || 'Друг')}${onlineDot(f)}</span></div>`).join('') : '<div class="nothing" style="width:100%">Загрузка друзей…</div>';
  $('home-unread').innerHTML = un.length ? un.slice(0, 5).map((d, i) => dlgRow(d, i, false)).join('')
    : `<div class="empty-nice"><i>${ic('check')}</i>Новых сообщений нет — вы всё прочитали</div>`;
  const keys = await DB.keys('chats', me + ':');
  const el = $('st-cache'); if (el) el.textContent = keys.length;
}

/* ================= ЧАТ ================= */
function onlineText(u){
  if (!u) return '';
  if (+u.online === 1) return 'в сети';
  const ts = u.last_seen && u.last_seen.time;
  return ts ? 'был(а) в сети ' + fmtList(ts) : 'не в сети';
}
function onlineDot(u){ return u && +u.online === 1 ? '<i title="В сети" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--ok);margin-left:5px"></i>' : ''; }
function profileStatus(u){
  if (!u) return '';
  const parts = [];
  if (u.status) parts.push(esc(decode(u.status)));
  const online = onlineText(u); if (online) parts.push(esc(online));
  return parts.join(' · ');
}
function chatSubtitle(d){
  if (!d) return '';
  if (d.type === 'chat') return d.members ? d.members + ' ' + plural(d.members, 'участник', 'участника', 'участников') : 'Беседа';
  if (d.type === 'group') return 'Сообщество';
  return 'Личные сообщения';
}
async function readCachedChats(){
  const keys = await DB.keys('chats', me + ':');
  const out = [];
  for (const k of keys){ const c = await DB.get('chats', k); if (c && c.items) out.push({ peer:+String(k).split(':').pop(), ...c }); }
  return out;
}
function todayHTML(chats){
  const now=new Date(), y=now.getFullYear(), mo=now.getMonth(), da=now.getDate(), items=chats.flatMap(c => (c.items||[]).map(m=>({...m, _peer:c.peer}))).filter(m=>{const d=new Date((m.date||0)*1000);return d.getFullYear()===y&&d.getMonth()===mo&&d.getDate()===da&&!m.action;}).sort((a,b)=>b.date-a.date);
  const by={}; items.forEach(m=>by[m._peer]=(by[m._peer]||0)+1); const summary=Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([id,n])=>`<div class="row"><div class="rl">${esc((dmap[id]&&dmap[id].name)||names[id]||'Чат '+id)}<small>${n} ${plural(n,'сообщение','сообщения','сообщений')}</small></div></div>`).join('');
  const feed=items.slice(0,80).map(m=>`<div class="row"><div class="rl"><b>${esc((dmap[m._peer]&&dmap[m._peer].name)||names[m.from_id]||'Чат')}</b><small>${esc(m.text||preview(m)||'Вложение')} · ${fmtTime(m.date)}</small></div></div>`).join('');
  return `<div class="hero" style="margin-top:0"><div class="who"><div class="hi">${now.toLocaleDateString('ru-RU')}</div><div class="nm">${items.length} сообщений сегодня</div></div></div><div class="label" style="padding-left:20px">По чатам</div><div class="grp">${summary||'<div class="nothing">В кэше нет сообщений за сегодня</div>'}</div><div class="label" style="padding-left:20px">Последние сообщения</div><div class="grp">${feed||'<div class="nothing">Лента пока пуста</div>'}</div>`;
}
async function openToday(){const b=$('today-body');b.innerHTML='<div class="nothing">Считаем…</div>';b.innerHTML=todayHTML(await readCachedChats());}
function rgbHex(v){const a=String(v).match(/\d+(?:\.\d+)?/g);if(!a||a.length<3)return '';return '#'+a.slice(0,3).map(x=>Math.max(0,Math.min(255,Math.round(+x))).toString(16).padStart(2,'0')).join('');}
async function checkUpdates(){ return checkUpdatesNew(false); }
async function openMediaLibrary(){
  const body=$('media-library-body'); body.innerHTML='<div class="nothing">Собираем медиатеку…</div>'; const chats=await readCachedChats(); const items=[];
  chats.forEach(c => (c.items || []).forEach(m => (m.attachments || []).forEach(a => { if (a.type==='photo' && a.photo){ const ph=biggest(a.photo); if (ph && ph.url) items.push({url:ph.url, date:m.date, peer:c.peer}); } })));
  const uniq=[]; const seen=new Set(); items.sort((a,b)=>b.date-a.date).forEach(x=>{ if(!seen.has(x.url)){seen.add(x.url);uniq.push(x);} });
  body.innerHTML = uniq.length ? `<div class="label" style="padding-left:20px">Фото из сохранённых чатов · ${uniq.length}</div><div class="grid">${uniq.slice(0,200).map((x,i)=>`<button class="cell" data-media-url="${esc(x.url)}" title="${esc(fmtList(x.date))}"><img src="${esc(x.url)}" loading="lazy" alt=""></button>`).join('')}</div>` : '<div class="nothing">В кэше пока нет фотографий</div>';
}
async function openChatInfo(){
  if (!curChat) return;
  const body = $('chat-info-body'); body.innerHTML = '<div class="nothing">Загрузка…</div>'; openPanel('chat-info-panel');
  const d = dmap[curChat] || {};
  let members = [];
  if (d.type === 'chat'){
    try {
      const r = await api('messages.getConversationMembers', { peer_id:curChat, extended:1, fields:'photo_100,online,last_seen' });
      ingest(r); members = (r.profiles || []).map(p => p);
      if (!members.length) members = (r.items || []).map(x => ({ id:x.member_id || x.id, first_name:names[x.member_id || x.id] || 'Участник', online:x.online, last_seen:x.last_seen, photo_100:avatars[x.member_id || x.id] || '' }));
    } catch(e){}
  } else {
    const u = await Promise.allSettled([api('users.get', { user_ids:curChat, fields:'photo_100,online,last_seen' })]);
    if (u[0].status === 'fulfilled') members = u[0].value || [];
  }
  const membersHtml = members.length ? members.map(m => `<div class="dlg" data-profile="${m.id}">${avatarHTML(m.id, (m.first_name || '') + ' ' + (m.last_name || ''), m.photo_100)}<div class="inf"><div class="top"><div class="nm">${esc(((m.first_name || '') + ' ' + (m.last_name || '')).trim() || 'Участник')}${onlineDot(m)}</div></div><div class="bot"><div class="pv">${esc(onlineText(m))}</div></div></div></div>`).join('') : '<div class="empty-nice"><i>' + ic('users') + '</i>Список участников недоступен</div>';
  body.innerHTML = `<div class="hero" style="margin-top:0"><div class="hero-top"><div class="who"><div class="hi">${esc(d.type === 'chat' ? 'Беседа' : 'Диалог')}</div><div class="nm">${esc(d.name || 'Чат')}</div></div></div><div style="margin-top:12px;opacity:.85">${chatAll.length} сообщений загружено</div></div>
    <div class="label" style="padding-left:20px">Участники${members.length ? ' · ' + members.length : ''}</div><div class="grp">${membersHtml}</div>
    <div class="grp"><button class="row" data-chat-color="pick"><div class="ri g-pink"><svg class="i"><use href="#i-sparkle"/></svg></div><div class="rl">Цвет чата<small>Акцент в шапке, пузырях и списке</small></div><span class="color-dot" style="background:${chatColor(curChat) || settings.acc}"></span></button><button class="row" data-chat-color="reset"><div class="ri g-gray"><svg class="i"><use href="#i-refresh"/></svg></div><div class="rl">Сбросить цвет чата</div></button></div>
    <div class="grp"><button class="row" data-ci="auto"><div class="ri g-violet">${ic('sparkle')}</div><div class="rl">Подобрать цвет по аватару</div></button><button class="row" data-ci="shortcut"><div class="ri g-blue">${ic('home')}</div><div class="rl">Ярлык чата на рабочий стол</div></button>${curChat > 0 && curChat < 2e9 ? `<button class="row" data-ci="online"><div class="ri g-green">${ic('clock')}</div><div class="rl">История онлайна</div></button>` : ''}</div>
    <div class="label" style="padding-left:20px">Статистика</div>${chatStatsHTML(chatAll)}<div class="pad" style="padding-top:0">${extraStatsHTML(chatAll)}</div>`;
}
async function loadProfile(uid){
  uid = +uid; if (!uid) return;
  const body = $('profile-body');
  body.innerHTML = '<div class="nothing">Загрузка профиля…</div>';
  openPanel('profile-panel');
  try {
    const [ur, fr, ar, wr] = await Promise.allSettled([
      api('users.get', { user_ids: uid, fields:'photo_200,photo_400_orig,status,online,last_seen,city,bdate,sex,site,followers_count,common_count' }),
      api('friends.get', { user_id: uid, count: 12, fields:'photo_100,online,last_seen' }),
      api('photos.getAlbums', { owner_id: uid, count: 20, need_system: 1, photo_sizes: 1 }),
      api('wall.get', { owner_id: uid, count: 10, filter:'owner' })
    ]);
    const u = ur.status === 'fulfilled' && ur.value && ur.value[0] ? ur.value[0] : { id:uid, first_name:names[uid] || 'Пользователь', photo_200:avatars[uid] || '' };
    const friends = fr.status === 'fulfilled' && fr.value ? fr.value.items || [] : [];
    const albums = ar.status === 'fulfilled' && ar.value ? ar.value.items || [] : [];
    const posts = wr.status === 'fulfilled' && wr.value ? wr.value.items || [] : [];
    ingest({ profiles:[u, ...friends] });
    const place = u.city && u.city.title ? 'Город: ' + esc(u.city.title) : '';
    const bdate = u.bdate ? 'День рождения: ' + esc(u.bdate) : '';
    const common = u.common_count != null ? 'Общих друзей: ' + u.common_count : '';
    const info = [place, bdate, common, u.followers_count != null ? 'Подписчиков: ' + u.followers_count : ''].filter(Boolean);
    const friendsHtml = friends.length ? friends.map(f => `<div class="dlg" data-profile="${f.id}">${avatarHTML(f.id, f.first_name + ' ' + f.last_name, f.photo_100)}<div class="inf"><div class="top"><div class="nm">${esc((f.first_name + ' ' + f.last_name).trim())}${onlineDot(f)}</div></div><div class="bot"><div class="pv">${esc(onlineText(f))}</div></div></div></div>`).join('') : '<div class="empty-nice"><i>' + ic('users') + '</i>Список друзей недоступен</div>';
    const albumsHtml = albums.length ? albums.map(a => `<div class="row"><div class="ri g-blue">${ic('photo')}</div><div class="rl">${esc(a.title || 'Альбом')}<small>${a.size || 0} ${plural(a.size || 0, 'фото', 'фотографии', 'фотографий')}</small></div></div>`).join('') : '<div class="empty-nice"><i>' + ic('photo') + '</i>Альбомы недоступны</div>';
    const postsHtml = posts.length ? posts.map(x => `<div class="row" style="display:block"><b>${esc(fmtList(x.date))}</b><small style="display:block;color:var(--text2);margin-top:5px;white-space:pre-wrap">${esc(decode(x.text || 'Запись без текста')).slice(0, 500)}</small></div>`).join('') : '<div class="empty-nice"><i>' + ic('file') + '</i>Записей на стене нет</div>';
    body.innerHTML = `<div class="hero" style="margin-top:0"><div class="hero-top">${avatarHTML(u.id, u.first_name + ' ' + u.last_name, u.photo_200, 's64')}<div class="who"><div class="hi">${esc(onlineText(u))}${onlineDot(u)}</div><div class="nm">${esc((u.first_name + ' ' + u.last_name).trim())}</div></div></div>${u.status ? `<div style="margin-top:14px;opacity:.9">${esc(decode(u.status))}</div>` : ''}</div>
      ${info.length ? `<div class="label" style="padding-left:20px">О пользователе</div><div class="grp">${info.map(x => `<div class="row"><div class="rl">${x}</div></div>`).join('')}</div>` : ''}
      <div class="label" style="padding-left:20px">Друзья</div><div class="grp">${friendsHtml}</div>
      <div class="label" style="padding-left:20px">Альбомы</div><div class="grp">${albumsHtml}</div>
      <div class="label" style="padding-left:20px">Стена</div><div class="grp">${postsHtml}</div>`;
  } catch(e){ body.innerHTML = '<div class="nothing">Не удалось загрузить профиль.<br>Проверьте доступ к VK API.</div>'; }
}

function setSub(loading){
  const d = dmap[curChat];
  if (!loading && isTyping(curChat)){ $('csub').innerHTML = '<span class="typ">печатает<i></i><i></i><i></i></span>'; return; }
  $('csub').innerHTML = loading ? '<span class="dots"><i></i><i></i><i></i></span>обновление' : esc((d && d.type === 'user' ? onlineText(d) + ' · ' : '') + chatSubtitle(d) + (chatTotal ? ' · ' + chatTotal + ' ' + plural(chatTotal, 'сообщение', 'сообщения', 'сообщений') : ''));
}
async function openChat(peer){
  try { paintChat(peer); } catch(e){}
  const gen = ++chatGen;
  curChat = peer; inReadOpen = null; newBelow = 0; jumpMode = false; jumpAtEnd = false; chatAll = []; renderStart = 0; chatComplete = false; chatTotal = 0;
  const d = dmap[peer] || { name: names[peer] || 'Чат', photo: avatars[peer] || '' };
  $('ctitle').textContent = d.name;
  $('c-av').innerHTML = avatarHTML(peer, d.name, d.photo, 's36'); $('c-av').dataset.profile = peer;
  $('to-latest').classList.add('hidden'); $('to-bottom').classList.remove('show');
  toggleSearch(false);
  if (screen !== 'chat') show('chat');
  const box = $('msgs');
  box.innerHTML = skeletonMsgs();
  const cached = await DB.get('chats', ck(peer));
  if (gen !== chatGen) return;
  if (cached && cached.items && cached.items.length){
    chatAll = cached.items; chatComplete = !!cached.complete; chatTotal = cached.total || 0;
    renderStart = Math.max(0, chatAll.length - INIT_RENDER);
    fullRender(true);
  }
  markLocalRead(peer);
  setSub(true);
  try { await syncNewest(gen, chatAll.length ? 100 : 30); }
  catch(e){ if (gen === chatGen && !chatAll.length) box.innerHTML = '<div class="nothing">Не удалось загрузить историю.<br>Проверьте интернет.</div>'; }
  if (gen === chatGen) { setSub(false); prefetchFullHistory(gen); }
}
function skeletonMsgs(){
  const w = [62, 40, 75, 52, 35, 68];
  return '<div style="flex:1"></div>' + w.map((x, i) => `<div class="m ${i % 3 === 1 ? 'out' : 'in'} shim" style="width:${x}%;height:${i % 2 ? 44 : 64}px;box-shadow:none;margin-bottom:8px"></div>`).join('');
}
const sig = arr => arr.map(m => m.id + '.' + (m.update_time || 0)).join(',');
let inReadOpen = null, newBelow = 0;
async function syncNewest(gen, count){ await syncNewest0(gen, count); try { placeDivider(); } catch(e){} }
async function syncNewest0(gen, count){
  const r = await api('messages.getHistory', { peer_id: curChat, count, extended:1, fields:'photo_100' });
  if (gen !== chatGen || jumpMode) return;
  ingest(r);
  chatTotal = r.count;
  const conv = (r.conversations || [])[0];
  if (conv && inReadOpen == null) inReadOpen = conv.in_read || 0;
  if (conv && dmap[curChat]){ dmap[curChat].outRead = conv.out_read || dmap[curChat].outRead; dmap[curChat].vkUnread = conv.unread_count || 0; }
  if (dmap[curChat] && r.items[0]) dmap[curChat].lastId = Math.max(dmap[curChat].lastId || 0, r.items[0].id);
  if (screen === 'chat' && dmap[curChat]) markLocalRead(curChat);
  const fresh0 = r.items.slice().reverse();
  trackEdits(curChat, chatAll, fresh0);
  const fresh = mergeDeleted(chatAll, fresh0);
  const box = $('msgs'), atBottom = nearBottom();
  if (!fresh0.length || fresh0.length >= r.count){
    const changed = sig(chatAll) !== sig(fresh);
    chatAll = fresh; chatComplete = true;
    if (changed){ renderStart = Math.max(0, chatAll.length - Math.max(INIT_RENDER, chatAll.length - renderStart)); fullRender(atBottom || !box.querySelector('.m')); saveChat(); }
    return;
  }
  if (!chatAll.length || fresh[0].id > chatAll[chatAll.length - 1].id){
    chatAll = fresh; chatComplete = false; renderStart = Math.max(0, chatAll.length - INIT_RENDER);
    fullRender(true); saveChat(); return;
  }
  const idx = chatAll.findIndex(m => m.id >= fresh[0].id);
  const keep = chatAll.slice(0, idx), tail = chatAll.slice(idx);
  if (sig(tail) === sig(fresh)) return;
  const appendOnly = sig(tail) === sig(fresh.slice(0, tail.length));
  const prevLen = chatAll.length;
  chatAll = keep.concat(fresh);
  if (appendOnly && renderStart <= prevLen){
    const added = chatAll.slice(prevLen);
    box.insertAdjacentHTML('beforeend', chunkHTML(added, chatAll[prevLen - 1], true)); bindImgs(box);
    if (!atBottom) bumpNew(added.filter(m => !(m.out === 1 || m.from_id === me)).length);
    if (atBottom) box.scrollTo({ top: box.scrollHeight, behavior:'smooth' });
  } else {
    renderStart = Math.min(renderStart, Math.max(0, chatAll.length - INIT_RENDER));
    fullRender(atBottom);
  }
  saveChat();
}
async function prefetchFullHistory(gen){
  if (jumpMode || !curChat || gen !== chatGen || chatComplete || !chatAll.length) return;
  let guard = 0;
  while (gen === chatGen && !jumpMode && chatAll.length < Math.min(chatTotal || CACHE_MAX, CACHE_MAX) && guard++ < 20){
    const first = chatAll[0];
    if (!first) break;
    try {
      const r = await api('messages.getHistory', { peer_id: curChat, start_message_id:first.id, offset:0, count:200, extended:1, fields:'photo_100' });
      if (gen !== chatGen || jumpMode) return;
      ingest(r);
      const older = (r.items || []).slice().reverse().filter(m => m.id < first.id);
      if (!older.length){ chatComplete = true; break; }
      const known = new Set(chatAll.map(m => m.id));
      chatAll = older.filter(m => !known.has(m.id)).concat(chatAll);
      if (older.length < 199 || chatAll.length >= (chatTotal || CACHE_MAX)){ chatComplete = true; break; }
      saveChat();
      await sleep(80);
    } catch(e){ break; }
  }
  if (gen === chatGen && !jumpMode) saveChat();
}
function saveChat(){
  if (jumpMode || !curChat) return;
  const peer = curChat, items = chatAll, complete = chatComplete, total = chatTotal;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    DB.put('chats', { k: ck(peer), items: items.slice(-CACHE_MAX), complete: complete && items.length <= CACHE_MAX, total, ts: Date.now() });
  }, 500);
}
const nearBottom = () => { const b = $('msgs'); return b.scrollHeight - b.scrollTop - b.clientHeight < 140; };
function topSentinel(){
  if (jumpMode || renderStart > 0 || !chatComplete) return '<div class="top-s" id="top-s"><div class="spin"></div></div>';
  return '<div class="top-s" id="top-s">Начало переписки</div>';
}
function fullRender(toBottom){
  const box = $('msgs');
  const fromBottom = box.scrollHeight - box.scrollTop;
  const isChat = (dmap[curChat] || {}).type === 'chat';
  box.innerHTML = topSentinel() + (chatAll.length ? chunkHTML(chatAll.slice(renderStart), null, false) : '<div class="nothing" style="margin:auto">Сообщений пока нет</div>');
  box.classList.toggle('grp', isChat);
  bindImgs(box);
  if (toBottom) box.scrollTop = box.scrollHeight; else box.scrollTop = box.scrollHeight - fromBottom;
}
function updateSentinel(){ const s = $('top-s'); if (s) s.outerHTML = topSentinel(); }
function chunkHTML(arr, prev, isNew){
  const ctx = { isChat: (dmap[curChat] || {}).type === 'chat', outRead: (dmap[curChat] || {}).outRead || 0 };
  let h = '', lastDay = prev ? dayKey(prev.date) : null, lastFrom = prev && !prev.action ? prev.from_id : null;
  for (const m of arr){
    const dk = dayKey(m.date);
    if (dk !== lastDay){ h += `<div class="day" data-day="${dk}"><span>${dayLabel(m.date)}</span></div>`; lastDay = dk; lastFrom = null; }
    h += msgHTML(m, ctx, lastFrom !== m.from_id, isNew);
    lastFrom = m.action ? null : m.from_id;
  }
  return h;
}
function prependChunk(arr, nextMsg){
  const box = $('msgs'), s = $('top-s');
  const h0 = box.scrollHeight, t0 = box.scrollTop;
  const first = s ? s.nextElementSibling : null;
  s.insertAdjacentHTML('afterend', chunkHTML(arr, null, false));
  if (first && first.classList.contains('day') && arr.length && first.dataset.day === dayKey(arr[arr.length - 1].date)) first.remove();
  bindImgs(box);
  box.scrollTop = t0 + (box.scrollHeight - h0);
}
async function loadOlder(){
  if (loadingOlder || !curChat || !chatAll.length) return;
  if (renderStart === 0 && chatComplete) return;
  loadingOlder = true; const gen = chatGen;
  try {
    if (renderStart === 0){
      const first = chatAll[0];
      const r = await api('messages.getHistory', { peer_id: curChat, start_message_id: first.id, offset: 0, count: 100, extended:1, fields:'photo_100' });
      if (gen !== chatGen) return;
      ingest(r);
      const older = r.items.slice().reverse().filter(m => m.id < first.id);
      if (!older.length) chatComplete = true;
      else { chatAll = older.concat(chatAll); renderStart += older.length; if (older.length < 99 && !jumpMode) chatComplete = true; }
      saveChat();
    }
    if (renderStart > 0){
      const ns = Math.max(0, renderStart - STEP_RENDER);
      const part = chatAll.slice(ns, renderStart);
      renderStart = ns;
      prependChunk(part);
    }
    updateSentinel();
  } catch(e){}
  finally {
    loadingOlder = false;
    if (gen === chatGen && $('msgs').scrollTop < 500 && !(renderStart === 0 && chatComplete)) setTimeout(loadOlder, 60);
  }
}
async function loadNewerJump(){
  if (!jumpMode || jumpAtEnd || loadingNewer || !chatAll.length) return;
  loadingNewer = true; const gen = chatGen;
  try {
    const last = chatAll[chatAll.length - 1];
    const r = await api('messages.getHistory', { peer_id: curChat, start_message_id: last.id, offset: -40, count: 40, extended:1, fields:'photo_100' });
    if (gen !== chatGen) return;
    ingest(r);
    const newer = r.items.slice().reverse().filter(m => m.id > last.id);
    if (newer.length < 39) jumpAtEnd = true;
    if (newer.length){ $('msgs').insertAdjacentHTML('beforeend', chunkHTML(newer, last, false)); chatAll = chatAll.concat(newer); bindImgs($('msgs')); }
  } catch(e){} finally { loadingNewer = false; }
}
function bindImgs(root){
  root.querySelectorAll('img[data-fade]:not(.ld)').forEach(img => {
    if (img.complete && img.naturalWidth) img.classList.add('ld');
    else img.onload = () => img.classList.add('ld');
    img.removeAttribute('data-fade');
  });
  bindStickers(root);
}

/* --- размеры фото --- */
const RANK = { s:75, m:130, o:130, p:200, q:320, r:510, x:604, y:807, z:1080, w:2560, base:1280 };
function sizesOf(ph){
  return (ph.sizes || []).map(s => ({ url: s.url || s.src, w: s.width || RANK[s.type] || 0, h: s.height || 0, type: s.type })).filter(s => s.url);
}
function pick(ph, want){
  const s = sizesOf(ph).sort((a, b) => a.w - b.w);
  if (!s.length) return null;
  return s.find(x => x.w >= want) || s[s.length - 1];
}
function biggest(ph){ const s = sizesOf(ph).sort((a, b) => b.w - a.w); return s[0] || null; }
const DPR = Math.min(window.devicePixelRatio || 2, 3);

/* --- HTML сообщения --- */
function msgPhotos(m, out = []){
  (m.attachments || []).forEach(a => { if (a.type === 'photo') out.push({ ph: a.photo, m }); });
  (m.fwd_messages || []).forEach(f => msgPhotos(f, out));
  return out;
}
function reactionHTML(m){
  const rs = Array.isArray(m.reactions) ? m.reactions : (m.reactions && Array.isArray(m.reactions.items) ? m.reactions.items : []);
  if (!rs.length) return '';
  return '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:5px">' + rs.map(r => {
    const emoji = (typeof r.reaction_id === 'number' && RX[r.reaction_id]) || r.reaction || r.emoji || r.reaction_id || '❤';
    const count = r.count || (r.users && r.users.length) || 1;
    const who = Array.isArray(r.users) ? r.users.map(id => names[id] || ('id' + id)).join(', ') : (r.user_ids || []).map(id => names[id] || ('id' + id)).join(', ');
    return `<span title="${esc(who || 'Реакция')}" style="display:inline-flex;gap:3px;align-items:center;padding:3px 7px;border-radius:999px;background:var(--surface2);font-size:12px">${esc(emoji)} ${count}</span>`;
  }).join('') + '</div>';
}
function msgHTML(m, ctx, newSender, isNew){
  if (m.action) return `<div class="svc" id="msg-${m.id}" data-mid="${m.id}"><span>${esc(actionText(m))}</span></div>`;
  const out = m.out === 1 || m.from_id === me;
  const counter = { i: 0, mid: m.id };
  const atts = m.attachments || [];
  const media = atts.filter(isMediaAtt), rest = atts.filter(a => !isMediaAtt(a));
  const mediaH = media.length ? mediaHTML(media, counter) : '';
  const reply = m.reply_message ? quoteHTML(m.reply_message, true, counter) : '';
  const own = restHTML(rest);
  const fwd = (m.fwd_messages || []).map(f => quoteHTML(f, false, counter)).join('');
  const deleted = m.deleted || m.is_deleted;
  const long = m.text && m.text.length > 700, text = deleted ? '<div class="text">Сообщение удалено в VK, сохранено в кэше</div>' : (m.text ? `<div class="text${long ? ' clamp' : ''}">${linkify(esc(m.text))}</div>${long ? '<button class="more-t" data-act="more">Показать полностью</button>' : ''}` : '');
  const hasOld = !deleted && getEdits(m.id).length;
  const hasBubble = !!(reply || own || fwd || text);
  const showWho = ctx.isChat && !out && newSender;
  const who = showWho ? `<div class="who" style="color:${userColor(m.from_id)}">${esc(names[m.from_id] || 'id' + m.from_id)}</div>` : '';
  const tick = out ? (m.id <= ctx.outRead ? ic('check2') : ic('check')) : '';
  const edited = (m.update_time || hasOld) ? ' <span title="Изменено">(изм.' + (m.update_time ? ' ' + fmtTime(m.update_time) : '') + ')</span>' : '';
  const time = `<span class="time">${edited || fmtTime(m.date)}${tick}</span>`;
  const side = out ? 'out' : 'in';
  const extra = `${showWho ? ' ns' : ''}${isNew ? ' new' : ''}${deleted ? ' deleted' : ''}${hasOld ? ' has-old' : ''}`;
  const deletedStyle = deleted ? ' style="box-shadow:0 0 0 2px var(--bad), var(--shadow)"' : '';
  let h = '';
  if (mediaH) h += `<div class="m ${side} media${extra}"${deletedStyle} id="msg-${m.id}" data-mid="${m.id}">${who}${mediaH}${hasBubble ? '' : time}${reactionHTML(m)}</div>`;
  if (hasBubble) h += `<div class="m ${side}${mediaH ? ' cap' + (hasOld ? ' has-old' : '') : extra}"${deletedStyle}${mediaH ? '' : ` id="msg-${m.id}"`} data-mid="${m.id}">${mediaH ? '' : who}${reply}${text}${own}${fwd}${time}${reactionHTML(m)}</div>`;
  return h;
}
function quoteHTML(q, isReply, counter){
  const nm = names[q.from_id] || (q.from_id === me ? 'Вы' : 'Сообщение');
  const text = q.text ? esc(isReply ? q.text.replace(/\n/g, ' ') : q.text) : (!isReply ? '' : esc(preview(q)));
  let inner = isReply ? '' : attsHTML(q.attachments || [], counter);
  if (!isReply && q.fwd_messages && q.fwd_messages.length) inner += q.fwd_messages.map(f => quoteHTML(f, false, counter)).join('');
  return `<div class="q${isReply ? ' reply' : ''}" data-qid="${q.id || 0}" data-qcm="${q.conversation_message_id || 0}" data-qpeer="${q.peer_id || ''}" data-qdate="${q.date || 0}" data-qfrom="${q.from_id || 0}"><div class="qa">${esc(nm)}</div>${text ? `<div class="qt">${linkify(text)}</div>` : ''}${inner}</div>`;
}
/* --- вложения --- */
const IMG_EXT = /^(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/i;
const VIDS = {};
function docPreview(o){
  const ps = o.preview && o.preview.photo && o.preview.photo.sizes;
  return ps && ps.length ? { sizes: ps.map(x => ({ ...x, url: x.src || x.url })) } : null;
}
function isRoundVideo(t, o){
  if (t === 'video_message') return true;
  if (t !== 'video') return false;
  if (o.type === 'video_message' || o.is_video_message || o.round) return true;
  const im = (o.image || [])[0] || {};
  const w = o.width || im.width, h = o.height || im.height;
  return !!(w && w === h && (o.duration || 0) <= 90 && (!o.title || /видео\s*сообщ|кружок/i.test(o.title)));
}
function isMediaAtt(a){
  const t = a.type, o = a[t] || {};
  if (['photo','video','video_message','sticker','graffiti'].includes(t)) return true;
  if (t === 'doc') return !!(o.ext === 'gif' || (o.preview && o.preview.video) || (IMG_EXT.test(o.ext || '') && docPreview(o)));
  return false;
}
function vidKey(o){ return (o.owner_id || 0) + '_' + (o.id || 0) + (o.access_key ? '_' + o.access_key : ''); }
function vidThumb(o, want){
  const imgs = (o.image || o.first_frame || []).slice().sort((x, y) => x.width - y.width);
  const im = imgs.find(x => x.width >= want) || imgs[imgs.length - 1] || {};
  return im.url || o.photo_800 || o.photo_640 || o.photo_320 || o.photo_130 || o.preview || '';
}
function stickerHTML(o){
  const imgs = (o.images || []).slice().sort((x, y) => x.width - y.width);
  const bg = (o.images_with_background || []).slice().sort((x, y) => x.width - y.width);
  const want = 128 * DPR;
  const pickS = arr => (arr.find(x => x.width >= want) || arr[arr.length - 1] || {}).url || '';
  const alts = [pickS(imgs), pickS(bg)];
  if (o.sticker_id){
    const sz = want > 256 ? 352 : 256;
    alts.push(`https://vk.com/sticker/1-${o.sticker_id}-${sz}`, `https://vk.ru/sticker/1-${o.sticker_id}-${sz}`, `https://vk.com/sticker/1-${o.sticker_id}-${sz}b`);
  }
  const list = [...new Set(alts.filter(Boolean))];
  const anim = settings.animStickers && o.animation_url ? ` data-anim="${esc(o.animation_url)}"` : '';
  return `<div class="stk"${anim}>${list.length ? `<img class="sticker" src="${esc(list[0])}" data-alt="${esc(list.slice(1).join('|'))}" onerror="__imgErr(this)" alt="">` : ''}<div class="stk-fb">${ic('sparkle')}<span>Стикер</span></div></div>`;
}
function mediaHTML(atts, counter){
  let h = '';
  const photos = atts.filter(a => a.type === 'photo');
  if (photos.length){
    const n = photos.length, cls = n === 1 ? 'n1' : n <= 4 ? 'n' + n : 'nm';
    h += `<div class="album ${cls}">` + photos.map(a => {
      const want = n === 1 ? 280 * DPR : 140 * DPR;
      const s = pick(a.photo, want) || {}, b = biggest(a.photo) || s;
      let ar = (b.w && b.h) ? b.w / b.h : 1; ar = Math.max(.62, Math.min(1.8, ar));
      return `<div class="ph" data-act="photo" data-mid="${counter.mid}" data-i="${counter.i++}" style="--ar:${ar.toFixed(3)}"><img data-fade src="${esc(s.url || '')}" loading="lazy" decoding="async" alt=""></div>`;
    }).join('') + '</div>';
  }
  atts.forEach(a => {
    const t = a.type, o = a[t] || {};
    if (t === 'photo') return;
    if (isRoundVideo(t, o)){
      const k = vidKey(o); VIDS[k] = o;
      const th = vidThumb(o, 240 * DPR);
      h += `<div class="round" data-act="round" data-v="${esc(k)}">${th ? `<img src="${esc(th)}" loading="lazy" alt="">` : ''}
        <svg class="ring" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48.5"/></svg>
        <div class="rpl">${ic('play')}</div><span class="du">${fmtDur(o.duration || 0)}</span></div>`;
    } else if (t === 'video'){
      const k = vidKey(o); VIDS[k] = o;
      const th = vidThumb(o, 300 * DPR);
      const im = (o.image || [])[0] || {};
      let ar = (o.width && o.height) ? o.width / o.height : (im.width && im.height ? im.width / im.height : 16 / 9);
      ar = Math.max(.62, Math.min(1.8, ar));
      h += `<div class="vthumb" data-act="video" data-v="${esc(k)}" style="--ar:${ar.toFixed(3)}">${th ? `<img src="${esc(th)}" loading="lazy" alt="">` : ''}<div class="pl">${ic('play')}</div>${o.duration ? `<span class="du">${fmtDur(o.duration)}</span>` : (o.live ? '<span class="du">LIVE</span>' : '')}${o.title ? `<div class="vt">${esc(o.title)}</div>` : ''}</div>`;
    } else if (t === 'sticker'){
      h += stickerHTML(o);
    } else if (t === 'graffiti'){
      h += `<img class="sticker" style="width:180px;height:auto" src="${esc(o.url || '')}" onerror="__imgErr(this)" loading="lazy" alt="">`;
    } else if (t === 'doc'){
      if (o.preview && o.preview.video){
        const pv = o.preview.video;
        let ar = pv.width && pv.height ? pv.width / pv.height : 1; ar = Math.max(.62, Math.min(1.8, ar));
        h += `<div class="album n1 gif"><div class="ph" style="--ar:${ar.toFixed(3)}"><video autoplay loop muted playsinline src="${esc(pv.src)}"></video><span class="ext">GIF</span></div></div>`;
      } else if (o.ext === 'gif'){
        h += `<div class="album n1 gif"><div class="ph"><img src="${esc(o.url)}" loading="lazy" alt=""><span class="ext">GIF</span></div></div>`;
      } else {
        const pv = docPreview(o), s = pick(pv, 280 * DPR) || {}, b = biggest(pv) || s;
        let ar = (b.w && b.h) ? b.w / b.h : 1; ar = Math.max(.62, Math.min(1.8, ar));
        h += `<div class="album n1 docimg"><div class="ph" data-act="docimg" data-url="${esc(o.url)}" data-full="${esc(b.url || '')}" data-name="${esc(o.title || 'file')}" data-date="${o.date || 0}" style="--ar:${ar.toFixed(3)}">
          <img data-fade src="${esc(s.url || '')}" data-alt="${esc(b.url && b.url !== s.url ? b.url : '')}" onerror="__imgErr(this)" loading="lazy" alt="">
          <span class="ext">${esc((o.ext || '').toUpperCase())} · ${fmtSize(o.size || 0)}</span>
          ${fileCard(o, true)}</div></div>`;
      }
    }
  });
  return h;
}
const EXT_COLORS = { pdf:'#ff5a52', doc:'#3b82f6', docx:'#3b82f6', xls:'#22a565', xlsx:'#22a565', csv:'#22a565', ppt:'#f2711c', pptx:'#f2711c', zip:'#a26bff', rar:'#a26bff', '7z':'#a26bff', apk:'#3ddc84', mp3:'#ec4899', ogg:'#ec4899', wav:'#ec4899', mp4:'#0ea5e9', mov:'#0ea5e9', txt:'#8d8a9b' };
function fileIcon(o){
  const ext = (o.ext || 'file').toLowerCase().slice(0, 4);
  const img = IMG_EXT.test(ext);
  const col = img ? '#14b8a6' : (EXT_COLORS[ext] || 'var(--acc)');
  return `<div class="fi" style="--fc:${col}"><svg viewBox="0 0 40 48"><path class="pg" d="M6 2h20l12 12v28a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z"/><path class="fd" d="M26 2v8a4 4 0 0 0 4 4h8"/>${img ? '<circle class="gl" cx="14" cy="21" r="3.2"/><path class="gl" d="M7 37l8-9 6 6 4-4 8 7z"/>' : ''}</svg><b>${esc(ext)}</b></div>`;
}
function fileCard(o, fb){
  return `<div class="card file${fb ? ' fbk' : ''}" data-act="doc" data-url="${esc(o.url)}" data-name="${esc(o.title)}">${fileIcon(o)}<div class="ct"><b>${esc(o.title)}</b><small>${esc((o.ext || '').toUpperCase())} · ${fmtSize(o.size || 0)}</small></div><span class="dl">${ic('dl')}</span></div>`;
}
function pollHTML(o){
  const answers = Array.isArray(o.answers) ? o.answers : [];
  const total = Number(o.votes || answers.reduce((n,a) => n + Number(a.votes || 0), 0) || 0);
  const rows = answers.map(a => { const votes=Number(a.votes || 0); const rate = total ? Math.round(votes * 1000 / total) / 10 : Number(a.rate || 0); return `<div style="margin-top:8px"><div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(a.text || 'Вариант')}</span><b>${rate}%</b></div><div style="height:5px;border-radius:99px;background:var(--surface2);overflow:hidden;margin-top:4px"><i style="display:block;height:100%;width:${Math.max(0,Math.min(100,rate))}%;background:var(--acc)"></i></div></div>`; }).join('');
  return `<div class="card" style="display:block"><b>${esc(o.question || 'Опрос')}</b><small style="display:block;margin-top:4px">${total} ${plural(total, 'голос', 'голоса', 'голосов')}${o.anonymous ? ' · анонимный' : ''}</small>${rows || '<small style="display:block;margin-top:8px">Результаты пока недоступны</small>'}</div>`;
}
function restHTML(atts){
  let h = '';
  atts.forEach(a => {
    const t = a.type, o = a[t] || {};
    if (t === 'audio_message'){
      h += voiceHTML(o);
    } else if (t === 'doc'){
      h += fileCard(o);
    } else if (t === 'link'){
      const th = o.photo ? (pick(o.photo, 100) || {}).url : '';
      let host = ''; try { host = new URL(o.url).hostname.replace(/^www\.vk\.com$/,'vk.com').replace(/^www\./, ''); } catch(e){}
      h += `<div class="card" data-act="url" data-url="${esc(o.url)}"><div class="ci">${th ? `<img src="${esc(th)}" onerror="this.remove()" alt="">` : ic('link')}</div><div class="ct"><b>${esc(o.title || host)}</b><small>${esc(o.caption || host)}</small></div></div>`;
    } else if (t === 'wall'){
      h += `<div class="card" data-act="url" data-url="https://vk.com/wall${o.from_id || o.owner_id || o.to_id}_${o.id}"><div class="ci">${ic('file')}</div><div class="ct"><b>Запись на стене</b><small>${esc((o.text || '').slice(0, 80) || 'Открыть запись')}</small></div></div>`;
    } else if (t === 'audio'){
      h += `<div class="card"><div class="ci">${ic('play')}</div><div class="ct"><b>${esc(o.title || 'Аудиозапись')}</b><small>${esc(o.artist || '')}${o.duration ? ' · ' + fmtDur(o.duration) : ''}</small></div></div>`;
    } else if (t === 'gift'){
      h += `<img class="sticker" src="${esc(o.thumb_256 || o.thumb_96 || '')}" onerror="__imgErr(this)" alt="">`;
    } else if (t === 'poll'){
      h += pollHTML(o);
    } else if (t === 'call'){
      h += `<div class="card"><div class="ci">${ic('bell')}</div><div class="ct"><b>${o.video ? 'Видеозвонок' : 'Звонок'}</b><small>${o.state === 'reached' ? fmtDur(o.duration) : 'Пропущенный'}</small></div></div>`;
    } else {
      h += `<div class="card"><div class="ci">${ic('file')}</div><div class="ct"><b>${esc(ATT_LABEL[t] || t)}</b><small>Вложение</small></div></div>`;
    }
  });
  return h;
}
function attsHTML(atts, counter){
  const media = atts.filter(isMediaAtt);
  return (media.length ? `<div class="qmedia">${mediaHTML(media, counter)}</div>` : '') + restHTML(atts.filter(a => !isMediaAtt(a)));
}

/* --- картинки: запасные адреса и загрузка в обход WebView --- */
window.__imgErr = function(img){
  const alts = (img.dataset.alt || '').split('|').filter(Boolean);
  if (alts.length){ img.dataset.alt = alts.slice(1).join('|'); img.src = alts[0]; return; }
  const src = img.currentSrc || img.src || '';
  if (!img.dataset.nat && PL.CapacitorHttp && /^https?:/.test(src)){
    img.dataset.nat = '1';
    nativeImg(src).then(u => { if (u) img.src = u; else imgDead(img); });
    return;
  }
  imgDead(img);
};
async function nativeImg(url){
  try {
    const r = await PL.CapacitorHttp.request({ url, method:'GET', responseType:'blob', headers:{ 'User-Agent':'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36' } });
    if (!r || r.status >= 400 || !r.data || typeof r.data !== 'string') return '';
    const hd = r.headers || {}, ct = hd['Content-Type'] || hd['content-type'] || 'image/png';
    if (!/^image\//.test(ct)) return '';
    return 'data:' + ct.split(';')[0] + ';base64,' + r.data;
  } catch(e){ return ''; }
}
function imgDead(img){
  img.onerror = null;
  const host = img.closest('.stk, .docimg, .ph, .vthumb, .round, .cell');
  if (host) host.classList.add('dead');
  img.remove();
}

/* --- анимированные стикеры (Lottie), загружаются только когда видны --- */
let lottieP = null;
function loadLottie(){
  if (window.lottie) return Promise.resolve(window.lottie);
  if (!lottieP) lottieP = new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'lib/lottie_light.min.js'; sc.onload = () => res(window.lottie); sc.onerror = rej; document.head.appendChild(sc); });
  return lottieP;
}
const animCache = {};
const stkIO = 'IntersectionObserver' in window ? new IntersectionObserver(ents => ents.forEach(en => {
  const el = en.target;
  if (en.isIntersecting){
    if (el._anim){ el._anim.play(); return; }
    if (el._loading) return; el._loading = true;
    const url = el.dataset.anim;
    (animCache[url] || (animCache[url] = fetch(url).then(r => { if (!r.ok) throw 0; return r.json(); }))).then(data => loadLottie().then(L => {
      if (!el.isConnected) return;
      const box = document.createElement('div'); box.className = 'lbox'; el.appendChild(box);
      el._anim = L.loadAnimation({ container: box, renderer:'svg', loop:true, autoplay:true, animationData: JSON.parse(JSON.stringify(data)), rendererSettings:{ progressiveLoad:true } });
      el._anim.addEventListener('DOMLoaded', () => el.classList.add('anim-on'));
    })).catch(() => { delete animCache[url]; });
  } else if (el._anim) el._anim.pause();
}), { root: null, rootMargin:'120px' }) : null;
function bindStickers(root){ if (stkIO) root.querySelectorAll('.stk[data-anim]:not([data-obs])').forEach(el => { el.dataset.obs = 1; stkIO.observe(el); }); }

/* --- видео и кружки прямо в чате --- */
const vCache = {};
async function resolveVideo(key){
  if (vCache[key]) return vCache[key];
  const o = VIDS[key] || {};
  let v = o;
  const hasMp4 = f => f && Object.keys(f).some(k => /^mp4_/.test(k) && f[k]);
  if (o.link_mp4) v = { ...o, files: { mp4_480: o.link_mp4 } };
  else if (!hasMp4(o.files)){
    try { const r = await api('video.get', { videos: key, extended: 0 }); if (r && r.items && r.items[0]) v = { ...o, ...r.items[0] }; } catch(e){}
  }
  const f = v.files || {};
  const order = ['mp4_480','mp4_360','mp4_720','mp4_240','mp4_1080','mp4_144','mp4_1440','mp4_2160'];
  const mp4 = order.map(k => f[k]).find(Boolean) || '';
  const qual = order.filter(k => f[k]).map(k => ({ q: k.slice(4), url: f[k] })).sort((a, b) => a.q - b.q);
  const res = { mp4, qual, hls: f.hls || f.hls_ondemand || '', player: v.player || '', external: f.external || '', title: v.title || '' };
  if (mp4 || res.player || res.hls) vCache[key] = res;
  return res;
}
let activeMedia = null;
function stopActiveMedia(except){
  if (!activeMedia || activeMedia === except) return;
  const el = activeMedia; activeMedia = null;
  if (el._restore){ el.innerHTML = el._restore; el.classList.remove('playing','loading','live'); delete el._restore; }
}
function playerSrc(u){ return u + (u.includes('?') ? '&' : '?') + 'autoplay=1&hd=2'; }
async function playInline(el){
  if (el.classList.contains('live')) return;
  stopVoice(); stopActiveMedia(el);
  const key = el.dataset.v;
  el.classList.add('loading');
  const r = await resolveVideo(key);
  el.classList.remove('loading');
  if (!el.isConnected) return;
  el._restore = el.innerHTML; activeMedia = el; el.classList.add('live');
  const poster = vidThumb(VIDS[key] || {}, 600);
  if (r.mp4){
    el.innerHTML = `<video src="${esc(r.mp4)}" poster="${esc(poster)}" controls autoplay playsinline preload="auto"></video><button class="vfull" data-act="vfull" title="На весь экран">${ic('full')}</button>`;
    const v = el.querySelector('video'); v.play().catch(() => {});
  } else if (r.player || r.external){
    el.innerHTML = `<iframe src="${esc(playerSrc(r.player || r.external))}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen sandbox="allow-scripts allow-same-origin allow-presentation" referrerpolicy="origin"></iframe><button class="vfull" data-act="vfull" title="На весь экран">${ic('full')}</button>`;
  } else if (r.hls){
    el.innerHTML = `<video src="${esc(r.hls)}" poster="${esc(poster)}" controls autoplay playsinline></video>`;
  } else {
    el.innerHTML = el._restore; delete el._restore; activeMedia = null; el.classList.remove('live');
    toast('ВКонтакте не отдал это видео — оно закрыто или удалено');
  }
}
async function playRound(el){
  const v0 = el.querySelector('video');
  if (v0){ if (v0.paused){ stopVoice(); v0.play().catch(() => {}); } else v0.pause(); return; }
  stopVoice(); stopActiveMedia(el);
  el.classList.add('loading');
  const r = await resolveVideo(el.dataset.v);
  el.classList.remove('loading');
  if (!el.isConnected) return;
  const src = r.mp4 || r.hls;
  if (!src){ if (r.player) return openVideoFull(el.dataset.v); return toast('Не удалось загрузить видеосообщение'); }
  el._restore = el.innerHTML; activeMedia = el;
  const ring = el.querySelector('.ring circle');
  const v = document.createElement('video');
  v.src = src; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
  el.insertBefore(v, el.firstChild);
  el.classList.add('playing');
  const du = el.querySelector('.du');
  v.ontimeupdate = () => { const p = v.currentTime / (v.duration || 1); if (ring) ring.style.strokeDashoffset = (305 * (1 - p)).toFixed(1); if (du) du.textContent = fmtDur(Math.floor(v.currentTime)); };
  v.onplay = () => el.classList.add('playing'); v.onpause = () => el.classList.remove('playing');
  v.onended = () => { stopActiveMedia(); };
  v.play().catch(() => toast('Не удалось воспроизвести'));
}
async function openVideoFull(key){
  stopVoice(); stopActiveMedia();
  const box = $('vplayer'), body = $('vp-body');
  box.classList.remove('hidden'); body.innerHTML = '<div class="spin" style="border-color:rgba(255,255,255,.2);border-top-color:#fff"></div>';
  $('vp-title').textContent = (VIDS[key] && VIDS[key].title) || 'Видео';
  const r = await resolveVideo(key);
  if (box.classList.contains('hidden')) return;
  if (r.mp4){
    body.innerHTML = `<video src="${esc(r.mp4)}" controls autoplay playsinline></video>`;
    $('vp-q').innerHTML = r.qual.length > 1 ? r.qual.map(x => `<button data-q="${esc(x.url)}" class="${x.url === r.mp4 ? 'on' : ''}">${x.q}p</button>`).join('') : '';
  } else if (r.player || r.external){ body.innerHTML = `<iframe src="${esc(playerSrc(r.player || r.external))}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen sandbox="allow-scripts allow-same-origin allow-presentation"></iframe>`; $('vp-q').innerHTML = ''; }
  else if (r.hls){ body.innerHTML = `<video src="${esc(r.hls)}" controls autoplay playsinline></video>`; $('vp-q').innerHTML = ''; }
  else { body.innerHTML = '<div class="vp-err">Видео недоступно — оно закрыто автором или удалено</div>'; $('vp-q').innerHTML = ''; }
}
function closeVideoFull(){ $('vplayer').classList.add('hidden'); $('vp-body').innerHTML = ''; }

/* --- голосовые --- */
const player = new Audio(); let voiceEl = null, voiceSpeed = 1, scrubbing = false;
function waveBars(w, n){
  const out = [];
  if (!w || !w.length){ for (let i = 0; i < n; i++) out.push(25 + ((i * 37) % 50)); return out; }
  for (let i = 0; i < n; i++){ const v = w[Math.floor(i * w.length / n)] || 0; out.push(Math.max(12, Math.round(v / 31 * 100))); }
  return out;
}
function voiceHTML(o){
  const bars = waveBars(o.waveform, 38).map(v => `<i style="height:${v}%"></i>`).join('');
  return `<div class="voice" data-src="${esc(o.link_mp3 || o.link_ogg || '')}" data-dur="${o.duration || 0}">
    <button class="vplay" data-act="voice"><svg class="i pl"><use href="#i-play"/></svg><svg class="i vpa"><use href="#i-pause"/></svg></button>
    <div class="vbody"><div class="wave">${bars}</div><div class="vmeta"><span class="vt">${fmtDur(o.duration)}</span></div></div>
    <div class="vopts"><button class="vspeed" data-act="vspeed">${voiceSpeed}x</button>${ttBtnHTML()}</div>
  </div>${o.transcript ? `<div class="transcript">${esc(o.transcript)}</div>` : ''}`;
}
function toggleVoice(el){
  if (voiceEl === el){ if (player.paused) player.play().catch(() => {}); else player.pause(); return; }
  stopVoice();
  voiceEl = el; player.src = el.dataset.src; player.playbackRate = voiceSpeed;
  player.play().catch(() => toast('Не удалось воспроизвести'));
}
function stopVoice(){
  if (!voiceEl) return;
  player.pause(); voiceEl.classList.remove('playing');
  voiceEl.querySelectorAll('.wave i.on').forEach(i => i.classList.remove('on'));
  const vt = voiceEl.querySelector('.vt'); if (vt) vt.textContent = fmtDur(+voiceEl.dataset.dur);
  voiceEl = null;
}
player.onplay = () => voiceEl && voiceEl.classList.add('playing');
player.onpause = () => voiceEl && voiceEl.classList.remove('playing');
player.onended = () => stopVoice();
player.ontimeupdate = () => {
  if (!voiceEl || scrubbing) return;
  const dur = player.duration || +voiceEl.dataset.dur || 1, p = player.currentTime / dur;
  const bars = voiceEl.querySelectorAll('.wave i'), on = Math.round(p * bars.length);
  bars.forEach((b, i) => b.classList.toggle('on', i < on));
  const vt = voiceEl.querySelector('.vt'); if (vt) vt.textContent = fmtDur(player.currentTime);
};

/* --- клики в чате --- */
$('msgs').addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const act = t.dataset.act;
  if (act === 'photo'){
    const list = []; let start = 0;
    chatAll.forEach(m => msgPhotos(m).forEach((p, i) => { if (m.id === +t.dataset.mid && i === +t.dataset.i) start = list.length; list.push(photoItem(p.ph, p.m, m.id)); }));
    openViewer(list, start);
  } else if (act === 'voice') toggleVoice(t.closest('.voice'));
  else if (act === 'vspeed'){
    voiceSpeed = voiceSpeed === 1 ? 1.5 : voiceSpeed === 1.5 ? 2 : 1; player.playbackRate = voiceSpeed;
    document.querySelectorAll('.vspeed').forEach(b => b.textContent = voiceSpeed + 'x');
  } else if (act === 'video') playInline(t);
  else if (act === 'round') playRound(t);
  else if (act === 'vfull'){ const host = t.closest('[data-v]'); const k = host && host.dataset.v; const vv = host && host.querySelector('video'); if (vv) vv.pause(); stopActiveMedia(); if (k) openVideoFull(k); }
  else if (act === 'docimg'){
    const full = decode(t.dataset.full), name = decode(t.dataset.name);
    if (!full || t.closest('.dead')) return downloadFile(decode(t.dataset.url), name);
    const m = t.closest('[data-mid]');
    openViewer([{ thumb: full, full, date: +t.dataset.date, from: 0, mid: m ? +m.dataset.mid : 0, text: name, url: decode(t.dataset.url), name }], 0);
  }
  else if (act === 'url') openUrl(decode(t.dataset.url));
  else if (act === 'doc') downloadFile(t.dataset.url, decode(t.dataset.name));
});
function photoItem(ph, m, mid){
  const th = pick(ph, 400) || {}, b = biggest(ph) || th;
  return { thumb: th.url, full: b.url, date: ph.date || m.date, from: ph.owner_id && m.from_id ? m.from_id : (m.from_id || 0), mid, text: ph.text || '' };
}

let scrollRaf = 0;
$('msgs').addEventListener('scroll', () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const b = $('msgs');
    if (b.scrollTop < 700) loadOlder();
    const fromBottom = b.scrollHeight - b.scrollTop - b.clientHeight;
    if (jumpMode && fromBottom < 500) loadNewerJump();
    $('to-bottom').classList.toggle('show', !jumpMode && fromBottom > 600);
  });
}, { passive:true });
$('to-bottom').onclick = () => { const b = $('msgs'); b.scrollTo({ top: b.scrollHeight, behavior:'smooth' }); };
$('to-latest').onclick = () => openChat(curChat);

function leaveChat(){ stopVoice(); stopActiveMedia(); closeVideoFull(); toggleSearch(false); closePanel('att-panel'); curChat = null; chatGen++; show(prevScreen || 'main', true); renderDialogs(); renderHome(); }
let prevScreen = 'main';

/* --- глобальный поиск и поиск в чате --- */
async function globalSearch(q){
  q = String(q || '').trim();
  if (!q){ globalSearchActive = false; renderDialogs(); return; }
  globalSearchActive = true;
  const box = $('list'); box.innerHTML = '<div class="att-more"><div class="spin"></div></div>';
  try {
    const r = await api('messages.search', { q, count:100, extended:1, fields:'photo_100' });
    ingest(r);
    const items = r.items || [];
    box.innerHTML = items.length ? items.map(m => {
      const peer = m.peer_id || m.from_id;
      const d = dmap[peer] || { name:names[peer] || ('id' + peer), photo:avatars[peer] || '' };
      return `<div class="dlg" data-global-peer="${peer}" data-global-id="${m.id}">${avatarHTML(peer,d.name,d.photo)}<div class="inf"><div class="top"><div class="nm">${esc(d.name)}</div><div class="tm">${esc(dayLabel(m.date))}, ${fmtTime(m.date)}</div></div><div class="bot"><div class="pv"><b>${esc(m.from_id === me ? 'Вы: ' : (names[m.from_id] || ''))}</b>${esc(m.text || preview(m) || 'Вложение')}</div></div></div></div>`;
    }).join('') : '<div class="nothing">Ничего не найдено</div>';
  } catch(e){ box.innerHTML = '<div class="nothing">Ошибка глобального поиска</div>'; }
}
function toggleSearch(on){
  const el = $('chat-search');
  el.classList.toggle('open', on);
  if (on) { fillChatAuthors(); setTimeout(() => $('q-chat').focus(), 50); } else { $('search-results').innerHTML = ''; $('q-chat').value = ''; $('q-chat-from').value = ''; $('q-chat-to').value = ''; $('q-chat-author').value = ''; $('q-chat-att').checked = false; }
}
function fillChatAuthors(){
  const sel=$('q-chat-author'), ids=new Set((chatAll || []).map(m => m.from_id).filter(Boolean));
  if (curChat && dmap[curChat] && dmap[curChat].type === 'user') ids.add(curChat);
  const current=sel.value; sel.innerHTML='<option value="">Все авторы</option>' + [...ids].sort((a,b)=>(names[a]||'').localeCompare(names[b]||'')).map(id => `<option value="${id}">${esc(id===me ? 'Вы' : (names[id] || 'id'+id))}</option>`).join(''); sel.value=current;
}
function hasAttachment(m){ return Array.isArray(m.attachments) && m.attachments.length > 0; }
function filterChatResults(items){
  const from=$('q-chat-from').value ? new Date($('q-chat-from').value+'T00:00:00').getTime()/1000 : 0;
  const to=$('q-chat-to').value ? new Date($('q-chat-to').value+'T23:59:59').getTime()/1000 : Infinity;
  const author=+$('q-chat-author').value || 0, onlyAtt=$('q-chat-att').checked;
  return (items || []).filter(m => (!from || m.date >= from) && (!to || m.date <= to) && (!author || m.from_id === author) && (!onlyAtt || hasAttachment(m)));
}
async function searchInChat(q){
  if (!curChat) return;
  q = String(q || '').trim();
  const box = $('search-results'); box.innerHTML = '<div class="att-more"><div class="spin"></div></div>'; fillChatAuthors();
  try {
    let items=[];
    if (q){ const r=await api('messages.search', { q, peer_id:curChat, count:100, extended:1, fields:'photo_100' }); ingest(r); items=r.items || []; }
    else items=(chatAll || []).slice();
    items=filterChatResults(items);
    const rx=q ? new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$1') + ')','gi') : null;
    box.innerHTML = items.length ? items.map(m => { const text=String(m.text || preview(m) || 'Вложение'); const shown=rx ? esc(text).replace(rx,'<mark>$1</mark>') : esc(text); return `<div class="sr" data-jump="${m.id}"><b>${esc(m.from_id===me?'Вы':(names[m.from_id]||''))}</b> ${shown}${hasAttachment(m)?' <small>· вложение</small>':''}<small>${dayLabel(m.date)}, ${fmtTime(m.date)}</small></div>`; }).join('') : '<div class="nothing" style="padding:20px">Ничего не найдено</div>';
  } catch(e){ box.innerHTML='<div class="nothing" style="padding:20px">Ошибка поиска</div>'; }
}

async function jumpTo(id){
  toggleSearch(false);
  const gen = ++chatGen;
  jumpMode = true; jumpAtEnd = false;
  $('msgs').innerHTML = '<div class="att-more" style="margin:auto"><div class="spin"></div></div>';
  try {
    const r = await api('messages.getHistory', { peer_id: curChat, start_message_id: id, offset: -20, count: 40, extended:1, fields:'photo_100' });
    if (gen !== chatGen) return;
    ingest(r);
    chatAll = r.items.slice().reverse(); renderStart = 0; chatComplete = false;
    fullRender(false);
    $('to-latest').classList.remove('hidden'); $('to-bottom').classList.remove('show');
    requestAnimationFrame(() => {
      const el = $('msg-' + id);
      if (el){ el.scrollIntoView({ block:'center' }); el.classList.add('hit'); }
    });
  } catch(e){ toast('Не удалось открыть сообщение'); openChat(curChat); }
}

/* ================= ВЛОЖЕНИЯ ЧАТА ================= */
const AT = { peer:null, tab:'photo', data:{}, loading:false, gen:0 };
const AT_TYPES = { photo:['photo'], video:['video'], audio:['audio_message'], links:['link'], other:['doc'] };
function resetAttach(){
  AT.peer = curChat; AT.gen++; AT.loading = false;
  AT.data = {}; Object.keys(AT_TYPES).forEach(t => AT.data[t] = { items:[], cur:{}, done:{}, rendered:0, lastMonth:'' });
}
function openAttach(){
  if (AT.peer !== curChat) resetAttach();
  $('att-title').textContent = 'Вложения · ' + (($('ctitle').textContent || '').split(' ')[0]);
  openPanel('att-panel'); setTab(AT.tab, true);
}
function setTab(t, force){
  if (AT.tab === t && !force) return;
  AT.tab = t;
  const btns = [...document.querySelectorAll('#att-seg button')];
  btns.forEach(b => b.classList.toggle('on', b.dataset.t === t));
  document.querySelector('#att-seg .ind').style.transform = `translateX(${btns.findIndex(b => b.dataset.t === t) * 100}%)`;
  const D = AT.data[t]; D.rendered = 0; D.lastMonth = '';
  $('att-grid').innerHTML = ''; $('att-scroll').scrollTop = 0;
  renderAttach(); loadAttach();
}
const tabDone = D => AT_TYPES[AT.tab].every(x => D.done[x]);
async function loadAttach(){
  const t = AT.tab, D = AT.data[t];
  if (AT.loading || tabDone(D)) { renderMore(); return; }
  AT.loading = true; renderMore();
  const gen = AT.gen, peer = AT.peer;
  try {
    const batch = [];
    for (const mt of AT_TYPES[t]){
      if (D.done[mt]) continue;
      const prm = { peer_id: peer, media_type: mt, count: 60, photo_sizes:1, preserve_order:1 };
      if (D.cur[mt]) prm.start_from = D.cur[mt];
      const r = await api('messages.getHistoryAttachments', prm);
      if (gen !== AT.gen) return;
      (r.items || []).forEach(it => batch.push(it));
      D.cur[mt] = r.next_from;
      if (!r.next_from || !(r.items || []).length) D.done[mt] = true;
    }
    if (AT_TYPES[t].length > 1) batch.sort((a, b) => (b.message_id || 0) - (a.message_id || 0));
    D.items = D.items.concat(batch);
  } catch(e){ toast('Не удалось загрузить вложения'); AT_TYPES[t].forEach(x => D.done[x] = true); }
  finally { if (gen === AT.gen){ AT.loading = false; if (AT.tab === t){ renderAttach(); fillAttach(); } } }
}
function fillAttach(){ const s = $('att-scroll'); if (s.scrollHeight <= s.clientHeight + 300 && !tabDone(AT.data[AT.tab])) loadAttach(); }
function renderMore(){
  const D = AT.data[AT.tab];
  const icons = { photo:'image', video:'video', audio:'mic', links:'link', other:'file' };
  const empty = { photo:'Фотографий нет', video:'Видео нет', audio:'Голосовых сообщений нет', links:'Ссылок нет', other:'Файлов нет' };
  $('att-more').innerHTML = AT.loading ? '<div class="spin"></div>'
    : (!D.items.length && tabDone(D) ? `<div class="att-empty"><i>${ic(icons[AT.tab])}</i>${empty[AT.tab]}</div>` : '');
}
function renderAttach(){
  const t = AT.tab, D = AT.data[t];
  let h = '';
  for (let i = D.rendered; i < D.items.length; i++){
    const it = D.items[i], a = it.attachment, o = a[a.type] || {};
    const date = o.date || it.date;
    if ((t === 'photo' || t === 'video') && date){
      const d = new Date(date * 1000), mk = d.getFullYear() + '-' + d.getMonth();
      if (mk !== D.lastMonth){ D.lastMonth = mk; h += `<div class="mh">${MONTHS_N[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}</div>`; }
    }
    h += cellHTML(a.type, o, i, it);
  }
  D.rendered = D.items.length;
  $('att-grid').insertAdjacentHTML('beforeend', h);
  renderMore();
}
function cellHTML(type, o, i, it){
  if (type === 'photo'){ const s = pick(o, 110 * DPR) || {}; return `<div class="cell" data-ai="${i}"><img src="${esc(s.url || '')}" onerror="__imgErr(this)" loading="lazy" decoding="async" alt=""></div>`; }
  if (type === 'video'){
    const img = (o.image && (o.image.find(x => x.width >= 240) || o.image[o.image.length - 1])) || {};
    const th = img.url || o.photo_320 || '';
    return `<div class="cell" data-ai="${i}">${th ? `<img src="${esc(th)}" loading="lazy" alt="">` : ''}<span class="du">${ic('play')}${fmtDur(o.duration)}</span></div>`;
  }
  if (type === 'audio_message'){
    return `<div class="cell voicec" data-ai="${i}" data-src="${esc(o.link_mp3 || o.link_ogg || '')}" data-dur="${o.duration || 0}"><div class="vb"><svg class="i pl"><use href="#i-play"/></svg><svg class="i vpa"><use href="#i-pause"/></svg></div><span>${fmtDur(o.duration)}</span><small>${esc(firstName(it.from_id) || '')}</small></div>`;
  }
  if (type === 'doc'){
    const ps = o.preview && o.preview.photo && o.preview.photo.sizes;
    const pv = ps ? (pick({ sizes: ps.map(s => ({ ...s, url: s.src })) }, 200) || {}).url : '';
    if (pv) return `<div class="cell tile2 img" data-ai="${i}"><img src="${esc(pv)}" onerror="__imgErr(this)" loading="lazy" alt=""><span class="ext">${esc(o.ext || '')}</span><div class="nm">${esc(o.title || 'Документ')}</div></div>`;
    return `<div class="cell tile2" data-ai="${i}"><span class="ext">${esc((o.ext || 'file').slice(0, 5))}</span><div class="nm">${esc(o.title || 'Документ')}</div><span class="sz">${fmtSize(o.size || 0)}</span></div>`;
  }
  if (type === 'link'){
    const th = o.photo ? (pick(o.photo, 200) || {}).url : '';
    let host = ''; try { host = new URL(o.url).hostname.replace(/^www\./, ''); } catch(e){}
    if (th) return `<div class="cell tile2 img" data-ai="${i}"><img src="${esc(th)}" loading="lazy" alt=""><span class="ext">${esc(host.split('.')[0].slice(0, 10))}</span></div>`;
    return `<div class="cell tile2" data-ai="${i}"><span class="ext">${ic('link').replace('class="i"', 'class="i" style="width:12px;height:12px"')}</span><div class="nm">${esc(o.title || host)}</div><span class="sz">${esc(host)}</span></div>`;
  }
  return '';
}
$('att-grid').addEventListener('click', e => {
  const c = e.target.closest('[data-ai]'); if (!c) return;
  const D = AT.data[AT.tab], it = D.items[+c.dataset.ai]; if (!it) return;
  const a = it.attachment, o = a[a.type];
  if (a.type === 'photo'){
    const list = D.items.map(x => photoItem(x.attachment.photo, { date: x.attachment.photo.date, from_id: x.from_id }, x.message_id));
    openViewer(list, +c.dataset.ai, { goto:true });
  } else if (a.type === 'video'){ const k = vidKey(o); VIDS[k] = o; openVideoFull(k); }
  else if (a.type === 'audio_message') toggleVoiceCell(c);
  else if (a.type === 'doc'){
    const ps = o.preview && o.preview.photo && o.preview.photo.sizes;
    if (ps && /^(jpe?g|png|webp|gif|heic|bmp)$/i.test(o.ext || '')){
      const b = ps.slice().sort((x, y) => y.width - x.width)[0];
      openViewer([{ thumb: b.src, full: o.ext === 'gif' ? o.url : b.src, date: o.date, from: it.from_id, mid: it.message_id, text: o.title, url: o.url, name: o.title }], 0);
    } else downloadFile(o.url, o.title);
  } else if (a.type === 'link') openUrl(o.url);
});
function toggleVoiceCell(c){
  if (voiceEl === c){ if (player.paused) player.play().catch(() => {}); else player.pause(); return; }
  stopVoice(); voiceEl = c; player.src = c.dataset.src; player.playbackRate = voiceSpeed; player.play().catch(() => toast('Не удалось воспроизвести'));
}
$('att-scroll').addEventListener('scroll', () => { const s = $('att-scroll'); if (s.scrollTop + s.clientHeight > s.scrollHeight - 500) loadAttach(); }, { passive:true });
document.querySelectorAll('#att-seg button').forEach(b => b.onclick = () => setTab(b.dataset.t));

/* ================= ПРОСМОТР ФОТО ================= */
let vItems = [], vIdx = 0, vScale = 1, vTx = 0, vTy = 0;
const vEl = $('viewer'), vTrack = $('v-track'), vSlots = [...vTrack.querySelectorAll('img')];
let vGoto = false;
function openViewer(items, idx, opts){
  if (!items.length) return;
  vItems = items; vIdx = Math.max(0, Math.min(idx, items.length - 1));
  vEl.classList.remove('hidden','ui-off'); vEl.style.setProperty('--vo', 1);
  vGoto = !!(opts && opts.goto);
  layoutViewer();
  vEl.classList.add('anim'); vSlots[1].style.transform = 'scale(.86)';
  requestAnimationFrame(() => requestAnimationFrame(() => { vSlots[1].style.transform = ''; }));
  setTimeout(() => vEl.classList.remove('anim'), 300);
  statusBar(true);
}
function closeViewer(){
  vEl.classList.add('anim'); vEl.style.setProperty('--vo', 0); vSlots[1].style.transform = (vSlots[1].style.transform || '') + ' scale(.9)';
  vSlots[1].style.opacity = '0';
  setTimeout(() => { vEl.classList.add('hidden'); vEl.classList.remove('anim'); vSlots[1].style.opacity = ''; vSlots[1].style.transform = ''; vTrack.style.setProperty('--dx', '0px'); statusBar(); }, 260);
}
function setSlot(img, it){
  if (!it){ img.removeAttribute('src'); img.style.visibility = 'hidden'; return; }
  img.style.visibility = '';
  if (img.dataset.full === it.full) return;
  img.dataset.full = it.full; img.src = it.thumb || it.full;
  if (it.full && it.full !== it.thumb){ const pre = new Image(); pre.onload = () => { if (img.dataset.full === it.full) img.src = it.full; }; pre.src = it.full; }
}
function layoutViewer(){
  vScale = 1; vTx = 0; vTy = 0; vSlots.forEach(s => s.style.transform = '');
  vTrack.style.setProperty('--dx', '0px');
  setSlot(vSlots[0], vItems[vIdx - 1]); setSlot(vSlots[1], vItems[vIdx]); setSlot(vSlots[2], vItems[vIdx + 1]);
  const it = vItems[vIdx];
  $('v-count').textContent = vItems.length > 1 ? (vIdx + 1) + ' из ' + vItems.length : 'Фотография';
  const who = it.from ? (it.from === me ? 'Вы' : (names[it.from] || '')) : '';
  $('v-sub').textContent = [who, it.date ? dayLabel(it.date) + ', ' + fmtTime(it.date) : ''].filter(Boolean).join(' · ');
  $('v-cap').textContent = it.text || '';
  $('v-goto').style.visibility = vGoto && it.mid && curChat ? 'visible' : 'hidden';
}
function applyZoom(){ vSlots[1].style.transform = `translate(${vTx}px,${vTy}px) scale(${vScale})`; }
function clampPan(){
  const img = vSlots[1], W = innerWidth, H = innerHeight;
  const mx = Math.max(0, (img.clientWidth * vScale - W) / 2), my = Math.max(0, (img.clientHeight * vScale - H) / 2);
  vTx = Math.max(-mx, Math.min(mx, vTx)); vTy = Math.max(-my, Math.min(my, vTy));
}
const ptrs = new Map(); let g = null, lastTap = 0, tapTimer = null;
vEl.addEventListener('pointerdown', e => {
  if (e.target.closest('.v-top')) return;
  vEl.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  vEl.classList.remove('anim');
  if (ptrs.size === 1) g = { x:e.clientX, y:e.clientY, tx:vTx, ty:vTy, mode:null, t:Date.now(), moved:false };
  else if (ptrs.size === 2){ const [a, b] = [...ptrs.values()]; g = { mode:'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: vScale, tx:vTx, ty:vTy, moved:true }; }
});
vEl.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId) || !g) return;
  ptrs.set(e.pointerId, { x:e.clientX, y:e.clientY });
  if (g.mode === 'pinch' && ptrs.size === 2){
    const [a, b] = [...ptrs.values()];
    vScale = Math.max(1, Math.min(5, g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0)); clampPan(); applyZoom(); return;
  }
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
  if (!g.moved) return;
  if (vScale > 1.01){ vTx = g.tx + dx; vTy = g.ty + dy; clampPan(); applyZoom(); return; }
  if (!g.mode) g.mode = Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'dismiss';
  if (g.mode === 'swipe'){
    const edge = (dx > 0 && vIdx === 0) || (dx < 0 && vIdx === vItems.length - 1);
    vTrack.style.setProperty('--dx', (edge ? dx * .3 : dx) + 'px');
  } else {
    vSlots[1].style.transform = `translateY(${dy}px) scale(${1 - Math.min(.25, Math.abs(dy) / 1600)})`;
    vEl.style.setProperty('--vo', Math.max(0, 1 - Math.abs(dy) / 420));
    vEl.classList.add('ui-off');
  }
});
function endPtr(e){
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (!g) return;
  if (g.mode === 'pinch'){ if (ptrs.size === 0){ if (vScale < 1.05){ vScale = 1; vTx = vTy = 0; vEl.classList.add('anim'); applyZoom(); } g = null; } else { const [a] = [...ptrs.values()]; g = { x:a.x, y:a.y, tx:vTx, ty:vTy, mode:null, moved:true }; } return; }
  if (ptrs.size) return;
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.moved){
    const now = Date.now();
    if (now - lastTap < 280){
      clearTimeout(tapTimer); lastTap = 0; vEl.classList.add('anim');
      if (vScale > 1){ vScale = 1; vTx = vTy = 0; } else { vScale = 2.6; vTx = (innerWidth / 2 - e.clientX) * 1.6; vTy = (innerHeight / 2 - e.clientY) * 1.6; clampPan(); }
      applyZoom();
    } else { lastTap = now; tapTimer = setTimeout(() => vEl.classList.toggle('ui-off'), 260); }
    g = null; return;
  }
  vEl.classList.add('anim');
  if (g.mode === 'swipe'){
    const W = innerWidth;
    if (dx < -70 && vIdx < vItems.length - 1){ vTrack.style.setProperty('--dx', -W + 'px'); setTimeout(() => shiftViewer(1), 300); }
    else if (dx > 70 && vIdx > 0){ vTrack.style.setProperty('--dx', W + 'px'); setTimeout(() => shiftViewer(-1), 300); }
    else vTrack.style.setProperty('--dx', '0px');
  } else if (g.mode === 'dismiss'){
    if (Math.abs(dy) > 110) closeViewer();
    else { vSlots[1].style.transform = ''; vEl.style.setProperty('--vo', 1); vEl.classList.remove('ui-off'); }
  }
  g = null;
}
function shiftViewer(d){
  vEl.classList.remove('anim');
  const imgs = vSlots;
  if (d > 0){ const f = imgs[0]; vTrack.appendChild(f.parentNode); vSlots.push(vSlots.shift()); }
  else { const l = imgs[2]; vTrack.insertBefore(l.parentNode, vTrack.firstChild); vSlots.unshift(vSlots.pop()); }
  vIdx += d; layoutViewer();
}
vEl.addEventListener('pointerup', endPtr); vEl.addEventListener('pointercancel', endPtr);
$('v-close').onclick = closeViewer;
$('vp-close').onclick = closeVideoFull;
$('vp-q').onclick = e => {
  const b = e.target.closest('[data-q]'); if (!b) return;
  const v = $('vp-body').querySelector('video'); if (!v) return;
  const t = v.currentTime; v.src = b.dataset.q; v.currentTime = t; v.play().catch(() => {});
  $('vp-q').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
};
$('v-dl').onclick = () => { const it = vItems[vIdx]; if (it) downloadFile(it.url || it.full, it.name || ('photo_' + (it.mid || Date.now()) + '_' + vIdx + '.jpg')); };
$('v-goto').onclick = () => { const it = vItems[vIdx]; if (!it || !it.mid) return; closeViewer(); closePanel('att-panel'); jumpTo(it.mid); };

/* ================= ФАЙЛЫ / ССЫЛКИ ================= */
function openUrl(u){
  if (!u) return;
  if (PL.Browser) PL.Browser.open({ url: u, toolbarColor: settings.dark ? '#08070c' : '#f4f3f8' }).catch(() => window.open(u, '_blank'));
  else window.open(u, '_blank');
}
async function downloadFile(url, name){
  if (!url) return;
  name = String(name || 'file').replace(/[\\/:*?"<>|]+/g, '_');
  if (PL.Filesystem && PL.Filesystem.downloadFile){
    toast('Скачиваем «' + name + '»…');
    try {
      await PL.Filesystem.downloadFile({ url, path: 'Диалоги/' + name, directory: 'DOCUMENTS', recursive: true });
      toast('Сохранено в «Документы/Диалоги»');
    } catch(e){
      try { await PL.Filesystem.downloadFile({ url, path: name, directory: 'CACHE', recursive: true }); openUrl(url); }
      catch(e2){ openUrl(url); }
    }
  } else openUrl(url);
}

/* ================= LONGPOLL И УВЕДОМЛЕНИЯ ================= */
async function startLongPoll(){
  const gen = ++lpGen; clearTimeout(lpTimer);
  try {
    const r = await api('messages.getLongPollServer', { lp_version: 3 });
    if (gen !== lpGen) return;
    poll(gen, r.server, r.key, r.ts);
  } catch(e){ if (gen === lpGen) lpTimer = setTimeout(startLongPoll, 15000); }
}
async function poll(gen, server, key, ts){
  if (gen !== lpGen) return;
  try {
    const r = await fetch(`https://${server}?act=a_check&key=${key}&ts=${ts}&wait=25&mode=2&version=3`);
    const d = await r.json();
    if (gen !== lpGen) return;
    if (d.failed){ if (d.failed === 1){ poll(gen, server, key, d.ts); } else startLongPoll(); return; }
    (d.updates || []).forEach(handleLP);
    poll(gen, server, key, d.ts);
  } catch(e){ lpTimer = setTimeout(() => poll(gen, server, key, ts), 5000); }
}
let dlgRefreshT = null;
function handleLP(u){
  if (typingHook(u)) return;
  if (u[0] === 8 || u[0] === 9){ try { recOnline(Math.abs(u[1]), u[0] === 8, u[3]); } catch(e){} return; }
  if (u[0] === 4){
    const peer = u[3], out = (u[2] & 2) !== 0, extra = u[6] || {};
    if (curChat === peer && screen === 'chat' && !jumpMode){ clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNewest(chatGen, 30).catch(() => {}), 250); }
    clearTimeout(dlgRefreshT); dlgRefreshT = setTimeout(() => loadDialogs(true), 1200);
    if (u[0] === 4 && !out && settings.notif && notifAllowed(peer) && (!appActive || curChat !== peer)){
      const d = dmap[peer];
      const from = extra.from ? +extra.from : peer;
      const title = (d && d.name) || extra.title || names[peer] || 'Новое сообщение';
      let body = decode(u[5] || '') || (u[7] && Object.keys(u[7]).length ? 'Вложение' : 'Сообщение');
      if (peer > 2e9 && names[from]) body = firstName(from) + ': ' + body;
      notify(title, body, peer);
    }
  } else if (u[0] === 7){
    const peer = u[1], id = u[2];
    if (dmap[peer]) dmap[peer].outRead = Math.max(dmap[peer].outRead || 0, id);
    if (curChat === peer) document.querySelectorAll('#msgs .m.out .time use').forEach(us => {
      const m = us.closest('.m'); if (m && +m.dataset.mid <= id) us.setAttribute('href', '#i-check2');
    });
  } else if (u[0] === 6){ clearTimeout(dlgRefreshT); dlgRefreshT = setTimeout(() => loadDialogs(true), 1200);
  } else if (u[0] === 5 && curChat === u[3] && !jumpMode){ clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNewest(chatGen, 50).catch(() => {}), 300); }
}
let notifReady = false;
async function ensureNotif(){
  if (!PL.LocalNotifications){ if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); return true; }
  try {
    let p = await PL.LocalNotifications.checkPermissions();
    if (p.display !== 'granted') p = await PL.LocalNotifications.requestPermissions();
    if (p.display !== 'granted'){ toast('Разрешите уведомления в настройках Android'); return false; }
    if (!notifReady){
      await PL.LocalNotifications.createChannel({ id:'msgs', name:'Сообщения', description:'Новые сообщения', importance:4, visibility:1, vibration:true }).catch(() => {});
      PL.LocalNotifications.addListener('localNotificationActionPerformed', ev => {
        const peer = ev && ev.notification && ev.notification.extra && ev.notification.extra.peer;
        if (peer && acc){ prevScreen = 'main'; openChat(+peer); }
      });
      notifReady = true;
    }
    return true;
  } catch(e){ return false; }
}
function notify(title, body, peer){
  if (nativeSvc && !appActive) return;
  if (peer && isMuted(peer)) return;
  if (PL.LocalNotifications){
    PL.LocalNotifications.schedule({ notifications: [{ id: Math.floor(Math.random() * 2e9), title, body, channelId:'msgs', extra:{ peer }, group:'vkd' }] }).catch(() => {});
  } else if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
}

/* ================= НАСТРОЙКИ UI ================= */
function renderSettings(){
  $('set-dark').checked = settings.dark;
  $('set-font').value = settings.font; $('font-v').textContent = settings.font + ' px';
  $('set-notif').checked = settings.notif; $('set-auto').checked = settings.auto;
  $('set-vault').checked = settings.vault !== false; $('set-bio').checked = settings.bio && !!savedPin(); $('set-relock').checked = settings.relock; $('set-vkdot').checked = !!settings.markRead; { if (settings.autoLockSecs == null) settings.autoLockSecs = (settings.autoLockMins || 0) * 60; const ix = LOCK_STEPS.findIndex(v => v >= settings.autoLockSecs); $('set-lock-mins').value = ix < 0 ? LOCK_STEPS.length - 1 : ix; $('lock-mins-v').textContent = lockLbl(settings.autoLockSecs); }
  $('set-cover').checked = !!settings.cover; $('set-blurpv').checked = !!settings.blurPv; $('set-notif-mode').value = settings.notifMode || 'all'; $('set-gh-token').value = settings.ghToken || '';
  $('pin-state').textContent = savedPin() ? 'Включён' : 'Выключен';
  $('bio-state').textContent = !savedPin() ? 'Сначала задайте ПИН-код' : settings.bio ? 'Включён' : 'Выключен';
  $('acc-state').textContent = acc ? (acc.name || 'id' + acc.id) + ' · всего ' + accounts.length : '';
  $('color-state').textContent = (PRESETS.find(p => p[0].toLowerCase() === settings.acc.toLowerCase()) || [settings.acc, settings.acc.toUpperCase()])[1]; $('color-dot').style.background = settings.acc;
  cacheInfo();
}
async function cacheInfo(){
  const keys = await DB.keys('chats', me + ':');
  let size = '';
  try { const e = await navigator.storage.estimate(); size = ' · ' + fmtSize(e.usage || 0); } catch(e){}
  $('cache-info').textContent = keys.length + ' ' + plural(keys.length, 'чат', 'чата', 'чатов') + size;
}
$('set-dark').onchange = e => { settings.dark = e.target.checked; saveSettings(); };
$('set-font').oninput = e => { settings.font = +e.target.value; $('font-v').textContent = settings.font + ' px'; saveSettings(); };
$('set-auto').onchange = e => { settings.auto = e.target.checked; saveSettings(); clearInterval(autoTimer); if (settings.auto) autoTimer = setInterval(() => appActive && loadDialogs(true), 30000); };
$('set-relock').onchange = e => { settings.relock = e.target.checked; saveSettings(); };
const LOCK_STEPS = [0, 5, 10, 15, 30, 45, 60, 90, 120, 180, 300];
const lockLbl = sec => sec ? (sec >= 60 && sec % 60 === 0 ? (sec / 60) + ' мин' : sec + ' сек') + ' бездействия' : 'Выключена';
$('set-lock-mins').oninput = e => { settings.autoLockSecs = LOCK_STEPS[+e.target.value] || 0; $('lock-mins-v').textContent = lockLbl(settings.autoLockSecs); saveSettings(); resetActivityTimer(); };
$('set-vault').onchange = e => { settings.vault = e.target.checked; saveSettings(); if (!e.target.checked && PL.Filesystem) PL.Filesystem.deleteFile({ path: VAULT, directory: 'DATA' }).catch(() => {}); toast(e.target.checked ? 'Токены хранятся в памяти устройства' : 'Токены удалены из памяти'); };
$('set-vkdot').onchange = e => { settings.markRead = e.target.checked; if (e.target.checked && curChat && screen === 'chat') vkMarkRead(curChat); saveSettings(); renderDialogs(); renderHome(); };
$('set-notif').onchange = async e => {
  if (e.target.checked){ const ok = await ensureNotif(); if (!ok){ e.target.checked = false; return; } }
  settings.notif = e.target.checked; saveSettings();
  if (settings.notif) toast('Уведомления включены');
};
$('set-bio').onchange = async e => {
  const want = e.target.checked;
  if (!want){ settings.bio = false; saveSettings(); renderSettings(); return; }
  e.target.checked = false;
  const av = await bioAvailable();
  if (!av.ok){ toast(av.why); return; }
  const enable = async () => {
    lockMode = 'verify';
    try { await PL.NativeBiometric.verifyIdentity({ reason:'Подтвердите отпечаток', title:'Вход по отпечатку', subtitle:'Приложите палец для включения', negativeButtonText:'Отмена', maxAttempts:5 }); settings.bio = true; saveSettings(); toast('Вход по отпечатку включён'); }
    catch(err){ toast('Отпечаток не подтверждён'); }
    lockMode = 'unlock'; renderSettings();
  };
  if (!savedPin()){ toast('Сначала придумайте ПИН-код'); afterPinSet = enable; showLock('set1'); }
  else enable();
};
$('row-pin').onclick = () => {
  if (savedPin()){
    if (confirm('Отключить ПИН-код? Вход по отпечатку тоже выключится.\n\nНажмите «Отмена», чтобы задать новый код.')){ localStorage.removeItem('vkd_pin'); settings.bio = false; saveSettings(); renderSettings(); toast('ПИН-код отключён'); }
    else showLock('set1');
  } else showLock('set1');
};
$('row-clear').onclick = async () => {
  if (!confirm('Удалить сохранённые чаты для этого аккаунта? Они загрузятся заново при открытии.')) return;
  await DB.delPrefix('chats', me + ':'); cacheInfo(); renderHome(); toast('Кэш очищен');
};
$('row-emergency').onclick = async () => {
  if (!confirm('Экстренная очистка удалит все аккаунты, токены, кэш и настройки на этом устройстве. Продолжить?')) return;
  await DB.delPrefix('chats', ''); await DB.delPrefix('kv', ''); localStorage.clear(); accounts=[]; acc=null; token=''; me=0; started=false; stopAll(); closePanel('settings-panel'); showLogin(); toast('Локальные данные удалены');
};
$('row-accounts').onclick = openSheet;
$('row-update').onclick = checkUpdates;
$('row-logout').onclick = () => acc && removeAccount(acc.id);

function resetActivityTimer(){ lastActivityAt = Date.now(); clearInterval(activityTimer); if (settings.autoLockSecs && savedPin()) activityTimer = setInterval(() => { if (started && appActive && Date.now() - lastActivityAt >= settings.autoLockSecs * 1000 && $('lock').classList.contains('hidden')) showLock('unlock'); }, 1500); }
['click','pointerdown','keydown','touchstart'].forEach(ev => document.addEventListener(ev, () => { lastActivityAt = Date.now(); } , { passive:true }));
/* ================= ОБРАБОТЧИКИ ================= */
$('pin-pad').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) pressPin(b.dataset.k); });
$('lock-cancel').onclick = () => { afterPinSet = null; pinKey = 'vkd_pin'; hideLock(); };
$('go').onclick = () => addAccount($('link').value.trim());
$('login-back').onclick = () => acc && show('home', true);
function accClick(e){
  const rm = e.target.closest('[data-rm]'); if (rm){ e.stopPropagation(); removeAccount(+rm.dataset.rm); return; }
  const c = e.target.closest('[data-acc]'); if (!c) return;
  const a = accounts.find(x => x.id === +c.dataset.acc); if (!a) return;
  if (a.expired){ closeSheet(); showLogin(); $('lerr').textContent = 'Вставьте новый токен для «' + (a.name || a.id) + '»'; $('link').focus(); return; }
  if (acc && a.id === acc.id && started){ closeSheet(); if (screen === 'login') show('home', true); return; }
  switchTo(a);
}
$('saved-list').addEventListener('click', accClick);
$('sheet-list').addEventListener('click', accClick);
$('sheet-add').onclick = () => { closeSheet(); closePanel('settings-panel'); showLogin(); setTimeout(() => $('link').focus(), 300); };
$('backdrop').onclick = closeSheet;

let pinPressTimer = null, pinPressTarget = null;
document.addEventListener('pointerdown', e => {
  const row = e.target.closest('.dlg[data-peer]');
  if (!row || e.target.closest('[data-act]')) return;
  pinPressTarget = row;
  clearTimeout(pinPressTimer);
  pinPressTimer = setTimeout(() => { if (pinPressTarget === row) { row.dataset.pinHandled = '1'; buzz(18); openDlgMenu(+row.dataset.peer); } }, 650);
}, { passive:true });
document.addEventListener('pointerup', () => { clearTimeout(pinPressTimer); pinPressTimer = null; });
document.addEventListener('pointercancel', () => { clearTimeout(pinPressTimer); pinPressTimer = null; });
document.addEventListener('click', e => {
  const o = e.target.closest('[data-open]'); if (o){ openPanel(o.dataset.open + '-panel'); return; }
  const gEl = e.target.closest('[data-go]');
  if (gEl){
    const go = gEl.dataset.go;
    if (go === 'accounts') return openSheet();
    filter = go === 'unread' ? 'unread' : 'all';
    document.querySelectorAll('#chips .chip').forEach(c => c.classList.toggle('on', c.dataset.f === filter));
    listAnimated = false; show('main'); renderDialogs(); $('main-scroll').scrollTop = 0; return;
  }
  const global = e.target.closest('[data-global-peer]');
  if (global){ e.stopPropagation(); const peer = +global.dataset.globalPeer, id = +global.dataset.globalId; globalSearchActive = false; openChat(peer).then(() => jumpTo(id)); return; }
  const profile = e.target.closest('[data-profile]');
  if (profile){ e.stopPropagation(); loadProfile(+profile.dataset.profile); return; }
  const p = e.target.closest('[data-peer]');
  if (p && !e.target.closest('#msgs')){ if (p.dataset.pinHandled){ delete p.dataset.pinHandled; return; } prevScreen = screen === 'home' ? 'home' : 'main'; openChat(+p.dataset.peer); }
});
$('chips').addEventListener('click', e => {
  const c = e.target.closest('.chip'); if (!c) return;
  filter = c.dataset.f; document.querySelectorAll('#chips .chip').forEach(x => x.classList.toggle('on', x === c));
  listAnimated = false; renderDialogs();
});
$('q').oninput = () => { if (!$('q').value.trim() && globalSearchActive){ globalSearchActive = false; renderDialogs(); } else if (!globalSearchActive) renderDialogs(); };
$('q').onkeydown = e => { if (e.key === 'Enter') globalSearch($('q').value); };
$('refresh').onclick = () => loadDialogs();
$('home-refresh').onclick = () => { loadDialogs(); toast('Обновляем…'); };
$('main-back').onclick = () => show('home', true);
$('back').onclick = leaveChat;
$('close-settings').onclick = () => closePanel('settings-panel');
$('profile-close').onclick = () => closePanel('profile-panel');
document.addEventListener('click', e => { const b=e.target.closest('[data-panel-close]'); if (b) closePanel(b.dataset.panelClose); const m=e.target.closest('[data-media-url]'); if (m) openUrl(m.dataset.mediaUrl); });
$('chat-info-close').onclick = () => closePanel('chat-info-panel');
$('btn-chat-info').onclick = () => openChatInfo();
$('c-av').addEventListener('click', () => curChat && loadProfile(curChat));
$('att-close').onclick = () => closePanel('att-panel');
$('btn-att').onclick = openAttach;
$('btn-chat-search').onclick = () => toggleSearch(!$('chat-search').classList.contains('open'));
$('q-chat').onkeydown = e => { if (e.key === 'Enter') searchInChat($('q-chat').value.trim()); };
['q-chat-from','q-chat-to','q-chat-author','q-chat-att'].forEach(id => $(id).addEventListener('change', () => searchInChat($('q-chat').value.trim())));
$('search-results').addEventListener('click', e => { const r = e.target.closest('[data-jump]'); if (r) jumpTo(+r.dataset.jump); });
[['main-scroll','main-bar'],['home-scroll','home-bar'],['set-scroll','set-bar']].forEach(([s, b]) => {
  $(s).addEventListener('scroll', () => $(b).classList.toggle('lined', $(s).scrollTop > 40), { passive:true });
});
$('home-bar').classList.add('always');

if (PL.App){
  PL.App.addListener('backButton', () => goBack());
  PL.App.addListener('appStateChange', st => {
    appActive = st.isActive;
    if (!st.isActive){ hiddenAt = Date.now(); return; }
    if (settings.relock && savedPin() && hiddenAt && Date.now() - hiddenAt > 30000 && lockMode === 'unlock' && started) showLock('unlock');
    if (started && acc && hiddenAt && Date.now() - hiddenAt > 20000){ loadDialogs(true); startLongPoll(); if (curChat && !jumpMode) syncNewest(chatGen, 30).catch(() => {}); }
    hiddenAt = 0; resetActivityTimer();
  });
} else {
  document.addEventListener('visibilitychange', () => { appActive = !document.hidden; });
}

/* =====================================================================
   НОВЫЙ БЛОК: утилиты, цвет, статистика, сравнение, значок, друзья, профили
   ===================================================================== */
const nmOf = id => (dmap[id] && dmap[id].name) || names[id] || ('id' + id);
const isOut = m => m.out === 1 || m.from_id === me;
const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch(e){ return d; } };
const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const fmtSpan = s => { s = Math.round(s); if (s < 60) return s + ' с'; if (s < 3600) return Math.round(s / 60) + ' мин'; if (s < 86400) return (s / 3600).toFixed(1).replace('.', ',') + ' ч'; return (s / 86400).toFixed(1).replace('.', ',') + ' дн'; };
const fmtN = n => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.', ',') + 'К' : String(n);
const SERIES = ['#6d5efc', '#ff7a59', '#16b9a5', '#e9b23a', '#e0498e'];

/* ---- иллюстрации пустых экранов ---- */
const EMPTY_ART = {
  chat: '<path d="M16 24a8 8 0 0 1 8-8h32a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H38l-10 9v-9h-4a8 8 0 0 1-8-8z"/><path d="M28 31h24M28 39h14"/>',
  users: '<circle cx="30" cy="30" r="9"/><path d="M14 58c0-9 7-15 16-15s16 6 16 15"/><circle cx="54" cy="34" r="6"/><path d="M52 46c8 0 14 5 14 12"/>',
  chart: '<path d="M14 62V18M14 62h52"/><rect x="24" y="40" width="8" height="16" rx="2"/><rect x="38" y="28" width="8" height="28" rx="2"/><rect x="52" y="34" width="8" height="22" rx="2"/>',
  image: '<rect x="12" y="16" width="56" height="48" rx="8"/><circle cx="30" cy="34" r="5"/><path d="M12 54l16-14 12 10 10-8 18 14"/>',
  file: '<path d="M24 12h22l14 14v36a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4z"/><path d="M46 12v14h14M30 42h20M30 52h14"/>',
  lock: '<rect x="18" y="34" width="44" height="30" rx="8"/><path d="M28 34V26a12 12 0 0 1 24 0v8"/><circle cx="40" cy="49" r="3"/>'
};
const emptyHTML = (kind, text, sub) => `<div class="empty"><svg viewBox="0 0 80 80" class="empty-art">${EMPTY_ART[kind] || EMPTY_ART.chat}</svg><b>${esc(text)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
const skeletonRows = n => Array.from({ length: n }, () => '<div class="sk-row"><i class="skl sk-av"></i><div><i class="skl sk-l1"></i><i class="skl sk-l2"></i></div></div>').join('');

/* ---- цвета ---- */
function hexToRgb(h){ h = String(h).replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); if (!/^[0-9a-f]{6}$/i.test(h)) return null; return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); }
const rgbToHex = (r, g, b) => '#' + [r, g, b].map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
function rgbToHsv(r, g, b){ r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d){ if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; }
function hsvToRgb(h, s, v){ const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c; let r = 0, g = 0, b = 0; if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x]; return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; }
function accentVars(c){ return { '--acc': c, '--acc2': `color-mix(in oklab,${c} 70%,#fff)`, '--acc-soft': `color-mix(in oklab,${c} 12%,transparent)`, '--grad': `linear-gradient(135deg,${c} 0%,color-mix(in oklab,${c} 70%,#fff) 100%)` }; }

let cwState = { h: 250, s: .6, v: 1, cb: null }, cwDraw = false;
function cwPaint(){
  const cv = $('cw-wheel'), ctx = cv.getContext('2d'), W = cv.width, R = W / 2, img = ctx.createImageData(W, W), v = cwState.v;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++){
    const dx = x - R + .5, dy = y - R + .5, r = Math.hypot(dx, dy), i = (y * W + x) * 4;
    if (r > R - 1){ img.data[i + 3] = 0; continue; }
    const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, [R_, G_, B_] = hsvToRgb(h, r / R, v);
    img.data[i] = R_; img.data[i + 1] = G_; img.data[i + 2] = B_; img.data[i + 3] = r > R - 2 ? 150 : 255;
  }
  ctx.putImageData(img, 0, 0);
}
function cwSync(from){
  const [r, g, b] = hsvToRgb(cwState.h, cwState.s, cwState.v), hex = rgbToHex(r, g, b);
  const R = 50, a = cwState.h * Math.PI / 180;
  $('cw-knob').style.left = (50 + Math.cos(a) * cwState.s * R) + '%'; $('cw-knob').style.top = (50 + Math.sin(a) * cwState.s * R) + '%';
  $('cw-knob').style.background = hex; $('cw-prev').style.background = hex;
  if (from !== 'hex') $('cw-hex').value = hex.toUpperCase();
  if (from !== 'rgb') $('cw-rgb').value = [r, g, b].map(Math.round).join(', ');
  $('cw-v').value = Math.round(cwState.v * 100);
  if (cwState.cb) cwState.cb(hex);
}
function cwSet(hex, from){ const c = hexToRgb(hex); if (!c) return; [cwState.h, cwState.s, cwState.v] = rgbToHsv(...c); if (from !== 'v') cwPaint(); cwSync(from); }
function openColorSheet(initial, cb, title){
  cwState.cb = null; $('color-sheet').querySelector('h3').textContent = title || 'Цвет оформления';
  $('color-backdrop').classList.add('open'); $('color-sheet').classList.add('open');
  $('cw-pre').innerHTML = PRESETS.map(([c, n]) => `<button class="sw" title="${n}" data-c="${c}" style="background:${c}"></button>`).join('');
  cwSet(initial || settings.acc); cwState.cb = cb;
}
function closeColorSheet(){ $('color-backdrop').classList.remove('open'); $('color-sheet').classList.remove('open'); cwState.cb = null; }
(function(){
  const cv = $('cw-wheel');
  const move = e => { const b = cv.getBoundingClientRect(), dx = e.clientX - b.left - b.width / 2, dy = e.clientY - b.top - b.height / 2, R = b.width / 2; cwState.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360; cwState.s = Math.min(1, Math.hypot(dx, dy) / R); cwSync(); };
  cv.addEventListener('pointerdown', e => { cwDraw = true; cv.setPointerCapture(e.pointerId); move(e); });
  cv.addEventListener('pointermove', e => { if (cwDraw) move(e); });
  ['pointerup', 'pointercancel'].forEach(ev => cv.addEventListener(ev, () => { cwDraw = false; }));
  $('cw-v').oninput = e => { cwState.v = +e.target.value / 100; cwPaint(); cwSync(); };
  $('cw-hex').oninput = e => { let v = e.target.value.trim(); if (v && v[0] !== '#') v = '#' + v; if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) cwSet(v, 'hex'); };
  $('cw-rgb').oninput = e => { const a = e.target.value.match(/\d+/g); if (a && a.length >= 3) cwSet(rgbToHex(+a[0], +a[1], +a[2]), 'rgb'); };
  $('cw-pre').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) cwSet(b.dataset.c); });
  $('cw-ok').onclick = closeColorSheet; $('color-backdrop').onclick = closeColorSheet;
  $('row-color').onclick = () => openColorSheet(settings.acc, c => { settings.acc = c; saveSettings(); $('color-dot').style.background = c; $('color-state').textContent = c.toUpperCase(); });
})();

/* ---- график-столбики ---- */
function barsHTML(vals, labels, opt = {}){
  const mx = Math.max(1, ...vals), peak = vals.indexOf(Math.max(...vals));
  return `<div class="bars${opt.tall ? ' tall' : ''}">${vals.map((v, i) => `<div class="bc${i === peak && mx > 1 ? ' pk' : ''}" title="${esc(labels[i])}: ${v}"><i style="height:${Math.max(v ? 6 : 2, v / mx * 100)}%"></i><em>${opt.every && i % opt.every ? '' : esc(labels[i])}</em></div>`).join('')}</div>`;
}
const hbar = (label, val, mx, right, color, attrs = '') => `<div class="hb"${attrs}><div class="hb-t"><span>${label}</span><b>${right}</b></div><div class="hb-bar"><i style="width:${mx ? Math.max(2, val / mx * 100) : 0}%;${color ? 'background:' + color : ''}"></i></div></div>`;
const kpi = (v, l) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
const STOP = new Set('это как так что для или при его все тоже уже ещё еще было были будет если когда только очень можно надо просто потом тогда чтобы этого этот эта эти там тут вот нет да мне меня тебе тебя тебе мой моя мои твой себя себе они она оно его ему них ним них нас вас вам нам кто чем чего где куда почему потому который которая сейчас пока даже после перед между через без над под про этом тоже ладно окей ага ну вообще короче типа блин'.split(' '));

function collect(chats, rangeDays){
  const since = rangeDays ? Date.now() / 1000 - rangeDays * 86400 : 0;
  const A = { total: 0, out: 0, inc: 0, hours: Array(24).fill(0), wd: Array(7).fill(0), months: {}, days: new Set(), att: 0, chars: 0, by: {}, types: { user: 0, chat: 0, group: 0 }, words: {}, perDay: {} };
  for (const c of chats){
    const d = dmap[c.peer], t = d ? d.type : (c.peer > 2e9 ? 'chat' : c.peer < 0 ? 'group' : 'user');
    for (const m of c.items || []){
      if (!m || m.action || !m.date || m.date < since) continue;
      A.total++; isOut(m) ? A.out++ : A.inc++;
      const dt = new Date(m.date * 1000), dk = dt.getFullYear() + '-' + dt.getMonth() + '-' + dt.getDate();
      A.hours[dt.getHours()]++; A.wd[(dt.getDay() + 6) % 7]++;
      const mk = dt.getFullYear() + '-' + p2(dt.getMonth() + 1); A.months[mk] = (A.months[mk] || 0) + 1;
      A.days.add(dk); A.perDay[dk] = (A.perDay[dk] || 0) + 1;
      if (m.attachments && m.attachments.length) A.att++;
      if (m.text){ A.chars += m.text.length; if (isOut(m)) String(m.text).toLowerCase().replace(/[^a-zа-яё0-9 ]/gi, ' ').split(/\s+/).forEach(w => { if (w.length > 3 && !STOP.has(w)) A.words[w] = (A.words[w] || 0) + 1; }); }
      A.by[c.peer] = (A.by[c.peer] || 0) + 1; A.types[t] = (A.types[t] || 0) + 1;
    }
  }
  return A;
}
let statRange = 0;
async function openAccountStats(){
  const body = $('account-stats-body'); body.innerHTML = '<div class="pad">' + skeletonRows(4) + '</div>';
  const chats = await readCachedChats();
  const draw = () => {
    const A = collect(chats, statRange);
    const seg = `<div class="seg2" id="stat-range">${[[7, '7 дней'], [30, '30 дней'], [365, 'Год'], [0, 'Всё время']].map(([v, l]) => `<button data-r="${v}" class="${v === statRange ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (!A.total){ body.innerHTML = `<div class="pad">${seg}</div>` + emptyHTML('chart', 'Пока нечего считать', chats.length ? 'За выбранный период нет сообщений в кэше' : 'Откройте несколько чатов, чтобы история попала в кэш'); bind(); return; }
    const mk = Object.keys(A.months).sort().slice(-12), ml = mk.map(k => MONTHS_N[+k.slice(5) - 1].slice(0, 3));
    const top = Object.entries(A.by).sort((a, b) => b[1] - a[1]).slice(0, 8), tmx = top[0][1];
    const busiest = Object.entries(A.perDay).sort((a, b) => b[1] - a[1])[0];
    const words = Object.entries(A.words).sort((a, b) => b[1] - a[1]).slice(0, 14);
    const outP = Math.round(A.out / A.total * 100), tt = A.types.user + A.types.chat + A.types.group || 1;
    body.innerHTML = `<div class="pad">${seg}
      <div class="kpis">${kpi(fmtN(A.total), 'сообщений')}${kpi(A.days.size, 'активных дней')}${kpi((A.total / Math.max(1, A.days.size)).toFixed(1).replace('.', ','), 'в день')}${kpi(Math.round(A.chars / Math.max(1, A.total)), 'символов в среднем')}</div>
      <div class="cd"><div class="cd-h">Входящие и исходящие</div><div class="split"><i style="width:${outP}%"></i></div>
        <div class="split-l"><span><em class="d1"></em>Вы · ${A.out} (${outP}%)</span><span><em class="d2"></em>Вам · ${A.inc} (${100 - outP}%)</span></div></div>
      <div class="cd"><div class="cd-h">Активность по часам</div>${barsHTML(A.hours, A.hours.map((_, i) => i + ''), { every: 3 })}</div>
      <div class="cd"><div class="cd-h">По дням недели</div>${barsHTML(A.wd, ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'])}</div>
      ${mk.length > 1 ? `<div class="cd"><div class="cd-h">По месяцам</div>${barsHTML(mk.map(k => A.months[k]), ml)}</div>` : ''}
      <div class="cd"><div class="cd-h">Топ собеседников</div>${top.map(([p, n]) => hbar(esc(nmOf(+p)), n, tmx, n, '', ` data-peer="${p}"`)).join('')}</div>
      <div class="cd"><div class="cd-h">Где вы общаетесь</div>
        ${hbar('Личные', A.types.user, tt, A.types.user)}${hbar('Беседы', A.types.chat, tt, A.types.chat, 'var(--c2)')}${hbar('Сообщества', A.types.group, tt, A.types.group, 'var(--c3)')}</div>
      ${busiest ? `<div class="cd"><div class="cd-h">Самый активный день</div><div class="big-n">${busiest[1]}<small>${plural(busiest[1], 'сообщение', 'сообщения', 'сообщений')}</small></div></div>` : ''}
      ${words.length ? `<div class="cd"><div class="cd-h">Ваши частые слова</div><div class="cloud">${words.map(([w, n], i) => `<span style="font-size:${13 + Math.round(n / words[0][1] * 9)}px;opacity:${1 - i * .035}">${esc(w)}</span>`).join('')}</div></div>` : ''}
      <p class="note">Считается по истории чатов, которая собирается в фоне: ${chats.length} ${plural(chats.length, 'чат', 'чата', 'чатов')}, ${fmtN(chats.reduce((s, c) => s + (c.items || []).length, 0))} сообщений.</p></div>`;
    bind();
  };
  const bind = () => { const s = $('stat-range'); if (s) s.onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; statRange = +b.dataset.r; draw(); }; };
  draw();
}

/* ---- статистика диалога: кто первый, время ответа, длина ---- */
function dialogStats(items){
  const arr = (items || []).filter(m => m && !m.action && m.date).sort((a, b) => a.date - b.date);
  const S = { n: arr.length, w: {}, first: {}, resp: {}, len: {}, att: {}, maxGap: 0, hours: Array(24).fill(0), wd: Array(7).fill(0), words: {}, convs: 0 };
  let prev = null;
  for (const m of arr){
    const who = isOut(m) ? 'me' : String(m.from_id);
    S.w[who] = (S.w[who] || 0) + 1; S.len[who] = (S.len[who] || 0) + (m.text || '').length; if (m.attachments && m.attachments.length) S.att[who] = (S.att[who] || 0) + 1;
    const dt = new Date(m.date * 1000); S.hours[dt.getHours()]++; S.wd[(dt.getDay() + 6) % 7]++;
    String(m.text || '').toLowerCase().replace(/[^a-zа-яё0-9 ]/gi, ' ').split(/\s+/).forEach(w => { if (w.length > 3 && !STOP.has(w)) S.words[w] = (S.words[w] || 0) + 1; });
    if (prev){
      const gap = m.date - prev.date; if (gap > S.maxGap) S.maxGap = gap;
      const pw = isOut(prev) ? 'me' : String(prev.from_id);
      if (gap > 21600){ S.first[who] = (S.first[who] || 0) + 1; S.convs++; }
      else if (pw !== who && gap < 86400) (S.resp[who] = S.resp[who] || []).push(gap);
    } else { S.first[who] = 1; S.convs++; }
    prev = m;
  }
  S.med = k => { const a = (S.resp[k] || []).slice().sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
  return S;
}
function chatStatsHTML(items){
  const S = dialogStats(items); if (S.n < 2) return emptyHTML('chart', 'Недостаточно данных', 'Загрузите больше истории');
  const who = Object.keys(S.w).sort((a, b) => S.w[b] - S.w[a]), lab = k => k === 'me' ? 'Вы' : esc(names[k] || 'id' + k);
  const wmx = S.w[who[0]], words = Object.entries(S.words).sort((a, b) => b[1] - a[1]).slice(0, 14);
  const row = (title, fn) => `<div class="cd"><div class="cd-h">${title}</div>${who.slice(0, 6).map(k => fn(k)).join('')}</div>`;
  const fmx = Math.max(1, ...who.map(k => S.first[k] || 0));
  return `<div class="pad"><div class="kpis">${kpi(fmtN(S.n), 'сообщений')}${kpi(S.convs, 'бесед')}${kpi(fmtSpan(S.maxGap), 'самая долгая пауза')}</div>
    ${row('Кто сколько пишет', k => hbar(lab(k), S.w[k], wmx, S.w[k] + ' · ' + Math.round(S.w[k] / S.n * 100) + '%', k === 'me' ? '' : 'var(--c2)'))}
    ${row('Кто начинает разговор', k => hbar(lab(k), S.first[k] || 0, fmx, S.first[k] || 0, k === 'me' ? '' : 'var(--c2)'))}
    ${row('Типичное время ответа', k => { const m = S.med(k); return `<div class="line"><span>${lab(k)}</span><b>${m == null ? '—' : fmtSpan(m)}</b></div>`; })}
    ${row('Средняя длина сообщения', k => `<div class="line"><span>${lab(k)}</span><b>${Math.round(S.len[k] / S.w[k])} симв.</b></div>`)}
    <div class="cd"><div class="cd-h">Активность по часам</div>${barsHTML(S.hours, S.hours.map((_, i) => i + ''), { every: 3 })}</div>
    <div class="cd"><div class="cd-h">По дням недели</div>${barsHTML(S.wd, ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'])}</div>
    ${words.length ? `<div class="cd"><div class="cd-h">Частые слова</div><div class="cloud">${words.map(([w, n], i) => `<span style="font-size:${13 + Math.round(n / words[0][1] * 9)}px;opacity:${1 - i * .035}">${esc(w)}</span>`).join('')}</div></div>` : ''}</div>`;
}

const Identity = IDN();
async function applySecure(){ if (Identity) { try { await Identity.setSecure({ on: false }); } catch(e){} } }

/* ---- тема, оформление чатов, плотность ---- */
const isDarkNow = () => settings.themeMode === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : settings.themeMode === 'time' ? (new Date().getHours() >= 21 || new Date().getHours() < 7) : !!settings.dark;
function applyLook(){
  const r = document.documentElement, dk = isDarkNow();
  r.setAttribute('data-theme', dk ? 'dark' : 'light'); r.classList.toggle('oled', dk && !!settings.oled);
  r.style.setProperty('--br', (settings.bubbleR || 20) + 'px'); r.style.setProperty('--msg-fs', (settings.msgFs || 16) + 'px'); r.style.setProperty('--av', (settings.avSize || 54) + 'px');
  r.dataset.mdens = settings.mdens || 'compact'; r.dataset.blurpv = settings.blurPv ? '1' : '0'; r.dataset.dens = settings.dens || 'std'; r.dataset.bg = settings.chatBg || 'plain'; r.dataset.bub = settings.bubStyle || 'grad'; r.dataset.pv = settings.pvLines || 1; r.dataset.read = settings.readMode ? 1 : 0;
}
function openCustomization(){
  const S = settings, opt = (key, arr) => arr.map(([v, l]) => `<button data-k="${key}" data-v="${v}" class="${String(S[key] ?? arr[0][0]) === String(v) ? 'on' : ''}">${l}</button>`).join('');
  const draw = () => {
    $('customization-body').innerHTML = `<div class="pad">
      <div class="prev"><div class="pv-bub in">Привет! Как тебе новое оформление?</div><div class="pv-bub out">Выглядит отлично</div></div>
      ${looksHTML()}
      <div class="cd"><div class="cd-h">Тема</div><div class="seg2">${opt('themeMode', [['manual', 'Ручная'], ['system', 'Как в системе'], ['time', 'Ночью']])}</div>
        <label class="line"><span>Чисто чёрный фон</span><span class="switch"><input type="checkbox" id="cu-oled" ${S.oled ? 'checked' : ''}><span></span></span></label></div>
      <div class="cd"><div class="cd-h">Фон чата</div><div class="seg2 wrap">${opt('chatBg', [['plain', 'Простой'], ['grad', 'Градиент'], ['dots', 'Точки'], ['grid', 'Сетка'], ['aurora', 'Аврора']])}</div></div>
      <div class="cd"><div class="cd-h">Пузыри</div><div class="seg2">${opt('bubStyle', [['grad', 'Градиент'], ['solid', 'Сплошной'], ['soft', 'Мягкий']])}</div>
        <div class="seg2" style="margin-top:8px">${opt('mdens', [['compact', 'Компактно'], ['std', 'Свободно'], ['dense', 'Плотно']])}</div>
        <label class="line"><span>Анимация появления<small>Сообщения мягко всплывают при прокрутке</small></span><span class="switch"><input type="checkbox" id="cu-rv" ${S.rvAnim !== false ? 'checked' : ''}><span></span></span></label>
        <div class="line"><span>Скругление</span><input type="range" id="cu-r" min="6" max="28" value="${S.bubbleR || 20}"></div>
        <div class="line"><span>Размер текста</span><input type="range" id="cu-fs" min="13" max="21" value="${S.msgFs || 16}"></div></div>
      <div class="cd"><div class="cd-h">Список чатов</div><div class="seg2">${opt('dens', [['compact', 'Компактно'], ['std', 'Стандарт'], ['roomy', 'Свободно']])}</div>
        <div class="line"><span>Размер аватаров</span><input type="range" id="cu-av" min="40" max="64" value="${S.avSize || 54}"></div>
        <div class="seg2">${opt('pvLines', [['1', 'Одна строка'], ['2', 'Две строки']])}</div></div>
      <div class="cd"><label class="line"><span>Режим чтения<small>Без аватаров, крупнее текст</small></span><span class="switch"><input type="checkbox" id="cu-read" ${S.readMode ? 'checked' : ''}><span></span></span></label>
        <label class="line"><span>Вибрация при действиях</span><span class="switch"><input type="checkbox" id="cu-hap" ${S.haptic !== false ? 'checked' : ''}><span></span></span></label></div>${moreLook(S)}</div>`;
    const b = $('customization-body');
    b.onclick = e => { const o = e.target.closest('[data-k]'); if (!o) return; S[o.dataset.k] = isNaN(+o.dataset.v) ? o.dataset.v : +o.dataset.v; if (o.dataset.k === 'pvLines') S.pvLines = +o.dataset.v; saveSettings(); applyLook(); renderDialogs(); draw(); };
    $('cu-oled').onchange = e => { S.oled = e.target.checked; saveSettings(); applyLook(); };
    $('cu-rv').onchange = e => { S.rvAnim = e.target.checked; saveSettings(); };
    $('cu-r').oninput = e => { S.bubbleR = +e.target.value; saveSettings(); applyLook(); };
    $('cu-fs').oninput = e => { S.msgFs = +e.target.value; saveSettings(); applyLook(); };
    $('cu-av').oninput = e => { S.avSize = +e.target.value; saveSettings(); applyLook(); };
    $('cu-read').onchange = e => { S.readMode = e.target.checked; saveSettings(); applyLook(); };
    $('cu-hap').onchange = e => { S.haptic = e.target.checked; saveSettings(); };
    bindMore(S, draw);
  };
  draw();
}
const buzz = (ms = 10) => { if (settings.haptic !== false && navigator.vibrate) try { navigator.vibrate(ms); } catch(e){} };

/* ---- цвет отдельного чата ---- */
const ccKey = () => 'vkd_cc:' + me;
const chatColor = peer => (lsGet(ccKey(), {}))[peer] || '';
function setChatColor(peer, c){ const o = lsGet(ccKey(), {}); if (c) o[peer] = c; else delete o[peer]; lsSet(ccKey(), o); }
function paintChat(peer){ const el = $('chat'), c = chatColor(peer), v = accentVars(c || settings.acc); Object.entries(v).forEach(([k, x]) => c ? el.style.setProperty(k, x) : el.style.removeProperty(k)); el.classList.toggle('has-cc', !!c); }

/* ---- недавнее: профили и поиск ---- */
const rpKey = () => 'vkd_rp:' + me;
function pushRecent(id){ let a = lsGet(rpKey(), []).filter(x => x !== id); a.unshift(id); lsSet(rpKey(), a.slice(0, 20)); }
function pushSearch(q){ q = (q || '').trim(); if (q.length < 2) return; let a = lsGet('vkd_rs:' + me, []).filter(x => x !== q); a.unshift(q); lsSet('vkd_rs:' + me, a.slice(0, 8)); }
function showRecentSearch(){ const a = lsGet('vkd_rs:' + me, []), el = $('recent-search'); el.innerHTML = a.length && !$('q').value ? a.map(x => `<button class="rs" data-q="${esc(x)}">${ic('search')}${esc(x)}</button>`).join('') + '<button class="rs clr" data-clr="1">Очистить</button>' : ''; }

/* ---- друзья ---- */
let FR = null;
async function openFriends(){
  const body = $('friends-body'); body.innerHTML = '<div class="pad">' + skeletonRows(6) + '</div>';
  let tab = 'all', q = '';
  try {
    if (!FR || FR.me !== me){
      const [f, r] = await Promise.allSettled([api('friends.get', { order: 'hints', fields: 'photo_100,online,last_seen,city', count: 5000 }), api('friends.getRequests', { extended: 1, count: 100, need_mutual: 1, fields: 'photo_100' })]);
      FR = { me, all: f.status === 'fulfilled' ? (f.value.items || []) : null, req: r.status === 'fulfilled' ? (r.value.items || []) : null };
      if (FR.all) ingest({ profiles: FR.all });
    }
  } catch(e){}
  if (!FR.all){ body.innerHTML = emptyHTML('users', 'Не удалось загрузить друзей', 'Проверьте, что у токена есть право «друзья»'); return; }
  const rec = lsGet(rpKey(), []).slice(0, 8);
  const row = u => `<div class="dlg" data-profile="${u.id}">${avatarHTML(u.id, (u.first_name || '') + ' ' + (u.last_name || ''), u.photo_100)}<div class="inf"><div class="top"><div class="nm">${esc(((u.first_name || '') + ' ' + (u.last_name || '')).trim())}${onlineDot(u)}</div></div><div class="bot"><div class="pv">${esc(u.mutual && u.mutual.count != null ? u.mutual.count + ' общих · ' : '')}${esc(onlineText(u))}</div></div></div></div>`;
  const draw = () => {
    const src = tab === 'online' ? FR.all.filter(u => +u.online === 1) : tab === 'req' ? (FR.req || []) : FR.all;
    const list = src.filter(u => ((u.first_name || '') + ' ' + (u.last_name || '')).toLowerCase().includes(q));
    body.innerHTML = `<div class="pad" style="padding-bottom:0"><div class="seg2" id="fr-tabs"><button data-t="all" class="${tab === 'all' ? 'on' : ''}">Все · ${FR.all.length}</button><button data-t="online" class="${tab === 'online' ? 'on' : ''}">Онлайн · ${FR.all.filter(u => +u.online === 1).length}</button><button data-t="req" class="${tab === 'req' ? 'on' : ''}">Заявки${FR.req ? ' · ' + FR.req.length : ''}</button></div>
      <div class="search" style="margin:12px 0 4px"><svg class="i"><use href="#i-search"/></svg><input id="fr-q" placeholder="Поиск среди друзей" value="${esc(q)}" autocomplete="off"></div>
      ${tab === 'all' && !q && rec.length ? `<div class="label" style="padding:14px 4px 8px">Недавно смотрели</div><div class="recent" style="padding:0">${rec.map(id => `<div class="rc tap" data-profile="${id}">${avatarHTML(id, nmOf(id), avatars[id])}<span>${esc((nmOf(id) || '').split(' ')[0])}</span></div>`).join('')}</div>` : ''}</div>
      <div class="grp" style="margin-top:10px">${list.length ? list.map(row).join('') : emptyHTML('users', tab === 'req' ? (FR.req ? 'Заявок нет' : 'Заявки недоступны') : 'Никого не найдено')}</div>`;
    $('fr-tabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b){ tab = b.dataset.t; draw(); } };
    $('fr-q').oninput = e => { q = e.target.value.toLowerCase().trim(); const p = e.target.selectionStart; draw(); const n = $('fr-q'); n.focus(); n.setSelectionRange(p, p); };
  };
  draw();
}

/* ---- профиль: вкладки, стена, фото, видео, друзья ---- */
let subStack = [];
function openSub(title, html){ $('sub-title').textContent = title; $('sub-body').innerHTML = html; openPanel('sub-panel'); $('sub-scroll').scrollTop = 0; }
const bestPhoto = ph => { const s = sizesOf(ph).sort((a, b) => b.w - a.w); return { thumb: (pick(ph, 400) || s[0] || {}).url, full: (s[0] || {}).url }; };
const postAtts = p => (p.attachments || []).filter(a => a.type === 'photo' && a.photo).slice(0, 4);
function postHTML(x, owner){
  const imgs = postAtts(x).map(a => { const b = bestPhoto(a.photo); return `<img src="${esc(b.thumb)}" data-full="${esc(b.full)}" loading="lazy" alt="">`; }).join('');
  const other = (x.attachments || []).filter(a => a.type !== 'photo').map(a => a.type).filter((v, i, a) => a.indexOf(v) === i);
  const TYPES = { video: 'видео', audio: 'аудио', doc: 'документ', link: 'ссылка', poll: 'опрос', graffiti: 'граффити', market: 'товар', article: 'статья' };
  return `<div class="post"><div class="post-h"><b>${esc(fmtList(x.date))}</b>${x.is_pinned ? '<em>закреплено</em>' : ''}</div>
    ${x.text ? `<div class="post-t">${linkify(esc(decode(x.text)).slice(0, 1200))}</div>` : ''}${x.copy_history ? `<div class="post-rp">Репост: ${esc(decode((x.copy_history[0] || {}).text || '').slice(0, 300)) || 'запись'}</div>` : ''}
    ${imgs ? `<div class="post-i n${Math.min(4, postAtts(x).length)}">${imgs}</div>` : ''}${other.length ? `<div class="post-o">${other.map(t => `<span>${TYPES[t] || t}</span>`).join('')}</div>` : ''}
    <div class="post-f"><span>${ic('heart')}${(x.likes || {}).count || 0}</span><button data-comments="${owner}_${x.id}" data-n="${(x.comments || {}).count || 0}">${ic('chat')}${(x.comments || {}).count || 0}</button><span>${ic('repost')}${(x.reposts || {}).count || 0}</span><span>${ic('eye')}${(x.views || {}).count || 0}</span></div></div>`;
}
async function showWall(owner, title){
  openSub(title || 'Стена', '<div class="pad">' + skeletonRows(3) + '</div>');
  let off = 0; const body = $('sub-body');
  const load = async () => {
    try {
      const r = await api('wall.get', { owner_id: owner, count: 20, offset: off, extended: 1, fields: 'photo_100' }); ingest(r);
      const items = r.items || []; off += items.length;
      if (off === items.length) body.innerHTML = '<div class="pad" id="wall-list"></div>';
      if (off === items.length && !items.length){ body.innerHTML = emptyHTML('file', 'Записей нет', 'Стена пуста или закрыта'); return; }
      $('wall-list').insertAdjacentHTML('beforeend', items.map(x => postHTML(x, owner)).join(''));
      const more = $('wall-more'); if (more) more.remove();
      if (off < r.count) $('wall-list').insertAdjacentHTML('afterend', `<div class="pad"><button class="btn ghost" id="wall-more">Показать ещё</button></div>`), $('wall-more').onclick = load;
    } catch(e){ body.innerHTML = emptyHTML('lock', 'Стена недоступна', e && e.error_msg ? e.error_msg : 'Нужно право «стена» для токена'); }
  };
  body.onclick = async e => {
    const im = e.target.closest('.post-i img'); if (im){ const wrap = im.parentNode, all = [...wrap.querySelectorAll('img')]; openViewer(all.map(i => ({ thumb: i.src, full: i.dataset.full || i.src, date: 0, from: 0, mid: 0, text: '' })), all.indexOf(im)); return; }
    const c = e.target.closest('[data-comments]'); if (c) showComments(c.dataset.comments);
  };
  load();
}
async function showComments(key){
  const [owner, pid] = key.split('_'); openSub('Комментарии', '<div class="pad">' + skeletonRows(4) + '</div>');
  try {
    const r = await api('wall.getComments', { owner_id: owner, post_id: pid, count: 60, sort: 'asc', extended: 1, fields: 'photo_100', thread_items_count: 2 }); ingest(r);
    const one = c => `<div class="cm" data-profile="${c.from_id}">${avatarHTML(c.from_id, nmOf(c.from_id), avatars[c.from_id], 's36')}<div><b>${esc(nmOf(c.from_id))}</b> <small>${esc(fmtList(c.date))}</small><div>${linkify(esc(decode(c.text || '[вложение]')))}</div>${((c.thread || {}).items || []).map(t => `<div class="cm sub" data-profile="${t.from_id}"><div><b>${esc(nmOf(t.from_id))}</b><div>${esc(decode(t.text || '[вложение]'))}</div></div></div>`).join('')}</div></div>`;
    $('sub-body').innerHTML = (r.items || []).length ? `<div class="pad">${r.items.map(one).join('')}</div>` : emptyHTML('chat', 'Комментариев нет');
  } catch(e){ $('sub-body').innerHTML = emptyHTML('lock', 'Комментарии недоступны', e && e.error_msg); }
}
async function showAlbums(owner, title){
  openSub(title || 'Фото', '<div class="pad">' + skeletonRows(2) + '</div>');
  try {
    const r = await api('photos.getAlbums', { owner_id: owner, need_system: 1, need_covers: 1, photo_sizes: 1 });
    const al = (r.items || []).filter(a => a.size);
    $('sub-body').innerHTML = al.length ? `<div class="alb-grid">${al.map(a => { const c = a.thumb_src || ((a.sizes || []).slice(-1)[0] || {}).src || ''; return `<button class="alb" data-alb="${a.id}" data-t="${esc(a.title || '')}"><div style="background-image:url('${esc(c)}')"></div><b>${esc(a.title || 'Альбом')}</b><small>${a.size} ${plural(a.size, 'фото', 'фото', 'фото')}</small></button>`; }).join('')}</div>` : emptyHTML('image', 'Альбомов нет', 'Они пусты или скрыты');
    $('sub-body').onclick = e => { const b = e.target.closest('[data-alb]'); if (b) showAlbum(owner, b.dataset.alb, b.dataset.t); };
  } catch(e){ $('sub-body').innerHTML = emptyHTML('lock', 'Фото недоступны', e && e.error_msg ? e.error_msg : 'Нужно право «фотографии»'); }
}
async function showAlbum(owner, id, title){
  openSub(title || 'Альбом', '<div class="pad">' + skeletonRows(2) + '</div>');
  try {
    const r = await api('photos.get', { owner_id: owner, album_id: id, rev: 1, count: 100, photo_sizes: 1 });
    const items = (r.items || []).map(ph => { const b = bestPhoto(ph); return { thumb: b.thumb, full: b.full, date: ph.date, from: 0, mid: 0, text: ph.text || '' }; });
    $('sub-body').innerHTML = items.length ? `<div class="grid">${items.map((it, i) => `<button class="cell" data-i="${i}"><img src="${esc(it.thumb)}" loading="lazy" alt=""></button>`).join('')}</div>` : emptyHTML('image', 'Пусто');
    $('sub-body').onclick = e => { const b = e.target.closest('[data-i]'); if (b) openViewer(items, +b.dataset.i); };
  } catch(e){ $('sub-body').innerHTML = emptyHTML('lock', 'Альбом недоступен', e && e.error_msg); }
}
async function showVideos(owner, title){
  openSub(title || 'Видео', '<div class="pad">' + skeletonRows(3) + '</div>');
  try {
    const r = await api('video.get', { owner_id: owner, count: 40, extended: 0 });
    const it = r.items || [];
    $('sub-body').innerHTML = it.length ? `<div class="pad">${it.map(v => { const th = ((v.image || []).slice(-1)[0] || {}).url || ''; const key = v.owner_id + '_' + v.id + (v.access_key ? '_' + v.access_key : ''); VIDS[key] = v; const d = v.duration || 0; return `<button class="vid" data-v="${key}"><div style="background-image:url('${esc(th)}')"><span>${Math.floor(d / 60)}:${p2(d % 60)}</span></div><b>${esc(v.title || 'Видео')}</b><small>${fmtN(v.views || 0)} просмотров · ${esc(fmtList(v.date))}</small></button>`; }).join('')}</div>` : emptyHTML('file', 'Видео нет', 'Они пусты или скрыты');
    $('sub-body').onclick = e => { const b = e.target.closest('[data-v]'); if (b) openVideoFull(b.dataset.v); };
  } catch(e){ $('sub-body').innerHTML = emptyHTML('lock', 'Видео недоступны', e && e.error_msg ? e.error_msg : 'Нужно право «видео»'); }
}
async function showUserFriends(uid, mutual, title){
  openSub(title || 'Друзья', '<div class="pad">' + skeletonRows(5) + '</div>');
  try {
    let list;
    if (mutual){ const ids = await api('friends.getMutual', { target_uid: uid }); list = ids && ids.length ? await api('users.get', { user_ids: ids.slice(0, 200).join(','), fields: 'photo_100,online,last_seen' }) : []; }
    else { const r = await api('friends.get', { user_id: uid, fields: 'photo_100,online,last_seen', count: 300 }); list = r.items || []; }
    ingest({ profiles: list });
    $('sub-body').innerHTML = list.length ? `<div class="grp" style="margin-top:12px">${list.map(u => `<div class="dlg" data-profile="${u.id}">${avatarHTML(u.id, u.first_name + ' ' + u.last_name, u.photo_100)}<div class="inf"><div class="top"><div class="nm">${esc((u.first_name + ' ' + u.last_name).trim())}${onlineDot(u)}</div></div><div class="bot"><div class="pv">${esc(onlineText(u))}</div></div></div></div>`).join('')}</div>` : emptyHTML('users', mutual ? 'Общих друзей нет' : 'Список друзей скрыт');
  } catch(e){ $('sub-body').innerHTML = emptyHTML('lock', 'Недоступно', e && e.error_msg); }
}
const PLAT = { 1: 'мобильная версия', 2: 'iPhone', 3: 'iPad', 4: 'Android', 5: 'Windows Phone', 6: 'Windows 10', 7: 'сайт' };
async function loadProfile(uid){
  uid = +uid; if (!uid) return;
  const body = $('profile-body'); body.innerHTML = '<div class="pad">' + skeletonRows(4) + '</div>'; openPanel('profile-panel'); $('profile-scroll').scrollTop = 0;
  if (uid > 0) pushRecent(uid);
  try {
    let u, isGroup = uid < 0;
    if (isGroup){ const g = (await api('groups.getById', { group_ids: -uid, fields: 'description,members_count,status,site,photo_200,city,verified' }));
      u = (g.groups || g)[0]; u = { id: uid, name: u.name, first_name: u.name, last_name: '', photo_200: u.photo_200, status: u.status || '', about: u.description, members: u.members_count, site: u.site, city: u.city, verified: u.verified }; names[uid] = u.name; }
    else u = (await api('users.get', { user_ids: uid, fields: 'photo_200,photo_max_orig,status,online,last_seen,city,country,bdate,sex,site,followers_count,common_count,counters,occupation,relation,home_town,verified,about,education,career,domain' }))[0];
    ingest({ profiles: isGroup ? [] : [u] });
    if (!isGroup){ try { recOnline(uid, +u.online === 1); watchOnline(uid); } catch(e){} }
    const full = ((u.first_name || '') + ' ' + (u.last_name || '')).trim(), c = u.counters || {};
    const info = [];
    if (isGroup){ if (u.members != null) info.push(['Участников', fmtN(u.members)]); if (u.city && u.city.title) info.push(['Город', u.city.title]); if (u.site) info.push(['Сайт', u.site]); }
    else {
      info.push(['Статус', onlineText(u) + ((u.last_seen && PLAT[u.last_seen.platform]) ? ' · ' + PLAT[u.last_seen.platform] : '')]);
      if (u.bdate) info.push(['День рождения', u.bdate]); if (u.city && u.city.title) info.push(['Город', (u.country && u.country.title ? u.country.title + ', ' : '') + u.city.title]);
      if (u.home_town) info.push(['Родной город', u.home_town]); if (u.occupation && u.occupation.name) info.push([u.occupation.type === 'work' ? 'Работа' : 'Учёба', u.occupation.name]);
      if (u.education && u.education.university_name) info.push(['Образование', u.education.university_name]); if (u.site) info.push(['Сайт', u.site]);
      if (u.followers_count != null) info.push(['Подписчиков', fmtN(u.followers_count)]); if (u.common_count != null && uid !== me) info.push(['Общих друзей', u.common_count]);
    }
    const act = (id, icon, label, n) => `<button class="pa" data-pa="${id}">${ic(icon)}<b>${label}</b>${n != null ? `<small>${fmtN(n)}</small>` : ''}</button>`;
    body.innerHTML = `<div class="pcover"><div class="pc-in">${avatarHTML(u.id, full, u.photo_200, 's96')}<h2>${esc(full)}${u.verified ? ' <span class="ver">' + ic('check') + '</span>' : ''}</h2>${u.status ? `<p>${esc(decode(u.status))}</p>` : ''}
      <div class="pc-on">${!isGroup && +u.online === 1 ? '<i></i>в сети' : esc(isGroup ? 'Сообщество' : onlineText(u))}</div></div></div>
      <div class="pad"><div class="pas">
        <button class="pa pri" data-pa="chat">${ic('chat')}<b>Чат</b></button>
        ${act('wall', 'file', 'Стена', c.posts != null ? c.posts : undefined)}${act('photo', 'image', 'Фото', c.photos != null ? c.photos : undefined)}${act('video', 'video', 'Видео', c.videos != null ? c.videos : undefined)}
        ${isGroup ? '' : act('online', 'clock', 'Онлайн')}${isGroup ? '' : act('friends', 'users', 'Друзья', c.friends != null ? c.friends : undefined)}${!isGroup && uid !== me ? act('mutual', 'swap', 'Общие', u.common_count != null ? u.common_count : undefined) : ''}</div>
      ${info.length ? `<div class="cd"><div class="cd-h">Информация</div>${info.map(([k, v]) => `<div class="line"><span>${esc(k)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>` : ''}
      ${u.about || (isGroup && u.about) ? `<div class="cd"><div class="cd-h">О себе</div><div class="post-t">${linkify(esc(decode(u.about)))}</div></div>` : ''}</div>`;
    body.onclick = e => {
      const av = e.target.closest('.pc-in .av'); if (av){ const big = u.photo_max_orig || u.photo_200; if (big) openViewer([{ thumb: u.photo_200 || big, full: big, date: 0, from: 0, mid: 0, text: full, url: big, name: full }], 0); return; }
      const b = e.target.closest('[data-pa]'); if (!b) return; const a = b.dataset.pa;
      if (a === 'chat'){ closePanel('profile-panel'); closePanel('friends-panel'); closePanel('sub-panel'); prevScreen = screen === 'home' ? 'home' : 'main'; openChat(uid); }
      else if (a === 'wall') showWall(uid, 'Стена · ' + (full.split(' ')[0] || ''));
      else if (a === 'photo') showAlbums(uid, 'Фото'); else if (a === 'video') showVideos(uid, 'Видео');
      else if (a === 'online') openOnline(uid, full); else if (a === 'friends') showUserFriends(uid, false, 'Друзья'); else if (a === 'mutual') showUserFriends(uid, true, 'Общие друзья');
    };
  } catch(e){ body.innerHTML = emptyHTML('lock', 'Не удалось загрузить профиль', e && e.error_msg ? e.error_msg : 'Проверьте доступ к VK API'); }
}

/* ---- быстрая карточка по долгому нажатию на аватар ---- */
let qcTimer = null, qcFired = 0;
document.addEventListener('pointerdown', e => {
  const av = e.target.closest('.av'); if (!av) return;
  const host = av.closest('[data-profile],[data-peer]'); if (!host) return;
  const id = +(host.dataset.profile || host.dataset.peer); if (!id || id < 0 || id > 2e9) return;
  const sx = e.clientX, sy = e.clientY; clearTimeout(qcTimer);
  qcTimer = setTimeout(() => { qcFired = Date.now(); clearTimeout(pinPressTimer); pinPressTarget = null; buzz(18); quickCard(id); }, 420);
  const cancel = ev => { if (ev.type === 'pointermove' && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 8) return; clearTimeout(qcTimer); document.removeEventListener('pointermove', cancel); document.removeEventListener('pointerup', cancel); document.removeEventListener('pointercancel', cancel); };
  document.addEventListener('pointermove', cancel); document.addEventListener('pointerup', cancel); document.addEventListener('pointercancel', cancel);
}, { passive: true, capture: true });
document.addEventListener('click', e => { if (Date.now() - qcFired < 600){ e.stopPropagation(); e.preventDefault(); qcFired = 0; } }, true);
async function quickCard(id){
  const sh = $('quick-sheet'); $('quick-body').innerHTML = '<div class="pad">' + skeletonRows(2) + '</div>'; $('quick-backdrop').classList.add('open'); sh.classList.add('open');
  try {
    const [ur, wr] = await Promise.allSettled([api('users.get', { user_ids: id, fields: 'photo_200,status,online,last_seen,city,common_count,bdate' }), api('wall.get', { owner_id: id, count: 3 })]);
    const u = ur.value[0], posts = wr.status === 'fulfilled' ? wr.value.items || [] : [];
    $('quick-body').innerHTML = `<div class="qc-h">${avatarHTML(u.id, u.first_name, u.photo_200, 's72')}<div><b>${esc(u.first_name + ' ' + u.last_name)}</b><small>${esc(onlineText(u))}</small>${u.status ? `<p>${esc(decode(u.status))}</p>` : ''}</div></div>
      <div class="qc-i">${u.common_count != null ? `<span>${u.common_count} общих друзей</span>` : ''}${u.city ? `<span>${esc(u.city.title)}</span>` : ''}${u.bdate ? `<span>${esc(u.bdate)}</span>` : ''}</div>
      ${posts.length ? `<div class="label" style="padding:10px 2px 6px">Последние записи</div>${posts.map(p => `<div class="qc-p"><small>${esc(fmtList(p.date))}</small> ${esc(decode(p.text || 'Запись без текста')).slice(0, 140)}</div>`).join('')}` : ''}
      <div class="qc-a"><button class="btn" data-qa="profile">Профиль</button><button class="btn ghost" data-qa="chat">Чат</button></div>`;
    $('quick-body').onclick = e => { const b = e.target.closest('[data-qa]'); if (!b) return; closeQuick(); if (b.dataset.qa === 'profile') loadProfile(id); else { prevScreen = screen === 'home' ? 'home' : 'main'; closePanel('friends-panel'); openChat(id); } };
  } catch(e){ $('quick-body').innerHTML = emptyHTML('lock', 'Карточка недоступна'); }
}
function closeQuick(){ $('quick-backdrop').classList.remove('open'); $('quick-sheet').classList.remove('open'); }
$('quick-backdrop').onclick = closeQuick;

/* ---- нижняя навигация ---- */
function updateNav(){
  const on = (screen === 'home' || screen === 'main') && $('lock').classList.contains('hidden');
  $('bnav').classList.toggle('show', on); $('app').dataset.screen = screen;
  const anyPanel = document.querySelector('.panel.open'); $('bnav').classList.toggle('under', !!anyPanel);
  $('bnav').querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('on', b.dataset.nav === (screen === 'main' ? 'chats' : 'home')));
}
$('bnav').addEventListener('click', e => {
  const b = e.target.closest('[data-nav]'); if (!b) return; buzz(8);
  const n = b.dataset.nav;
  if (n === 'home') show('home', true);
  else if (n === 'chats'){ filter = 'all'; document.querySelectorAll('#chips .chip').forEach(c => c.classList.toggle('on', c.dataset.f === 'all')); listAnimated = false; show('main'); renderDialogs(); }
  else if (n === 'friends') openPanel('friends-panel');
  else if (n === 'stats') openPanel('account-stats-panel');
  else if (n === 'more') openPanel('settings-panel');
});
new MutationObserver(updateNav).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });

/* ---- сворачивающаяся шапка чата ---- */
(function(){
  let last = 0; const m = $('msgs'), bar = $('chat').querySelector('.bar');
  m.addEventListener('scroll', () => { const t = m.scrollTop, up = t < last - 4, down = t > last + 4; last = t; if (up && m.scrollHeight - t - m.clientHeight > 300) bar.classList.add('compact'); else if (down || m.scrollHeight - t - m.clientHeight < 200) bar.classList.remove('compact'); }, { passive: true });
})();

/* ---- события новых элементов ---- */
$('recent-search').addEventListener('click', e => {
  const c = e.target.closest('[data-clr]'); if (c){ lsSet('vkd_rs:' + me, []); showRecentSearch(); return; }
  const b = e.target.closest('[data-q]'); if (b){ $('q').value = b.dataset.q; $('q').dispatchEvent(new Event('input')); globalSearch(b.dataset.q); }
});
$('q').addEventListener('focus', showRecentSearch);
$('q').addEventListener('input', showRecentSearch);
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') pushSearch($('q').value); });
$('q-chat').addEventListener('keydown', e => { if (e.key === 'Enter') pushSearch($('q-chat').value); });
document.addEventListener('click', e => {
  const rm = e.target.closest('[data-chat-color]');
  if (rm && curChat){ const act = rm.dataset.chatColor; if (act === 'reset'){ setChatColor(curChat, ''); paintChat(curChat); renderDialogs(); toast('Цвет чата сброшен'); } else openColorSheet(chatColor(curChat) || settings.acc, c => { setChatColor(curChat, c); paintChat(curChat); }, 'Цвет этого чата'); }
  const st = e.target.closest('#stat-link-compare'); if (st) openPanel('compare-panel');
});
document.addEventListener('click', e => { const s = e.target.closest('[data-switch]'); if (s){ const a = accounts.find(x => x.id === +s.dataset.switch); if (a && !a.expired) switchTo(a); } });

/* ---- навигация «назад» для любых панелей ---- */
function topPanel(){ const ps = [...document.querySelectorAll('.panel.open')]; ps.sort((a, b) => (+getComputedStyle(a).zIndex || 0) - (+getComputedStyle(b).zIndex || 0)); return ps[ps.length - 1]; }
const _goBack = goBack;
goBack = function(){
  if ($('color-sheet').classList.contains('open')) return closeColorSheet();
  if ($('quick-sheet').classList.contains('open')) return closeQuick();
  if ($('vplayer').classList.contains('hidden') && $('viewer').classList.contains('hidden') && $('lock').classList.contains('hidden') && !$('acc-sheet').classList.contains('open')){
    const p = topPanel(); if (p) return closePanel(p.id);
  }
  return _goBack();
};

/* ================= НОВЫЙ БЛОК 2: приватность, правки, онлайн, аналитика ================= */
const edKey = peer => 'vkd_ed:' + me + ':' + peer;
let edCache = { k: '', d: {} };
function edLoad(){ const k = edKey(curChat); if (edCache.k !== k) edCache = { k, d: lsGet(k, {}) }; return edCache.d; }
const getEdits = id => { try { return edLoad()[id] || []; } catch(e){ return []; } };
function trackEdits(peer, oldArr, fresh){
  if (!oldArr || !oldArr.length) return;
  const om = new Map(oldArr.map(m => [m.id, m])); let ed = null;
  for (const n of fresh){
    const o = om.get(n.id); if (!o || (o.text || '') === (n.text || '')) continue;
    ed = ed || edLoad(); const a = ed[n.id] = ed[n.id] || [];
    if (!a.length || a[a.length - 1].text !== (o.text || '')) a.push({ t: n.update_time || Math.floor(Date.now() / 1000), text: o.text || '' });
  }
  if (ed) lsSet(edKey(peer), ed);
}
function mergeDeleted(oldArr, fresh){
  if (!oldArr || !oldArr.length || !fresh.length) return fresh;
  const ids = new Set(fresh.map(m => m.id)), lo = fresh[0].id, pg = new Set(lsGet('vkd_purged:' + me + ':' + curChat, []));
  const gone = oldArr.filter(m => m.id >= lo && !ids.has(m.id) && !m.action && !pg.has(m.id)).map(m => m.deleted ? m : { ...m, deleted: true });
  return gone.length ? fresh.concat(gone).sort((a, b) => a.id - b.id) : fresh;
}
function placeDivider(){
  if (inReadOpen == null || screen !== 'chat' || $('newdiv')) return;
  const first = chatAll.find(m => m.id > inReadOpen && !(m.out === 1 || m.from_id === me) && !m.action && !m.deleted);
  if (!first) return;
  const el = document.getElementById('msg-' + first.id); if (!el) return;
  const prevEl = el.previousElementSibling; if (!prevEl) return;
  el.insertAdjacentHTML('beforebegin', '<div class="newdiv" id="newdiv"><span>Новые сообщения</span></div>');
}
function bumpNew(n){ newBelow += n; const b = $('tb-n'); if (b){ b.textContent = newBelow > 99 ? '99+' : newBelow; b.classList.toggle('on', newBelow > 0); } }
$('to-bottom').insertAdjacentHTML('beforeend', '<b id="tb-n" class="tb-n"></b>');
$('msgs').addEventListener('scroll', () => { if (newBelow && nearBottom()){ newBelow = 0; bumpNew(0); } }, { passive: true });

/* ---- копирование, длинные тексты, прошлые версии ---- */
async function copyText(t){
  try { await navigator.clipboard.writeText(t); }
  catch(e){ const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch(_){} a.remove(); }
  toast('Скопировано'); buzz(12);
}
function showOld(bubble){
  const old = bubble.querySelector('.old-box'); if (old){ old.remove(); return; }
  const list = getEdits(+bubble.dataset.mid).slice().reverse(); if (!list.length) return;
  const h = `<div class="old-box"><b>Предыдущие версии</b>${list.map(v => `<div class="ov"><small>${fmtList(v.t)} ${fmtTime(v.t)}</small><div>${linkify(esc(v.text || '(пусто)'))}</div></div>`).join('')}</div>`;
  const t = bubble.querySelector('.time'); if (t) t.insertAdjacentHTML('beforebegin', h); else bubble.insertAdjacentHTML('beforeend', h);
}
$('msgs').addEventListener('click', e => {
  const more = e.target.closest('[data-act="more"]');
  if (more){ const t = more.previousElementSibling; if (t){ const c = t.classList.toggle('clamp'); more.textContent = c ? 'Показать полностью' : 'Свернуть'; } return; }
  const b = e.target.closest('.m.has-old');
  if (b && !e.target.closest('a,button,[data-act],.old-box') && !(window.getSelection && String(window.getSelection()))) showOld(b);
});
function openMsgSheet(mid){
  const m = chatAll.find(x => x.id === mid); if (!m) return;
  const who = isOut(m) ? 'Вы' : nmOf(m.from_id), dt = new Date(m.date * 1000);
  const stamp = `${who}, ${p2(dt.getDate())}.${p2(dt.getMonth() + 1)}.${dt.getFullYear()} ${fmtTime(m.date)}`;
  const eds = getEdits(mid);
  $('msg-sheet-body').innerHTML = `<h3>Сообщение</h3><div class="note" style="margin:0 0 10px">${esc(stamp)}</div>
    <div class="grp">
      <button class="row" data-ms="copy"><div class="ri g-blue">${ic('file')}</div><div class="rl">Копировать текст</div></button>
      <button class="row" data-ms="copyfull"><div class="ri g-violet">${ic('file')}</div><div class="rl">Копировать с автором и временем</div></button>
      ${eds.length ? `<button class="row" data-ms="old"><div class="ri g-orange">${ic('refresh')}</div><div class="rl">Предыдущие версии<small>${eds.length}</small></div></button>` : ''}
      <button class="row" data-ms="pin"><div class="ri g-green">${ic('heart')}</div><div class="rl">${pinnedChats[curChat] ? 'Открепить чат' : 'Закрепить чат'}</div></button>
    </div>`;
  $('msg-sheet-body').onclick = ev => {
    const a = ev.target.closest('[data-ms]'); if (!a) return; const k = a.dataset.ms; closeMsgSheet();
    if (k === 'copy') copyText(m.text || ''); else if (k === 'copyfull') copyText(stamp + '\n' + (m.text || ''));
    else if (k === 'old'){ const el = document.getElementById('msg-' + mid); const bub = el && (el.classList.contains('m') ? el : el.querySelector('.m')); const real = [...document.querySelectorAll(`#msgs .m[data-mid="${mid}"]`)].find(x => x.classList.contains('has-old')); if (real) showOld(real); }
    else if (k === 'pin') togglePin(curChat);
  };
  $('msg-backdrop').classList.add('open'); $('msg-sheet').classList.add('open');
}
function closeMsgSheet(){ $('msg-backdrop').classList.remove('open'); $('msg-sheet').classList.remove('open'); }
$('msg-backdrop').onclick = closeMsgSheet;
(() => {
  let tm = null, sx = 0, sy = 0;
  const box = $('msgs');
  box.addEventListener('pointerdown', e => {
    const m = e.target.closest('.m'); if (!m || e.target.closest('a,button,[data-act],.old-box,.voice')) return;
    sx = e.clientX; sy = e.clientY; clearTimeout(tm);
    tm = setTimeout(() => { if (window.getSelection && String(window.getSelection())) return; buzz(16); openMsgSheet(+m.dataset.mid); }, 520);
  });
  ['pointerup', 'pointercancel', 'scroll'].forEach(ev => box.addEventListener(ev, () => clearTimeout(tm), { passive: true }));
  box.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) clearTimeout(tm); }, { passive: true });
})();

/* ---- жесты: свайп назад, свайп по чату ---- */
(() => {
  let sx = 0, sy = 0, edge = false;
  document.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; edge = !(PL.App && PL.App.addListener) && (sx < 22 || sx > innerWidth - 22) && e.touches.length === 1; }, { passive: true });
  document.addEventListener('touchend', e => {
    if (!edge) return; edge = false; const t = e.changedTouches[0];
    const dxs = t.clientX - sx; if ((sx < 22 ? dxs < 70 : dxs > -70) || Math.abs(t.clientY - sy) > 60) return;
    if (!$('lock').classList.contains('hidden')) return;
    if (topPanel() || screen === 'chat' || screen === 'main' || document.querySelector('.sheet.open') || $('msg-sheet').classList.contains('open')) goBack();
  }, { passive: true });
  const box = $('list'); let row = null, x0 = 0, y0 = 0, dx = 0, moved = false, supp = 0;
  box.addEventListener('touchstart', e => { row = e.target.closest('.dlg'); if (!row) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; moved = false; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!row) return; dx = e.touches[0].clientX - x0; const dy = e.touches[0].clientY - y0;
    if (!moved && Math.abs(dy) > Math.abs(dx) + 4){ row = null; return; }
    if (Math.abs(dx) > 14){ moved = true; row.style.transition = 'none'; row.style.transform = `translateX(${Math.max(-120, Math.min(120, dx))}px)`; row.classList.toggle('sw-r', dx > 0); row.classList.toggle('sw-l', dx < 0); }
  }, { passive: true });
  box.addEventListener('touchend', () => {
    if (!row) return; const r = row; row = null; r.style.transition = ''; r.style.transform = ''; r.classList.remove('sw-r', 'sw-l');
    if (moved && Math.abs(dx) > 80){
      supp = Date.now(); const peer = +r.dataset.peer;
      if (dx > 0) togglePin(peer); else { markLocalRead(peer); renderDialogs(); renderHome(); toast('Отмечено прочитанным на устройстве'); }
    }
  });
  box.addEventListener('click', e => { if (Date.now() - supp < 500){ e.stopPropagation(); e.preventDefault(); } }, true);
})();

/* ---- последние два чата ---- */
let chatHist = [];
const _openChat = openChat;
openChat = async function(peer){
  chatHist = [peer].concat(chatHist.filter(p => p !== peer)).slice(0, 6);
  $('c-swap').classList.toggle('hidden', chatHist.length < 2);
  watchOnline();
  return _openChat(peer);
};
$('c-swap').onclick = () => { if (chatHist[1]) openChat(chatHist[1]); };

/* ---- ссылки vk.com внутри приложения ---- */
const _openUrl = openUrl;
openUrl = function(u){
  const m = /^https?:\/\/(?:m\.)?vk\.(?:com|ru)\/([A-Za-z0-9_.]+)\/?(?:[?#].*)?$/.exec(String(u || ''));
  if (m && token && !/^(feed|im|away|login|video|audio|doc|app|apps|friends|groups|music|market|edit|settings)$/i.test(m[1])){ openVkLink(m[1], u); return; }
  _openUrl(u);
};
async function openVkLink(name, url){
  let mm;
  if ((mm = /^id(\d+)$/.exec(name))) return loadProfile(+mm[1]);
  if ((mm = /^(?:club|public|event)(\d+)$/.exec(name))) return loadProfile(-mm[1]);
  try {
    const r = await api('utils.resolveScreenName', { screen_name: name });
    if (r && r.type === 'user') return loadProfile(r.object_id);
    if (r && (r.type === 'group' || r.type === 'page')) return loadProfile(-r.object_id);
  } catch(e){}
  _openUrl(url);
}

/* ---- уведомления: фильтр по избранным ---- */
function notifAllowed(peer){ return (settings.notifMode || 'all') === 'all' || !!pinnedChats[peer]; }

/* ---- история онлайна ---- */
const onKey = id => 'vkd_on:' + me + ':' + id;
function recOnline(id, on, ts){
  if (!id || id < 0 || !me) return;
  const a = lsGet(onKey(id), []), last = a[a.length - 1], v = on ? 1 : 0;
  if (last && last[1] === v) return;
  a.push([ts || Math.floor(Date.now() / 1000), v]); if (a.length > 600) a.splice(0, a.length - 600);
  lsSet(onKey(id), a);
}
let watchIds = new Set(), watchTimer = null;
async function pollOnline(){
  if (!watchIds.size || !appActive || !token) return;
  try {
    const r = await api('users.get', { user_ids: [...watchIds].join(','), fields: 'online,last_seen' });
    (r.items || r).forEach(u => { recOnline(u.id, +u.online === 1); if (+u.online !== 1 && u.last_seen && u.last_seen.time){ const a = lsGet(onKey(u.id), []), l = a[a.length - 1]; if (l && l[1] === 1 && u.last_seen.time >= l[0]) recOnline(u.id, false, u.last_seen.time); } });
  } catch(e){}
}
function watchOnline(extra){
  watchIds = new Set(); if (curChat > 0 && curChat < 2e9) watchIds.add(curChat); if (extra > 0) watchIds.add(extra);
  clearInterval(watchTimer); if (watchIds.size){ pollOnline(); watchTimer = setInterval(pollOnline, 45000); }
}
function onlineHTML(id){
  const a = lsGet(onKey(id), []), now = Math.floor(Date.now() / 1000);
  if (!a.length) return emptyHTML('chart', 'Данных пока нет', 'История копится, пока вы смотрите чат или профиль и пока приходят события онлайна');
  const ses = []; let st = null;
  a.forEach(([t, v]) => { if (v){ if (st == null) st = t; } else if (st != null){ ses.push([st, t]); st = null; } });
  if (st != null) ses.push([st, now]);
  const hours = Array(24).fill(0);
  ses.forEach(([s, e]) => { for (let t = s; t < e; t += 300){ hours[new Date(t * 1000).getHours()] += 5; } });
  const day0 = new Date(); day0.setHours(0, 0, 0, 0); const dayStart = Math.floor(day0 / 1000);
  const today = ses.reduce((n, [s, e]) => n + Math.max(0, e - Math.max(s, dayStart)), 0);
  const total = ses.reduce((n, [s, e]) => n + (e - s), 0);
  const rows = ses.slice(-14).reverse().map(([s, e]) => `<div class="line"><span>${fmtList(s)} ${fmtTime(s)}</span><b>${e >= now - 60 && st != null ? 'сейчас в сети' : fmtTime(e) + ' · ' + fmtSpan(e - s)}</b></div>`).join('');
  return `<div class="pad"><div class="kpis">${kpi(ses.length, 'сеансов')}${kpi(fmtSpan(today), 'сегодня')}${kpi(fmtSpan(Math.round(total / Math.max(1, ses.length))), 'средний сеанс')}</div>
    <div class="cd"><div class="cd-h">В сети по часам, минут</div>${barsHTML(hours, hours.map((_, i) => i + ''), { every: 3 })}</div>
    <div class="cd"><div class="cd-h">Последние сеансы</div>${rows}</div>
    <p class="note">Данные собираются только пока приложение запущено. Раньше этого момента история неизвестна.</p></div>`;
}
function openOnline(id, name){ openSub('Онлайн · ' + (name || '').split(' ')[0], onlineHTML(id)); }

/* ---- друзья: добавленные и удалённые ---- */
let frTimer = null;
async function snapFriends(){
  if (!me || !token) return;
  try {
    const r = await api('friends.get', { user_id: me, count: 5000, fields: 'photo_50' });
    const cur = {}; (r.items || []).forEach(u => { cur[u.id] = ((u.first_name || '') + ' ' + (u.last_name || '')).trim(); });
    if (!Object.keys(cur).length && (r.count || 0) > 0) return;
    const key = 'vkd_fr:' + me, prev = lsGet(key, null), now = Math.floor(Date.now() / 1000);
    if (prev){
      const log = lsGet('vkd_frlog:' + me, []);
      Object.keys(cur).forEach(id => { if (!(id in prev)) log.push({ t: now, id: +id, k: 'add', n: cur[id] }); });
      Object.keys(prev).forEach(id => { if (!(id in cur)) log.push({ t: now, id: +id, k: 'del', n: prev[id] }); });
      lsSet('vkd_frlog:' + me, log.slice(-500));
    } else lsSet('vkd_frbase:' + me, now);
    lsSet(key, cur);
  } catch(e){}
}
function openFrLog(){
  const log = lsGet('vkd_frlog:' + me, []).slice().reverse(), base = lsGet('vkd_frbase:' + me, 0);
  const rows = log.map(x => `<button class="row fr-ev ${x.k}" data-profile="${x.id}"><div class="ri ${x.k === 'add' ? 'g-green' : 'g-red'}">${ic(x.k === 'add' ? 'users' : 'x')}</div><div class="rl">${esc(x.n || 'id' + x.id)}<small>${x.k === 'add' ? 'Добавлен в друзья' : 'Удалён из друзей'} · ${fmtList(x.t)} ${fmtTime(x.t)}</small></div></button>`).join('');
  openSub('Изменения друзей', `<div class="pad">${log.length ? `<div class="grp">${rows}</div>` : emptyHTML('users', 'Изменений пока нет', base ? 'Список друзей сохранён ' + fmtList(base) + '. Здесь появятся добавленные и удалённые.' : 'Список друзей сохранится при ближайшей синхронизации')}
    <p class="note">Список сверяется при запуске и раз в 20 минут, пока приложение открыто. Изменения между проверками показываются датой обнаружения.</p></div>`);
  $('sub-body').onclick = e => { const b = e.target.closest('[data-profile]'); if (b) loadProfile(+b.dataset.profile); };
}

/* ---- лайки на стене ---- */
async function openLikes(){
  const cache = lsGet('vkd_likes:' + me, null);
  openSub('Кто лайкает', `<div class="pad"><div id="lk-box">${cache ? likesHTML(cache) : skeletonRows(4)}</div><button class="btn" id="lk-run" style="margin-top:12px;width:100%">${cache ? 'Обновить анализ' : 'Запустить анализ'}</button><p class="note">Берутся последние записи вашей стены. Для каждой читается список лайкнувших, это может занять около минуты.</p></div>`);
  const run = $('lk-run');
  run.onclick = async () => {
    run.disabled = true; const box = $('lk-box');
    try {
      const w = await api('wall.get', { owner_id: me, count: 60 });
      const posts = (w.items || []).filter(p => p.likes && p.likes.count > 0).slice(0, 40);
      if (!posts.length){ box.innerHTML = emptyHTML('heart', 'Нет записей с лайками', 'На вашей стене нет записей или у них нет лайков'); run.disabled = false; return; }
      const cnt = {}; let n = 0;
      for (const p of posts){
        box.innerHTML = `<div class="pad">${skeletonRows(2)}<p class="note">Читаем записи: ${++n} из ${posts.length}</p></div>`;
        try { const l = await api('likes.getList', { type: 'post', owner_id: me, item_id: p.id, count: 1000, skip_own: 1 }); (l.items || []).forEach(id => { if (id > 0) cnt[id] = (cnt[id] || 0) + 1; }); } catch(e){}
        await sleep(340);
      }
      const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 15);
      if (top.length){ const r = await api('users.get', { user_ids: top.map(x => x[0]).join(',') }); ingest({ profiles: r.items || r }); }
      const res = { ts: Date.now(), posts: posts.length, likes: posts.reduce((s, p) => s + p.likes.count, 0),
        top: top.map(([id, c]) => ({ id: +id, c, n: nmOf(+id) })),
        best: posts.slice().sort((a, b) => b.likes.count - a.likes.count).slice(0, 5).map(p => ({ id: p.id, l: p.likes.count, t: (p.text || 'Запись без текста').slice(0, 80), d: p.date })) };
      lsSet('vkd_likes:' + me, res); box.innerHTML = likesHTML(res);
    } catch(e){ box.innerHTML = emptyHTML('lock', 'Не удалось получить записи', e && e.error_msg ? e.error_msg : 'Нужно право wall'); }
    run.disabled = false;
  };
}
function likesHTML(r){
  const mx = r.top.length ? r.top[0].c : 1;
  return `<div class="kpis">${kpi(r.posts, 'записей')}${kpi(fmtN(r.likes), 'лайков')}${kpi(r.top.length ? r.top[0].c : 0, 'максимум от одного')}</div>
    <div class="cd"><div class="cd-h">Кто лайкает чаще всех</div>${r.top.map(t => hbar(`<a data-profile="${t.id}">${esc(t.n)}</a>`, t.c, mx, t.c + ' из ' + r.posts, '')).join('') || '<small>Нет данных</small>'}</div>
    <div class="cd"><div class="cd-h">Самые популярные записи</div>${r.best.map(b => `<div class="line"><span>${esc(b.t)}<small>${fmtList(b.d)}</small></span><b>${b.l}</b></div>`).join('')}</div>
    <p class="note">Анализ от ${fmtList(Math.floor(r.ts / 1000))} ${fmtTime(Math.floor(r.ts / 1000))}</p>`;
}

/* ---- кого упоминаете ---- */
async function openMentions(){
  openSub('Упоминания', '<div class="pad">' + skeletonRows(4) + '</div>');
  const chats = await readCachedChats(), idx = {};
  dialogs.filter(d => d.type === 'user').forEach(d => { const fn = (d.name || '').split(' ')[0].toLowerCase(); if (fn.length < 3) return; const stem = fn.length > 4 ? fn.slice(0, -1) : fn; const k = stem.slice(0, 3); (idx[k] = idx[k] || []).push({ stem, fn, id: d.peer }); });
  const cnt = {}, where = {};
  for (const c of chats) for (const m of c.items || []){
    if (!m.text || !isOut(m)) continue;
    (m.text.toLowerCase().match(/[a-zа-яё]{3,}/g) || []).forEach(w => { const l = idx[w.slice(0, 3)]; if (!l) return; const hit = l.filter(x => w.startsWith(x.stem) && w.length <= x.fn.length + 2); if (hit.length !== 1 || hit[0].id === c.peer) return; const id = hit[0].id; cnt[id] = (cnt[id] || 0) + 1; (where[id] = where[id] || {})[c.peer] = (where[id][c.peer] || 0) + 1; });
  }
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 20);
  if (!top.length){ $('sub-body').innerHTML = emptyHTML('chat', 'Упоминаний не найдено', 'Откройте больше диалогов, чтобы история сохранилась'); return; }
  const mx = top[0][1];
  $('sub-body').innerHTML = `<div class="pad"><div class="cd"><div class="cd-h">Кого вы называете в переписках</div>${top.map(([id, n]) => { const w = Object.entries(where[id]).sort((a, b) => b[1] - a[1])[0]; return hbar(`<a data-profile="${id}">${esc(nmOf(+id))}</a>`, n, mx, n, ''); }).join('')}</div><p class="note">Считаются ваши сообщения, где встречается имя собеседника из списка диалогов, включая падежные формы. Совпадения по неоднозначным именам пропускаются.</p></div>`;
};
document.addEventListener('click', e => { const a = e.target.closest('#sub-body [data-profile], #sub-body a[data-profile]'); if (a && a.dataset.profile) loadProfile(+a.dataset.profile); });

/* ---- диагностика токена ---- */
async function openDiag(){
  const tests = [['Диалоги', 'messages.getConversations', { count: 1 }], ['История сообщений', 'messages.getHistory', { peer_id: me, count: 1 }], ['Друзья', 'friends.get', { count: 1 }], ['Стена', 'wall.get', { owner_id: me, count: 1 }], ['Фотографии', 'photos.getAlbums', { owner_id: me }], ['Видео', 'video.get', { owner_id: me, count: 1 }], ['Профили', 'users.get', { user_ids: me }]];
  openSub('Права токена VK', '<div class="pad"><div class="grp" id="dg-list"></div></div>');
  const box = $('dg-list'); box.innerHTML = tests.map(t => `<div class="row"><div class="rl">${t[0]}<small>${t[1]}</small></div><span class="rv" data-d="${t[1]}">…</span></div>`).join('');
  for (const t of tests){
    let ok = false, msg = '';
    try { await api(t[1], t[2]); ok = true; } catch(e){ msg = e && e.error_msg ? e.error_msg : 'ошибка'; }
    const el = box.querySelector(`[data-d="${t[1]}"]`); if (el){ el.textContent = ok ? 'доступно' : 'нет права'; el.style.color = ok ? 'var(--ok)' : 'var(--bad)'; el.title = msg; }
    await sleep(200);
  }
}

/* ---- фото нарушителя ---- */
/* ---- настройки: новые переключатели ---- */
$('set-cover').onchange = e => { settings.cover = e.target.checked; saveSettings(); };
$('set-blurpv').onchange = e => { settings.blurPv = e.target.checked; saveSettings(); };
$('set-notif-mode').onchange = e => { settings.notifMode = e.target.value; saveSettings(); };
$('set-gh-token').onchange = e => { settings.ghToken = e.target.value.trim(); saveSettings(); toast('Токен сохранён'); };
$('row-frlog').onclick = openFrLog; $('row-likes').onclick = openLikes; $('row-mentions').onclick = openMentions; $('row-diag').onclick = openDiag;

/* заглушка в списке недавних и встряска */
function coverOn(on){ if (!settings.cover) return; $('privacy-cover').classList.toggle('hidden', !on); }
document.addEventListener('visibilitychange', () => coverOn(document.hidden));
if (PL.App && PL.App.addListener) PL.App.addListener('appStateChange', s => coverOn(!s.isActive));

/* ---- профили оформления ---- */
const LOOK_KEYS = ['dark', 'acc', 'themeMode', 'oled', 'chatBg', 'bubStyle', 'bubbleR', 'msgFs', 'dens', 'mdens', 'rvAnim', 'avSize', 'pvLines', 'font', 'readMode', 'darkTone', 'animLvl', 'uiR', 'avShape', 'fontFam', 'navStyle', 'bubCustom', 'bubIn', 'bubOut', 'cbgCustom', 'cbg1', 'cbg2'];
const lookKey = () => 'vkd_looks';
function looksHTML(){
  const L = lsGet(lookKey(), {}), names = Object.keys(L);
  return `<div class="cd"><div class="cd-h">Профили оформления</div>
    <div class="chips-row">${names.map(n => `<span class="pill" data-look="${esc(n)}" style="--pc:${esc(L[n].acc || '#6d5efc')}">${esc(n)} <i data-look-del="${esc(n)}">${ic('x')}</i></span>`).join('') || '<small>Пока нет сохранённых</small>'}</div>
    <button class="btn ghost" id="look-save" style="margin-top:10px;width:100%">Сохранить текущее оформление</button></div>`;
}
document.addEventListener('click', e => {
  if (e.target.closest('#look-save')){ const n = (prompt('Название профиля оформления') || '').trim(); if (!n) return; const L = lsGet(lookKey(), {}); L[n] = Object.fromEntries(LOOK_KEYS.map(k => [k, settings[k]])); lsSet(lookKey(), L); openCustomization(); toast('Сохранено'); return; }
  const d = e.target.closest('[data-look-del]'); if (d){ e.stopPropagation(); const L = lsGet(lookKey(), {}); delete L[d.dataset.lookDel]; lsSet(lookKey(), L); openCustomization(); return; }
  const a = e.target.closest('[data-look]'); if (a){ const L = lsGet(lookKey(), {}), v = L[a.dataset.look]; if (v){ Object.assign(settings, v); saveSettings(); openCustomization(); toast('Оформление применено'); } }
});

/* ---- акцент чата по аватару ---- */
function avatarAccent(peer){
  return new Promise(res => {
    const url = (dmap[peer] || {}).photo || avatars[peer]; const fallback = () => { let h = 0; String(nmOf(peer)).split('').forEach(c => h = (h * 31 + c.charCodeAt(0)) % 360); const c = hsvToRgb(h, .62, .85); res(rgbToHex(c[0], c[1], c[2])); };
    if (!url) return fallback();
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => { try {
      const c = document.createElement('canvas'); c.width = c.height = 24; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data;
      let best = null, bs = -1; for (let i = 0; i < d.length; i += 4){ const [h, s, v] = rgbToHsv(d[i], d[i + 1], d[i + 2]); const sc = s * (v > .25 ? 1 : 0); if (sc > bs){ bs = sc; best = [h, Math.max(.55, s), Math.max(.7, v)]; } }
      const c2 = hsvToRgb(best[0], best[1], best[2]); res(rgbToHex(c2[0], c2[1], c2[2]));
    } catch(e){ fallback(); } };
    im.onerror = fallback; im.src = url;
  });
}

/* ---- ярлык чата на рабочем столе ---- */
async function pinChatShortcut(peer){
  if (!Identity || !Identity.pinChatShortcut){ toast('Доступно только в установленном приложении'); return; }
  try { await Identity.pinChatShortcut({ peer, label: nmOf(peer) }); toast('Подтвердите ярлык в окне Android'); } catch(e){ toast('Лаунчер не поддерживает ярлыки'); }
}
async function openLaunchPeer(){
  if (!Identity || !Identity.getLaunchPeer || !started) return;
  try { const r = await Identity.getLaunchPeer(); if (r && r.peer){ prevScreen = 'main'; openChat(+r.peer); } } catch(e){}
}
if (PL.App && PL.App.addListener) PL.App.addListener('appStateChange', s => { if (s.isActive) setTimeout(openLaunchPeer, 400); });

/* ================= НОВЫЙ БЛОК 3: сравнение чатов ================= */
const CMP_METRICS = [
  ['total', 'Сообщений всего', s => s.A.total, fmtN, 'max'],
  ['share', 'Ваша доля', s => s.A.total ? Math.round(s.A.out / s.A.total * 100) : 0, v => v + '%', 'max'],
  ['days', 'Активных дней', s => s.A.days.size, v => v, 'max'],
  ['perday', 'В среднем в день', s => +(s.A.total / Math.max(1, s.A.days.size)).toFixed(1), v => String(v).replace('.', ','), 'max'],
  ['len', 'Средняя длина сообщения', s => s.A.total ? Math.round(s.A.chars / s.A.total) : 0, v => v + ' симв.', 'max'],
  ['att', 'Доля вложений', s => s.A.total ? Math.round(s.A.att / s.A.total * 100) : 0, v => v + '%', 'max'],
  ['resp', 'Ваше время ответа', s => s.D.med('me'), fmtSpan, 'min'],
  ['init', 'Вы начинаете разговор', s => s.D.convs ? Math.round((s.D.first.me || 0) / s.D.convs * 100) : 0, v => v + '%', 'max'],
  ['night', 'Ночная активность', s => s.A.total ? Math.round((s.A.hours.slice(0, 6).reduce((a, b) => a + b, 0)) / s.A.total * 100) : 0, v => v + '%', 'max']
];
let cmpSel = [], cmpTab = 'all', cmpMetrics = null, cmpLoading = {};
const cmpSetsKey = () => 'vkd_cmpsets:' + me;
async function ensureHistory(peer, onP){
  if (await DB.get('chats', ck(peer))) return;
  const items = []; let total = 0;
  for (let off = 0; off < 2000; off += 200){
    const r = await api('messages.getHistory', { peer_id: peer, count: 200, offset: off, extended: 1, fields: 'photo_100' });
    ingest(r); total = r.count || 0; const part = r.items || []; items.push(...part);
    if (onP) onP(items.length, total);
    if (part.length < 200 || items.length >= total) break;
    await sleep(120);
  }
  items.reverse();
  await DB.put('chats', { k: ck(peer), items, complete: items.length >= total, total, ts: Date.now() });
}
async function openCompare(){
  const body = $('compare-body'); body.innerHTML = '<div class="pad">' + skeletonRows(4) + '</div>';
  if (!cmpMetrics) cmpMetrics = lsGet('vkd_cmpm', ['total', 'share', 'perday', 'resp', 'init']);
  if (!dialogs.length){ try { await loadDialogs(true); } catch(e){} }
  const cachedKeys = new Set((await DB.keys('chats', me + ':')).map(k => +String(k).split(':').pop()));
  const all = dialogs.filter(d => d.peer);
  let q = '', data = {};
  const getData = async peer => { if (data[peer]) return data[peer]; const c = await DB.get('chats', ck(peer)); if (!c || !(c.items || []).length) return null; const o = { peer, items: c.items }; data[peer] = { c: o, A: collect([o], 0), D: dialogStats(c.items) }; return data[peer]; };
  const draw = async () => {
    cmpSel = cmpSel.filter(p => all.some(d => d.peer === p));
    const st = []; for (let i = 0; i < cmpSel.length; i++){ const p = cmpSel[i]; if (cmpLoading[p]){ st.push({ peer: p, loading: cmpLoading[p], col: SERIES[i % 5], name: nmOf(p) }); continue; } const d = await getData(p); if (d) st.push({ peer: p, ...d, col: SERIES[i % 5], name: nmOf(p) }); }
    const ready = st.filter(s => s.A);
    const list = all.filter(d => !q || d.name.toLowerCase().includes(q)).slice(0, 60);
    const sets = lsGet(cmpSetsKey(), {});
    const metric = m => { const v = ready.map(s => m[2](s)); const nums = v.filter(x => x != null); const mx = Math.max(1, ...nums.map(x => x || 0)); let lead = ''; if (nums.length > 1){ const bv = m[4] === 'min' ? Math.min(...nums.filter(x => x > 0).concat([Infinity])) : Math.max(...nums); const i = v.indexOf(bv); if (i >= 0 && isFinite(bv)) lead = `<div class="lead">Лидер: <b style="color:${ready[i].col}">${esc(ready[i].name)}</b></div>`; }
      return `<div class="cd"><div class="cd-h">${m[1]}</div>${ready.map((s, i) => hbar(esc(s.name), v[i] || 0, mx, v[i] == null ? '—' : m[3](v[i]), s.col)).join('')}${lead}</div>`; };
    const duo = (title, a, b, an, bn, fmt) => { const t = (a || 0) + (b || 0) || 1; return `<div class="hb"><div class="hb-t"><span>${title}</span><b>${fmt(a)} · ${fmt(b)}</b></div><div class="hb-bar duo"><i style="width:${(a || 0) / t * 100}%"></i><i style="width:${(b || 0) / t * 100}%;background:var(--c2)"></i></div></div>`; };
    const lines = () => { const W = 320, H = 110, series = ready.map(s => { const h = s.A.hours, t = Math.max(1, s.A.total); return h.map(x => x / t); }), mx = Math.max(.01, ...series.flat());
      return `<svg viewBox="0 0 ${W} ${H + 18}" class="lines">${[0, 6, 12, 18, 23].map(h => `<text x="${h / 23 * (W - 8) + 4}" y="${H + 14}" text-anchor="middle">${h}</text>`).join('')}${series.map((a, i) => `<polyline fill="none" stroke="${ready[i].col}" stroke-width="2.4" stroke-linejoin="round" points="${a.map((v, h) => (h / 23 * (W - 8) + 4).toFixed(1) + ',' + (H - v / mx * (H - 8)).toFixed(1)).join(' ')}"/>`).join('')}</svg>`; };
    let view = '';
    if (ready.length < 2) view = `<p class="note">${st.some(s => s.loading) ? 'Загружаем историю выбранных чатов…' : 'Выберите минимум два чата'}</p>`;
    else if (cmpTab === 'all') view = CMP_METRICS.filter(m => cmpMetrics.includes(m[0])).map(metric).join('') + `<div class="cd"><div class="cd-h">Когда пишете, по часам</div>${lines()}<div class="legend">${ready.map(s => `<span><em style="background:${s.col}"></em>${esc(s.name)}</span>`).join('')}</div></div>`;
    else if (cmpTab === 'duel') view = ready.map(s => { const D = s.D, oth = Object.keys(D.w).filter(k => k !== 'me').reduce((n, k) => n + D.w[k], 0), othLen = Object.keys(D.len).filter(k => k !== 'me').reduce((n, k) => n + D.len[k], 0), othFirst = Object.keys(D.first).filter(k => k !== 'me').reduce((n, k) => n + D.first[k], 0);
      const othResp = Object.keys(D.resp).filter(k => k !== 'me').flatMap(k => D.resp[k]).sort((a, b) => a - b), om = othResp.length ? othResp[Math.floor(othResp.length / 2)] : null;
      return `<div class="cd"><div class="cd-h" style="color:${s.col}">${esc(s.name)}</div><div class="legend"><span><em style="background:var(--acc)"></em>Вы</span><span><em style="background:var(--c2)"></em>Собеседник</span></div>
        ${duo('Сообщений', D.w.me || 0, oth, '', '', fmtN)}${duo('Знаков в сообщении', D.w.me ? Math.round((D.len.me || 0) / D.w.me) : 0, oth ? Math.round(othLen / oth) : 0, '', '', v => v)}${duo('Начали разговоров', D.first.me || 0, othFirst, '', '', v => v)}
        <div class="line"><span>Время ответа</span><b>${D.med('me') == null ? '—' : fmtSpan(D.med('me'))} · ${om == null ? '—' : fmtSpan(om)}</b></div></div>`; }).join('');
    else view = ready.map(s => { const w = Object.entries(s.D.words).sort((a, b) => b[1] - a[1]).slice(0, 10); return `<div class="cd"><div class="cd-h" style="color:${s.col}">${esc(s.name)}</div><div class="cloud">${w.map(([x, n]) => `<span style="font-size:${13 + Math.round(n / w[0][1] * 7)}px">${esc(x)} <em>${n}</em></span>`).join('') || '<small>Мало текста</small>'}</div></div>`; }).join('');
    body.innerHTML = `<div class="pad"><div class="cd"><div class="cd-h">Выберите чаты <em class="cnt">${cmpSel.length} из 5</em></div>
      <div class="selected">${cmpSel.map((p, i) => `<span class="pill" style="--pc:${SERIES[i % 5]}" data-del="${p}">${esc(nmOf(p))} ${ic('x')}</span>`).join('') || '<small>Ничего не выбрано</small>'}</div>
      <input id="cmp-q" placeholder="Найти среди ${all.length} чатов" value="${esc(q)}" autocomplete="off">
      <div class="pick">${list.map(d => `<button class="pk-row${cmpSel.includes(d.peer) ? ' on' : ''}" data-add="${d.peer}">${avatarHTML(d.peer, d.name, d.photo, 's36')}<span>${esc(d.name)}${cachedKeys.has(d.peer) ? '' : '<small>история загрузится</small>'}</span><i>${ic('check')}</i></button>`).join('')}</div>
      <div class="chips-row" style="margin-top:10px">${Object.keys(sets).map(n => `<span class="pill" data-set="${esc(n)}">${esc(n)} <i data-set-del="${esc(n)}">${ic('x')}</i></span>`).join('')}<button class="chip" id="cmp-save">Сохранить набор</button></div></div>
      <div class="seg2" id="cmp-tabs"><button data-t="all" class="${cmpTab === 'all' ? 'on' : ''}">Метрики</button><button data-t="duel" class="${cmpTab === 'duel' ? 'on' : ''}">Я и собеседник</button><button data-t="words" class="${cmpTab === 'words' ? 'on' : ''}">Слова</button></div>
      ${cmpTab === 'all' ? `<div class="cd"><div class="cd-h">Что сравнивать</div><div class="chips-row">${CMP_METRICS.map(m => `<button class="chip${cmpMetrics.includes(m[0]) ? ' on' : ''}" data-m="${m[0]}">${m[1]}</button>`).join('')}</div></div>` : ''}
      ${st.filter(s => s.loading).map(s => `<p class="note">${esc(s.name)}: загружено ${s.loading} сообщений…</p>`).join('')}${view}
      ${ready.length > 1 ? '<button class="btn" id="cmp-export" style="width:100%;margin-top:6px">Сохранить сравнение картинкой</button>' : ''}</div>`;
    const qi = $('cmp-q'); if (qi) qi.oninput = e => { q = e.target.value.toLowerCase().trim(); const pos = e.target.selectionStart; draw().then(() => { const n = $('cmp-q'); n.focus(); n.setSelectionRange(pos, pos); }); };
    body._ready = ready;
  };
  const redraw = async () => { const sc = $('compare-panel').querySelector('.scroll'), t = sc.scrollTop; await draw(); sc.scrollTop = t; };
  body.onclick = async e => {
    const t = e.target;
    const del = t.closest('[data-del]'), add = t.closest('[data-add]'), tab = t.closest('#cmp-tabs [data-t]'), mm = t.closest('[data-m]'), sv = t.closest('#cmp-save'), set = t.closest('[data-set]'), sd = t.closest('[data-set-del]'), ex = t.closest('#cmp-export');
    if (sd){ e.stopPropagation(); const S = lsGet(cmpSetsKey(), {}); delete S[sd.dataset.setDel]; lsSet(cmpSetsKey(), S); return redraw(); }
    if (del){ cmpSel = cmpSel.filter(p => p !== +del.dataset.del); return redraw(); }
    if (add){ const p = +add.dataset.add; if (cmpSel.includes(p)) cmpSel = cmpSel.filter(x => x !== p); else if (cmpSel.length >= 5) return toast('Максимум пять чатов'); else {
      cmpSel.push(p);
      if (!cachedKeys.has(p)){ cmpLoading[p] = 1; redraw(); ensureHistory(p, n => { cmpLoading[p] = n; }).then(() => { delete cmpLoading[p]; cachedKeys.add(p); redraw(); }).catch(() => { delete cmpLoading[p]; cmpSel = cmpSel.filter(x => x !== p); toast('Не удалось загрузить историю'); redraw(); }); return; } }
      return redraw(); }
    if (tab){ cmpTab = tab.dataset.t; return redraw(); }
    if (mm){ const id = mm.dataset.m; cmpMetrics = cmpMetrics.includes(id) ? cmpMetrics.filter(x => x !== id) : cmpMetrics.concat(id); if (!cmpMetrics.length) cmpMetrics = ['total']; lsSet('vkd_cmpm', cmpMetrics); return redraw(); }
    if (sv){ if (cmpSel.length < 2) return toast('Выберите минимум два чата'); const n = (prompt('Название набора') || '').trim(); if (!n) return; const S = lsGet(cmpSetsKey(), {}); S[n] = cmpSel.slice(); lsSet(cmpSetsKey(), S); return redraw(); }
    if (set){ const S = lsGet(cmpSetsKey(), {}), l = S[set.dataset.set]; if (l){ cmpSel = l.filter(p => all.some(d => d.peer === p)).slice(0, 5); for (const p of cmpSel) if (!cachedKeys.has(p)){ cmpLoading[p] = 1; ensureHistory(p, n => { cmpLoading[p] = n; }).then(() => { delete cmpLoading[p]; cachedKeys.add(p); redraw(); }).catch(() => { delete cmpLoading[p]; }); } return redraw(); } }
    if (ex) exportCompare(body._ready || []);
  };
  cmpSel = cmpSel.filter(p => all.some(d => d.peer === p)); if (!cmpSel.length) cmpSel = all.filter(d => cachedKeys.has(d.peer)).slice(0, 2).map(d => d.peer);
  await draw();
}
function exportCompare(ready){
  const ms = CMP_METRICS.filter(m => cmpMetrics.includes(m[0])), W = 1080, pad = 56, rowH = 74, headH = 150;
  const H = headH + ms.length * (60 + ready.length * rowH) + 40, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#2b2a6e'); g.addColorStop(.5, '#4b2f8f'); g.addColorStop(1, '#0f5f7a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff'; x.font = '700 48px sans-serif'; x.fillText('Сравнение чатов', pad, 84); x.font = '400 26px sans-serif'; x.fillStyle = 'rgba(255,255,255,.7)'; x.fillText(new Date().toLocaleDateString('ru-RU'), pad, 124);
  let y = headH;
  ms.forEach(m => { x.fillStyle = 'rgba(255,255,255,.12)'; const bh = 60 + ready.length * rowH - 14; x.beginPath(); x.roundRect(pad - 16, y - 8, W - pad * 2 + 32, bh, 28); x.fill();
    x.fillStyle = '#fff'; x.font = '700 30px sans-serif'; x.fillText(m[1], pad + 8, y + 34); const v = ready.map(s => m[2](s)), mx = Math.max(1, ...v.map(a => a || 0));
    ready.forEach((s, i) => { const yy = y + 60 + i * rowH; x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '500 24px sans-serif'; x.fillText(s.name.slice(0, 26), pad + 8, yy + 14); const val = v[i] == null ? '—' : m[3](v[i]); x.textAlign = 'right'; x.fillText(val, W - pad - 8, yy + 14); x.textAlign = 'left';
      x.fillStyle = 'rgba(255,255,255,.18)'; x.beginPath(); x.roundRect(pad + 8, yy + 26, W - pad * 2 - 16, 14, 7); x.fill(); x.fillStyle = s.col; x.beginPath(); x.roundRect(pad + 8, yy + 26, Math.max(14, (v[i] || 0) / mx * (W - pad * 2 - 16)), 14, 7); x.fill(); });
    y += 60 + ready.length * rowH; });
  c.toBlob(async blob => {
    if (!blob) return toast('Не удалось создать картинку');
    const name = 'compare-' + Date.now() + '.png';
    if (PL.Filesystem){ try { const b64 = await new Promise(r => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); }); await PL.Filesystem.writeFile({ path: 'Диалоги/' + name, data: b64, directory: 'DOCUMENTS', recursive: true }); toast('Сохранено в «Документы/Диалоги»'); return; } catch(e){} }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); toast('Сохранено');
  });
}

/* ---- расширенная статистика собеседника ---- */
const ATT_RU = { photo: 'Фото', video: 'Видео', audio_message: 'Голосовые', doc: 'Файлы', link: 'Ссылки', sticker: 'Стикеры', audio: 'Музыка', wall: 'Записи', graffiti: 'Граффити', poll: 'Опросы', market: 'Товары' };
function extraStats(items){
  const arr = (items || []).filter(m => m && !m.action && m.date).sort((a, b) => a.date - b.date);
  const E = { emoji: {}, types: {}, night: {}, tot: {}, months: {}, prev: null };
  const re = /\p{Extended_Pictographic}/gu;
  for (const m of arr){
    const who = isOut(m) ? 'me' : 'they', dt = new Date(m.date * 1000);
    E.tot[who] = (E.tot[who] || 0) + 1; if (dt.getHours() < 6) E.night[who] = (E.night[who] || 0) + 1;
    (String(m.text || '').match(re) || []).forEach(e => { const o = E.emoji[e] = E.emoji[e] || { me: 0, they: 0 }; o[who]++; });
    (m.attachments || []).forEach(a => { const t = a.type; const o = E.types[t] = E.types[t] || { me: 0, they: 0 }; o[who]++; });
    const mk = dt.getFullYear() + '-' + p2(dt.getMonth() + 1);
    if (E.prev && m.date - E.prev.date > 21600 || !E.prev){ const o = E.months[mk] = E.months[mk] || { me: 0, they: 0 }; o[who]++; }
    E.prev = m;
  }
  return E;
}
function extraStatsHTML(items){
  const E = extraStats(items); if (!E.prev) return '';
  const MN = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const mon = Object.keys(E.months).sort().slice(-8);
  const duo = (t, a, b, fa, fb) => { const s = (a || 0) + (b || 0) || 1; return `<div class="hb"><div class="hb-t"><span>${t}</span><b>${fa} · ${fb}</b></div><div class="hb-bar duo"><i style="width:${(a || 0) / s * 100}%"></i><i style="width:${(b || 0) / s * 100}%;background:var(--c2)"></i></div></div>`; };
  const em = Object.entries(E.emoji).sort((a, b) => (b[1].me + b[1].they) - (a[1].me + a[1].they)).slice(0, 12);
  const ty = Object.entries(E.types).sort((a, b) => (b[1].me + b[1].they) - (a[1].me + a[1].they)).slice(0, 7);
  const pc = (n, k) => E.tot[k] ? Math.round((n || 0) / E.tot[k] * 100) + '%' : '0%';
  return `<div class="cd"><div class="cd-h">Кто начинает беседы по месяцам</div><div class="legend"><span><em style="background:var(--acc)"></em>Вы</span><span><em style="background:var(--c2)"></em>Собеседник</span></div>
      ${mon.map(k => { const o = E.months[k], [y, mm] = k.split('-'); return duo(MN[+mm - 1] + ' ' + y.slice(2), o.me, o.they, o.me, o.they); }).join('')}</div>
    <div class="cd"><div class="cd-h">Ночные сообщения (00:00–06:00)</div>${duo('Доля от всех сообщений', E.night.me || 0, E.night.they || 0, pc(E.night.me, 'me'), pc(E.night.they, 'they'))}</div>
    ${em.length ? `<div class="cd"><div class="cd-h">Любимые эмодзи</div><div class="emo">${em.map(([e, o]) => `<span><b>${e}</b><small>${o.me} · ${o.they}</small></span>`).join('')}</div></div>` : ''}
    ${ty.length ? `<div class="cd"><div class="cd-h">Вложения по типам</div>${ty.map(([t, o]) => duo(ATT_RU[t] || t, o.me, o.they, o.me, o.they)).join('')}</div>` : ''}`;
}

/* ---- обновления через релизы GitHub ---- */
const REPO = 'motya200286/apps';
let updInfo = null;
async function ghFetch(path, opt = {}){
  const h = { Accept: 'application/vnd.github+json' }; if (settings.ghToken) h.Authorization = 'Bearer ' + settings.ghToken;
  let r = await fetch('https://api.github.com/repos/' + REPO + path, { headers: { ...h, ...(opt.headers || {}) } });
  if ((r.status === 401 || r.status === 403) && h.Authorization){ delete h.Authorization; r = await fetch('https://api.github.com/repos/' + REPO + path, { headers: { ...h, ...(opt.headers || {}) } }); }
  if (!r.ok) throw Error('HTTP ' + r.status); return r.json();
}
async function checkUpdatesNew(silent){
  const el = $('row-update-s'); if (el && !silent) el.textContent = 'Проверяем…';
  try {
    const rel = await ghFetch('/releases/latest'), n = parseInt(String(rel.tag_name || '').replace(/\D/g, ''), 10) || 0;
    const asset = (rel.assets || []).find(a => /\.apk$/i.test(a.name)) || (rel.assets || [])[0];
    updInfo = { n, tag: rel.tag_name, notes: rel.body || '', asset, html: rel.html_url };
    localStorage.setItem('vkd_upd_check', String(Date.now()));
    const newer = n > APP_BUILD;
    if (el) el.textContent = newer ? 'Доступна сборка ' + n + (APP_BUILD ? ' (у вас ' + APP_BUILD + ')' : '') : 'Установлена последняя версия (' + (APP_BUILD || n) + ')';
    if (newer){ showUpdateSheet(); } else if (!silent) toast('Обновлений нет');
  } catch(e){
    const msg = /404|401|403/.test(String(e.message)) ? 'Не удалось проверить обновления, попробуйте позже' : 'Нет связи с GitHub';
    if (el) el.textContent = msg; if (!silent) toast(msg);
  }
}
function showUpdateSheet(){
  if (!updInfo) return;
  $('msg-sheet-body').innerHTML = `<h3>Новая версия ${esc(updInfo.tag || '')}</h3><div class="note" style="margin:0 0 10px;white-space:pre-wrap;max-height:30vh;overflow:auto">${esc(updInfo.notes || 'Описание изменений не указано')}</div>
    <button class="btn" id="upd-go" style="width:100%">Скачать и установить${updInfo.asset ? ' · ' + fmtSize(updInfo.asset.size) : ''}</button><div id="upd-st" class="note"></div>`;
  $('msg-sheet-body').onclick = async e => {
    if (!e.target.closest('#upd-go')) return;
    const st = $('upd-st'), a = updInfo.asset;
    if (!a){ _openUrl(updInfo.html); return; }
    if (!Identity || !Identity.installUpdate){ _openUrl(updInfo.html); return; }
    st.textContent = 'Скачиваем…';
    try { await Identity.installUpdate({ url: a.url, token: settings.ghToken || '', size: a.size || 0, sha256: String(a.digest || '').replace(/^sha256:/, '') }); st.textContent = 'Подтвердите установку в окне Android'; }
    catch(err){ st.textContent = 'Не удалось: ' + (err && err.message ? err.message : 'ошибка') + '. Открываем страницу релиза.'; setTimeout(() => _openUrl(updInfo.html), 1200); }
  };
  $('msg-backdrop').classList.add('open'); $('msg-sheet').classList.add('open');
}
function autoCheckUpdates(){ const last = +localStorage.getItem('vkd_upd_check') || 0; if (Date.now() - last > 6 * 3600 * 1000) checkUpdatesNew(true); }

const _startApp = startApp;
startApp = function(){ _startApp(); setTimeout(snapFriends, 5000); clearInterval(frTimer); frTimer = setInterval(snapFriends, 20 * 60000); setTimeout(autoCheckUpdates, 8000); setTimeout(openLaunchPeer, 2500); };

document.addEventListener('click', async e => {
  const b = e.target.closest('#chat-info-body [data-ci]'); if (!b || !curChat) return;
  if (b.dataset.ci === 'auto'){ const c = await avatarAccent(curChat); setChatColor(curChat, c); paintChat(curChat); renderDialogs(); toast('Цвет подобран'); openChatInfo(); }
  else if (b.dataset.ci === 'shortcut') pinChatShortcut(curChat);
  else if (b.dataset.ci === 'online') openOnline(curChat, nmOf(curChat));
});



/* ================= НОВЫЕ РАЗДЕЛЫ: без ответа, закладки, скорость ответов, календарь, дни рождения ================= */
const NEWP = {};
const dkey = ts => { const d = new Date(ts * 1000); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
const fmtAgo = sec => { sec = Math.max(0, sec); const m = Math.round(sec / 60); if (m < 60) return (m || 1) + ' мин'; const h = Math.round(m / 60); if (h < 48) return h + ' ч'; return Math.round(h / 24) + ' дн'; };
const fmtWait = sec => sec < 90 ? Math.round(sec) + ' с' : sec < 5400 ? Math.round(sec / 60) + ' мин' : sec < 172800 ? (sec / 3600).toFixed(1).replace('.', ',') + ' ч' : Math.round(sec / 86400) + ' дн';
const peerKind = p => p < 0 ? 'group' : p >= 2e9 ? 'chat' : 'user';
const realMsgs = c => (c.items || []).filter(m => !m.action && m.date);
const lastReal = c => { const a = realMsgs(c); return a[a.length - 1]; };
const rowOf = (peer, title, sub, extra) => `<button class="row" data-peer="${peer}"><div class="ri" style="background:none;padding:0">${avatarHTML(peer, nmOf(peer), (dmap[peer] || {}).photo)}</div><div class="rl">${esc(title)}<small>${sub}</small></div>${extra || ''}</button>`;
const chipsHTML = (key, cur, arr) => `<div class="chips-row" style="padding:0 16px 10px">${arr.map(([v, l]) => `<button class="chip${String(cur) === String(v) ? ' on' : ''}" data-fk="${key}" data-fv="${v}">${l}</button>`).join('')}</div>`;
function bindPanel(body, redraw){
  body.onclick = e => {
    const f = e.target.closest('[data-fk]'); if (f){ redraw(f.dataset.fk, f.dataset.fv); return; }
    const x = e.target.closest('[data-do]'); if (x){ e.stopPropagation(); redraw('do', x.dataset.do); return; }
    const p = e.target.closest('[data-peer]'); if (p){ const peer = +p.dataset.peer, mid = +(p.dataset.mid || 0); ['unans', 'bm', 'resp', 'heat', 'bday'].forEach(k => closePanel(k + '-panel')); show('main', false); openChat(peer).then(() => { if (mid) setTimeout(() => jumpTo(mid), 700); }); return; }
    const u = e.target.closest('[data-profile]'); if (u && window.openProfile) openProfile(+u.dataset.profile);
  };
}

/* 1. Без ответа */
NEWP['unans-panel'] = async function(){
  const body = $('unans-body'); const doneKey = 'vkd_ua:' + me; let st = lsGet('vkd_uaf:' + me, { age: 1, kind: 'all' });
  const chats = await readCachedChats(); const done = lsGet(doneKey, {});
  const draw = () => {
    const now = Date.now() / 1000, minAge = +st.age * 3600;
    const list = chats.map(c => ({ c, m: lastReal(c) })).filter(x => x.m && !isOut(x.m) && x.m.from_id !== me && now - x.m.date >= minAge && done[x.c.peer] !== x.m.id && (st.kind === 'all' || peerKind(x.c.peer) === st.kind))
      .sort((a, b) => a.m.date - b.m.date);
    body.innerHTML = `<div class="pad" style="padding-top:4px"><div class="note" style="margin:0 16px 10px">Чаты, где последнее сообщение от собеседника и вы ещё не ответили. Данные берутся из сохранённых переписок.</div>
      ${chipsHTML('age', st.age, [[0, 'Все'], [1, '1 ч+'], [6, '6 ч+'], [24, 'Сутки+'], [72, '3 дня+']])}${chipsHTML('kind', st.kind, [['all', 'Все чаты'], ['user', 'Личные'], ['chat', 'Беседы'], ['group', 'Сообщества']])}
      <div class="grp">${list.length ? list.slice(0, 120).map(x => rowOf(x.c.peer, nmOf(x.c.peer), esc((x.m.text || preview(x.m) || 'Вложение').slice(0, 80)) + ' · ждёт ' + fmtAgo(now - x.m.date), `<span class="rv"><span class="pill" data-do="${x.c.peer}:${x.m.id}">Готово</span></span>`)).join('') : '<div class="nothing">Всё отвечено</div>'}</div>
      ${list.length ? `<div style="padding:12px 16px"><button class="btn ghost" data-do="all" style="width:100%">Отметить все как готовые</button></div>` : ''}</div>`;
    bindPanel(body, (k, v) => {
      if (k === 'age' || k === 'kind'){ st[k] = v; lsSet('vkd_uaf:' + me, st); }
      else if (k === 'do'){ if (v === 'all') list.forEach(x => done[x.c.peer] = x.m.id); else { const [p, id] = v.split(':'); done[p] = +id; } lsSet(doneKey, done); }
      draw();
    });
  };
  draw();
};

/* 2. Закладки */
const bmKey = () => 'vkd_bm:' + me;
const getBm = () => lsGet(bmKey(), []);
function addBookmark(mid){
  const m = chatAll.find(x => x.id === mid); if (!m) return;
  const L = getBm(); if (L.some(b => b.peer === curChat && b.id === mid)){ toast('Уже в закладках'); return; }
  const note = prompt('Заметка к закладке (можно пусто)') ; if (note === null) return;
  L.unshift({ peer: curChat, id: mid, date: m.date, from: isOut(m) ? me : m.from_id, text: (m.text || preview(m) || 'Вложение').slice(0, 600), note: note.trim(), ts: Date.now() });
  lsSet(bmKey(), L.slice(0, 500)); toast('Добавлено в закладки');
}
NEWP['bm-panel'] = function(){
  const body = $('bm-body'); let q = '';
  const draw = () => {
    const L = getBm().filter(b => !q || (b.text + ' ' + b.note + ' ' + nmOf(b.peer)).toLowerCase().includes(q));
    body.innerHTML = `<div class="pad" style="padding-top:4px"><div class="search" style="margin:0 16px 10px"><svg class="i"><use href="#i-search"/></svg><input id="bm-q" placeholder="Поиск по закладкам" value="${esc(q)}" autocomplete="off"></div>
      <div class="note" style="margin:0 16px 10px">Чтобы добавить, удерживайте сообщение в чате и выберите «В закладки». Закладки хранятся только на этом устройстве.</div>
      <div class="grp">${L.length ? L.map(b => `<button class="row" data-peer="${b.peer}" data-mid="${b.id}"><div class="rl"><b>${esc(nmOf(b.peer))}</b><small>${esc(b.text)}</small>${b.note ? `<small style="color:var(--acc);font-weight:700">${esc(b.note)}</small>` : ''}<small>${new Date(b.date * 1000).toLocaleDateString('ru-RU')} ${fmtTime(b.date)}</small></div><span class="rv"><span class="pill" data-do="${b.peer}:${b.id}">Убрать</span></span></button>`).join('') : '<div class="nothing">Закладок пока нет</div>'}</div>
      ${L.length ? `<div style="padding:12px 16px"><button class="btn ghost" data-do="export" style="width:100%">Скопировать все закладки</button></div>` : ''}</div>`;
    const inp = $('bm-q'); inp.oninput = () => { q = inp.value.toLowerCase().trim(); const pos = inp.selectionStart; draw(); const n = $('bm-q'); n.focus(); n.setSelectionRange(pos, pos); };
    bindPanel(body, (k, v) => {
      if (k === 'do'){
        if (v === 'export'){ copyText(getBm().map(b => `${nmOf(b.peer)}, ${new Date(b.date * 1000).toLocaleString('ru-RU')}\n${b.text}${b.note ? '\nЗаметка: ' + b.note : ''}`).join('\n\n')); return; }
        const [p, id] = v.split(':'); lsSet(bmKey(), getBm().filter(b => !(b.peer === +p && b.id === +id))); draw();
      }
    });
  };
  draw();
};

/* 3. Скорость ответов */
NEWP['resp-panel'] = async function(){
  const body = $('resp-body'); body.innerHTML = '<div class="nothing">Считаем…</div>';
  const chats = await readCachedChats(); const GAP = 12 * 3600;
  const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
  const rows = chats.map(c => {
    const a = realMsgs(c), mine = [], theirs = [];
    for (let i = 1; i < a.length; i++){ const p = a[i - 1], q = a[i], dt = q.date - p.date; if (dt <= 0 || dt > GAP) continue; const po = isOut(p), qo = isOut(q); if (po !== qo) (qo ? mine : theirs).push(dt); }
    return { peer: c.peer, mine: med(mine), theirs: med(theirs), nm: mine.length, nt: theirs.length };
  }).filter(r => r.nm + r.nt >= 3);
  const allMine = [], allTheirs = []; chats.forEach(c => { const a = realMsgs(c); for (let i = 1; i < a.length; i++){ const dt = a[i].date - a[i - 1].date; if (dt <= 0 || dt > GAP) continue; const po = isOut(a[i - 1]), qo = isOut(a[i]); if (po !== qo) (qo ? allMine : allTheirs).push(dt); } });
  let sort = 'theirs';
  const draw = () => {
    const list = rows.filter(r => r[sort] != null).sort((a, b) => a[sort] - b[sort]);
    body.innerHTML = `<div class="pad" style="padding-top:4px"><div class="tiles" style="grid-template-columns:1fr 1fr;padding:0 16px 10px"><div class="kpi"><b>${med(allMine) == null ? '—' : fmtWait(med(allMine))}</b><small>вы отвечаете (медиана)</small></div><div class="kpi"><b>${med(allTheirs) == null ? '—' : fmtWait(med(allTheirs))}</b><small>вам отвечают (медиана)</small></div></div>
      <div class="note" style="margin:0 16px 10px">Считаются ответы, пришедшие в течение 12 часов после сообщения собеседника, по сохранённым перепискам.</div>
      ${chipsHTML('sort', sort, [['theirs', 'Кто отвечает мне быстрее'], ['mine', 'Кому отвечаю быстрее']])}
      <div class="grp">${list.length ? list.slice(0, 60).map((r, i) => rowOf(r.peer, (i + 1) + '. ' + nmOf(r.peer), 'вы: ' + (r.mine == null ? '—' : fmtWait(r.mine)) + ' · собеседник: ' + (r.theirs == null ? '—' : fmtWait(r.theirs)), `<span class="rv"><b>${fmtWait(r[sort])}</b></span>`)).join('') : '<div class="nothing">Недостаточно сохранённых переписок</div>'}</div></div>`;
    bindPanel(body, (k, v) => { if (k === 'sort'){ sort = v; draw(); } });
  };
  draw();
};

/* 4. Календарь активности */
NEWP['heat-panel'] = async function(){
  const body = $('heat-body'); body.innerHTML = '<div class="nothing">Считаем…</div>';
  const chats = await readCachedChats(); const by = {}, perDayChat = {};
  chats.forEach(c => realMsgs(c).forEach(m => { const k = dkey(m.date); by[k] = (by[k] || 0) + 1; (perDayChat[k] = perDayChat[k] || {})[c.peer] = (perDayChat[k][c.peer] || 0) + 1; }));
  const WEEKS = 26, today = new Date(); today.setHours(0, 0, 0, 0);
  const dow = (today.getDay() + 6) % 7; const start = new Date(today); start.setDate(start.getDate() - dow - (WEEKS - 1) * 7);
  const max = Math.max(1, ...Object.values(by)); const cells = [];
  for (let w = 0; w < WEEKS; w++) for (let d = 0; d < 7; d++){ const dt = new Date(start); dt.setDate(start.getDate() + w * 7 + d); if (dt > today){ cells.push(null); continue; } const k = dkey(dt / 1000), n = by[k] || 0; cells.push({ k, n, lv: n ? Math.min(4, 1 + Math.floor(n / max * 3.999)) : 0 }); }
  const keys = Object.keys(by).sort(); let best = 0, run = 0, prev = null;
  keys.forEach(k => { const d = new Date(k + 'T00:00:00'); run = prev && (d - prev) === 86400000 ? run + 1 : 1; best = Math.max(best, run); prev = d; });
  let cur = 0; const t = new Date(today); if (!by[dkey(t / 1000)]) t.setDate(t.getDate() - 1); while (by[dkey(t / 1000)]){ cur++; t.setDate(t.getDate() - 1); }
  const total = Object.values(by).reduce((a, b) => a + b, 0), topDay = keys.sort((a, b) => by[b] - by[a])[0];
  const draw = sel => {
    const det = sel ? (() => { const L = Object.entries(perDayChat[sel] || {}).sort((a, b) => b[1] - a[1]).slice(0, 8); return `<div class="cd"><div class="cd-h">${new Date(sel + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })} · ${by[sel] || 0}</div>${L.map(([p, n]) => `<div class="line"><span>${esc(nmOf(+p))}</span><b>${n}</b></div>`).join('') || '<div class="nothing">Нет сообщений</div>'}</div>`; })() : '';
    body.innerHTML = `<div class="pad" style="padding-top:4px"><div class="tiles" style="grid-template-columns:repeat(3,minmax(0,1fr));padding:0 16px 10px"><div class="kpi"><b>${cur}</b><small>дней подряд</small></div><div class="kpi"><b>${best}</b><small>лучшая серия</small></div><div class="kpi"><b>${keys.length}</b><small>активных дней</small></div></div>
      <div class="cd" style="margin:0 16px 12px"><div class="cd-h">Последние ${WEEKS} недель</div><div class="heat">${cells.map(c => c ? `<i class="l${c.lv}${c.k === sel ? ' sel' : ''}" data-day="${c.k}"></i>` : '<i class="nil"></i>').join('')}</div>
      <div class="lead">${total} сообщений в кэше${topDay ? ' · рекорд ' + by[topDay] + ' (' + new Date(topDay + 'T00:00:00').toLocaleDateString('ru-RU') + ')' : ''}</div></div><div style="margin:0 16px">${det}</div></div>`;
    body.onclick = e => { const d = e.target.closest('[data-day]'); if (d) draw(d.dataset.day); };
  };
  draw('');
};

/* 5. Дни рождения */
NEWP['bday-panel'] = async function(){
  const body = $('bday-body'); body.innerHTML = '<div class="nothing">Загружаем друзей…</div>';
  let fr = []; try { const r = await api('friends.get', { fields: 'bdate,photo_100', count: 5000 }); fr = r.items || r || []; } catch(e){ body.innerHTML = '<div class="nothing">Не удалось загрузить список друзей</div>'; return; }
  const now = new Date(); now.setHours(0, 0, 0, 0); const list = [];
  fr.forEach(f => { if (!f.bdate) return; const [d, m, y] = f.bdate.split('.').map(Number); if (!d || !m) return; let nx = new Date(now.getFullYear(), m - 1, d); if (nx < now) nx = new Date(now.getFullYear() + 1, m - 1, d); list.push({ f, d, m, y, nx, days: Math.round((nx - now) / 86400000), age: y ? nx.getFullYear() - y : null }); });
  list.sort((a, b) => a.days - b.days); let span = 30;
  const draw = () => {
    const L = list.filter(x => x.days <= span);
    body.innerHTML = `<div class="pad" style="padding-top:4px">${chipsHTML('span', span, [[7, 'Неделя'], [30, 'Месяц'], [90, '3 месяца'], [366, 'Год']])}
      <div class="grp">${L.length ? L.map(x => `<button class="row" data-profile="${x.f.id}"><div class="ri" style="background:none;padding:0">${avatarHTML(x.f.id, x.f.first_name + ' ' + x.f.last_name, x.f.photo_100)}</div><div class="rl">${esc(x.f.first_name + ' ' + x.f.last_name)}<small>${x.nx.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}${x.age ? ' · исполнится ' + x.age : ''}</small></div><span class="rv"><b style="color:${x.days === 0 ? 'var(--acc)' : 'inherit'}">${x.days === 0 ? 'Сегодня' : x.days === 1 ? 'Завтра' : 'через ' + x.days + ' дн'}</b></span></button>`).join('') : '<div class="nothing">В этом периоде дней рождения нет</div>'}</div>
      <div class="note" style="margin:10px 16px">Показаны друзья, у которых открыта дата рождения: ${list.length} из ${fr.length}.</div></div>`;
    bindPanel(body, (k, v) => { if (k === 'span'){ span = +v; draw(); } });
  };
  draw();
};

const _openPanelN = openPanel;
openPanel = function(id){ _openPanelN(id); if (NEWP[id]) NEWP[id](); };
const _goBackN = goBack;
goBack = function(){ const o = Object.keys(NEWP).find(id => isOpen(id)); if (o) return closePanel(o); return _goBackN(); };
(function(){
  const orig = openMsgSheet;
  openMsgSheet = function(mid){ orig(mid); const g = $('msg-sheet-body').querySelector('.grp'); if (!g) return;
    const b = document.createElement('button'); b.className = 'row'; b.innerHTML = `<div class="ri g-orange">${ic('heart')}</div><div class="rl">В закладки</div>`; b.onclick = () => { closeMsgSheet(); addBookmark(mid); }; g.appendChild(b); };
})();


/* ================= ОТПРАВКА СООБЩЕНИЙ: текст и голосовые ================= */
const rand = a => a[Math.floor(Math.random() * a.length)];
const errText = e => (e && (e.error_msg || e.message)) ? String(e.error_msg || e.message).slice(0, 140) : 'Не удалось отправить';
const rid = () => Math.floor(Math.random() * 2147483000) + 1;
const taEl = $('cmp-ta'), sendBtn = $('cmp-send'), cmpBox = $('composer'), recStrip = $('rec-strip');
function autosize(){ taEl.style.height = 'auto'; taEl.style.height = Math.min(taEl.scrollHeight, 130) + 'px'; }
taEl.addEventListener('input', () => { autosize(); if (curChat) lsSet('vkd_dr:' + me + ':' + curChat, taEl.value); cmpBox.classList.toggle('has', !!taEl.value.trim()); });
function loadDraft(){ const d = curChat ? (lsGet('vkd_dr:' + me + ':' + curChat, '') || '') : ''; taEl.value = d; autosize(); cmpBox.classList.toggle('has', !!d.trim()); }
async function afterSend(){ try { const g = chatGen; await syncNewest(g, 30); const b = $('msgs'); b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }); } catch(e){} }
let editing = null;
const editBar = document.createElement('div'); editBar.id = 'edit-bar'; editBar.innerHTML = '<b>Изменение</b><span></span><button aria-label="Отмена"><svg class="i"><use href="#i-x"/></svg></button>'; cmpBox.insertBefore(editBar, cmpBox.firstChild);
function setEditUI(on, text){ cmpBox.classList.toggle('editing', on); if (on) editBar.querySelector('span').textContent = text || ''; }
function cancelEdit(){ if (!editing) return; editing = null; setEditUI(false); taEl.value = ''; autosize(); cmpBox.classList.remove('has'); loadDraft(); }
editBar.querySelector('button').onclick = cancelEdit;
function startEdit(m){ editing = { mid: m.id, peer: curChat }; setEditUI(true, m.text || ''); taEl.value = m.text || ''; autosize(); cmpBox.classList.toggle('has', !!taEl.value.trim()); taEl.focus(); }
(function(){ const orig = openMsgSheet; openMsgSheet = function(mid){ orig(mid); const m = chatAll.find(x => x.id === mid); const g = $('msg-sheet-body').querySelector('.grp'); if (!m || !g || !isOut(m) || !m.text) return;
  const old = Date.now() / 1000 - m.date > 86400; const b = document.createElement('button'); b.className = 'row'; b.innerHTML = `<div class="ri g-blue">${ic('file')}</div><div class="rl">Изменить<small>${old ? 'ВК позволяет менять только в течение суток' : 'Изменение уйдёт в ВК'}</small></div>`;
  b.onclick = () => { closeMsgSheet(); if (old) return toast('Прошло больше суток: ВК не даст изменить'); startEdit(m); }; g.insertBefore(b, g.firstChild); }; })();
async function sendText(){
  let t = taEl.value.trim(); if (!t){ if (!lsGet('vkd_hint_voice', 0)){ lsSet('vkd_hint_voice', 1); toast('Удерживайте самолётик, чтобы записать голосовое'); } return; }
  if (editing){ const ed = editing; if (!t) return toast('Сообщение не может быть пустым'); editing = null; setEditUI(false); taEl.value = ''; autosize(); lsSet('vkd_dr:' + me + ':' + ed.peer, ''); cmpBox.classList.remove('has'); buzz(12);
    try { await api('messages.edit', { peer_id: ed.peer, message_id: ed.mid, message: t, keep_forward_messages: 1, keep_snippets: 1 }); toast('Изменено'); if (ed.peer === curChat) await afterSend(); }
    catch(e){ toast(errText(e)); } return; }
  if (!curChat) return; const peer = curChat;
  t = smartPunct(t); taEl.value = ''; autosize(); lsSet('vkd_dr:' + me + ':' + peer, ''); cmpBox.classList.remove('has'); buzz(12); sendBtn.classList.add('fly'); setTimeout(() => sendBtn.classList.remove('fly'), 400);
  try { await api('messages.send', { peer_id: peer, random_id: rid(), message: t, ...replyParams(peer) }); replySent(); if (peer === curChat) await afterSend(); }
  catch(e){ taEl.value = t; autosize(); cmpBox.classList.add('has'); toast(errText(e)); }
}

/* --- WebM(Opus) -> Ogg(Opus): VK принимает голосовые только в .ogg --- */
function webmToOgg(buf){
  const u = new Uint8Array(buf); let pos = 0; const frames = []; let head = null;
  const vint = (keep) => { const b = u[pos]; let len = 1, mask = 0x80; while (len <= 8 && !(b & mask)){ len++; mask >>= 1; } let v = keep ? b : (b & (mask - 1)); let unk = !keep && (b & (mask - 1)) === mask - 1; for (let i = 1; i < len; i++){ const x = u[pos + i]; v = v * 256 + x; if (x !== 255) unk = false; } pos += len; return { v, len, unk }; };
  const CONT = new Set([0x18538067, 0x1F43B675, 0x1654AE6B, 0xAE, 0xA0]);
  const walk = end => {
    while (pos < end && pos < u.length){
      const id = vint(true).v, sz = vint(false), start = pos, stop = sz.unk ? end : Math.min(end, start + sz.v);
      if (CONT.has(id)) walk(stop);
      else if (id === 0x63A2){ head = u.slice(start, stop); }
      else if (id === 0xA3 || id === 0xA1){ let p = start; const tl = (() => { let l = 1, m = 0x80; while (!(u[p] & m) && l < 8){ l++; m >>= 1; } return l; })(); p += tl + 3; if (p < stop) frames.push(u.slice(p, stop)); }
      pos = stop;
    }
  };
  walk(u.length);
  if (!frames.length) throw new Error('Пустая запись');
  const crcT = new Uint32Array(256); for (let i = 0; i < 256; i++){ let r = i << 24; for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04C11DB7) : (r << 1); crcT[i] = r >>> 0; }
  const crc = a => { let c = 0; for (let i = 0; i < a.length; i++) c = ((c << 8) ^ crcT[((c >>> 24) ^ a[i]) & 255]) >>> 0; return c; };
  const tocSamples = f => { const t = f[0], cfg = t >> 3, code = t & 3; let ms; if (cfg < 12) ms = [10, 20, 40, 60][cfg % 4]; else if (cfg < 16) ms = (cfg % 2) ? 20 : 10; else ms = [2.5, 5, 10, 20][cfg % 4]; const n = code === 0 ? 1 : code === 3 ? (f[1] & 63) : 2; return Math.round(ms * 48 * n); };
  const out = []; const serial = 0x56444b31; let seq = 0;
  const page = (type, gran, pkts) => {
    const segs = []; pkts.forEach(p => { let l = p.length; while (l >= 255){ segs.push(255); l -= 255; } segs.push(l); });
    const size = 27 + segs.length + pkts.reduce((s, p) => s + p.length, 0), a = new Uint8Array(size), dv = new DataView(a.buffer);
    a.set([79, 103, 103, 83, 0, type]); dv.setUint32(6, gran % 4294967296, true); dv.setUint32(10, Math.floor(gran / 4294967296), true); dv.setUint32(14, serial, true); dv.setUint32(18, seq++, true); a[26] = segs.length; segs.forEach((s, i) => a[27 + i] = s);
    let o = 27 + segs.length; pkts.forEach(p => { a.set(p, o); o += p.length; }); dv.setUint32(22, crc(a), true); out.push(a);
  };
  let oh = head && String.fromCharCode(...head.slice(0, 8)) === 'OpusHead' ? head : (() => { const h = new Uint8Array(19); h.set([79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 56, 1]); new DataView(h.buffer).setUint32(12, 48000, true); return h; })();
  page(2, 0, [oh]);
  const tg = new TextEncoder().encode('VKDialogs'); const tags = new Uint8Array(8 + 4 + tg.length + 4); tags.set([79, 112, 117, 115, 84, 97, 103, 115]); new DataView(tags.buffer).setUint32(8, tg.length, true); tags.set(tg, 12); page(0, 0, [tags]);
  let gran = 0, batch = [], segCount = 0;
  frames.forEach((f, i) => { const sc = Math.floor(f.length / 255) + 1; if (batch.length && (segCount + sc > 240 || batch.length >= 25)){ page(0, gran, batch); batch = []; segCount = 0; } batch.push(f); segCount += sc; gran += tocSamples(f); });
  page(4, gran, batch);
  return new Blob(out, { type: 'audio/ogg' });
}

/* --- запись --- */
let rec = null;
async function startRec(){
  if (!curChat) return false;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const mt = ['audio/webm;codecs=opus', 'audio/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!mt) throw new Error('Запись не поддерживается');
    const mr = new MediaRecorder(stream, { mimeType: mt, audioBitsPerSecond: 32000 }), chunks = [];
    mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec = { mr, stream, chunks, t0: Date.now(), peer: curChat, cancel: false, held: true };
    mr.start(250); buzz(25); cmpBox.classList.add('recording'); recStrip.classList.remove('cancel');
    rec.timer = setInterval(() => { const s = Math.floor((Date.now() - rec.t0) / 1000); $('rec-time').textContent = Math.floor(s / 60) + ':' + p2(s % 60); if (s >= 300) stopRec(true); }, 200); $('rec-time').textContent = '0:00';
    return true;
  } catch(e){ toast(e && e.name === 'NotAllowedError' ? 'Разрешите доступ к микрофону в настройках Android' : 'Микрофон недоступен'); rec = null; return false; }
}
function stopRec(send){
  const r = rec; if (!r) return; rec = null; clearInterval(r.timer); cmpBox.classList.remove('recording');
  const dur = (Date.now() - r.t0) / 1000;
  r.mr.onstop = async () => {
    r.stream.getTracks().forEach(t => t.stop());
    if (!send){ return; }
    if (dur < 1){ toast('Слишком коротко'); return; }
    await sendVoice(new Blob(r.chunks, { type: 'audio/webm' }), r.peer, Math.round(dur));
  };
  try { r.mr.stop(); } catch(e){ r.stream.getTracks().forEach(t => t.stop()); }
}
async function sendVoice(blob, peer, dur){
  const prog = document.createElement('div'); prog.className = 'sending'; prog.textContent = 'Отправка голосового…'; $('composer').before(prog);
  try {
    const ogg = webmToOgg(await blob.arrayBuffer());
    const srv = await api('docs.getMessagesUploadServer', { type: 'audio_message', peer_id: peer });
    const fd = new FormData(); fd.append('file', ogg, 'voice.ogg');
    const up = await fetch(srv.upload_url, { method: 'POST', body: fd }); const j = await up.json();
    if (!j.file) throw { error_msg: 'Сервер ВК не принял запись' };
    const sv = await api('docs.save', { file: j.file, title: 'voice' });
    const d = sv.audio_message || sv.doc || sv;
    await api('messages.send', { peer_id: peer, random_id: rid(), attachment: 'doc' + d.owner_id + '_' + d.id + (d.access_key ? '_' + d.access_key : '') });
    buzz(14); if (peer === curChat) await afterSend();
  } catch(e){ toast(errText(e)); }
  prog.remove();
}
(function(){
  let timer = 0, sx = 0, started = false;
  sendBtn.addEventListener('contextmenu', e => e.preventDefault());
  sendBtn.addEventListener('pointerdown', e => {
    e.preventDefault(); try { sendBtn.setPointerCapture(e.pointerId); } catch(_){} sx = e.clientX; started = false; sendBtn.classList.add('press');
    timer = setTimeout(async () => { started = true; const ok = await startRec(); if (!ok) started = false; }, 300);
  });
  sendBtn.addEventListener('pointermove', e => { if (!rec) return; const c = e.clientX - sx < -80; rec.cancel = c; recStrip.classList.toggle('cancel', c); });
  const end = (e, cancel) => { clearTimeout(timer); sendBtn.classList.remove('press'); if (started || rec){ started = false; stopRec(rec ? !(cancel || rec.cancel) : false); } else if (!cancel) sendText(); };
  sendBtn.addEventListener('pointerup', e => end(e, false));
  sendBtn.addEventListener('pointercancel', e => end(e, true));
})();
/* капля отправки: на время перетекания включаем «липкий» фильтр */
(function(){ let had = false, tm = 0; new MutationObserver(() => { const h = cmpBox.classList.contains('has'); if (h === had) return; had = h;  }).observe(cmpBox, { attributes: true, attributeFilter: ['class'] }); })();


/* ================= ОТВЕТ СВАЙПОМ, ПЕРЕСЫЛКА, ВЫБОР НЕСКОЛЬКИХ ================= */
let replyTo = null, selMode = false; const selIds = new Set();
const replyBar = document.createElement('div'); replyBar.id = 'reply-bar'; replyBar.className = 'ctx-bar'; replyBar.innerHTML = '<b>Ответ</b><span></span><button aria-label="Отмена"><svg class="i"><use href="#i-x"/></svg></button>'; cmpBox.insertBefore(replyBar, cmpBox.firstChild);
editBar.classList.add('ctx-bar');
const msgBrief = m => { const t = (m.text || '').replace(/\s+/g, ' ').trim(); return t || (m.attachments && m.attachments.length ? 'Вложение' : (m.fwd_messages && m.fwd_messages.length ? 'Пересланные сообщения' : 'Сообщение')); };
function setReply(m){ if (!m) { replyTo = null; cmpBox.classList.remove('replying'); return; } replyTo = { id: m.id, cmid: m.conversation_message_id || 0, peer: curChat }; replyBar.querySelector('b').textContent = 'Ответ: ' + (isOut(m) ? 'вам' : nmOf(m.from_id)).slice(0, 24); replyBar.querySelector('span').textContent = msgBrief(m); cmpBox.classList.add('replying'); buzz(10); if (!editing) taEl.focus(); }
replyBar.querySelector('button').onclick = () => setReply(null);
function replyParams(peer){ if (!replyTo || replyTo.peer !== peer) return {}; const r = replyTo; return r.cmid ? { forward: JSON.stringify({ peer_id: peer, conversation_message_ids: [r.cmid], is_reply: true }) } : { reply_to: r.id }; }
function replySent(){ setReply(null); }
const _openChatR = openChat; openChat = async function(peer){ setReply(null); exitSel(); return _openChatR(peer); };

/* свайп вправо по сообщению = ответить */
(() => {
  const box = $('msgs'); let el = null, x0 = 0, y0 = 0, dx = 0, on = false, fired = false;
  box.addEventListener('touchstart', e => { if (selMode || e.touches.length !== 1) return; const t = e.touches[0]; el = e.target.closest('.m'); if (!el || t.clientX < 28 || e.target.closest('a,button,[data-act],.old-box,.voice,input,textarea')) { el = null; return; } x0 = t.clientX; y0 = t.clientY; dx = 0; on = false; fired = false; }, { passive: true });
  box.addEventListener('touchmove', e => { if (!el) return; const t = e.touches[0]; dx = t.clientX - x0; const dy = t.clientY - y0;
    if (!on){ if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)){ el = null; return; } if (dx > 12 && dx > Math.abs(dy) * 1.4){ on = true; el.style.transition = 'none'; clearTimeout(window.__lp); } else return; }
    const k = Math.max(0, Math.min(dx, 120)); const x = k < 70 ? k : 70 + (k - 70) * .25; el.style.transform = `translateX(${x.toFixed(1)}px)`; el.classList.toggle('swr', k > 56);
    if (k > 56 && !fired){ fired = true; buzz(14); } if (k <= 56) fired = false; }, { passive: true });
  const end = () => { if (!el) return; const m = el; el = null; m.style.transition = 'transform .28s cubic-bezier(.3,1.4,.5,1)'; m.style.transform = ''; m.classList.remove('swr'); setTimeout(() => { m.style.transition = ''; }, 320);
    if (on && dx > 56){ const msg = chatAll.find(x => x.id === +m.dataset.mid); if (msg) setReply(msg); } on = false; };
  box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
})();

/* режим выбора */
const selBar = document.createElement('div'); selBar.id = 'sel-bar';
selBar.innerHTML = `<button class="ib" data-s="x" aria-label="Закрыть"><svg class="i"><use href="#i-x"/></svg></button><b id="sel-n">0</b><span></span><button class="ib" data-s="copy" aria-label="Копировать"><svg class="i"><use href="#i-file"/></svg></button><button class="ib" data-s="del" aria-label="Удалить"><svg class="i"><use href="#i-del"/></svg></button><button class="ib acc" data-s="fwd" aria-label="Переслать"><svg class="i"><use href="#i-sendup"/></svg></button>`;
$('chat').appendChild(selBar);
function paintSel(){ document.querySelectorAll('#msgs .m').forEach(m => m.classList.toggle('sel', selIds.has(+m.dataset.mid))); $('sel-n').textContent = selIds.size; }
function enterSel(mid){ selMode = true; selIds.clear(); if (mid) selIds.add(mid); $('chat').classList.add('selmode'); paintSel(); }
function exitSel(){ selMode = false; selIds.clear(); $('chat').classList.remove('selmode'); document.querySelectorAll('#msgs .m.sel').forEach(m => m.classList.remove('sel')); }
$('msgs').addEventListener('click', e => { if (!selMode) return; const m = e.target.closest('.m'); e.stopPropagation(); e.preventDefault(); if (!m) return; const id = +m.dataset.mid; selIds.has(id) ? selIds.delete(id) : selIds.add(id); buzz(8); paintSel(); if (!selIds.size) exitSel(); }, true);
const selMsgs = () => chatAll.filter(m => selIds.has(m.id)).sort((x, y) => x.date - y.date || x.id - y.id);
selBar.onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; const k = b.dataset.s;
  if (k === 'x') exitSel();
  else if (k === 'copy'){ const t = selMsgs().map(m => { const d = new Date(m.date * 1000); return `${isOut(m) ? 'Вы' : nmOf(m.from_id)}, ${fmtTime(m.date)}: ${m.text || msgBrief(m)}`; }).join('\n'); copyText(t); exitSel(); }
  else if (k === 'del') confirmDelete(selMsgs());
  else if (k === 'fwd') openFwd(selMsgs()); };

/* выбор получателей и пересылка */
let fwdSheet = null;
function openFwd(msgs){
  if (!msgs.length) return; const src = curChat; const chosen = new Set();
  if (!fwdSheet){ fwdSheet = document.createElement('div'); fwdSheet.id = 'fwd-sheet'; fwdSheet.className = 'sheet'; document.body.appendChild(fwdSheet); }
  const render = () => { const q = fwd_q.value.toLowerCase().trim(); fwd_list.innerHTML = dialogs.filter(d => !q || d.name.toLowerCase().includes(q)).map(d => `<button class="fwd-row${chosen.has(d.peer) ? ' on' : ''}" data-p="${d.peer}">${avatarHTML(d.peer, d.name, d.photo)}<span class="fn">${esc(d.name)}</span><i class="fck"><svg class="i"><use href="#i-check"/></svg></i></button>`).join('') || '<div class="nothing">Ничего не найдено</div>'; fwd_go.textContent = chosen.size ? 'Переслать · ' + chosen.size : 'Выберите получателей'; fwd_go.disabled = !chosen.size; };
  fwdSheet.innerHTML = `<div class="grab"></div><h3>Переслать ${msgs.length} ${plural(msgs.length, 'сообщение', 'сообщения', 'сообщений')}</h3><input id="fwd-q" placeholder="Поиск по чатам" autocomplete="off"><div id="fwd-list"></div><input id="fwd-c" placeholder="Комментарий (необязательно)" autocomplete="off"><button class="btn" id="fwd-go" disabled>Выберите получателей</button>`;
  const fwd_q = $('fwd-q'), fwd_list = $('fwd-list'), fwd_go = $('fwd-go'), fwd_c = $('fwd-c');
  fwd_q.oninput = render; fwd_list.onclick = e => { const r = e.target.closest('[data-p]'); if (!r) return; const p = +r.dataset.p; chosen.has(p) ? chosen.delete(p) : chosen.add(p); buzz(8); r.classList.toggle('on', chosen.has(p)); fwd_go.textContent = chosen.size ? 'Переслать · ' + chosen.size : 'Выберите получателей'; fwd_go.disabled = !chosen.size; };
  const close = () => { fwdSheet.classList.remove('open'); $('msg-backdrop').classList.remove('open'); $('msg-backdrop').onclick = closeMsgSheet; };
  fwd_go.onclick = async () => { const peers = [...chosen], cm = msgs.map(m => m.conversation_message_id).filter(Boolean), ids = msgs.map(m => m.id), com = fwd_c.value.trim(); fwd_go.disabled = true; let ok = 0, bad = '';
    for (let i = 0; i < peers.length; i++){ fwd_go.textContent = `Отправляем ${i + 1}/${peers.length}…`;
      try { const p = { peer_id: peers[i], random_id: rid() }; if (com) p.message = com; if (cm.length === ids.length) p.forward = JSON.stringify({ peer_id: src, conversation_message_ids: cm, is_reply: false }); else p.forward_messages = ids.join(',');
        await api('messages.send', p); ok++; } catch(err){ bad = errText(err); } if (i < peers.length - 1) await new Promise(r => setTimeout(r, 400)); }
    close(); exitSel(); toast(ok === peers.length ? 'Переслано: ' + ok : (ok ? 'Переслано ' + ok + ' из ' + peers.length + '. ' : '') + bad); if (ok && peers.includes(curChat)) afterSend(); };
  render(); $('msg-backdrop').onclick = close; $('msg-backdrop').classList.add('open'); requestAnimationFrame(() => fwdSheet.classList.add('open'));
}

/* пункты в меню сообщения */
(function(){ const orig = openMsgSheet; openMsgSheet = function(mid){ orig(mid); const m = chatAll.find(x => x.id === mid); const g = $('msg-sheet-body').querySelector('.grp'); if (!m || !g) return;
  const mk = (cls, ico, txt, fn) => { const b = document.createElement('button'); b.className = 'row'; b.innerHTML = `<div class="ri ${cls}">${ic(ico)}</div><div class="rl">${txt}</div>`; b.onclick = () => { closeMsgSheet(); fn(); }; return b; };
  [mk('g-blue', 'chat', 'Ответить', () => setReply(m)), mk('g-violet', 'sync', 'Переслать', () => openFwd([m])), mk('g-teal', 'check', 'Выбрать несколько', () => enterSel(mid))].reverse().forEach(b => g.insertBefore(b, g.firstChild)); }; })();


/* ================= УДАЛЕНИЕ: у меня и у всех ================= */
function purgeLocal(ids){
  const s = new Set(ids), k = 'vkd_purged:' + me + ':' + curChat, p = lsGet(k, []); lsSet(k, [...new Set(p.concat(ids))].slice(-500));
  chatAll = chatAll.filter(m => !s.has(m.id));
  s.forEach(id => { document.querySelectorAll(`#msgs [data-mid="${id}"], #msg-${id}`).forEach(el => { el.style.transition = 'transform .25s, opacity .25s'; el.style.opacity = '0'; el.style.transform = 'scale(.9)'; setTimeout(() => el.remove(), 260); }); });
  saveChat(); setTimeout(() => { try { loadDialogs(); } catch(e){} }, 600);
}
async function doDelete(msgs, forAll){
  const ids = msgs.map(m => m.id), peer = curChat; let ok = 0, bad = '';
  for (let i = 0; i < ids.length; i += 100){ const part = ids.slice(i, i + 100);
    try { const r = await api('messages.delete', { message_ids: part.join(','), delete_for_all: forAll ? 1 : 0, peer_id: peer });
      const fail = r && typeof r === 'object' ? part.filter(id => r[id] === 0) : []; const good = part.filter(id => !fail.includes(id)); if (peer === curChat && good.length) purgeLocal(good); ok += good.length; if (fail.length) bad = 'Часть сообщений ВК не дал удалить для всех'; }
    catch(e){ bad = errText(e); } }
  toast(ok ? (forAll ? 'Удалено у всех: ' : 'Удалено у вас: ') + ok + (bad ? '. ' + bad : '') : (bad || 'Не удалось удалить')); buzz(14);
}
function confirmDelete(msgs){
  if (!msgs.length) return; const now = Date.now() / 1000, mine = msgs.every(m => isOut(m)), fresh = msgs.every(m => now - m.date < 86400), canAll = mine && fresh;
  const n = msgs.length, w = n + ' ' + plural(n, 'сообщение', 'сообщения', 'сообщений');
  $('msg-sheet-body').innerHTML = `<h3>Удалить ${w}</h3><div class="note" style="margin:0 0 10px">Действие нельзя отменить</div><div class="grp">
    <button class="row danger" data-d="me"><div class="ri g-red">${ic('x')}</div><div class="rl">Удалить у меня<small>Исчезнет только у вас, у собеседника останется</small></div></button>
    <button class="row danger${canAll ? '' : ' off'}" data-d="all"><div class="ri g-red">${ic('x')}</div><div class="rl">Удалить у всех<small>${canAll ? 'Исчезнет у вас и у собеседника' : (mine ? 'Прошло больше суток, ВК не позволит' : 'Можно только свои сообщения')}</small></div></button></div>`;
  $('msg-sheet-body').onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; if (b.classList.contains('off')) return toast('Удалить у всех нельзя'); closeMsgSheet(); exitSel(); doDelete(msgs, b.dataset.d === 'all'); };
  $('msg-backdrop').classList.add('open'); $('msg-sheet').classList.add('open');
}
(function(){ const orig = openMsgSheet; openMsgSheet = function(mid){ orig(mid); const m = chatAll.find(x => x.id === mid); const g = $('msg-sheet-body').querySelector('.grp'); if (!m || !g) return;
  const b = document.createElement('button'); b.className = 'row danger'; b.innerHTML = `<div class="ri g-red">${ic('del')}</div><div class="rl">Удалить</div>`; b.onclick = () => confirmDelete([m]); g.appendChild(b); }; })();

/* капля катается вокруг поля, пока оно в фокусе: каждый круг возвращается на место */
(function(){
  const goo = $('cmp-goo'), gd = goo.querySelector('.gd'); const orb = document.createElement('div'); orb.className = 'orb'; orb.innerHTML = '<i></i>'.repeat(14); goo.appendChild(orb);
  const bl = [...orb.children], SZ = [10, 9.6, 9.2, 8.8, 8.4, 8, 7.6, 7.2, 6.8, 6.4, 6, 5.6, 5.2, 4.8]; bl.forEach((b, i) => { b.style.width = b.style.height = SZ[i] + 'px'; });
  let raf = 0, t0 = 0, running = false;
  const want = () => false;
  const sm = x => x * x * (3 - 2 * x);
  function track(s, W, H){ const r = 26, o = -3, L1 = Math.max(0, W - 2 * o - 2 * r), L2 = Math.max(0, H - 2 * o - 2 * r), A = Math.PI * r / 2, tot = 2 * L1 + 2 * L2 + 4 * A;
    s = ((s % tot) + tot) % tot; const cx1 = W - o - r, cx0 = o + r, cy1 = H - o - r, cy0 = o + r;
    if (s < L1) return [cx1 - s, H - o]; s -= L1;
    if (s < A){ const a = Math.PI / 2 + s / r; return [cx0 + r * Math.cos(a), cy1 + r * Math.sin(a)]; } s -= A;
    if (s < L2) return [o, cy1 - s]; s -= L2;
    if (s < A){ const a = Math.PI + s / r; return [cx0 + r * Math.cos(a), cy0 + r * Math.sin(a)]; } s -= A;
    if (s < L1) return [cx0 + s, o]; s -= L1;
    if (s < A){ const a = Math.PI * 1.5 + s / r; return [cx1 + r * Math.cos(a), cy0 + r * Math.sin(a)]; } s -= A;
    if (s < L2) return [W - o, cy0 + s];
    s -= L2; const a = s / r; return [cx1 + r * Math.cos(a), cy1 + r * Math.sin(a)]; }
  const tot = (W, H) => 2 * Math.max(0, W - 46) + 2 * Math.max(0, H - 46) + 2 * Math.PI * 26;
  function tick(now){
    if (!running) return; if (!want()){ stop(); return; }
    const W = goo.offsetWidth, H = goo.offsetHeight, LAP = 2600, REST = 700, p0 = ((now - t0) % (LAP + REST)) / LAP, T = tot(W, H), hx = W - 23, hy = H - 23; let e0 = 0;
    bl.forEach((b, i) => { const p = p0 - i * .0045; let e = 0, x = hx, y = hy;
      if (p > 0 && p < 1){ e = sm(Math.min(1, p / .1)) * sm(Math.min(1, (1 - p) / .12)); const q = track(p * T, W, H); x = hx + (q[0] - hx) * e; y = hy + (q[1] - hy) * e; }
      if (i === 0) e0 = e; const k = i ? 1 : 1 + (46 / SZ[0] - 1) * (1 - sm(Math.min(1, e * 1.7)));
      b.style.opacity = i === 0 || e > .01 ? '1' : '0'; b.style.transform = `translate(${(x - SZ[i] / 2).toFixed(1)}px,${(y - SZ[i] / 2).toFixed(1)}px) scale(${k.toFixed(3)})`; });
    cmpBox.style.setProperty('--e', e0.toFixed(3)); gd.style.opacity = '0';
    raf = requestAnimationFrame(tick);
  }
  function start(){ if (running || !want()) return; running = true; t0 = performance.now(); cmpBox.classList.add('orbit'); raf = requestAnimationFrame(tick); }
  function stop(){ if (!running) return; running = false; cancelAnimationFrame(raf); cmpBox.classList.remove('orbit'); cmpBox.style.removeProperty('--e'); gd.style.transform = gd.style.opacity = ''; bl.forEach(b => { b.style.opacity = '0'; }); }
  taEl.addEventListener('focus', start); taEl.addEventListener('blur', stop); taEl.addEventListener('input', () => { if (want()) start(); else stop(); });
})();
taEl.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && navigator.maxTouchPoints === 0){ e.preventDefault(); sendText(); } });

/* черновики и пустой чат */
const _openChatS = openChat;
openChat = async function(peer){ const p = _openChatS(peer); loadDraft(); return p; };
const EMPTY_EM = ['🤔', '😶', '🫥', '🦗', '🌵', '🫠', '🧐', '😴', '👀', '🪹', '🤷', '🐌', '🌫️', '🧘'];
const EMPTY_TX = ['Здесь пока тихо', 'Чат пустой', 'Ни одного сообщения'];
const _syncNewestS = syncNewest;
syncNewest = async function(gen, count){ await _syncNewestS(gen, count); if (gen === chatGen && curChat && !chatAll.length && !jumpMode) $('msgs').innerHTML = `<div class="empty-chat"><div class="ec-e">${rand(EMPTY_EM)}</div><b>${rand(EMPTY_TX)}</b><small>Напишите первым, это можно сделать прямо ниже</small></div>`; };

/* друзья: одно нажатие открывает чат */
$('friends-body').addEventListener('click', e => {
  const r = e.target.closest('.dlg[data-profile]'); if (!r || e.target.closest('.av, [data-act]') ) return;
  e.stopPropagation(); e.preventDefault(); const id = +r.dataset.profile; closePanel('friends-panel'); if (screen !== 'chat') show('main', false); openChat(id);
}, true);

/* ================= ВЕРТИКАЛЬНАЯ БЕСКОНЕЧНАЯ КОЛОДА МЕНЮ ================= */
(function(){
  const src = document.querySelector('.tiles'), host = $('stack'), inner = $('stk-in'); if (!src || !host) return;
  const defs = [...src.querySelectorAll('.tile')].map(b => ({ key: b.dataset.open ? 'o:' + b.dataset.open : 'g:' + b.dataset.go, el: b, attr: b.dataset.open ? ['data-open', b.dataset.open] : ['data-go', b.dataset.go], icon: (b.querySelector('use') || {}).getAttribute ? b.querySelector('use').getAttribute('href') : '#i-chat', title: b.querySelector('b').textContent }));
  const palette = ['#6d5efc', '#ff5e8a', '#12b886', '#ff8a1f', '#0aa5c9', '#9b5cff', '#e0489a', '#3f6df2', '#5b6478'];
  const cfgKey = () => 'vkd_menu:' + (me || 0);
  const getCfg = () => { const c = lsGet(cfgKey(), {}) || {}; const keys = defs.map(d => d.key); let order = (c.order || []).filter(k => keys.includes(k)); keys.forEach(k => { if (!order.includes(k)) order.push(k); }); return { order, hidden: (c.hidden || []).filter(k => keys.includes(k)) }; };
  let n = 1, tot = 0, pos = 0, vel = 0, tgt = null, STEP = 62, CHh = 84, HH = 480, lastC = -1, rafId = 0, lastT = 0, drag = null, moved = false, cards = [];
  const visible = () => { const c = getCfg(); return c.order.filter(k => !c.hidden.includes(k)).map(k => defs.find(d => d.key === k)); };
  function build(){
    const list = visible(); n = list.length; if (!n){ inner.innerHTML = ''; cards = []; return; }
    const one = list.map((d, i) => `<button class="sc" ${d.attr[0]}="${d.attr[1]}" data-k="${d.key}" style="--c:${palette[defs.indexOf(d) % palette.length]}"><span class="sc-ic"><svg class="i"><use href="${d.icon}"/></svg></span><span class="sc-tx"><b>${esc(d.title)}</b><small></small></span><span class="sc-cnt"></span><svg class="i sc-ar"><use href="#i-right"/></svg></button>`).join('');
    inner.innerHTML = one; const f = inner.firstElementChild, cs = getComputedStyle(f);
    CHh = f.offsetHeight || 84; STEP = Math.max(40, CHh + (parseFloat(cs.marginBottom) || -22)); HH = host.clientHeight || 480;
    const copies = Math.max(1, Math.ceil((HH + STEP * 4) / (n * STEP)));
    inner.innerHTML = one.repeat(copies); tot = n * copies; cards = [...inner.children];
    cards.forEach(c => { c.style.cssText += ';position:absolute;left:0;right:0;top:calc(50% - ' + (CHh / 2) + 'px);margin:0;will-change:transform,opacity'; });
    sync(); render();
  }
  function sync(){
    const list = visible(); if (!list.length) return;
    for (let i = 0; i < cards.length; i++){ const d = list[i % list.length], o = d.el; const sm = o.querySelector('small'), cn = o.querySelector('.cnt'); const c = cards[i];
      const t = sm ? sm.textContent : ''; if (c._t !== t){ c._t = t; c.querySelector('small').textContent = t; }
      const cv = cn && !cn.classList.contains('hidden') ? cn.textContent : ''; if (c._c !== cv){ c._c = cv; const e = c.querySelector('.sc-cnt'); e.textContent = cv; e.style.display = cv ? 'flex' : 'none'; } }
  }
  function render(){
    if (!cards.length) return; const R = tot * STEP, half = R / 2; let best = 0, bd = 1e9;
    for (let i = 0; i < cards.length; i++){
      let d = (((i * STEP - pos) % R) + R) % R; if (d > half) d -= R;
      const el = cards[i], ad = Math.abs(d);
      if (ad > HH * .62 + STEP){ if (el._v !== 0){ el._v = 0; el.style.visibility = 'hidden'; } continue; }
      if (el._v !== 1){ el._v = 1; el.style.visibility = 'visible'; }
      if (ad < bd){ bd = ad; best = i; }
      const t = Math.max(-1.3, Math.min(1.3, d / (HH * .5))), a = Math.abs(t);
      const rot = -Math.max(-1, Math.min(1, t)) * 24, sc = 1 - .1 * Math.min(a, 1.2);
      el.style.transform = `perspective(900px) translate3d(0,${d.toFixed(1)}px,${(-a * 40).toFixed(1)}px) rotateX(${rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
      el.style.opacity = (1 - .26 * Math.min(a, 1.2)).toFixed(2); el.style.zIndex = 1000 - Math.round(ad);
    }
    const ci = best % n; if (ci !== lastC){ if (lastC >= 0) buzz(6); lastC = ci; }
  }
  function loop(now){
    rafId = 0; const dt = Math.min(.05, (now - lastT) / 1000 || .016); lastT = now;
    if (!drag){
      if (tgt == null){ /* инерция, затем доводка к ближайшей карточке */
        pos += vel * dt; vel *= Math.exp(-dt / .32);
        if (Math.abs(vel) < 60){ tgt = Math.round(pos / STEP) * STEP; }
      } else { /* критически демпфированная пружина */
        const w = 14, x = pos - tgt, acc = -w * w * x - 2 * w * vel; vel += acc * dt; pos += vel * dt;
        if (Math.abs(x) < .15 && Math.abs(vel) < 2){ pos = tgt; vel = 0; tgt = null; render(); return; }
      }
    }
    render(); rafId = requestAnimationFrame(loop);
  }
  function kick(){ if (!rafId){ lastT = performance.now(); rafId = requestAnimationFrame(loop); } }
  host.style.touchAction = 'none'; host.style.overflow = 'hidden';
  host.addEventListener('pointerdown', e => { if (e.button) return; drag = { y: e.clientY, p: pos, t: e.timeStamp, s: [[e.timeStamp, e.clientY]], id: e.pointerId }; moved = false; tgt = null; vel = 0; kick(); });
  host.addEventListener('pointermove', e => { if (!drag || e.pointerId !== drag.id) return; const dy = e.clientY - drag.y; if (!moved && Math.abs(dy) > 7){ moved = true; try { host.setPointerCapture(e.pointerId); } catch(_){} }
    if (!moved) return; pos = drag.p - dy; drag.s.push([e.timeStamp, e.clientY]); while (drag.s.length > 2 && e.timeStamp - drag.s[0][0] > 90) drag.s.shift(); });
  const up = e => { if (!drag || (e && e.pointerId !== drag.id)) return; const s = drag.s, a = s[0], b = s[s.length - 1]; vel = moved && b[0] > a[0] ? -(b[1] - a[1]) / ((b[0] - a[0]) / 1000) : 0; vel = Math.max(-4200, Math.min(4200, vel)); drag = null; tgt = null; if (!moved) vel = 0; kick(); };
  host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
  host.addEventListener('click', e => { if (moved){ e.preventDefault(); e.stopPropagation(); moved = false; } }, true);
  host.addEventListener('wheel', e => { e.preventDefault(); tgt = null; vel += e.deltaY * 6; kick(); }, { passive: false });
  new ResizeObserver(() => { if (!n) return; HH = host.clientHeight || HH; render(); }).observe(host);
  setInterval(() => { if (host.offsetParent) sync(); }, 1500);
  build(); window.rebuildStack = build;

  /* порядок: карандаш */
  const pen = $('menu-edit'); if (!pen) return;
  function openOrder(){
    const c = getCfg();
    const rows = () => { const cc = getCfg(); return cc.order.map((k, i) => { const d = defs.find(x => x.key === k), hid = cc.hidden.includes(k); return `<div class="ord${hid ? ' off' : ''}" data-k="${k}"><span class="sc-ic" style="--c:${palette[defs.indexOf(d) % palette.length]}"><svg class="i"><use href="${d.icon}"/></svg></span><b>${esc(d.title)}</b><button data-a="up" ${i === 0 ? 'disabled' : ''}>${ic('down')}</button><button data-a="down" ${i === cc.order.length - 1 ? 'disabled' : ''}>${ic('down')}</button><button data-a="eye" class="${hid ? '' : 'on'}">${ic('eye')}</button></div>`; }).join(''); };
    const sh = $('ord-sheet'); sh.innerHTML = `<div class="grab"></div><h3>Порядок меню</h3><div class="note" style="margin:0 0 10px">Стрелки меняют место, глаз скрывает пункт из колоды.</div><div id="ord-list">${rows()}</div><button class="btn ghost" id="ord-reset" style="width:100%;margin-top:12px">Сбросить порядок</button>`;
    sh.onclick = e => {
      const r = e.target.closest('.ord'), a = e.target.closest('[data-a]'); const cc = getCfg();
      if (e.target.closest('#ord-reset')){ lsSet(cfgKey(), {}); }
      else if (r && a && !a.disabled){ const k = r.dataset.k, i = cc.order.indexOf(k); const j = a.dataset.a === 'up' ? i - 1 : i + 1;
        if (a.dataset.a === 'eye'){ const hset = new Set(cc.hidden); hset.has(k) ? hset.delete(k) : hset.add(k); if (defs.length - hset.size < 1) return; cc.hidden = [...hset]; }
        else { cc.order.splice(i, 1); cc.order.splice(j, 0, k); }
        lsSet(cfgKey(), cc); buzz(8); }
      else return;
      $('ord-list').innerHTML = rows(); build();
    };
    $('msg-backdrop').classList.add('open'); sh.classList.add('open'); $('msg-backdrop').onclick = closeOrder;
  }
  function closeOrder(){ $('ord-sheet').classList.remove('open'); $('msg-backdrop').classList.remove('open'); $('msg-backdrop').onclick = closeMsgSheet; }
  pen.onclick = () => { buzz(10); openOrder(); };
})();

/* индикатор сети */
(function(){ const el = $('offline'); const upd = () => el.classList.toggle('on', !navigator.onLine); addEventListener('online', upd); addEventListener('offline', upd); upd(); })();
/* ================= СТАРТ ================= */
function boot2(){
  if (acc){ token = acc.token; me = acc.id; startApp(); if (settings.notif) ensureNotif(); }
  else showLogin();
}
(async () => {
await vaultRestore(); await idbRestore();
try {
  loadSettings(); migrate57(); loadAccounts(); resetActivityTimer(); applySecure();
  if (savedPin() && acc) showLock('unlock'); else boot2();
} catch(e){ console.error(e); showLogin(); }
})();


/* ================= РАСШИРЕНИЯ МЕССЕНДЖЕРА ================= */
const nativeSvc = !!Identity;
const p2s = n => String(n).padStart(2, '0');
const fmtDT = ms => { const d = new Date(ms), t = new Date(); const same = d.toDateString() === t.toDateString(); const tm = new Date(Date.now() + 864e5).toDateString() === d.toDateString(); return (same ? 'сегодня' : tm ? 'завтра' : p2s(d.getDate()) + '.' + p2s(d.getMonth() + 1)) + ' в ' + p2s(d.getHours()) + ':' + p2s(d.getMinutes()); };
const localInput = ms => { const d = new Date(ms); return d.getFullYear() + '-' + p2s(d.getMonth() + 1) + '-' + p2s(d.getDate()) + 'T' + p2s(d.getHours()) + ':' + p2s(d.getMinutes()); };
function openSheetHTML(html, onclick){ const b = $('msg-sheet-body'); b.innerHTML = html; b.onclick = onclick; $('msg-backdrop').classList.add('open'); $('msg-sheet').classList.add('open'); }

/* ---- фоновая служба ---- */
async function syncNative(){
  if (!nativeSvc || !acc) return;
  try { await pullDone(); await Identity.syncConfig({ token, me, notif: !!settings.notif, mode: settings.notifMode || 'all', muted: JSON.stringify(Object.keys(mutedMap()).map(Number)), quiet: !!settings.quiet, qs: settings.qs == null ? 1380 : settings.qs, qe: settings.qe == null ? 420 : settings.qe, pinned: JSON.stringify(Object.keys(pinnedChats).filter(k => pinnedChats[k]).map(Number)), sched: JSON.stringify(schGet().map(s => ({ id: s.id, peer: s.peer, text: s.text, at: Math.floor(s.at / 1000) }))) }); } catch(e){}
}

/* ---- отложенные сообщения ---- */
const schKey = () => 'vkd_sched:' + me;
const schGet = () => lsGet(schKey(), []) || [];
let schBusy = new Set();
function schSet(a){ lsSet(schKey(), a); renderSchBar(); const r = $('row-sched-s'); if (r) r.textContent = a.length ? a.length + ' ' + plural(a.length, 'сообщение', 'сообщения', 'сообщений') : 'Нет запланированных'; syncNative(); }
function schAdd(peer, text, at){ const a = schGet(); a.push({ id: rid(), peer, text, at, name: nmOf(peer), tries: 0 }); a.sort((x, y) => x.at - y.at); schSet(a); }
async function pullDone(){
  if (!nativeSvc) return; let r; try { r = await Identity.getSchedDone(); } catch(e){ return; }
  let done = []; try { done = JSON.parse(r.done || '[]'); } catch(e){}
  if (!done.length) return; const a = schGet(), ids = new Set(done.map(d => d.id)), rest = a.filter(s => !ids.has(s.id));
  lsSet(schKey(), rest); renderSchBar();
  done.forEach(d => { const s = a.find(x => x.id === d.id); if (s) toast(d.ok ? 'Отправлено: ' + s.name : 'Не отправилось (' + s.name + '): ' + (d.err || 'ошибка')); });
  if (curChat && screen === 'chat') syncNewest(chatGen, 30).catch(() => {});
}
async function schTick(){
  if (!me || !acc) return; if (nativeSvc) await pullDone();
  const a = schGet(), now = Date.now(); const grace = nativeSvc ? 90000 : 0;
  for (const s of a){
    if (s.at + grace > now || schBusy.has(s.id) || s.failed) continue; schBusy.add(s.id);
    try { await api('messages.send', { peer_id: s.peer, random_id: s.id, message: s.text }); schSet(schGet().filter(x => x.id !== s.id)); toast('Отправлено: ' + s.name); if (s.peer === curChat) afterSend(); }
    catch(e){ const c = e && e.error_code; const cur = schGet(), it = cur.find(x => x.id === s.id); if (it){ it.tries = (it.tries || 0) + 1; if (it.tries >= 4 || (c && ![6, 9, 10].includes(c))){ it.failed = errText(e); toast('Не отправилось (' + s.name + '): ' + errText(e)); } lsSet(schKey(), cur); renderSchBar(); } }
    schBusy.delete(s.id);
  }
}
setInterval(() => { if (!document.hidden) schTick(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden){ schTick(); launchPeerCheck(); } });
async function launchPeerCheck(){ if (!Identity || !Identity.getLaunchPeer || !started) return; try { const r = await Identity.getLaunchPeer(); if (r && r.peer){ prevScreen = 'main'; if (screen !== 'chat' || curChat !== +r.peer) openChat(+r.peer); } } catch(e){} }

const schBar = document.createElement('div'); schBar.id = 'sch-bar'; schBar.innerHTML = '<svg class="i"><use href="#i-clock"/></svg><span></span><b>Список</b>'; cmpBox.before(schBar);
function renderSchBar(){ const a = schGet().filter(s => s.peer === curChat); schBar.classList.toggle('on', a.length > 0 && screen === 'chat'); if (a.length) schBar.querySelector('span').textContent = 'Запланировано ' + a.length + ' · ближайшее ' + fmtDT(a[0].at); }
schBar.onclick = () => openSchList(curChat);
function schRows(list){ return list.map(s => `<div class="sch-row${s.failed ? ' bad' : ''}"><div class="sch-t"><b>${esc(s.name || nmOf(s.peer))}</b><small>${s.failed ? esc('Ошибка: ' + s.failed) : esc(fmtDT(s.at))}</small><div>${esc(s.text.slice(0, 140))}</div></div><button data-x="${s.id}" aria-label="Отменить">${ic('x')}</button></div>`).join(''); }
function openSchList(peer){
  const draw = () => { const list = schGet().filter(s => !peer || s.peer === peer); openSheetHTML(`<h3>Отложенные сообщения</h3><div class="note" style="margin:0 0 10px">${nativeSvc ? 'Отправятся сами, даже если приложение закрыто' : 'Отправятся, когда приложение открыто'}</div>${list.length ? schRows(list) : '<div class="nothing" style="padding:18px 0">Пока нет запланированных</div>'}`, ev => { const x = ev.target.closest('[data-x]'); if (!x) return; schSet(schGet().filter(s => s.id !== +x.dataset.x)); buzz(8); draw(); }); };
  draw();
}
function openSchedule(){
  const t = taEl.value.trim(); if (!t) return toast('Сначала напишите сообщение'); if (!curChat) return;
  const peer = curChat; let at = Math.ceil((Date.now() + 3600e3) / 6e4) * 6e4;
  const at20 = (() => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d <= Date.now() + 6e4) d.setDate(d.getDate() + 1); return +d; })();
  const at9 = (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return +d; })();
  openSheetHTML(`<h3>Отправить позже</h3><div class="note" style="margin:0 0 10px">${esc(t.slice(0, 90))}</div>
    <div class="sch-chips"><button data-q="${Date.now() + 15 * 6e4}">Через 15 минут</button><button data-q="${Date.now() + 36e5}">Через час</button><button data-q="${at20}">Вечером 20:00</button><button data-q="${at9}">Завтра 9:00</button></div>
    <input id="sch-dt" type="datetime-local" value="${localInput(at)}" min="${localInput(Date.now())}"><button class="btn" id="sch-go" style="margin-top:12px;height:48px">Запланировать</button>`, ev => {
    const q = ev.target.closest('[data-q]'); if (q){ $('sch-dt').value = localInput(+q.dataset.q); buzz(6); document.querySelectorAll('.sch-chips button').forEach(b => b.classList.toggle('on', b === q)); return; }
    if (ev.target.closest('#sch-go')){ const v = $('sch-dt').value, ms = v ? new Date(v).getTime() : 0; if (!ms || ms < Date.now() + 20e3) return toast('Выберите время в будущем'); closeMsgSheet();
      schAdd(peer, t, ms); taEl.value = ''; autosize(); lsSet('vkd_dr:' + me + ':' + peer, ''); cmpBox.classList.remove('has'); buzz(14); toast('Запланировано на ' + fmtDT(ms)); } });
}
const schBtn = document.createElement('button'); schBtn.id = 'cmp-sch'; schBtn.setAttribute('aria-label', 'Отправить позже'); schBtn.innerHTML = '<svg class="i"><use href="#i-clock"/></svg>'; schBtn.onclick = openSchedule;


/* ---- вложения: фото и файлы ---- */
$('cmp-goo').after(schBtn);
const attBtn = document.createElement('button'); attBtn.id = 'cmp-att'; attBtn.setAttribute('aria-label', 'Прикрепить'); attBtn.innerHTML = '<svg class="i"><use href="#i-plus"/></svg>'; $('cmp-goo').before(attBtn);
const fiPhoto = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true }), fiDoc = Object.assign(document.createElement('input'), { type: 'file', hidden: true, multiple: true });
document.body.append(fiPhoto, fiDoc);
attBtn.onclick = () => { if (!curChat) return; openSheetHTML(`<h3>Прикрепить</h3><div class="grp"><button class="row" data-a="photo"><div class="ri g-pink">${ic('image')}</div><div class="rl">Фото<small>Из галереи, до 10 штук</small></div></button><button class="row" data-a="doc"><div class="ri g-blue">${ic('file')}</div><div class="rl">Файл<small>Любой документ</small></div></button></div>`, ev => { const b = ev.target.closest('[data-a]'); if (!b) return; closeMsgSheet(); (b.dataset.a === 'photo' ? fiPhoto : fiDoc).click(); }); };
async function upload(url, field, file){ const fd = new FormData(); fd.append(field, file, file.name || 'file'); const r = await fetch(url, { method: 'POST', body: fd }); return r.json(); }
async function sendFiles(files, kind){
  if (!files.length || !curChat) return; const peer = curChat, list = [...files].slice(0, kind === 'photo' ? 10 : 5), caption = taEl.value.trim();
  const prog = document.createElement('div'); prog.className = 'sending'; prog.textContent = 'Загрузка 0/' + list.length; cmpBox.before(prog); const att = [];
  try {
    for (let i = 0; i < list.length; i++){ prog.textContent = 'Загрузка ' + (i + 1) + '/' + list.length; const f = list[i];
      if (kind === 'photo'){ const srv = await api('photos.getMessagesUploadServer', { peer_id: peer }); const j = await upload(srv.upload_url, 'photo', f); if (!j.photo) throw { error_msg: 'Сервер ВК не принял фото' };
        const sv = await api('photos.saveMessagesPhoto', { photo: j.photo, server: j.server, hash: j.hash }); const p = (sv || [])[0]; att.push('photo' + p.owner_id + '_' + p.id + (p.access_key ? '_' + p.access_key : '')); }
      else { const srv = await api('docs.getMessagesUploadServer', { type: 'doc', peer_id: peer }); const j = await upload(srv.upload_url, 'file', f); if (!j.file) throw { error_msg: 'Сервер ВК не принял файл' };
        const sv = await api('docs.save', { file: j.file, title: f.name || 'file' }); const d = sv.doc || sv; att.push('doc' + d.owner_id + '_' + d.id + (d.access_key ? '_' + d.access_key : '')); } }
    await api('messages.send', { peer_id: peer, random_id: rid(), attachment: att.join(','), message: caption, ...replyParams(peer) }); replySent();
    if (caption){ taEl.value = ''; autosize(); lsSet('vkd_dr:' + me + ':' + peer, ''); cmpBox.classList.remove('has'); }
    buzz(14); if (peer === curChat) await afterSend();
  } catch(e){ toast(errText(e)); }
  prog.remove();
}
fiPhoto.onchange = () => { sendFiles(fiPhoto.files, 'photo'); fiPhoto.value = ''; };
fiDoc.onchange = () => { sendFiles(fiDoc.files, 'doc'); fiDoc.value = ''; };

/* ---- «печатает» ---- */
const typingMap = {};
const isTyping = peer => !!typingMap[peer] && Date.now() - typingMap[peer] < 6000;
function paintTyping(peer){
  if (curChat === peer && screen === 'chat') setSub(false);
  const pv = document.querySelector(`.dlg[data-peer="${peer}"] .pv`); if (!pv) return;
  if (isTyping(peer)){ if (pv.dataset.o == null) pv.dataset.o = pv.innerHTML; pv.innerHTML = '<span class="typ">печатает<i></i><i></i><i></i></span>'; }
  else if (pv.dataset.o != null){ pv.innerHTML = pv.dataset.o; delete pv.dataset.o; }
}
function typingHook(u){
  if (u[0] === 61 || u[0] === 62){ const peer = u[0] === 61 ? u[1] : 2e9 + u[2]; if (u[0] === 61 && u[1] === me) return true; typingMap[peer] = Date.now(); paintTyping(peer); setTimeout(() => paintTyping(peer), 6200); return true; }
  if (u[0] === 4 && typingMap[u[3]]){ delete typingMap[u[3]]; paintTyping(u[3]); }
  return false;
}
let lastTypingSent = 0;
taEl.addEventListener('input', () => { if (!settings.markRead || !curChat || !taEl.value.trim() || editing || Date.now() - lastTypingSent < 4500) return; lastTypingSent = Date.now(); api('messages.setActivity', { peer_id: curChat, type: 'typing' }).catch(() => {}); });

/* ---- реакции и закреплённое сообщение ---- */
const RX = { 1: '❤️', 2: '🔥', 3: '👍', 4: '😁', 5: '😲', 6: '😢', 7: '🤔', 8: '😡' };
const pmKey = peer => 'vkd_pm:' + me + ':' + peer;
const pinBar = document.createElement('div'); pinBar.id = 'pin-bar'; pinBar.innerHTML = '<i></i><div><b>Закреплённое сообщение</b><span></span></div><button aria-label="Открепить"><svg class="i"><use href="#i-x"/></svg></button>'; $('msgs').before(pinBar);
function renderPinBar(){ const p = curChat ? lsGet(pmKey(curChat), null) : null; pinBar.classList.toggle('on', !!p && screen === 'chat'); if (p) pinBar.querySelector('span').textContent = p.text; }
pinBar.onclick = e => { const p = lsGet(pmKey(curChat), null); if (!p) return;
  if (e.target.closest('button')){ lsSet(pmKey(curChat), null); renderPinBar(); api('messages.unpin', { peer_id: curChat }).catch(() => {}); toast('Откреплено'); return; }
  const el = document.getElementById('msg-' + p.id); if (el){ el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); } else jumpTo(p.id).catch(() => toast('Сообщение далеко в истории')); };
(function(){ const orig = openMsgSheet; openMsgSheet = function(mid){ orig(mid); const m = chatAll.find(x => x.id === mid); const body = $('msg-sheet-body'); if (!m || m.deleted) return; const g = body.querySelector('.grp'); if (!g) return;
  if (m.conversation_message_id){ const row = document.createElement('div'); row.className = 'rx-row'; row.innerHTML = Object.entries(RX).map(([id, e]) => `<button data-rx="${id}">${e}</button>`).join('');
    row.onclick = async ev => { const b = ev.target.closest('[data-rx]'); if (!b) return; closeMsgSheet(); buzz(10); try { await api('messages.sendReaction', { peer_id: curChat, cmid: m.conversation_message_id, reaction_id: +b.dataset.rx }); toast('Реакция ' + RX[b.dataset.rx]); setTimeout(() => syncNewest(chatGen, 30).catch(() => {}), 500); } catch(err){ toast(errText(err)); } };
    body.insertBefore(row, g); }
  const b = document.createElement('button'); b.className = 'row'; b.innerHTML = `<div class="ri g-teal">${ic('sparkle')}</div><div class="rl">Закрепить сообщение</div>`;
  b.onclick = () => { closeMsgSheet(); lsSet(pmKey(curChat), { id: m.id, text: (m.text || preview(m) || 'Вложение').replace(/\s+/g, ' ').slice(0, 120) }); renderPinBar(); buzz(10); toast('Закреплено'); api('messages.pin', { peer_id: curChat, conversation_message_id: m.conversation_message_id || undefined, message_id: m.conversation_message_id ? undefined : m.id }).catch(() => {}); };
  g.appendChild(b); }; })();

/* ---- поиск по сохранённым чатам ---- */
(function(){ const orig = globalSearch; globalSearch = async function(q){ await orig(q); q = String(q || '').trim().toLowerCase(); if (!q || !globalSearchActive) return;
  const keys = await DB.keys('chats', me + ':'), hits = [];
  for (const k of keys){ const rec = await DB.get('chats', k); if (!rec || !rec.items) continue; const peer = +String(k).split(':')[1];
    for (const m of rec.items){ if (m.text && m.text.toLowerCase().includes(q)) hits.push({ m, peer }); } if (hits.length > 400) break; }
  if (!globalSearchActive) return; const box = $('list'); const have = new Set([...box.querySelectorAll('[data-global-id]')].map(x => x.dataset.globalPeer + ':' + x.dataset.globalId));
  const rows = hits.filter(h => !have.has(h.peer + ':' + h.m.id)).sort((a, b) => b.m.date - a.m.date).slice(0, 80);
  if (!rows.length) return; const hl = t => { const i = t.toLowerCase().indexOf(q); const s = Math.max(0, i - 24); return esc(t.slice(s, s + 120)).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), x => '<mark>' + x + '</mark>'); };
  box.insertAdjacentHTML('beforeend', '<div class="label cache-lb">Из сохранённых чатов</div>' + rows.map(({ m, peer }) => { const d = dmap[peer] || { name: names[peer] || ('id' + peer), photo: avatars[peer] || '' };
    return `<div class="dlg" data-global-peer="${peer}" data-global-id="${m.id}">${avatarHTML(peer, d.name, d.photo)}<div class="inf"><div class="top"><div class="nm">${esc(d.name)}</div><div class="tm">${esc(dayLabel(m.date))}, ${fmtTime(m.date)}</div></div><div class="bot"><div class="pv">${m.deleted ? '<span class="dr">удалено</span> ' : ''}${hl(m.text)}</div></div></div></div>`; }).join('')); }; })();

/* ---- настройки: новые пункты ---- */
$('row-sched').onclick = () => openSchList(0);
$('row-bg').onclick = async () => { try { if (!Identity) throw new Error('нативный модуль недоступен (' + diagInfo() + ')'); await Identity.ignoreBattery(); toast('Разрешите работу без ограничений в окне Android'); syncNative(); } catch(e){ toast('Не вышло: ' + (e && e.message ? e.message : e)); } };
(function(){ const s0 = syncNative; const o1 = $('set-notif').onchange; $('set-notif').addEventListener('change', () => setTimeout(syncNative, 400)); $('set-notif-mode').addEventListener('change', () => setTimeout(syncNative, 100)); })();
{ const _tp = togglePin; togglePin = function(peer){ _tp(peer); syncNative(); }; }
{ const _oc = openChat; openChat = async function(peer){ const r = _oc(peer); renderSchBar(); renderPinBar(); return r; }; }
{ const _go = goBack; goBack = function(){ const r = _go(); setTimeout(() => { renderSchBar(); renderPinBar(); renderDialogs(); }, 350); return r; }; }
{ const _sa = startApp; startApp = function(){ _sa(); setTimeout(() => { syncNative(); schTick(); launchPeerCheck(); schSet(schGet()); }, 1500); }; }


/* ================= карточка приветствия: настройки и панели ================= */
const HERO_GR = [['#4b73c9','#8aa9ec'],['#6d5efc','#c084fc'],['#0ea5a4','#4ade80'],['#f97316','#facc15'],['#e0245e','#fb7185'],['#0f172a','#3b82f6'],['#111827','#6b7280'],['#16a34a','#a3e635']];
const HERO_DEF = { mode:'aurora', c1:'#4b73c9', c2:'#8aa9ec', ang:135, tx:'auto', pat:'rings', r:28, stats:true, avs:true, img:'', dim:30, anim:true };
const heroCfg = () => ({ ...HERO_DEF, ...(settings.hero || {}) });
const lumOf = hex => { const c = hexToRgb(hex) || [0, 0, 0]; return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; };
const PAT_CSS = {
  dots: 'radial-gradient(rgba(255,255,255,.28) 1.6px,transparent 1.8px) 0 0/18px 18px',
  grid: 'linear-gradient(rgba(255,255,255,.14) 1px,transparent 1px) 0 0/22px 22px,linear-gradient(90deg,rgba(255,255,255,.14) 1px,transparent 1px) 0 0/22px 22px',
  rings: 'repeating-radial-gradient(circle at 100% 0,rgba(255,255,255,.16) 0 2px,transparent 2px 22px)',
  waves: 'repeating-linear-gradient(135deg,rgba(255,255,255,.12) 0 10px,transparent 10px 26px)'
};
function heroStyle(){
  const c = heroCfg(), tr = $('hero-track'); if (!tr) return;
  const on = c.mode !== 'std'; tr.classList.toggle('cu', on);
  tr.style.setProperty('--hr', c.r + 'px');
  if (!on){ ['--hbg', '--hfg', '--hsoft'].forEach(k => tr.style.removeProperty(k)); }
  else {
    let bg, lum;
    if (c.mode === 'solid'){ bg = c.c1; lum = lumOf(c.c1); }
    else if (c.mode === 'img' && c.img){ bg = `linear-gradient(rgba(0,0,0,${c.dim / 100}),rgba(0,0,0,${c.dim / 100})),url(${c.img}) center/cover`; lum = .1; }
    else if (c.mode === 'aurora'){ const A = auroraCols(); bg = `linear-gradient(${c.ang}deg,${A[0]},${A[1]})`; lum = .3; tr.style.setProperty('--hb1', A[2]); tr.style.setProperty('--hb2', A[3]); tr.style.setProperty('--hb3', A[4]); }
    else { bg = `linear-gradient(${c.ang}deg,${c.c1},${c.c2})`; lum = (lumOf(c.c1) + lumOf(c.c2)) / 2; }
    const light = c.tx === 'light' ? true : c.tx === 'dark' ? false : lum < .62;
    tr.style.setProperty('--hbg', bg); tr.style.setProperty('--hfg', light ? '#fff' : '#17181c');
    tr.style.setProperty('--hsoft', light ? 'rgba(255,255,255,.17)' : 'rgba(0,0,0,.08)');
  }
  tr.style.setProperty('--hpat', PAT_CSS[c.pat] || 'none');
  tr.classList.toggle('nostat', !c.stats); tr.classList.toggle('noavs', !c.avs);
  tr.classList.toggle('anim', c.anim !== false && ['aurora', 'grad', 'solid'].includes(c.mode)); tr.classList.add('hv');
  const pv = $('hero-prev'); if (pv){ pv.style.cssText = tr.style.cssText; pv.className = tr.className + ' hed-prev'; }
}
function heroSides(){
  const un = dialogs.filter(d => d.unread).length, pins = dialogs.filter(d => pinnedChats[d.peer]);
  $('hero-l').innerHTML = `<i class="hpat"></i><div class="hs-h"><b>Быстрые действия</b><button class="hs-pen" data-qa="edit" aria-label="Настроить карточку">${ic('pen')}</button></div>
    <div class="qact-grid">
      <button class="qact" data-sm2="unans">${ic('chat')}<span>Без ответа</span></button>
      <button class="qact" data-sm2="plans">${ic('check2')}<span>Планы</span></button>
      <button class="qact" data-sm2="best">${ic('clock')}<span>Время</span></button>
      <button class="qact" data-sm2="close">${ic('heart')}<span>Молчат</span></button>
      <button class="qact" data-sm2="places">${ic('goto')}<span>Места</span></button>
      <button class="qact" data-sm2="sched">${ic('sendup')}<span>Отложено</span></button>
      <button class="qact" data-sm2="rem">${ic('bell')}<span>Напомин.</span></button>
      <button class="qact" data-sm2="bm">${ic('text')}<span>Закладки</span></button>
    </div>`;
  const rc = d => `<div class="rc tap${d.unread ? ' un' : ''}" data-peer="${d.peer}">${avatarHTML(d.peer, d.name, d.photo)}<span>${esc(d.name.split(' ')[0])}</span></div>`;
  $('hero-r').innerHTML = `<i class="hpat"></i><div class="hs-h"><b>Недавние</b></div>
    <div class="hs-row">${dialogs.length ? dialogs.slice(0, 10).map(rc).join('') : '<small class="hs-e">Пока нет диалогов</small>'}</div>
    <div class="hs-h" style="margin-top:12px"><b>Избранные</b></div>
    <div class="hs-row">${pins.length ? pins.map(rc).join('') : '<small class="hs-e">Удерживайте чат в списке, чтобы закрепить</small>'}</div>`;
}
{ const _rh = renderHome; renderHome = async function(){
  await _rh();
  const hp = '<i class="hpat"></i>'; if ($('hero') && !$('hero').querySelector('.hpat')) $('hero').insertAdjacentHTML('afterbegin', hp);
  heroSides(); ensureBlobs(); heroDyn(true); heroStyle(); syncPrev();
}; }
(function(){
  const tr = $('hero-track'), dots = document.querySelectorAll('#hero-dots i'); let centered = false;
  const center = () => { if (tr.clientWidth && !centered){ centered = true; tr.scrollLeft = tr.clientWidth * 2; } };
  new ResizeObserver(center).observe(tr);
  tr.addEventListener('scroll', () => { const w = tr.clientWidth || 1, i = Math.round(tr.scrollLeft / w); dots.forEach((d, k) => d.classList.toggle('on', k === i)); }, { passive: true });
  $('home-scroll').addEventListener('click', e => {
    const q = e.target.closest('[data-qa]'); if (!q) return; const k = q.dataset.qa; buzz(8);
    if (k === 'edit') openHeroEditor();
    else if (k === 'search'){ filter = 'all'; document.querySelectorAll('#chips .chip').forEach(c => c.classList.toggle('on', c.dataset.f === 'all')); listAnimated = false; show('main'); renderDialogs(); setTimeout(() => $('q').focus(), 350); }
    else if (k === 'sched') openSchList(0);
    else if (k === 'theme'){ settings.dark = !settings.dark; saveSettings(); renderSettings(); renderHome(); }
  });
  let t0 = null; const hero = $('hero');
  hero.addEventListener('pointerdown', e => { if (e.target.closest('button,[data-switch]')) return; clearTimeout(t0); t0 = setTimeout(() => { buzz(20); openHeroEditor(); }, 700); }, { passive: true });
  ['pointerup', 'pointercancel', 'pointermove'].forEach(ev => hero.addEventListener(ev, () => clearTimeout(t0), { passive: true }));
  $('row-hero').onclick = () => { openHeroEditor(); };
})();
function openHeroEditor(){
  const c = heroCfg(), save = () => { settings.hero = c; saveSettings(); heroStyle(); renderHome(); };
  const seg = (k, arr) => `<div class="hed-seg" data-k="${k}">${arr.map(([v, n]) => `<button data-v="${v}" class="${String(c[k]) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  const body = () => `<h3>Карточка приветствия</h3><div id="hero-prev" class="hv hed-prev"><div class="hero" id="hero-pv"></div></div>
    <div class="hed-l">Фон</div>${seg('mode', [['aurora', 'Аврора'], ['std', 'Стандарт'], ['grad', 'Градиент'], ['solid', 'Цвет'], ['img', 'Фото']])}
    ${c.mode === 'grad' ? `<div class="hed-sw">${HERO_GR.map((g, i) => `<button data-g="${i}" style="background:linear-gradient(135deg,${g[0]},${g[1]})"></button>`).join('')}</div>
      <div class="hed-two"><button data-col="c1"><i style="background:${c.c1}"></i>Цвет 1</button><button data-col="c2"><i style="background:${c.c2}"></i>Цвет 2</button></div>
      <div class="hed-l">Угол: ${c.ang}°</div><input type="range" data-r="ang" min="0" max="360" step="5" value="${c.ang}">` : ''}
    ${c.mode === 'solid' ? `<div class="hed-two"><button data-col="c1"><i style="background:${c.c1}"></i>Выбрать цвет</button></div>` : ''}
    ${c.mode === 'img' ? `<div class="hed-two"><button data-pick="1">${c.img ? 'Заменить фото' : 'Выбрать фото'}</button></div><div class="hed-l">Затемнение: ${c.dim}%</div><input type="range" data-r="dim" min="0" max="70" step="5" value="${c.dim}">` : ''}
    ${c.mode !== 'std' ? `<div class="hed-l">Цвет текста</div>${seg('tx', [['auto', 'Авто'], ['light', 'Светлый'], ['dark', 'Тёмный']])}` : ''}
    <div class="hed-l">Узор</div>${seg('pat', [['none', 'Нет'], ['dots', 'Точки'], ['grid', 'Сетка'], ['rings', 'Кольца'], ['waves', 'Линии']])}
    <div class="hed-l">Скругление: ${c.r} px</div><input type="range" data-r="r" min="10" max="40" step="2" value="${c.r}">
    <div class="hed-sw2"><span>Анимированный фон</span><label class="switch"><input type="checkbox" data-t="anim" ${c.anim !== false ? 'checked' : ''}><span></span></label></div>
    <div class="hed-sw2"><span>Показывать статистику</span><label class="switch"><input type="checkbox" data-t="stats" ${c.stats ? 'checked' : ''}><span></span></label></div>
    <div class="hed-sw2"><span>Аватарки аккаунтов</span><label class="switch"><input type="checkbox" data-t="avs" ${c.avs ? 'checked' : ''}><span></span></label></div>
    <div class="hed-two" style="margin-top:12px"><button data-reset="1">Сбросить</button><button class="pri" data-done="1">Готово</button></div>`;
  const draw = () => {
    openSheetHTML(body(), ev => {
      const t = ev.target.closest('button'); if (!t) return;
      if (t.dataset.v !== undefined){ c[t.parentElement.dataset.k] = isNaN(+t.dataset.v) || t.dataset.v === '' ? t.dataset.v : t.dataset.v; if (t.parentElement.dataset.k === 'mode' && c.mode === 'img' && !c.img) c.mode = 'img'; buzz(6); save(); draw(); }
      else if (t.dataset.g){ const g = HERO_GR[+t.dataset.g]; c.c1 = g[0]; c.c2 = g[1]; save(); draw(); }
      else if (t.dataset.col){ const k = t.dataset.col; $('msg-sheet').classList.remove('open'); $('msg-backdrop').classList.remove('open'); openColorSheet(c[k], v => { c[k] = v; settings.hero = c; heroStyle(); }, 'Цвет карточки'); $('color-sheet').classList.add('top'); $('color-backdrop').classList.add('top'); const fin = () => { $('cw-ok').removeEventListener('click', fin); $('color-backdrop').removeEventListener('click', fin); save(); draw(); }; $('cw-ok').addEventListener('click', fin); $('color-backdrop').addEventListener('click', fin); }
      else if (t.dataset.pick){ const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.onchange = () => { const file = f.files[0]; if (!file) return; const im = new Image(); im.onload = () => { const s = Math.min(1, 900 / Math.max(im.width, im.height)), cv = document.createElement('canvas'); cv.width = im.width * s; cv.height = im.height * s; cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); c.img = cv.toDataURL('image/jpeg', .75); save(); draw(); }; im.src = URL.createObjectURL(file); }; f.click(); }
      else if (t.dataset.reset){ settings.hero = null; Object.assign(c, HERO_DEF); save(); draw(); }
      else if (t.dataset.done) closeMsgSheet();
    });
    heroStyle(); syncPrev();
    const b = $('msg-sheet-body');
    b.oninput = e => { const r = e.target.dataset.r; if (!r) return; c[r] = +e.target.value; settings.hero = c; heroStyle(); const l = e.target.previousElementSibling; if (l) l.textContent = (r === 'ang' ? 'Угол: ' + c.ang + '°' : r === 'dim' ? 'Затемнение: ' + c.dim + '%' : 'Скругление: ' + c.r + ' px'); };
    b.onchange = e => { if (e.target.dataset.t){ c[e.target.dataset.t] = e.target.checked; save(); } else if (e.target.dataset.r){ save(); } };
  };
  draw();
}
{ const _cc = closeColorSheet; closeColorSheet = function(){ _cc(); $('color-sheet').classList.remove('top'); $('color-backdrop').classList.remove('top'); }; }

/* ---- от кого уведомлять ---- */
(function(){
  const lab = () => (settings.notifMode === 'fav' ? 'Только избранные' : 'От всех');
  const upd = () => { $('nmode-s').textContent = lab(); };
  upd(); { const _rs = renderSettings; renderSettings = function(){ _rs(); upd(); }; }
  $('row-nmode').onclick = () => {
    const opt = (v, ico, n, d) => `<button class="nm-card${(settings.notifMode || 'all') === v ? ' on' : ''}" data-v="${v}"><i>${ic(ico)}</i><span><b>${n}</b><small>${d}</small></span><em>${ic('check')}</em></button>`;
    openSheetHTML(`<h3>От кого уведомлять</h3>${opt('all', 'bell', 'От всех', 'Уведомления о любых новых сообщениях')}${opt('fav', 'heart', 'Только избранные', 'Только из закреплённых чатов')}`, ev => {
      const b = ev.target.closest('[data-v]'); if (!b) return; settings.notifMode = b.dataset.v; saveSettings(); upd(); syncNative(); buzz(10);
      document.querySelectorAll('#msg-sheet-body .nm-card').forEach(x => x.classList.toggle('on', x === b)); setTimeout(closeMsgSheet, 260);
    });
  };
})();


/* ================= Build 47 ================= */
function diagInfo(){ const C = window.Capacitor; return 'Capacitor: ' + (C ? 'да' : 'нет') + ', native: ' + (C && C.isNativePlatform && C.isNativePlatform() ? 'да' : 'нет') + ', плагин: ' + (Identity ? 'да' : 'нет') + ', сборка ' + APP_BUILD; }

/* --- уведомления по чатам --- */
const muteKey = () => 'vkd_mute:' + me;
function mutedMap(){ return lsGet(muteKey(), {}); }
function isMuted(p){ return !!mutedMap()[p]; }
function toggleMute(p){ const o = mutedMap(); if (o[p]) delete o[p]; else o[p] = 1; lsSet(muteKey(), o); syncNative(); renderDialogs(); toast(o[p] ? 'Уведомления отключены' : 'Уведомления включены'); }

/* --- меню диалога по удержанию --- */
function openDlgMenu(peer){
  const nm = (dmap[peer] && dmap[peer].name) || names[peer] || ('id' + peer);
  const it = (k, ico, t, cls) => `<button class="dm-it ${cls || ''}" data-dm="${k}">${ic(ico)}<span>${t}</span></button>`;
  openSheetHTML(`<h3>${esc(nm)}</h3>${it('pin', 'heart', pinnedChats[peer] ? 'Открепить' : 'Закрепить')}${it('mute', 'bell', isMuted(peer) ? 'Включить уведомления' : 'Не уведомлять')}${it('del', 'del', 'Удалить диалог', 'bad')}`, ev => {
    const b = ev.target.closest('[data-dm]'); if (!b) return; const k = b.dataset.dm;
    if (k === 'pin'){ togglePin(peer); closeMsgSheet(); }
    else if (k === 'mute'){ toggleMute(peer); closeMsgSheet(); }
    else if (k === 'del') confirmDelDialog(peer, nm);
  });
}
function confirmDelDialog(peer, nm){
  openSheetHTML(`<h3>Удалить диалог?</h3><p class="note" style="margin:0 0 12px">Вся переписка с «${esc(nm)}» будет удалена в VK. Это действие нельзя отменить.</p><div class="hed-two"><button data-x="no">Отмена</button><button class="dm-del" data-x="yes">Удалить</button></div>`, async ev => {
    const b = ev.target.closest('[data-x]'); if (!b) return;
    if (b.dataset.x === 'no'){ closeMsgSheet(); return; }
    b.textContent = 'Удаляем…';
    try { await api('messages.deleteConversation', { peer_id: peer }); }
    catch(e){ toast('Не удалось удалить: ' + (e && e.message ? e.message : 'ошибка')); closeMsgSheet(); return; }
    dialogs = dialogs.filter(x => x.peer !== peer); delete dmap[peer];
    if (pinnedChats[peer]){ delete pinnedChats[peer]; savePins(); }
    try { await DB.del('chats', ck(peer)); } catch(e){}
    renderDialogs(); renderHome(); closeMsgSheet(); toast('Диалог удалён'); syncNative();
  });
}

/* --- переход к сообщению по цитате --- */
function flashMsg(el){ el.classList.remove('hit', 'flash2'); void el.offsetWidth; el.classList.add('flash2'); setTimeout(() => el.classList.remove('flash2'), 2500); }
async function jumpQuote(q){
  const id = +q.dataset.qid || 0, cm = +q.dataset.qcm || 0, pp = +q.dataset.qpeer || 0, qd = +q.dataset.qdate || 0, qf = +q.dataset.qfrom || 0;
  if (pp && pp !== curChat){ toast('Сообщение из другого чата'); return; }
  let m = chatAll.find(x => (id && x.id === id) || (cm && x.conversation_message_id === cm));
  if (!m && !id && !cm && qd) m = chatAll.find(x => x.date === qd && (!qf || x.from_id === qf));
  let tid = m ? m.id : id;
  if (!tid && cm){
    try { const r = await api('messages.getByConversationMessageId', { peer_id: curChat, conversation_message_ids: cm }); const it = r.items && r.items[0]; if (it && (!qd || it.date === qd)) tid = it.id; } catch(e){}
  }
  if (!tid){ toast(pp || cm ? 'Сообщение не найдено в этом чате' : 'Оригинал недоступен'); return; }
  const el = $('msg-' + tid);
  if (el){ el.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => flashMsg(el), 280); return; }
  await jumpTo(tid);
  setTimeout(() => { const e2 = $('msg-' + tid); if (e2) flashMsg(e2); }, 550);
}
$('msgs').addEventListener('click', e => {
  if (selMode) return;
  const q = e.target.closest('.q[data-qid]'); if (!q) return;
  if (e.target.closest('a,button,img,video,.cell,[data-ph],[data-vid]')) return;
  if (e.target !== q && !e.target.closest('.qa,.qt')) return;
  e.stopPropagation(); e.preventDefault(); buzz(8); jumpQuote(q);
}, true);

/* --- карточка: цвета, фон, живые данные --- */
function hexHsl(hex){
  const [r, g, b] = (hexToRgb(hex) || [75, 115, 201]).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d){ s = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
  return [h, s, l];
}
function auroraCols(){
  const [h, s] = hexHsl(settings.acc || '#4b73c9'), S = Math.round(Math.max(45, Math.min(80, s * 100))), H = x => Math.round(((h + x) % 360 + 360) % 360);
  return [`hsl(${H(-8)} ${S}% 34%)`, `hsl(${H(38)} ${S}% 46%)`, `hsl(${H(72)} 85% 62%)`, `hsl(${H(-58)} 80% 58%)`, `hsl(${H(165)} 70% 58%)`];
}
function ensureBlobs(){
  ['hero', 'hero-l', 'hero-d', 'hero-r'].forEach(id => { const el = $(id); if (el && !el.querySelector('.hln')) el.insertAdjacentHTML('afterbegin', '<i class="hln"><b></b><b></b></i><svg class="hsv" viewBox="0 0 300 200" preserveAspectRatio="none"><path d="M-10 150 C60 90 120 190 200 110 S290 60 320 90"/><path d="M-10 100 C70 40 110 140 190 70 S280 20 320 50"/><path d="M-10 190 C80 150 130 200 210 160 S290 120 320 140"/></svg>'); });
}
function syncPrev(){ const pv = $('hero-pv'); if (pv && $('hero')) pv.innerHTML = $('hero').innerHTML; }
let heroOn = {}, tkIdx = 0;
const isOnD = d => heroOn[d.peer] != null ? !!heroOn[d.peer] : !!d.online;
function heroTicks(){
  const t = [], un = dialogs.filter(d => d.unread), now = Date.now() / 1000;
  t.push(un.length ? un.length + ' ' + plural(un.length, 'чат ждёт', 'чата ждут', 'чатов ждут') + ' ответа' : 'Всё прочитано');
  if (dialogs[0]) t.push('Последнее: ' + (dialogs[0].name || '').split(' ')[0] + ' · ' + fmtAgo(now - dialogs[0].date) + ' назад');
  const td = new Date(); td.setHours(0, 0, 0, 0); const today = dialogs.filter(d => d.date >= td.getTime() / 1000).length;
  t.push(today ? 'Сегодня активны ' + today + ' ' + plural(today, 'чат', 'чата', 'чатов') : 'Сегодня пока тихо');
  const sc = schGet().length; if (sc) t.push('Отложено сообщений: ' + sc);
  const fo = homeFriends.filter(f => +f.online === 1).length; if (fo) t.push('Друзей в сети: ' + fo);
  const old = dialogs.filter(d => d.unread).sort((a, b) => a.date - b.date)[0]; if (old) t.push('Давно ждёт: ' + (old.name || '').split(' ')[0]);
  return t;
}
function heroDyn(rebuild){
  const h = $('hero'); if (!h || !dialogs) return;
  const pins = dialogs.filter(d => pinnedChats[d.peer] && d.peer > 0 && d.peer < 2e9);
  let on, line;
  if (pins.length){ on = pins.filter(isOnD).map(d => ({ peer: d.peer, name: d.name, photo: d.photo })); line = `<b>${on.length}</b> из ${pins.length} избранных в сети`; }
  else if (homeFriends.length){ on = homeFriends.filter(f => +f.online === 1).map(f => ({ peer: f.id, name: (f.first_name || '') + ' ' + (f.last_name || ''), photo: f.photo_100 })); line = `<b>${on.length}</b> ${plural(on.length, 'друг', 'друга', 'друзей')} в сети`; }
  else { on = []; line = 'Закрепите чаты, чтобы видеть, кто в сети'; }
  const ticks = heroTicks(); let el = h.querySelector('.hdyn');
  const html = `<div class="hon"><div class="hav">${on.slice(0, 4).map(x => avatarHTML(x.peer, x.name, x.photo)).join('')}</div><span>${line}</span></div><div class="htk"><span class="tkt">${esc(ticks[tkIdx % ticks.length])}</span></div>`;
  if (!el){ const st = h.querySelector('.stats'); if (!st) return; st.insertAdjacentHTML('afterend', '<div class="hdyn"></div>'); el = h.querySelector('.hdyn'); rebuild = true; }
  if (rebuild) el.innerHTML = html;
}
async function refreshHeroOnline(){
  if (!acc) return;
  const ids = dialogs.filter(d => pinnedChats[d.peer] && d.peer > 0 && d.peer < 2e9).map(d => d.peer).slice(0, 60);
  if (!ids.length) return;
  try { const r = await api('users.get', { user_ids: ids.join(','), fields: 'online' }); (r || []).forEach(u => { heroOn[u.id] = +u.online ? 1 : 0; }); heroDyn(true); syncPrev(); } catch(e){}
}
setInterval(() => { if (screen === 'home' && !document.hidden){ refreshHeroOnline(); } }, 90000);
setTimeout(refreshHeroOnline, 4000);
setInterval(() => {
  if (screen !== 'home' || document.hidden) return;
  const el = document.querySelector('#hero .tkt'); if (!el) return;
  tkIdx++; const t = heroTicks()[tkIdx % heroTicks().length];
  el.classList.add('out'); setTimeout(() => { el.textContent = t; el.classList.remove('out'); syncPrev(); }, 260);
}, 4800);

/* --- оформление: расширенные настройки --- */
function moreLook(S){
  const opt = (key, arr, def) => arr.map(([v, l]) => `<button data-k="${key}" data-v="${v}" class="${String(S[key] ?? def) === String(v) ? 'on' : ''}">${l}</button>`).join('');
  const sw = (id, on) => `<span class="switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span></span></span>`;
  const col = (k, def, t) => `<button data-cc="${k}"><i style="background:${S[k] || def}"></i>${t}</button>`;
  return `<div class="cd"><div class="cd-h">Тёмная тема</div><div class="line"><span>Яркость фона</span><input type="range" id="cu-dt" min="0" max="100" value="${S.darkTone == null ? 50 : S.darkTone}"></div></div>
    <div class="cd"><div class="cd-h">Анимации</div><div class="seg2">${opt('animLvl', [['full', 'Все'], ['calm', 'Спокойные'], ['off', 'Выкл']], 'full')}</div></div>
    <div class="cd"><label class="line"><span>Орбитальная карта друзей<small>На главной друзья вращаются вокруг вас</small></span>${sw('cu-orb', S.orbit !== false)}</label></div>
    <div class="cd"><div class="cd-h">Форма</div><div class="line"><span>Скругление элементов</span><input type="range" id="cu-ur" min="8" max="34" value="${S.uiR || 20}"></div>
      <div class="seg2" style="margin-top:8px">${opt('avShape', [['round', 'Круг'], ['squircle', 'Скруглённый'], ['square', 'Квадрат']], 'round')}</div></div>
    <div class="cd"><div class="cd-h">Шрифт</div><div class="seg2 wrap">${opt('fontFam', [['sys', 'Системный'], ['serif', 'С засечками'], ['round', 'Округлый'], ['mono', 'Моно']], 'sys')}</div></div>
    <div class="cd"><div class="cd-h">Нижнее меню</div><div class="seg2">${opt('navStyle', [['float', 'Парящее'], ['wide', 'Во всю ширину'], ['icons', 'Значки']], 'float')}</div></div>
    <div class="cd"><label class="line"><span>Свои цвета пузырей</span>${sw('cu-bc', S.bubCustom)}</label>${S.bubCustom ? `<div class="hed-two">${col('bubIn', '#ffffff', 'Входящие')}${col('bubOut', S.acc || '#4b73c9', 'Исходящие')}</div>` : ''}
      <label class="line"><span>Свой фон чата</span>${sw('cu-cb', S.cbgCustom)}</label>${S.cbgCustom ? `<div class="hed-two">${col('cbg1', '#dfe6f7', 'Цвет 1')}${col('cbg2', '#f3e8ff', 'Цвет 2')}</div>` : ''}</div>`;
}
function bindMore(S, draw){
  const b = $('customization-body'), prev = b.onclick;
  b.onclick = e => {
    const c = e.target.closest('[data-cc]');
    if (!c){ prev(e); return; }
    const k = c.dataset.cc;
    openColorSheet(S[k] || '#4b73c9', v => { S[k] = v; saveSettings(); applyLook(); draw(); }, 'Цвет');
    $('color-sheet').classList.add('top'); $('color-backdrop').classList.add('top');
  };
  $('cu-dt').oninput = e => { S.darkTone = +e.target.value; saveSettings(); applyLook(); };
  $('cu-ur').oninput = e => { S.uiR = +e.target.value; saveSettings(); applyLook(); };
  $('cu-orb').onchange = e => { S.orbit = e.target.checked; saveSettings(); renderHome(); };
  $('cu-bc').onchange = e => { S.bubCustom = e.target.checked; saveSettings(); applyLook(); draw(); };
  $('cu-cb').onchange = e => { S.cbgCustom = e.target.checked; saveSettings(); applyLook(); draw(); };
}
function look2(){
  const r = document.documentElement, S = settings, dk = r.getAttribute('data-theme') === 'dark';
  const vars = ['--bg', '--surface', '--surface2', '--surface3', '--gl', '--gl2', '--gl-strong', '--glass'];
  if (dk && !S.oled){
    const L = 7 + (S.darkTone == null ? 50 : S.darkTone) * .13, c = d => `hsl(228 13% ${(L + d).toFixed(1)}%)`;
    const m = { '--bg': c(0), '--surface': c(4.5), '--surface2': c(10), '--surface3': c(7), '--gl': c(4.5), '--gl2': c(10), '--gl-strong': c(7), '--glass': c(0) };
    vars.forEach(k => r.style.setProperty(k, m[k]));
  } else vars.forEach(k => r.style.removeProperty(k));
  r.dataset.anim = S.animLvl || 'full'; r.dataset.avs = S.avShape || 'round'; r.dataset.ff = S.fontFam || 'sys'; r.dataset.nav = S.navStyle || 'float';
  r.classList.toggle('uir', !!S.uiR); if (S.uiR) r.style.setProperty('--ui-r', S.uiR + 'px'); else r.style.removeProperty('--ui-r');
  r.classList.toggle('bubc', !!S.bubCustom);
  if (S.bubCustom){
    const bi = S.bubIn || '#ffffff', bo = S.bubOut || S.acc || '#4b73c9';
    r.style.setProperty('--cb-in', bi); r.style.setProperty('--cb-out', bo);
    r.style.setProperty('--cb-in-t', lumOf(bi) > .6 ? '#17181c' : '#fff'); r.style.setProperty('--cb-out-t', lumOf(bo) > .6 ? '#17181c' : '#fff');
  }
  r.classList.toggle('cbgc', !!S.cbgCustom);
  if (S.cbgCustom){ r.style.setProperty('--cbg1', S.cbg1 || '#dfe6f7'); r.style.setProperty('--cbg2', S.cbg2 || '#f3e8ff'); }
}
{ const _al = applyLook; applyLook = function(){ _al(); look2(); heroStyle(); }; }
look2();

/* --- нижнее меню: индикатор --- */
(function(){
  const nav = $('bnav'); if (!nav) return;
  const upd = () => { const bs = [...nav.querySelectorAll('button')], i = bs.findIndex(b => b.classList.contains('on')); nav.style.setProperty('--ni', Math.max(0, i)); nav.style.setProperty('--nn', bs.length); };
  new MutationObserver(upd).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] }); upd();
})();

/* --- фоновый сбор статистики --- */
const SC = { run: false, done: 0, total: 0 };
function statProg(){
  const body = $('account-stats-body'); if (!body || !body.parentNode) return;
  let el = $('stat-prog'); if (!el){ el = document.createElement('div'); el.id = 'stat-prog'; body.parentNode.insertBefore(el, body); }
  if (SC.run){ el.innerHTML = `<div class="sp-t">Статистика ещё собирается: ${SC.done} из ${SC.total} чатов</div><div class="sp-b"><i style="width:${SC.total ? SC.done / SC.total * 100 : 0}%"></i></div>`; el.classList.add('on'); }
  else el.classList.remove('on');
}
async function statsCollect(){
  if (SC.run || !acc || !dialogs.length) return;
  const mine = me, list = dialogs.slice(0, 150); SC.run = true; SC.done = 0; SC.total = list.length; statProg();
  for (const d of list){
    if (mine !== me) break;
    while (!appActive || document.hidden) await sleep(3000);
    try { if (!(await DB.get('chats', ck(d.peer)))) { await ensureHistory(d.peer); await sleep(450); } } catch(e){}
    SC.done++; statProg();
  }
  SC.run = false; statProg();
  const body = $('account-stats-body'); if (body && body.offsetParent) openAccountStats();
}
{ const _oas = openAccountStats; openAccountStats = async function(){ await _oas(); statProg(); }; }
setTimeout(statsCollect, 20000); setInterval(statsCollect, 40 * 60000);

/* --- диагностика --- */
$('row-diag') && $('row-diag').addEventListener('contextmenu', e => { e.preventDefault(); toast(diagInfo()); });


/* ================= Build 48: умные функции ================= */
const SMD = { replies: true, remind: true, remindMin: 60, important: true, unans: true, night: false, plans: true, activity: true, close: true, closeDays: 14, punct: true, punctDot: true, punctCap: true, summary: true, transcript: true };
const SM = () => ({ ...SMD, ...(settings.smart || {}) });
function smSet(k, v){ settings.smart = { ...SM(), [k]: v }; saveSettings(); }
const DAY = 86400000, nowS = () => Date.now() / 1000;
const inQuiet = () => { if (!settings.quiet) return false; const d = new Date(), m = d.getHours() * 60 + d.getMinutes(), a = settings.qs == null ? 1380 : settings.qs, b = settings.qe == null ? 420 : settings.qe; return a > b ? (m >= a || m < b) : (m >= a && m < b); };
const hm = m => p2(Math.floor(m / 60)) + ':' + p2(m % 60);

/* --- тихие часы и важные чаты в уведомлениях --- */
{ const _n = notify; notify = function(title, body, peer){ if (inQuiet() && !(peer && pinnedChats[peer])) return; if (peer && SM().important && IMP.has(+peer)) title = '★ ' + title; _n(title, body, peer); }; }

/* --- автопунктуация --- */
const NOPRE = new Set(['и', 'а', 'но', 'или', 'да', 'только', 'лишь', 'просто', 'даже', 'именно', 'не', 'ни', 'вот', 'же', 'то', 'ну', 'тем', 'более', 'тем более', 'причём', 'особенно']);
const CHTO = new Set(['знаю', 'знаешь', 'знаете', 'думаю', 'думаешь', 'думаете', 'считаю', 'считаешь', 'говорю', 'говорил', 'говорила', 'сказал', 'сказала', 'сказали', 'скажи', 'понял', 'поняла', 'понимаю', 'понимаешь', 'видел', 'видела', 'вижу', 'слышал', 'слышала', 'слышу', 'надеюсь', 'уверен', 'уверена', 'кажется', 'казалось', 'жаль', 'рад', 'рада', 'помню', 'помнишь', 'представь', 'представляешь', 'смотри', 'оказалось', 'получается', 'ясно', 'понятно', 'так', 'заметил', 'заметила', 'решил', 'решила', 'написал', 'написала', 'пишет', 'обещаю', 'обещал', 'обещала', 'боюсь', 'сообщаю', 'напоминаю', 'проверь', 'выяснилось', 'главное', 'представьте', 'слышно', 'вдруг', 'будто']);
const INTRO = ['ну', 'слушай', 'слушайте', 'кстати', 'например', 'короче', 'конечно', 'наверное', 'пожалуй', 'возможно', 'вообще-то', 'впрочем', 'итак', 'увы', 'к сожалению', 'к счастью', 'по-моему', 'во-первых', 'во-вторых', 'кроме того', 'таким образом', 'смотри', 'разумеется', 'безусловно', 'очевидно', 'вероятно', 'пожалуйста'];
const QW = /^(кто|что|где|когда|куда|откуда|почему|зачем|как|какой|какая|какие|какое|каких|сколько|чей|разве|неужели|можно|можешь|сможешь|будешь|хочешь|есть|правда ли)(?=\s|$|[,!.?])/i;
function punctLine(s){
  let x = s.replace(/[ \t]+/g, ' ').trim(); if (!x) return s;
  x = x.replace(/\s+([,.!?;:])(?!\)|[DPdpOo])/g, '$1');
  x = x.replace(/,(?=[^\s\d)\]"»,])/g, ', ').replace(/;(?=[^\s)])/g, '; ');
  x = x.replace(/([.!?])(?=[А-ЯЁA-Z][а-яёa-z])/g, '$1 ');
  x = x.replace(/,{2,}/g, ',').replace(/,\s*([.!?…])/g, '$1').replace(/^[,;]\s*/, '');
  x = x.replace(/(^|\s)(в|на|с|к|по|из|за|от|до|у)\s*,\s+/gi, '$1$2 ');
  const prevW = (str, end) => ((str.slice(0, end).match(/([а-яёa-z-]+)$/i) || [])[1] || '').toLowerCase();
  x = x.replace(/([а-яёa-z0-9)»"])\s+(а|но|однако|зато|хотя|чтобы|потому что|поэтому|так как|который|которая|которое|которые|которую|которого|которой|которым|которых|будто|словно|как будто|что)(?=\s|$)/gi, (m, p, w, off, str) => {
    const pw = prevW(str, off + 1), lw = w.toLowerCase(); if (!pw) return m;
    if (lw === 'что'){ return CHTO.has(pw) ? p + ', ' + w : m; }
    if (NOPRE.has(pw)) return m;
    if (/^(а|но|зато|однако)$/.test(lw) && /[.!?,:;]$/.test(str.slice(0, off + 1))) return m;
    return p + ', ' + w;
  });
  x = x.replace(/^(привет|здравствуй|здравствуйте|добрый день|доброе утро|добрый вечер|хай|салют)(\s+)(?=\S)/i, (m, g, sp, off, str) => /[А-ЯЁ]/.test(str[off + m.length]) ? g + ', ' : m);
  x = x.replace(new RegExp('(^|[.!?]\\s+)(' + INTRO.join('|') + ')(\\s+)(?=[а-яёa-z])', 'gi'), (m, a, w, sp) => a + w + ',' + sp);
  x = x.replace(/,\s*,/g, ',');
  return x;
}
function smartPunct(t){
  const S = SM(); if (!S.punct) return t;
  if (/https?:\/\/|www\.|[@#]\w|^\/|`|\{|\}|<|>/.test(t)) return t;
  let out = t.split('\n').map(punctLine).join('\n').trim();
  const words = out.split(/\s+/).filter(Boolean);
  if (S.punctCap) out = out.replace(/^(\s*)([а-яёa-z])/, (m, a, b) => a + b.toUpperCase());
  if (S.punctDot && !/[.!?…)(\]\u{1F300}-\u{1FAFF}\u2600-\u27BF]$/u.test(out) && /[а-яёa-z0-9]$/i.test(out)){
    const last = out.split(/[.!?]\s+/).pop();
    if (QW.test(last.trim()) || /\sли(\s|$)/i.test(last)) out += '?';
    else if (words.length >= 4) out += '.';
  }
  return out;
}
window.smartPunct = smartPunct;

/* --- авто-отложка ночью --- */
function nextMorning(){ const d = new Date(), qe = settings.qe == null ? 420 : settings.qe, t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, qe, 0); if (t <= d) t.setDate(t.getDate() + 1); return t.getTime(); }
let nightBusy = false;
const inNight = () => { const d = new Date(), m = d.getHours() * 60 + d.getMinutes(), a = settings.qs == null ? 1380 : settings.qs, b = settings.qe == null ? 420 : settings.qe; return a > b ? (m >= a || m < b) : (m >= a && m < b); };
function smartNightGate(peer, text){
  const S = SM(), nightKey = 'vkd_ng:' + me + ':' + peer + ':' + new Date().toDateString();
  return Promise.resolve('send');
  if (nightBusy) return Promise.resolve('stop');
  if (S.night !== true || !inNight() || pinnedChats[peer] || lsGet(nightKey, 0) || text.length < 2) return Promise.resolve('send');
  nightBusy = true; lsSet(nightKey, 1);
  return new Promise(res => {
    const at = nextMorning();
    openSheetHTML(`<h3>Сейчас ночь</h3><p class="note" style="margin:0 0 12px">${esc(nmOf(peer))} может спать. Отправить сообщение утром, в ${hm(settings.qe == null ? 420 : settings.qe)}?</p><div class="hed-two"><button data-n="now">Сейчас</button><button class="pri" data-n="sch">Утром</button></div><button class="dm-it" data-n="off" style="margin-top:6px;justify-content:center;opacity:.7">Больше не предлагать</button>`, ev => {
      const b = ev.target.closest('[data-n]'); if (!b) return; const k = b.dataset.n; done = true;
      if (k === 'off') smSet('night', false);
      nightBusy = false; closeMsgSheet(); res(k === 'sch' ? { at } : 'send');
    });
    let done = false; $('msg-backdrop').addEventListener('click', () => { if (!done){ done = true; nightBusy = false; res('send'); } }, { once: true });
  });
}

/* --- умные ответы --- */
const repBox = document.createElement('div'); repBox.id = 'smart-rep'; cmpBox.parentNode.insertBefore(repBox, cmpBox);
function smartReplies(){
  const S = SM(); if (!S.replies || !curChat || editing) return [];
  const last = [...chatAll].reverse().find(m => !m.action && m.date); if (!last || isOut(last) || !last.text) return [];
  if (nowS() - last.date > 2 * 86400) return [];
  const t = last.text.toLowerCase().trim(), r = [];
  if (/^(привет|здравств|добрый|доброе|хай|салют|здарова|приветствую)/.test(t)) r.push('Привет!', 'Привет, как дела?');
  if (/(как дела|как ты|как жизнь|что нового|как поживаешь)/.test(t)) r.push('Хорошо, а у тебя?', 'Всё отлично', 'Нормально');
  if (/(спасибо|благодарю|спс|благодарен)/.test(t)) r.push('Пожалуйста', 'Не за что');
  if (/(извин|прости|сорри)/.test(t)) r.push('Ничего страшного', 'Всё нормально');
  if (/(во сколько|когда|в какое время)/.test(t)) r.push('Сегодня вечером', 'Завтра', 'Напишу позже');
  if (/(встретимся|увидимся|созвонимся|давай|пойд[её]м|погуляем|сходим)/.test(t)) r.push('Давай', 'Давай позже', 'Не получится');
  if (/\?\s*$/.test(t) || /(можешь|сможешь|будешь|придёшь|пойдёшь|хочешь|готов|свободен|успеешь|видел|получил|нужно|надо)/.test(t)) r.push('Да', 'Нет', 'Пока не знаю');
  if (/(доброй ночи|спокойной ночи|споки)/.test(t)) r.push('Спокойной ночи');
  const freq = {}; chatAll.filter(m => isOut(m) && m.text && m.text.length >= 2 && m.text.length <= 24 && !/https?:/.test(m.text)).slice(-200).forEach(m => { const k = m.text.trim(); freq[k] = (freq[k] || 0) + 1; });
  const fr = Object.entries(freq).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const out = []; [...r, ...fr, 'Хорошо', 'Понял', 'Сейчас отвечу'].forEach(x => { if (!out.some(y => y.toLowerCase() === x.toLowerCase())) out.push(x); });
  return out.slice(0, 3);
}
let repKey = '';
setInterval(() => {
  if (screen !== 'chat') { if (repBox.innerHTML){ repBox.innerHTML = ''; repKey = ''; } return; }
  const last = chatAll[chatAll.length - 1], key = curChat + ':' + (last ? last.id : 0) + ':' + (taEl.value ? 1 : 0) + SM().replies;
  if (key === repKey) return; repKey = key;
  const r = taEl.value.trim() ? [] : smartReplies();
  repBox.innerHTML = r.map(x => `<button data-r="${esc(x)}">${esc(x)}</button>`).join(''); repBox.classList.toggle('on', r.length > 0);
}, 1000);
repBox.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b) return; taEl.value = b.dataset.r; taEl.dispatchEvent(new Event('input')); taEl.focus(); buzz(8); });

/* --- работа с кэшем чатов --- */
let _smc = { t: 0, v: null };
async function smCache(force){ if (!force && _smc.v && Date.now() - _smc.t < 60000) return _smc.v; const v = await readCachedChats(); _smc = { t: Date.now(), v }; return v; }
const rowsOf = c => (c.items || []).filter(m => !m.action && m.date).slice().sort((a, b) => a.date - b.date);
const isUser = p => p > 0 && p < 2e9;

/* --- важные чаты --- */
var IMP = new Set();
async function refreshImportant(){
  if (!acc || !SM().important) { IMP = new Set(); return; }
  try {
    const cs = await smCache(true), lim = nowS() - 30 * 86400, sc = [];
    cs.forEach(c => { if (!isUser(c.peer)) return; const n = rowsOf(c).filter(m => m.date > lim).length; if (n >= 25 || pinnedChats[c.peer]) sc.push([c.peer, n + (pinnedChats[c.peer] ? 40 : 0)]); });
    const nx = new Set(sc.sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => +x[0]));
    const ch = nx.size !== IMP.size || [...nx].some(x => !IMP.has(x)); IMP = nx;
    if (ch){ renderDialogs(); markImportantHome(); }
  } catch(e){}
}
function markImportantHome(){
  const box = $('recent'); if (!box || !SM().important) return;
  const items = [...box.querySelectorAll('.rc[data-peer]')], imp = items.filter(x => IMP.has(+x.dataset.peer));
  imp.reverse().forEach(x => { x.classList.add('imp'); box.insertBefore(x, box.firstChild); });
}
{ const _rh2 = renderHome; renderHome = async function(){ await _rh2(); markImportantHome(); }; }
setTimeout(refreshImportant, 22000); setInterval(refreshImportant, 15 * 60000);

/* --- баннер умных напоминаний --- */
let barBusy = false;
function smartBar(html, acts, key){
  const old = $('smart-bar'); if (old) old.remove();
  const el = document.createElement('div'); el.id = 'smart-bar';
  el.innerHTML = `<div class="sb-t">${html}</div><div class="sb-a">${acts.map(([k, l, cls]) => `<button data-s="${k}" class="${cls || ''}">${l}</button>`).join('')}</div>`;
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('in')); barBusy = true; buzz(10);
  const close = () => { el.classList.remove('in'); setTimeout(() => el.remove(), 350); barBusy = false; };
  el.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; close(); key(b.dataset.s); });
  setTimeout(() => { if (el.isConnected && barBusy){ close(); } }, 30000);
}
const remKey = () => 'vkd_rem:' + me, snKey = () => 'vkd_sn:' + me;
let lastBar = 0;
function smartRemindTick(){
  if (!acc || !appActive || barBusy || screen === 'login' || !$('lock').classList.contains('hidden') || inQuiet() || Date.now() - lastBar < 20 * 60000) return;
  const S = SM(), rem = lsGet(remKey(), {}), sn = lsGet(snKey(), {});
  if (S.remind){
    const c = dialogs.find(d => d.type !== 'group' && isUser(d.peer) && !d.out && !d.unread && d.lastId && rem[d.peer] !== d.lastId && (sn[d.peer] || 0) < Date.now() && d.peer !== curChat && !isMuted(d.peer) && d.text && nowS() - d.date > S.remindMin * 60 && nowS() - d.date < 3 * 86400);
    if (c){
      lastBar = Date.now();
      smartBar(`Вы не ответили: <b>${esc(c.name)}</b><small>${esc((c.text || '').slice(0, 70))}</small>`, [['open', 'Ответить', 'pri'], ['h1', 'Через час'], ['eve', 'Вечером'], ['tom', 'Завтра'], ['no', 'Не напоминать']], k => {
        const r = lsGet(remKey(), {}), s = lsGet(snKey(), {});
        if (k === 'open'){ r[c.peer] = c.lastId; lsSet(remKey(), r); prevScreen = screen === 'home' ? 'home' : 'main'; openChat(c.peer); return; }
        if (k === 'no'){ r[c.peer] = c.lastId; lsSet(remKey(), r); return; }
        const d = new Date(); let t;
        if (k === 'h1') t = Date.now() + 3600000; else if (k === 'eve'){ d.setHours(19, 0, 0, 0); t = d > new Date() ? d.getTime() : Date.now() + 2 * 3600000; } else { d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); t = d.getTime(); }
        s[c.peer] = t; lsSet(snKey(), s); toast('Напомню позже');
      });
      return;
    }
  }
  if (S.close){
    const day = new Date().toDateString(), seen = lsGet('vkd_cl:' + me, {});
    if (seen.day !== day){
      const c = closeList()[0];
      if (c){
        lastBar = Date.now(); lsSet('vkd_cl:' + me, { day });
        smartBar(`Вы давно не писали: <b>${esc(nmOf(c.peer))}</b><small>${Math.floor((nowS() - c.date) / 86400)} дн. без сообщений</small>`, [['open', 'Написать', 'pri'], ['no', 'Позже']], k => { if (k === 'open'){ prevScreen = screen === 'home' ? 'home' : 'main'; openChat(c.peer); } });
      }
    }
  }
}
function closeList(){
  const S = SM(), lim = S.closeDays * 86400; const cnt = lsGet('vkd_cnt:' + me, {});
  return dialogs.filter(d => isUser(d.peer) && d.type !== 'group' && (cnt[d.peer] || 0) >= 40 && nowS() - d.date > lim && nowS() - d.date < 365 * 86400).sort((a, b) => (cnt[b.peer] || 0) - (cnt[a.peer] || 0)).slice(0, 20);
}
async function refreshCounts(){
  try { const cs = await smCache(true), lim = nowS() - 90 * 86400, o = {}; cs.forEach(c => { o[c.peer] = rowsOf(c).filter(m => m.date > lim).length; }); lsSet('vkd_cnt:' + me, o); } catch(e){}
}
setInterval(smartRemindTick, 3 * 60000); setTimeout(smartRemindTick, 35000);
setTimeout(refreshCounts, 40000); setInterval(refreshCounts, 30 * 60000);

/* --- списки: вопросы, планы, лучшее время, близкие --- */
function smList(title, html){
  openSub(title, html);
  $('sub-body').onclick = e => {
    const d = e.target.closest('[data-done]'); if (d){ const o = lsGet('vkd_plans:' + me, {}); if (o[d.dataset.done]) delete o[d.dataset.done]; else o[d.dataset.done] = 1; lsSet('vkd_plans:' + me, o); openPlans(); return; }
    const p = e.target.closest('[data-peer]'); if (!p) return; const peer = +p.dataset.peer, mid = +(p.dataset.mid || 0);
    closePanel('sub-panel'); closePanel('settings-panel'); show('main', false); openChat(peer).then(() => { if (mid) setTimeout(() => jumpTo(mid), 700); });
  };
}
const collectNote = () => SC.run ? `<p class="note" style="margin:8px 16px">История чатов ещё собирается: ${SC.done} из ${SC.total}. Список дополнится.</p>` : '';
async function openQuestions(){
  const cs = await smCache(true), lim = nowS() - 21 * 86400, mine = [], theirs = [];
  cs.forEach(c => {
    const r = rowsOf(c); r.forEach((m, i) => {
      if (m.date < lim || !m.text || m.text.indexOf('?') < 0 || m.text.length < 5) return;
      const later = r.slice(i + 1);
      if (isOut(m)){ if (!later.some(x => !isOut(x)) && isUser(c.peer)) mine.push({ peer: c.peer, m }); }
      else if (!later.some(x => isOut(x))) theirs.push({ peer: c.peer, m });
    });
  });
  const row = x => rowOf(x.peer, nmOf(x.peer), esc((x.m.text || '').replace(/\n/g, ' ').slice(0, 90)) + ' · ' + fmtAgo(nowS() - x.m.date) + ' назад').replace('<button class="row" data-peer="' + x.peer + '"', '<button class="row" data-peer="' + x.peer + '" data-mid="' + x.m.id + '"');
  const sec = (t, a) => `<div class="label" style="padding:12px 20px 6px">${t} · ${a.length}</div><div class="grp">${a.length ? a.sort((p, q) => q.m.date - p.m.date).slice(0, 40).map(row).join('') : '<div class="nothing" style="padding:16px">Пусто</div>'}</div>`;
  smList('Вопросы без ответа', collectNote() + sec('Вам не ответили', mine) + sec('Вы не ответили', theirs));
}
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WDN = { 'понедельник': 1, 'вторник': 2, 'среду': 3, 'четверг': 4, 'пятницу': 5, 'субботу': 6, 'воскресенье': 0 };
const INTENT = /(встреч|созвон|договор|приду|придём|прид[её]м|сделаю|сделаем|отправлю|скину|напомни|надо|нужно|буду|будем|пойд[её]м|пойду|заберу|купить|купи|позвон|напиш|собрани|экзамен|сдать|день рождения|дедлайн|срок|зайду|заеду|увидимся|созвонимся|жду|приеду|приедем|прилет|вылет)/;
function parsePlan(text, ts){
  const t = text.toLowerCase(); if (t.length < 6 || !INTENT.test(t)) return null;
  const b = new Date(ts * 1000); b.setHours(0, 0, 0, 0); let d = null, m;
  const add = n => { const x = new Date(b); x.setDate(x.getDate() + n); return x; };
  if (/послезавтра/.test(t)) d = add(2);
  else if (/завтра/.test(t)) d = add(1);
  else if (/сегодня/.test(t)) d = add(0);
  else if ((m = t.match(/через\s+(\d+|пару|несколько)?\s*(дн|день|дня|дней|недел)/))) { const n = isNaN(+m[1]) ? 2 : +m[1]; d = add(/недел/.test(m[2]) ? n * 7 : n); }
  else if ((m = t.match(/(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/))) { d = new Date(b.getFullYear(), MON.indexOf(m[2]), +m[1]); if (d < add(-30)) d.setFullYear(d.getFullYear() + 1); }
  else if ((m = t.match(/(?:^|\s)(?:в|на|до|к)\s+(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?!\d)/)) && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12) { d = new Date(m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : b.getFullYear(), +m[2] - 1, +m[1]); if (!m[3] && d < add(-30)) d.setFullYear(d.getFullYear() + 1); }
  else if ((m = t.match(/(?:в|на|до|к)\s+(понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)/))) { const wd = WDN[m[1]]; let n = (wd - b.getDay() + 7) % 7; if (!n) n = 7; d = add(n); }
  if (!d) return null;
  let allDay = true, h;
  if ((m = t.match(/(?:в|к|до|около|с)\s*(\d{1,2})[:.](\d{2})/))) { d.setHours(+m[1], +m[2]); allDay = false; }
  else if ((m = t.match(/(?:в|к|до|около)\s*(\d{1,2})\s*(час|ч(?=\s|$)|утра|вечера|дня|ночи)/))) { h = +m[1]; if (/вечера|дня/.test(m[2]) && h < 12) h += 12; d.setHours(h, 0); allDay = false; }
  return { when: d.getTime(), allDay };
}
async function openPlans(){
  const cs = await smCache(true), lim = nowS() - 45 * 86400, list = [], done = lsGet('vkd_plans:' + me, {});
  cs.forEach(c => rowsOf(c).forEach(m => { if (m.date < lim || !m.text) return; const p = parsePlan(m.text, m.date); if (p) list.push({ key: c.peer + ':' + m.id, peer: c.peer, m, ...p }); }));
  const up = list.filter(x => !done[x.key] && x.when >= Date.now() - 36 * 3600000).sort((a, b) => a.when - b.when), dn = list.filter(x => done[x.key]).sort((a, b) => b.when - a.when).slice(0, 15);
  const fd = x => { const d = new Date(x.when); return d.getDate() + ' ' + MON[d.getMonth()] + (x.allDay ? '' : ', ' + hm(d.getHours() * 60 + d.getMinutes())); };
  const row = (x, isDone) => `<div class="pl-row${isDone ? ' dn' : ''}"><button class="pl-ck" data-done="${esc(x.key)}">${ic('check')}</button><button class="pl-tx" data-peer="${x.peer}" data-mid="${x.m.id}"><b>${esc((x.m.text || '').replace(/\n/g, ' ').slice(0, 110))}</b><small>${fd(x)} · ${esc(nmOf(x.peer))}${x.when < Date.now() - 3600000 && !isDone ? ' · просрочено' : ''}</small></button></div>`;
  smList('Договорённости и планы', collectNote() + `<div class="label" style="padding:12px 20px 6px">Предстоит · ${up.length}</div><div class="grp">${up.length ? up.map(x => row(x, false)).join('') : '<div class="nothing" style="padding:16px">Пока ничего не найдено</div>'}</div>${dn.length ? `<div class="label" style="padding:12px 20px 6px">Выполнено</div><div class="grp">${dn.map(x => row(x, true)).join('')}</div>` : ''}`);
}
function peerActivity(rows, peer){
  const lim = nowS() - 90 * 86400, hrs = new Array(24).fill(0); let n = 0;
  rows.forEach(m => { if (m.date > lim && !isOut(m)){ hrs[new Date(m.date * 1000).getHours()]++; n++; } });
  if (n < 8) return null;
  let best = 0, bi = 0; for (let h = 0; h < 24; h++){ const s = hrs[h] + hrs[(h + 1) % 24] + hrs[(h + 2) % 24]; if (s > best){ best = s; bi = h; } }
  const dl = []; for (let i = 0; i < rows.length - 1; i++){ if (isOut(rows[i]) && !isOut(rows[i + 1]) && rows[i + 1].date - rows[i].date < 43200 && rows[i].date > lim) dl.push(rows[i + 1].date - rows[i].date); }
  dl.sort((a, b) => a - b); const med = dl.length >= 4 ? dl[Math.floor(dl.length / 2)] : null;
  return { from: bi, to: (bi + 3) % 24, med, n };
}
async function openBestTime(){
  const cs = await smCache(true), res = [];
  cs.filter(c => isUser(c.peer)).forEach(c => { const a = peerActivity(rowsOf(c), c.peer); if (a) res.push({ peer: c.peer, ...a }); });
  res.sort((a, b) => b.n - a.n);
  smList('Лучшее время написать', collectNote() + `<div class="grp">${res.length ? res.slice(0, 30).map(r => rowOf(r.peer, nmOf(r.peer), `обычно пишет с ${p2(r.from)}:00 до ${p2(r.to)}:00${r.med ? ' · отвечает за ' + fmtWait(r.med) : ''}`)).join('') : '<div class="nothing" style="padding:16px">Недостаточно истории</div>'}</div>`);
}
async function openClose(){
  const l = closeList();
  smList('Давно не писали', `<p class="note" style="margin:8px 16px">Люди, с которыми вы активно переписывались последние 90 дней, но не писали больше ${SM().closeDays} дн.</p><div class="grp">${l.length ? l.map(d => rowOf(d.peer, d.name, Math.floor((nowS() - d.date) / 86400) + ' дн. без сообщений')).join('') : '<div class="nothing" style="padding:16px">Все близкие на связи</div>'}</div>`);
}

/* --- Коротко о чате --- */
const STOPW = new Set('это как так что для или все всё его еще ещё если когда тоже есть было быть будет только очень просто можно надо нужно меня тебя тебе мне мной там тут вот вас вам нас нам они она оно мой твой свой этот этого этой этом такой такая уже даже потом после перед через чтобы потому почему хотя либо ведь один одна нет да ну а но и в на не из за по от до под над при про без чем кто где куда зачем ничего себя были была были будет буду будешь'.split(' '));
async function openSummary(peer){
  openSub('Коротко: ' + nmOf(peer), '<div class="nothing">Читаем всю переписку…</div>');
  let items = [];
  try { await ensureHistory(peer); const c = await DB.get('chats', ck(peer)); items = c && c.items ? rowsOf(c) : []; } catch(e){}
  if (peer === curChat){ const have = new Set(items.map(x => x.id)); chatAll.forEach(m => { if (!m.action && m.date && !have.has(m.id)) items.push(m); }); items.sort((a, b) => a.date - b.date); }
  if (!items.length){ $('sub-body').innerHTML = emptyHTML('chat', 'Нет сообщений', 'История чата недоступна'); return; }
  const out = items.filter(isOut).length, inn = items.length - out, first = items[0].date, last = items[items.length - 1].date, days = Math.max(1, Math.round((last - first) / 86400));
  const perDay = {}, words = {}; let links = 0, voices = 0, photos = 0;
  items.forEach(m => { const k = dkey(m.date); perDay[k] = (perDay[k] || 0) + 1; if (m.text){ if (/https?:\/\//.test(m.text)) links++; m.text.toLowerCase().replace(/[^а-яёa-z\s-]/g, ' ').split(/\s+/).forEach(w => { if (w.length >= 4 && !STOPW.has(w)) words[w] = (words[w] || 0) + 1; }); } (m.attachments || []).forEach(a => { if (a.type === 'audio_message') voices++; else if (a.type === 'photo') photos++; }); });
  const bd = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0], tw = Object.entries(words).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const lim = last - 14 * 86400, recent = items.filter(m => m.date > lim);
  const qs = items.filter((m, i) => m.date > last - 21 * 86400 && m.text && m.text.includes('?') && !items.slice(i + 1).some(x => isOut(x) !== isOut(m))).slice(-4);
  const pl = []; items.forEach(m => { if (m.date > last - 30 * 86400 && m.text){ const p = parsePlan(m.text, m.date); if (p && p.when >= Date.now() - 86400000) pl.push({ m, ...p }); } });
  const D = ts => { const d = new Date(ts * 1000); return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear(); };
  const gist = recent.slice(-6).map(m => `<div class="sm-g${isOut(m) ? ' o' : ''}"><b>${isOut(m) ? 'Вы' : esc(firstName(m.from_id) || nmOf(peer))}:</b> ${esc((m.text || preview(m) || 'вложение').replace(/\n/g, ' ').slice(0, 110))}</div>`).join('');
  $('sub-body').innerHTML = `<div class="pad">
    <div class="cd"><div class="cd-h">Итого</div><p class="sm-p">Переписка с ${D(first)} по ${D(last)} (${days} дн.): ${fmtN(items.length)} ${plural(items.length, 'сообщение', 'сообщения', 'сообщений')}, из них ${fmtN(out)} от вас и ${fmtN(inn)} от собеседника. В среднем ${(items.length / days).toFixed(1).replace('.', ',')} в день.${bd ? ` Самый активный день: ${bd[0].split('-').reverse().join('.')} (${bd[1]}).` : ''}</p>
      <p class="sm-p">Ссылок: ${links}, голосовых: ${voices}, фото: ${photos}.</p></div>
    ${tw.length ? `<div class="cd"><div class="cd-h">О чём чаще всего</div><div class="chips-row" style="flex-wrap:wrap">${tw.map(([w, n]) => `<span class="pill">${esc(w)} · ${n}</span>`).join('')}</div></div>` : ''}
    ${gist ? `<div class="cd"><div class="cd-h">Последнее за 2 недели · ${recent.length}</div>${gist}</div>` : ''}
    ${qs.length ? `<div class="cd"><div class="cd-h">Открытые вопросы</div>${qs.map(m => `<div class="sm-g${isOut(m) ? ' o' : ''}"><b>${isOut(m) ? 'Вы' : 'Собеседник'}:</b> ${esc(m.text.replace(/\n/g, ' ').slice(0, 120))}</div>`).join('')}</div>` : ''}
    ${pl.length ? `<div class="cd"><div class="cd-h">Договорённости</div>${pl.slice(-5).map(p => `<div class="sm-g">${esc(p.m.text.replace(/\n/g, ' ').slice(0, 120))}<small> · ${new Date(p.when).getDate()} ${MON[new Date(p.when).getMonth()]}</small></div>`).join('')}</div>` : ''}</div>`;
}
{ const _oci = openChatInfo; openChatInfo = async function(){ await _oci(); const body = $('chat-info-body'), S = SM(); if (!body || !curChat || body.querySelector('.sm-ci')) return;
  let extra = ''; if (S.summary) extra += `<button class="row sm-ci" data-ci2="sum"><div class="ri g-violet">${ic('file')}</div><div class="rl">Коротко о чате<small>Пересказ всей переписки</small></div></button>`;
  if (S.activity && isUser(curChat)){ try { const cs = await smCache(); const c = cs.find(x => x.peer === curChat), a = c && peerActivity(rowsOf(c), curChat); if (a) extra += `<div class="row sm-ci"><div class="ri g-teal">${ic('clock')}</div><div class="rl">Лучшее время написать<small>обычно пишет с ${p2(a.from)}:00 до ${p2(a.to)}:00${a.med ? ' · отвечает за ' + fmtWait(a.med) : ''}</small></div></div>`; } catch(e){} }
  if (extra) body.insertAdjacentHTML('afterbegin', `<div class="grp" style="margin:10px 16px">${extra}</div>`); }; }
document.addEventListener('click', e => { const b = e.target.closest('[data-ci2="sum"]'); if (b && curChat) openSummary(curChat); });

/* --- расшифровка голосовых: кнопка Тт --- */
function addTT(root){
  if (!SM().transcript) return;
  root.querySelectorAll('.voicec:not([data-tt])').forEach(v => { v.dataset.tt = '1'; v.insertAdjacentHTML('beforeend', '<button class="tt-btn" aria-label="Расшифровать">Тт</button>'); });
}
new MutationObserver(() => addTT($('msgs'))).observe($('msgs'), { childList: true, subtree: true });
const trOf = m => { const a = (m.attachments || []).find(x => x.type === 'audio_message'); return a ? a.audio_message : null; };
async function showTranscript(btn){
  const mEl = btn.closest('.m'), mid = mEl && +mEl.dataset.mid; if (!mid) return;
  let m = chatAll.find(x => x.id === mid), o = m && trOf(m), cell = btn.closest('.voicec,.voice'), box = cell.nextElementSibling && cell.nextElementSibling.classList.contains('tt-box') ? cell.nextElementSibling : null;
  if (box){ box.remove(); return; }
  box = document.createElement('div'); box.className = 'tt-box'; box.textContent = 'Расшифровываем…'; cell.after(box); btn.classList.add('busy');
  const txt = x => (x && x.transcript) ? String(x.transcript).trim() : '';
  for (let i = 0; i < 7; i++){
    if (txt(o)){ box.textContent = txt(o); btn.classList.remove('busy'); return; }
    if (i === 0 || (o && o.transcript_state === 'in_progress') || !o || !o.transcript_state){
      try { const r = await api('messages.getById', { message_ids: mid, extended: 0 }); const it = r.items && r.items[0]; if (it){ o = trOf(it) || o; if (m && it.attachments) m.attachments = it.attachments; } } catch(e){}
    }
    if (txt(o)) continue;
    if (o && o.transcript_state === 'done' && !txt(o)){ box.textContent = 'В голосовом не распознана речь'; btn.classList.remove('busy'); return; }
    if (i >= 1 && !(o && o.transcript_state === 'in_progress')) break;
    box.textContent = 'ВК расшифровывает…'; await sleep(2000);
  }
  btn.classList.remove('busy');
  if (txt(o)){ box.textContent = txt(o); return; }
  offerLocalASR(box, cell, mid);
}
$('msgs').addEventListener('click', e => { const b = e.target.closest('.tt-btn'); if (!b) return; e.stopImmediatePropagation(); e.preventDefault(); buzz(8); showTranscript(b); }, true);

/* --- меню «Умные функции» --- */
function openSmart(){
  const S = SM(), sw = (k, t, d) => `<label class="line"><span>${t}${d ? `<small>${d}</small>` : ''}</span><span class="switch"><input type="checkbox" data-sm="${k}" ${S[k] ? 'checked' : ''}><span></span></span></label>`;
  const sel = (k, arr) => `<select data-smv="${k}">${arr.map(([v, l]) => `<option value="${v}" ${String(S[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const go = (k, ico, t, d) => `<button class="row" data-sml="${k}"><div class="ri g-blue">${ic(ico)}</div><div class="rl">${t}<small>${d}</small></div><span class="rv"><svg class="i"><use href="#i-right"/></svg></span></button>`;
  openSub('Умные функции', `<div class="pad">
    <p class="note" style="margin:0 0 10px">Всё считается на устройстве по вашим сохранённым чатам. Данные никуда не отправляются.</p>
    <div class="cd"><div class="cd-h">В переписке</div>
      ${sw('replies', 'Умные ответы', 'Быстрые варианты над полем ввода, с учётом ваших частых фраз')}
      ${sw('punct', 'Автопунктуация', 'При отправке тихо расставляет запятые и знаки препинания')}
      ${S.punct ? `${sw('punctDot', 'Точка и вопросительный знак в конце', 'Для сообщений от четырёх слов и вопросов')}${sw('punctCap', 'Заглавная буква в начале')}` : ''}
      ${sw('summary', 'Коротко о чате', 'Пересказ всей переписки в информации о чате')}
      ${sw('transcript', 'Расшифровка голосовых', 'Кнопка «Тт» рядом с голосовым сообщением')}</div>
    <div class="cd"><div class="cd-h">Напоминания</div>
      ${sw('remind', 'Напоминание об ответе', 'Если прочитали и не ответили')}
      ${S.remind ? `<label class="line"><span>Напомнить через</span>${sel('remindMin', [[30, '30 мин'], [60, '1 час'], [120, '2 часа'], [240, '4 часа']])}</label>` : ''}
      ${sw('close', 'Напоминание о близких', 'Если давно не писали тем, с кем много общались')}
      ${S.close ? `<label class="line"><span>Порог</span>${sel('closeDays', [[7, '7 дней'], [14, '14 дней'], [30, '30 дней'], [60, '60 дней']])}</label>` : ''}</div>
    <div class="cd"><div class="cd-h">Сводка и погода</div>
      ${sw('digest', 'Карточка «Сводка»', 'Слева от основной карточки на главной')}
      <label class="line"><span>Город<small>Пусто: город из профиля VK</small></span><input type="text" data-city="1" value="${esc(settings.wxCity || '')}" placeholder="Например, Самара" style="max-width:150px;text-align:right"></label></div>
    <div class="cd"><div class="cd-h">Чаты</div>
      ${sw('ctx', 'Подсказки в личных чатах', 'Обещания и кто чаще пишет первым')}
      ${sw('archive', 'Автоархив', 'Тихие чаты уходят в «Архив» и возвращаются с новым сообщением')}
      ${S.archive ? `<label class="line"><span>Тихо дольше</span>${sel('archiveDays', [[30, '30 дней'], [60, '60 дней'], [90, '90 дней'], [180, '180 дней']])}</label>` : ''}</div>
    <div class="cd"><div class="cd-h">Ночь</div>
      <label class="line"><span>Тихие часы<small>Без уведомлений, кроме закреплённых</small></span><span class="switch"><input type="checkbox" data-quiet="1" ${settings.quiet ? 'checked' : ''}><span></span></span></label>
      ${settings.quiet ? `<div class="line"><span>С</span><input type="time" data-qt="qs" value="${hm(settings.qs == null ? 1380 : settings.qs)}"><span>до</span><input type="time" data-qt="qe" value="${hm(settings.qe == null ? 420 : settings.qe)}"></div>` : ''}
    <div class="cd"><div class="cd-h">Важное</div>
      ${sw('important', 'Важные чаты', 'С кем вы общаетесь чаще: звёздочка, выше в «Недавних» и в уведомлениях')}
      ${sw('unans', 'Вопросы без ответа')}${sw('plans', 'Договорённости и планы', 'Даты и дела из переписки')}${sw('activity', 'Лучшее время написать')}</div>
    <div class="grp" style="margin-top:6px">${go('unans', 'chat', 'Вопросы без ответа', 'Ваши и адресованные вам')}${go('plans', 'clock', 'Договорённости и планы', 'Список с отметками')}${go('best', 'users', 'Лучшее время написать', 'Когда контакты обычно онлайн')}${go('close', 'heart', 'Давно не писали', 'Близкие контакты')}</div></div>`);
  const b = $('sub-body');
  b.onchange = e => {
    const t = e.target;
    if (t.dataset.sm){ smSet(t.dataset.sm, t.checked); if (['punct', 'remind', 'close', 'archive'].includes(t.dataset.sm)) openSmart(); if (t.dataset.sm === 'archive') renderDialogs(); if (t.dataset.sm === 'digest') digestRender(); if (t.dataset.sm === 'ctx') ctxUpdate(true); if (t.dataset.sm === 'important') refreshImportant(); repKey = ''; }
    else if (t.dataset.city){ settings.wxCity = t.value.trim(); saveSettings(); window.digestRefresh(); }
    else if (t.dataset.smv){ smSet(t.dataset.smv, +t.value); if (t.dataset.smv === 'archiveDays') renderDialogs(); }
    else if (t.dataset.quiet){ settings.quiet = t.checked; saveSettings(); syncNative(); openSmart(); }
    else if (t.dataset.qt){ const [h, m] = t.value.split(':').map(Number); settings[t.dataset.qt] = h * 60 + m; saveSettings(); syncNative(); }
  };
  b.onclick = e => { const g = e.target.closest('[data-sml]'); if (!g) return; const k = g.dataset.sml; if (k === 'unans') openQuestions(); else if (k === 'plans') openPlans(); else if (k === 'best') openBestTime(); else if (k === 'close') openClose(); };
}
$('row-smart') && ($('row-smart').onclick = openSmart);

/* ================= Build 49: сводка, места, подсказки в чате, архив ================= */
if (!settings.m49){ settings.m49 = 1; if (settings.smart && settings.smart.night) settings.smart = { ...settings.smart, night: false }; saveSettings(); }
Object.assign(SMD, { digest: true, archive: true, archiveDays: 90, ctx: true, night: false });

/* --- линии в цвет акцента --- */
{ const _hs = heroStyle; heroStyle = function(){
  _hs();
  const tr = $('hero-track'); if (!tr) return;
  const [h, s] = hexHsl(settings.acc || '#4b73c9'), S = Math.round(Math.max(55, Math.min(95, s * 100)));
  const c1 = `hsl(${Math.round(h)} ${S}% 78% / .62)`, c2 = `hsl(${Math.round(h)} ${S}% 88% / .32)`;
  tr.style.setProperty('--hln', c1); tr.style.setProperty('--hln2', c2);
  const pv = $('hero-prev'); if (pv){ pv.style.setProperty('--hln', c1); pv.style.setProperty('--hln2', c2); }
}; }

/* --- быстрые действия --- */
$('home-scroll').addEventListener('click', e => {
  const b = e.target.closest('[data-sm2]'); if (!b) return; buzz(8);
  const k = b.dataset.sm2, f = { unans: openQuestions, plans: openPlans, best: openBestTime, close: openClose, places: openPlaces, sched: () => openSchList(0), rem: () => openReminders(), bm: () => { const t = document.querySelector('[data-open=bm]'); if (t) t.click(); } }[k]; if (f) f();
});

/* --- адреса и места --- */
const ADDR_RE = /(?:ул\.?|улица|просп\.?|проспект|пр-т|пер\.?|переулок|бульвар|б-р|шоссе|наб\.?|набережная|пл\.?|площадь|мкр\.?|микрорайон)\s+[А-ЯЁA-Z0-9][A-Za-zА-Яа-яЁё0-9.\-]*(?:\s+[А-ЯЁ][А-Яа-яЁё.\-]*)?(?:[,\s]+(?:д\.?|дом)?\s*\d+[а-яА-Я]?(?:[\/\-]\d+)?)?/g;
const PLACE_RE = /(?:^|\s)(?:в|на|у|возле|около|рядом с)\s+(?:кафе|ресторане|баре|кинотеатре|ТЦ|ТРЦ|торговом центре|метро|вокзале|аэропорту|парке|офисе|клинике|больнице|университете|институте|школе|магазине|отеле|гостинице|театре|музее|клубе|кофейне|пиццерии)\s*[«"“]?[А-ЯЁA-Z][A-Za-zА-Яа-яЁё0-9\- ]{1,24}[»"”]?/g;
const MAPLINK_RE = /https?:\/\/(?:yandex\.[a-z]+\/maps|maps\.google|www\.google\.[a-z]+\/maps|goo\.gl\/maps|maps\.app\.goo\.gl|2gis\.[a-z]+|go\.2gis\.com)[^\s]*/gi;
async function openPlaces(){
  const cs = await smCache(true), lim = nowS() - 120 * 86400, seen = new Set(), out = [];
  cs.forEach(c => rowsOf(c).forEach(m => {
    if (m.date < lim) return; const add = (label, url) => { const k = label.toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push({ peer: c.peer, m, label, url }); };
    if (m.geo){ const g = m.geo, co = g.coordinates || {}; const lb = (g.place && (g.place.title || g.place.address)) || 'Геопозиция'; if (co.latitude != null) add(lb + ' · ' + co.latitude.toFixed(4) + ', ' + co.longitude.toFixed(4), 'https://yandex.ru/maps/?pt=' + co.longitude + ',' + co.latitude + '&z=16'); }
    const t = m.text || ''; if (!t) return;
    (t.match(MAPLINK_RE) || []).forEach(u => add(u.replace(/^https?:\/\//, '').slice(0, 50), u));
    (t.match(ADDR_RE) || []).forEach(a => { a = a.trim().replace(/[,.\s]+$/, ''); if (a.length >= 8) add(a, 'https://yandex.ru/maps/?text=' + encodeURIComponent(a)); });
    (t.match(PLACE_RE) || []).forEach(a => { a = a.trim(); add(a, 'https://yandex.ru/maps/?text=' + encodeURIComponent(a.replace(/^(?:в|на|у|возле|около|рядом с)\s+/, ''))); });
  }));
  out.sort((a, b) => b.m.date - a.m.date);
  const d = x => { const t = new Date(x.m.date * 1000); return t.getDate() + ' ' + MON[t.getMonth()]; };
  const rows = out.slice(0, 60).map(x => `<div class="pl-row"><button class="pl-ck" data-map="${esc(x.url)}">${ic('goto')}</button><button class="pl-tx" data-peer="${x.peer}" data-mid="${x.m.id}"><b>${esc(x.label)}</b><small>${d(x)} · ${esc(nmOf(x.peer))}</small></button></div>`).join('');
  smList('Адреса и места', collectNote() + `<div class="label" style="padding:12px 20px 6px">Найдено · ${out.length}</div><div class="grp">${rows || '<div class="nothing" style="padding:16px">Адресов пока не найдено</div>'}</div><p class="note" style="margin:10px 16px">Значок слева открывает место на карте, строка — сообщение.</p>`);
  const o = $('sub-body').onclick; $('sub-body').onclick = e => { const m = e.target.closest('[data-map]'); if (m){ _openUrl(m.dataset.map); return; } o(e); };
}

/* --- подсказки в личных чатах --- */
const ctxEl = document.createElement('div'); ctxEl.id = 'chat-ctx'; $('msgs').parentNode.insertBefore(ctxEl, $('msgs'));
const PROM_RE = /(скину|скинем|отправлю|пришлю|позвоню|наберу|напишу|сделаю|принесу|заберу|куплю|узнаю|проверю|посмотрю|перезвоню|зайду|заеду|закажу|оплачу|переведу|верну|подготовлю)/;
const DONE_RE = /(сделал|отправил|скинул|позвонил|готово|скинула|сделала|отправила|позвонила|принёс|принес|купил|купила|узнал|узнала|проверил|проверила|оплатил|оплатила|перевёл|перевел|вернул|вернула)/;
function findPromises(rows){
  const lim = nowS() - 30 * 86400, marks = lsGet('vkd_prom:' + me, {}), res = [];
  rows.forEach((m, i) => { if (!isOut(m) || m.date < lim || !m.text || m.text.length < 6 || m.text.length > 300 || m.text.indexOf('?') >= 0 || !PROM_RE.test(m.text.toLowerCase())) return;
    const key = curChat + ':' + m.id; if (marks[key]) return;
    if (rows.slice(i + 1).some(x => isOut(x) && x.date - m.date < 14 * 86400 && x.text && DONE_RE.test(x.text.toLowerCase()))) return;
    res.push({ key, m }); });
  return res.slice(-10);
}
function startShare(rows){
  const lim = nowS() - 90 * 86400, r = rows.filter(m => m.date > lim); let me_ = 0, th = 0, prev = 0;
  r.forEach(m => { if (!prev || m.date - prev > 6 * 3600){ if (isOut(m)) me_++; else th++; } prev = m.date; });
  return me_ + th >= 6 ? { me: me_, th, p: Math.round(me_ / (me_ + th) * 100) } : null;
}
let ctxKey = '';
async function ctxUpdate(force){
  if (!curChat || !isUser(curChat) || !SM().ctx){ ctxEl.classList.remove('on'); ctxEl.innerHTML = ''; return; }
  const peer = curChat, rows = chatAll.filter(m => !m.action && m.date).slice().sort((a, b) => a.date - b.date);
  const k = peer + ':' + rows.length + ':' + (rows.length ? rows[rows.length - 1].id : 0); if (!force && k === ctxKey) return; ctxKey = k;
  const pr = findPromises(rows), st = startShare(rows); let h = '';
  if (pr.length) h += `<button class="cx" data-cx="prom">${ic('check2')}<span>Обещания · ${pr.length}</span></button>`;
  if (st) h += `<button class="cx" data-cx="st">${ic('swap')}<span>Первым пишете: вы ${st.p}% · ${esc((nmOf(peer) || '').split(' ')[0])} ${100 - st.p}%</span></button>`;
  ctxEl.innerHTML = h; ctxEl.classList.toggle('on', !!h); ctxEl._pr = pr; ctxEl._st = st;
}
ctxEl.addEventListener('click', e => {
  const b = e.target.closest('[data-cx]'); if (!b) return; buzz(8);
  if (b.dataset.cx === 'prom'){
    const pr = ctxEl._pr || [], d = x => { const t = new Date(x.m.date * 1000); return t.getDate() + ' ' + MON[t.getMonth()]; };
    openSheetHTML(`<h3>Ваши обещания</h3><div class="grp">${pr.map(x => `<div class="pl-row"><button class="pl-ck" data-pdone="${esc(x.key)}">${ic('check')}</button><button class="pl-tx" data-pj="${x.m.id}"><b>${esc(x.m.text.replace(/\n/g, ' ').slice(0, 110))}</b><small>${d(x)}</small></button></div>`).join('')}</div>`, ev => {
      const dn = ev.target.closest('[data-pdone]'); if (dn){ const o = lsGet('vkd_prom:' + me, {}); o[dn.dataset.pdone] = 1; lsSet('vkd_prom:' + me, o); closeMsgSheet(); ctxUpdate(true); toast('Отмечено выполненным'); return; }
      const j = ev.target.closest('[data-pj]'); if (j){ closeMsgSheet(); jumpTo(+j.dataset.pj); }
    });
  } else if (ctxEl._st){ const s = ctxEl._st; toast('За 90 дней: вы начали ' + s.me + ' ' + plural(s.me, 'разговор', 'разговора', 'разговоров') + ', собеседник ' + s.th); }
});
{ const _oc = openChat; openChat = async function(){ ctxKey = ''; ctxEl.classList.remove('on'); const r = await _oc.apply(this, arguments); setTimeout(() => ctxUpdate(true), 600); return r; }; }
setInterval(() => { if (curChat) ctxUpdate(); }, 3000);

/* --- автоархив --- */
const archMap = () => lsGet('vkd_arch:' + me, {});
function isArch(d){
  if (!SM().archive || !isUser(d.peer) && d.type !== 'chat') return false;
  const m = archMap();
  if (m[d.peer] != null){ if (d.date > m[d.peer] || d.unread || pinnedChats[d.peer]){ delete m[d.peer]; lsSet('vkd_arch:' + me, m); return false; } return true; }
  if (!dlgLoaded || pinnedChats[d.peer] || d.unread || IMP.has(d.peer) || !d.date) return false;
  if (nowS() - d.date > SM().archiveDays * 86400){ m[d.peer] = d.date; lsSet('vkd_arch:' + me, m); return true; }
  return false;
}
{ const _rd = renderDialogs; renderDialogs = function(){
  if (!$('chip-arch')){ const c = document.createElement('button'); c.className = 'chip'; c.dataset.f = 'arch'; c.innerHTML = 'Архив<em id="chip-arch"></em>'; $('chips').appendChild(c); }
  const on = SM().archive; $('chips').querySelector('[data-f="arch"]').style.display = on ? '' : 'none';
  if (!on && filter === 'arch'){ filter = 'all'; $('chips').querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x.dataset.f === 'all')); }
  const all = dialogs; let n = 0;
  if (on){ const keep = []; const arch = []; all.forEach(d => (isArch(d) ? arch : keep).push(d)); n = arch.length; $('chip-arch').textContent = n || '';
    const q = $('q').value.trim(); dialogs = filter === 'arch' ? arch : (q ? all : keep); }
  const sf = filter; if (filter === 'arch') filter = 'all';
  try { _rd(); } finally { dialogs = all; filter = sf; }
  if (on && sf === 'arch' && !n) $('list').innerHTML = '<div class="nothing">Архив пуст. Сюда попадают чаты без сообщений дольше ' + SM().archiveDays + ' дн.</div>';
}; }

/* --- карточка «Сводка» --- */
const WMO = c => c === 0 ? 'Ясно' : c <= 2 ? 'Переменная облачность' : c === 3 ? 'Пасмурно' : (c === 45 || c === 48) ? 'Туман' : c <= 57 ? 'Морось' : c <= 67 ? 'Дождь' : c <= 77 ? 'Снег' : c <= 82 ? 'Ливень' : c <= 86 ? 'Снегопад' : 'Гроза';
const wxKind = c => c === 0 ? 'sun' : c <= 3 ? 'cloud' : (c === 45 || c === 48) ? 'cloud' : (c <= 67 || (c >= 80 && c <= 82) || c >= 95) ? 'rain' : 'snow';
const wxIcon = k => ({
  sun: '<svg class="wxi sun" viewBox="0 0 48 48"><g class="rays" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M24 4v6M24 38v6M4 24h6M38 24h6M10 10l4 4M34 34l4 4M10 38l4-4M34 14l4-4"/></g><circle cx="24" cy="24" r="8" fill="currentColor"/></svg>',
  cloud: '<svg class="wxi cloud" viewBox="0 0 48 48"><path fill="currentColor" d="M14 34a8 8 0 0 1-1-15.9A11 11 0 0 1 34 16a9 9 0 0 1 1 18z"/></svg>',
  rain: '<svg class="wxi rain" viewBox="0 0 48 48"><path fill="currentColor" d="M14 28a8 8 0 0 1-1-15.9A11 11 0 0 1 34 10a9 9 0 0 1 1 18z"/><g stroke="currentColor" stroke-width="3" stroke-linecap="round"><path class="d1" d="M15 34l-2 6"/><path class="d2" d="M24 34l-2 6"/><path class="d3" d="M33 34l-2 6"/></g></svg>',
  snow: '<svg class="wxi snow" viewBox="0 0 48 48"><path fill="currentColor" d="M14 28a8 8 0 0 1-1-15.9A11 11 0 0 1 34 10a9 9 0 0 1 1 18z"/><g fill="currentColor"><circle class="d1" cx="15" cy="37" r="2"/><circle class="d2" cx="24" cy="37" r="2"/><circle class="d3" cx="33" cy="37" r="2"/></g></svg>'
})[k];
const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)) + '°';
let WX = null, WXERR = '', wxBusy = false;
async function wxCity(){
  const man = (settings.wxCity || '').trim(); if (man) return man;
  const c = lsGet('vkd_vkcity:' + me, null); if (c) return c;
  try { const r = await api('users.get', { fields: 'city' }); const t = r && r[0] && r[0].city && r[0].city.title; if (t){ lsSet('vkd_vkcity:' + me, t); return t; } } catch(e){}
  return '';
}
async function wxLoad(force){
  if (wxBusy) return; const city = await wxCity();
  if (!city){ WX = null; WXERR = 'Укажите город в настройках: Умные функции'; digestRender(); return; }
  const key = 'vkd_wx:' + city.toLowerCase(), c = lsGet(key, null);
  if (!force && c && Date.now() - c.t < 30 * 60000){ WX = c; WXERR = ''; return; }
  wxBusy = true;
  try {
    let g = lsGet('vkd_geo:' + city.toLowerCase(), null);
    if (!g){ const r = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(city) + '&count=1&language=ru&format=json')).json(); const x = r.results && r.results[0]; if (!x) throw new Error('city'); g = { la: x.latitude, lo: x.longitude, n: x.name }; lsSet('vkd_geo:' + city.toLowerCase(), g); }
    const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${g.la}&longitude=${g.lo}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto&forecast_days=1`)).json();
    WX = { t: Date.now(), city: g.n, cur: w.current, day: { max: w.daily.temperature_2m_max[0], min: w.daily.temperature_2m_min[0], pr: (w.daily.precipitation_probability_max || [0])[0] || 0, code: w.daily.weather_code[0] } };
    lsSet(key, WX); WXERR = '';
  } catch(e){ if (c){ WX = c; WXERR = ''; } else { WX = null; WXERR = e.message === 'city' ? 'Город «' + city + '» не найден' : 'Нет данных о погоде'; } }
  wxBusy = false; digestRender();
}
let DG = { plans: [], t: 0 };
async function digestData(){
  try {
    const cs = await smCache(false), done = lsGet('vkd_plans:' + me, {}), td = new Date(); td.setHours(0, 0, 0, 0); const a = td.getTime(), b = a + DAY, lim = nowS() - 10 * 86400, pl = [];
    cs.forEach(c => rowsOf(c).forEach(m => { if (m.date < lim || !m.text) return; const p = parsePlan(m.text, m.date); if (p && p.when >= a && p.when < b && !done[c.peer + ':' + m.id]) pl.push({ peer: c.peer, mid: m.id, text: m.text, when: p.when, allDay: p.allDay }); }));
    DG = { plans: pl.sort((x, y) => x.when - y.when), t: Date.now() };
  } catch(e){}
}
let dgSig = '';
function digestRender(){
  const el = $('hero-d'); if (!el) return;
  if (!SM().digest){ el.parentNode.style.display = 'none'; return; } el.parentNode.style.display = '';
  const now = new Date(), WD = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const greet = now.getHours() < 5 ? 'Доброй ночи' : now.getHours() < 12 ? 'Доброе утро' : now.getHours() < 18 ? 'Добрый день' : 'Добрый вечер';
  let wx = '';
  if (WX){ const code = WX.cur.weather_code, tip = WX.day.pr >= 50 || wxKind(code) === 'rain' ? 'Возьмите зонт' : WX.cur.temperature_2m <= -10 ? 'Холодно, одевайтесь теплее' : WX.cur.temperature_2m >= 28 ? 'Жарко, берите воду' : WX.day.max - WX.day.min >= 12 ? 'Большой перепад, одевайтесь слоями' : '';
    wx = `<div class="dg-wx">${wxIcon(wxKind(code))}<div class="dg-t">${sgn(WX.cur.temperature_2m)}</div><div class="dg-d"><b>${WMO(code)}</b><span>${esc(WX.city)} · ощущается ${sgn(WX.cur.apparent_temperature)}</span><span>Днём ${sgn(WX.day.max)}, ночью ${sgn(WX.day.min)} · осадки ${Math.round(WX.day.pr)}%</span></div></div>${tip ? `<div class="dg-tip">${tip}</div>` : ''}`; }
  else wx = `<div class="dg-wx off"><div class="dg-d"><b>${wxBusy ? 'Загружаю погоду…' : esc(WXERR || 'Погода загружается')}</b></div></div>`;
  const wait = dialogs.filter(d => d.unread && isUser(d.peer)).sort((a, b) => a.date - b.date), nu = dialogs.filter(d => d.unread).length;
  const av = d => `<div class="rc tap" data-peer="${d.peer}">${avatarHTML(d.peer, d.name, d.photo)}<span>${esc(d.name.split(' ')[0])}</span></div>`;
  const sch = schGet().filter(s => s.at > Date.now()).sort((a, b) => a.at - b.at)[0];
  const items = [];
  DG.plans.forEach(p => { const dt = new Date(p.when); items.push({ t: p.allDay ? 'весь день' : hm(dt.getHours() * 60 + dt.getMinutes()), tx: p.text.replace(/\n/g, ' ').slice(0, 60), peer: p.peer, mid: p.mid, past: !p.allDay && p.when < Date.now() }); });
  if (sch){ const dt = new Date(sch.at); items.push({ t: hm(dt.getHours() * 60 + dt.getMinutes()), tx: 'Отправка: ' + sch.text.slice(0, 40) + ' → ' + (sch.name || nmOf(sch.peer)).split(' ')[0], peer: sch.peer }); }
  const nxt = DG.plans.find(p => !p.allDay && p.when > Date.now()); let cd = '';
  if (nxt){ const mm = Math.round((nxt.when - Date.now()) / 60000); cd = mm < 60 ? 'До ближайшего дела ' + mm + ' мин' : 'До ближайшего дела ' + Math.floor(mm / 60) + ' ч ' + (mm % 60) + ' мин'; }
  else if (nu) cd = nu + ' ' + plural(nu, 'непрочитанный чат', 'непрочитанных чата', 'непрочитанных чатов');
  else cd = 'Всё прочитано';
  const body = `<div class="dg-top"><div><b class="dg-g">${greet}</b><small>${WD[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}</small></div><div class="dg-clock"><span class="hh">${p2(now.getHours())}</span><i>:</i><span class="mm">${p2(now.getMinutes())}</span></div></div>${wx}
    <div class="dg-sec">Ждут ответа${wait.length ? ' · ' + wait.length : ''}</div><div class="hs-row">${wait.length ? wait.slice(0, 6).map(av).join('') : '<small class="hs-e">Все чаты отвечены</small>'}</div>
    <div class="dg-sec">Сегодня</div>${items.length ? items.slice(0, 4).map(x => `<button class="dg-it${x.past ? ' pst' : ''}" data-peer="${x.peer}"${x.mid ? ` data-mid="${x.mid}"` : ''}><em>${x.t}</em><span>${esc(x.tx)}</span></button>`).join('') : '<small class="hs-e">Дел из переписки на сегодня нет</small>'}
    <div class="dg-foot"><i></i><span>${cd}</span></div>`;
  const sig = body.replace(/<span class="mm">\d+<\/span>/, ''); 
  if (!el.querySelector('.dg')){ el.innerHTML = '<i class="hpat"></i><div class="dg"></div>'; ensureBlobs(); }
  const box = el.querySelector('.dg');
  if (sig !== dgSig){ dgSig = sig; box.innerHTML = body; box.classList.remove('in'); void box.offsetWidth; box.classList.add('in'); }
  else { const mm = box.querySelector('.mm'), hh = box.querySelector('.hh'); if (mm) mm.textContent = p2(now.getMinutes()); if (hh) hh.textContent = p2(now.getHours()); }
}
$('hero-d').addEventListener('click', e => {
  const p = e.target.closest('[data-peer]'); if (!p) return; const peer = +p.dataset.peer, mid = +(p.dataset.mid || 0);
  openChat(peer).then(() => { if (mid) setTimeout(() => jumpTo(mid), 700); });
});
{ const _rh2 = renderHome; renderHome = async function(){ await _rh2(); digestRender(); }; }
async function digestTick(){ if (screen !== 'main' && screen !== 'home') { } digestRender(); }
setInterval(digestTick, 15000);
setInterval(async () => { await digestData(); digestRender(); }, 5 * 60000);
setInterval(() => wxLoad(false).then(digestRender), 10 * 60000);
setTimeout(async () => { await digestData(); await wxLoad(false); digestRender(); }, 2500);
window.digestRefresh = async () => { dgSig = ''; await digestData(); await wxLoad(true); digestRender(); };

/* ================= Build 51: орбитальная карта друзей ================= */
function orbitHTML(){
  const fr = homeFriends.slice().sort((a, b) => (+b.online || 0) - (+a.online || 0)).slice(0, 16), n1 = Math.min(6, Math.ceil(fr.length * .4)), r1 = fr.slice(0, n1), r2 = fr.slice(n1);
  const nm = f => (f.first_name || '') + ' ' + (f.last_name || '');
  const ring = (arr, cls, size) => `<div class="fo-r ${cls}" style="width:${size}%;height:${size}%">${arr.map((f, i) => { const a = (i / arr.length) * 2 * Math.PI + (cls === 'r2' ? .5 : 0); return `<div class="fo-n${+f.online === 1 ? ' on' : ''}" data-profile="${f.id}" title="${esc(nm(f))}" style="left:${(50 + 50 * Math.cos(a)).toFixed(2)}%;top:${(50 + 50 * Math.sin(a)).toFixed(2)}%"><div class="fo-i">${avatarHTML(f.id, nm(f), f.photo_100)}</div></div>`; }).join('')}</div>`;
  const on = homeFriends.filter(f => +f.online === 1).length;
  return `<div class="fo"><i class="fo-c1"></i><i class="fo-c2"></i>${ring(r2, 'r2', 82)}${ring(r1, 'r1', 56)}<div class="fo-me">${avatarHTML(acc.id, acc.name || 'VK', acc.photo, 's64')}</div><div class="fo-cap">${on ? 'В сети: ' + on : 'Никого в сети'} · друзей ${homeFriends.length}</div></div>`;
}

/* ================= Build 52: надёжный «назад» ================= */
{ const _gb = goBack; let lastBack = 0; goBack = function(){
  const now = Date.now(); if (now - lastBack < 300) return; lastBack = now;
  if ($('vplayer').classList.contains('hidden') && $('viewer').classList.contains('hidden') && $('lock').classList.contains('hidden')){
    const fs = $('fwd-sheet'); if (fs && fs.classList.contains('open')){ fs.classList.remove('open'); $('msg-backdrop').classList.remove('open'); $('msg-backdrop').onclick = closeMsgSheet; return; }
    if ($('msg-sheet').classList.contains('open')) return closeMsgSheet();
    const sh = document.querySelector('.sheet.open'); if (sh){ const bd = document.querySelector('.backdrop.open'); if (bd) bd.click(); else sh.classList.remove('open'); return; }
    const sb = $('smart-bar'); 
    if (typeof selMode !== 'undefined' && selMode && screen === 'chat') return exitSel();
    if (cmpBox.classList.contains('editing') && screen === 'chat'){ const x = cmpBox.querySelector('#edit-bar button'); if (x){ x.click(); return; } }
  }
  return _gb();
}; }

/* ================= Build 55: заполнение карточек ================= */
async function heroFill(){
  const h = $('hero'); if (!h) return;
  let box = h.querySelector('.hx'); if (!box){ box = document.createElement('div'); box.className = 'hx'; h.appendChild(box); }
  const days = [], t0 = new Date(); t0.setHours(0, 0, 0, 0); const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  for (let i = 6; i >= 0; i--){ const d = new Date(t0); d.setDate(d.getDate() - i); days.push({ a: d.getTime() / 1000, l: WD[d.getDay()], n: 0 }); }
  try { const cs = await smCache(false); cs.forEach(c => rowsOf(c).forEach(m => { const k = days.findIndex((d, i) => m.date >= d.a && (i === 6 || m.date < days[i + 1].a)); if (k >= 0) days[k].n++; })); } catch(e){}
  const tot = days.reduce((x, d) => x + d.n, 0), mx = Math.max(1, ...days.map(d => d.n));
  box.innerHTML = `<div class="hx-h"><span>Сообщений за неделю</span><b>${tot}</b></div><div class="hx-b">${days.map((d, i) => `<div class="hx-c${i === 6 ? ' td' : ''}"><i style="--h:${Math.max(6, Math.round(d.n / mx * 100))}%"></i><span>${d.l}</span></div>`).join('')}</div>`;
}
function heroFillR(){
  const r = $('hero-r'); if (!r) return; r.querySelectorAll('.hfr').forEach(x => x.remove()); const cnt = lsGet('vkd_cnt:' + me, {});
  let top = dialogs.filter(d => isUser(d.peer) && cnt[d.peer]).sort((a, b) => cnt[b.peer] - cnt[a.peer]).slice(0, 8).map(d => ({ id: d.peer, name: d.name, photo: d.photo })), title = 'Чаще всего пишете';
  if (!top.length){ top = homeFriends.slice().sort((a, b) => (+b.online || 0) - (+a.online || 0)).slice(0, 8).map(f => ({ id: f.id, name: (f.first_name || '') + ' ' + (f.last_name || ''), photo: f.photo_100 })); title = 'Друзья'; }
  if (!top.length) return;
  r.insertAdjacentHTML('beforeend', `<div class="hs-h hfr" style="margin-top:12px"><b>${title}</b></div><div class="hs-row hfr">${top.map(d => `<div class="rc tap" ${title === 'Друзья' ? 'data-profile' : 'data-peer'}="${d.id}">${avatarHTML(d.id, d.name, d.photo)}<span>${esc(d.name.split(' ')[0])}</span></div>`).join('')}</div>`);
}
{ const _rh3 = renderHome; renderHome = async function(){ await _rh3(); heroFillR(); heroFill(); }; }
setInterval(() => { heroFill(); heroFillR(); }, 120000);

/* ================= Build 56 ================= */
/* --- мерцание линий: фаза анимации не сбрасывается при перерисовке карточек --- */
{ const _eb = ensureBlobs; ensureBlobs = function(){
  _eb();
  const t = performance.timeOrigin ? (Date.now() / 1000) : 0;
  document.querySelectorAll('.hero .hln b, .hero .hsv path').forEach(el => {
    if (el.dataset.ph) return; const cs = getComputedStyle(el), d = parseFloat(cs.animationDuration) || 10;
    el.style.animationDelay = '-' + (t % d).toFixed(3) + 's'; el.dataset.ph = '1';
  });
}; }

/* --- русская стемминг-подстрока и нечёткое совпадение --- */
const RU_END = ['ировать','ившись','ующих','ующий','ющихся','ениями','ениях','ениям','ением','ения','ение','ости','ость','ыми','ими','ями','ами','его','ого','ему','ому','ией','ей','ой','ий','ый','ая','яя','ое','ее','ие','ые','ых','их','ую','юю','ом','ем','ам','ям','ах','ях','ов','ев','ью','ия','ии','ешь','ишь','ете','ите','ет','ут','ют','ат','ят','ит','ла','ло','ли','ся','сь','ть','а','я','ы','и','е','у','ю','о','ь','й'].sort((a, b) => b.length - a.length);
function ruStem(w){ w = w.toLowerCase().replace(/ё/g, 'е'); for (const e of RU_END){ if (w.length - e.length >= 3 && w.endsWith(e)) return w.slice(0, w.length - e.length); } return w; }
function lev1(a, b){ if (Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length){ if (a[i] === b[j]){ i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; } } return d + (a.length - i) + (b.length - j) <= 1; }
function voiceMatch(text, qStems){
  const words = text.toLowerCase().replace(/ё/g, 'е').split(/[^а-яa-z0-9]+/).filter(Boolean).map(ruStem);
  return qStems.every(q => words.some(w => w.startsWith(q) || q.startsWith(w) && w.length >= 4 || (q.length >= 5 && lev1(q, w))));
}

/* --- поиск по голосовым --- */
const trKey = () => 'vkd_tr:' + me;
async function voiceCollect(scope){
  const cs = await smCache(true), tr = lsGet(trKey(), {}), out = [];
  cs.forEach(c => { if (scope && c.peer !== scope) return; rowsOf(c).forEach(m => { const o = trOf(m); if (!o) return; const k = c.peer + ':' + m.id; const t = (o.transcript || tr[k] || '').trim(); out.push({ peer: c.peer, m, k, t, gid: m.id }); }); });
  if (scope && scope === curChat) chatAll.forEach(m => { const o = trOf(m); if (!o || out.some(x => x.m.id === m.id)) return; const k = scope + ':' + m.id; out.push({ peer: scope, m, k, t: (o.transcript || tr[k] || '').trim(), gid: m.id }); });
  return out;
}
async function openVoiceSearch(peer){
  let scope = peer || 0, q = '';
  openSub('Поиск по голосовым', `<div class="pad"><label class="search" style="margin:0 0 10px"><input id="vs-q" type="search" placeholder="Слово или фраза" autocomplete="off"></label>
    ${peer ? `<div class="sgx" id="vs-sc"><button data-v="1" class="on">Этот чат</button><button data-v="0">Все чаты</button></div>` : ''}
    <p class="note" id="vs-st" style="margin:10px 0"></p><button class="btn ghost" id="vs-go" style="width:100%;margin-bottom:8px;display:none"></button><div id="vs-res" class="grp"></div></div>`);
  const qi = $('vs-q'), st = $('vs-st'), res = $('vs-res'), go = $('vs-go'); let all = [], busy = false;
  const draw = async () => {
    all = await voiceCollect(scope); const have = all.filter(x => x.t), miss = all.filter(x => !x.t);
    st.textContent = all.length ? `Голосовых: ${all.length}, с текстом: ${have.length}. Поиск учитывает падежи и похожие слова.` : 'Голосовых сообщений в сохранённой истории не найдено.';
    go.style.display = miss.length ? '' : 'none'; go.textContent = 'Расшифровать недостающие (' + Math.min(miss.length, 100) + ' из ' + miss.length + ')';
    const stems = q.split(/[^а-яёa-z0-9]+/i).filter(w => w.length >= 2).map(ruStem);
    const list = stems.length ? have.filter(x => voiceMatch(x.t, stems)) : [];
    const D = ts => { const d = new Date(ts * 1000); return d.getDate() + ' ' + MON[d.getMonth()] + ' · ' + hm(d.getHours() * 60 + d.getMinutes()); };
    res.innerHTML = !stems.length ? '' : list.length ? list.sort((a, b) => b.m.date - a.m.date).slice(0, 60).map(x => `<button class="row" data-peer="${x.peer}" data-mid="${x.m.id}"><div class="ri g-blue">${ic('mic')}</div><div class="rl">${esc(x.t.slice(0, 140))}<small>${D(x.m.date)} · ${esc(nmOf(x.peer))}</small></div></button>`).join('') : '<div class="nothing" style="padding:16px">Ничего не найдено</div>';
  };
  qi.oninput = () => { q = qi.value; draw(); };
  const sc = $('vs-sc'); if (sc) sc.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; sc.querySelectorAll("button").forEach(x => x.classList.toggle('on', x === b)); scope = b.dataset.v === '1' ? peer : 0; draw(); };
  go.onclick = async () => {
    if (busy) return; busy = true; const miss = all.filter(x => !x.t).slice(0, 100); go.textContent = 'Расшифровываем…';
    try { const r = await api('messages.getById', { message_ids: miss.map(x => x.gid).join(',') }); const tr = lsGet(trKey(), {}); let n = 0; (r.items || []).forEach(it => { const o = trOf(it); const mm = miss.find(x => x.gid === it.id); if (o && o.transcript && mm){ tr[mm.k] = o.transcript; n++; } }); lsSet(trKey(), tr); toast(n ? 'Получено расшифровок: ' + n : 'ВК пока не вернул расшифровки'); } catch(e){ toast(errText(e)); }
    busy = false; draw();
  };
  $('sub-body').onclick = e => { const p = e.target.closest('[data-peer]'); if (!p) return; const pe = +p.dataset.peer, mid = +p.dataset.mid; closePanel('sub-panel'); closePanel('chat-info-panel'); if (pe !== curChat) { closePanel('settings-panel'); show('main', false); openChat(pe).then(() => setTimeout(() => jumpTo(mid), 700)); } else jumpTo(mid); };
  draw(); setTimeout(() => qi.focus(), 300);
}
/* сохраняем расшифровки, которые уже пришли вместе с сообщениями */
setInterval(() => { try { if (!curChat) return; const tr = lsGet(trKey(), {}); let ch = false; chatAll.forEach(m => { const o = trOf(m); if (o && o.transcript){ const k = curChat + ':' + m.id; if (tr[k] !== o.transcript){ tr[k] = o.transcript; ch = true; } } }); if (ch) lsSet(trKey(), tr); } catch(e){} }, 20000);

/* --- краткая сводка чата за выбранный период --- */
const SUM_PER = [['1', 'Сутки'], ['3', '3 дня'], ['7', 'Неделя'], ['30', 'Месяц'], ['0', 'Всё время'], ['c', 'Свой период']];
openSummary = async function(peer){
  openSub('Краткая сводка', '<div class="nothing">Загружаем переписку…</div>');
  let items = [];
  try { await ensureHistory(peer); const c = await DB.get('chats', ck(peer)); items = c && c.items ? rowsOf(c) : []; } catch(e){}
  if (peer === curChat){ const have = new Set(items.map(x => x.id)); chatAll.forEach(m => { if (!m.action && m.date && !have.has(m.id)) items.push(m); }); items.sort((a, b) => a.date - b.date); }
  if (!items.length){ $('sub-body').innerHTML = emptyHTML('chat', 'Нет сообщений', 'История чата недоступна'); return; }
  let per = lsGet('vkd_sumper', '7'), from = '', to = '';
  const isGrp = !isUser(peer);
  const draw = () => {
    const now = Math.floor(Date.now() / 1000); let a = 0, b = now + 1;
    if (per === 'c'){ a = from ? new Date(from + 'T00:00:00').getTime() / 1000 : 0; b = to ? new Date(to + 'T23:59:59').getTime() / 1000 : now + 1; }
    else if (per !== '0') a = now - (+per) * 86400;
    const sel = items.filter(m => m.date >= a && m.date <= b);
    $('sub-body').innerHTML = `<div class="pad"><div class="sgx wrap" id="sm-per">${SUM_PER.map(([v, l]) => `<button data-v="${v}" class="${per === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${per === 'c' ? `<div class="line" style="margin-top:8px"><span>С</span><input type="date" id="sm-from" value="${from}"><span>по</span><input type="date" id="sm-to" value="${to}"></div>` : ''}
      <div id="sm-out">${sumHTML(sel, peer, isGrp)}</div></div>`;
    $('sm-per').onclick = e => { const x = e.target.closest('[data-v]'); if (!x) return; per = x.dataset.v; lsSet('vkd_sumper', per); draw(); };
    if ($('sm-from')){ $('sm-from').onchange = e => { from = e.target.value; draw(); }; $('sm-to').onchange = e => { to = e.target.value; draw(); }; }
  };
  draw();
  $('sub-body').addEventListener('click', e => { const j = e.target.closest('[data-jm]'); if (!j) return; closePanel('sub-panel'); closePanel('chat-info-panel'); jumpTo(+j.dataset.jm); });
};
function sumHTML(sel, peer, isGrp){
  if (!sel.length) return '<div class="nothing" style="padding:20px">За этот период сообщений нет</div>';
  const out = sel.filter(isOut).length, inn = sel.length - out, words = {}, D2 = ts => { const d = new Date(ts * 1000); return d.getDate() + ' ' + MON[d.getMonth()]; };
  let links = 0, voices = 0, photos = 0, files = 0;
  sel.forEach(m => { (m.attachments || []).forEach(a => { if (a.type === 'audio_message') voices++; else if (a.type === 'photo') photos++; else if (a.type === 'doc') files++; }); if (m.text){ if (/https?:\/\//.test(m.text)) links++; const seen = new Set(); m.text.toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z\s-]/g, ' ').split(/\s+/).forEach(w => { if (w.length < 4 || STOPW.has(w)) return; const st = ruStem(w); if (seen.has(st)) return; seen.add(st); const o = words[st] || (words[st] = { n: 0, w: {} }); o.n++; o.w[w] = (o.w[w] || 0) + 1; }); } });
  const top = Object.values(words).filter(o => o.n >= 2).sort((a, b) => b.n - a.n).slice(0, 8).map(o => [Object.entries(o.w).sort((x, y) => y[1] - x[1])[0][0], o.n]);
  const score = m => { const t = m.text || ''; if (t.length < 12) return 0; let s = Math.min(t.length, 160) / 20; if (/\?/.test(t)) s += 2; if (/\d/.test(t)) s += 1.5; if (/https?:\/\//.test(t)) s += 1; if (INTENT && INTENT.test(t.toLowerCase())) s += 2.5; if (/(важно|срочно|не забудь|договорились|давай|решили|нужно|надо|жду|купить|оплат|встреч|созвон)/i.test(t)) s += 2; return s; };
  const byDay = {}; sel.forEach(m => { const k = dkey(m.date); (byDay[k] = byDay[k] || []).push(m); });
  const keys = Object.keys(byDay).sort(), perDay = keys.length > 12 ? 1 : 2;
  const rows = keys.slice(-14).map(k => { const ms = byDay[k], best = ms.filter(m => m.text).map(m => [score(m), m]).sort((x, y) => y[0] - x[0]).slice(0, perDay).filter(x => x[0] > 0).sort((x, y) => x[1].date - y[1].date).map(x => x[1]);
    return `<div class="sm-day"><b>${D2(ms[0].date)}</b><small>${ms.length} ${plural(ms.length, 'сообщение', 'сообщения', 'сообщений')}</small>${best.map(m => `<button class="sm-g${isOut(m) ? ' o' : ''}" data-jm="${m.id}"><b>${isOut(m) ? 'Вы' : esc(firstName(m.from_id) || nmOf(peer))}:</b> ${esc(m.text.replace(/\n/g, ' ').slice(0, 130))}</button>`).join('') || '<div class="sm-g"><i>без значимых реплик</i></div>'}</div>`; }).join('');
  const last = sel[sel.length - 1], qs = sel.filter((m, i) => m.text && m.text.includes('?') && !sel.slice(i + 1).some(x => isOut(x) !== isOut(m))).slice(-4);
  const pl = []; sel.forEach(m => { if (m.text){ const p = parsePlan(m.text, m.date); if (p) pl.push({ m, ...p }); } });
  const lead = `За выбранный период ${D2(sel[0].date)} – ${D2(last.date)}: ${fmtN(sel.length)} ${plural(sel.length, 'сообщение', 'сообщения', 'сообщений')} (вы ${out}, собеседник ${inn}).` + (top.length ? ` Чаще всего говорили про: ${top.slice(0, 4).map(x => x[0]).join(', ')}.` : '') + (voices || photos || links || files ? ` Вложения: ${[voices && 'голосовых ' + voices, photos && 'фото ' + photos, links && 'ссылок ' + links, files && 'файлов ' + files].filter(Boolean).join(', ')}.` : '');
  return `<div class="cd"><div class="cd-h">Итого</div><p class="sm-p">${esc(lead)}</p></div>
    ${top.length ? `<div class="cd"><div class="cd-h">Темы</div><div class="chips-row" style="flex-wrap:wrap">${top.map(([w, n]) => `<span class="pill">${esc(w)} · ${n}</span>`).join('')}</div></div>` : ''}
    ${pl.length ? `<div class="cd"><div class="cd-h">Договорённости</div>${pl.slice(-5).map(p => `<button class="sm-g" data-jm="${p.m.id}">${esc(p.m.text.replace(/\n/g, ' ').slice(0, 120))}<small> · ${new Date(p.when).getDate()} ${MON[new Date(p.when).getMonth()]}</small></button>`).join('')}</div>` : ''}
    ${qs.length ? `<div class="cd"><div class="cd-h">Вопросы без ответа</div>${qs.map(m => `<button class="sm-g${isOut(m) ? ' o' : ''}" data-jm="${m.id}"><b>${isOut(m) ? 'Вы' : 'Собеседник'}:</b> ${esc(m.text.replace(/\n/g, ' ').slice(0, 120))}</button>`).join('')}</div>` : ''}
    <div class="cd"><div class="cd-h">По дням</div>${rows}</div>`;
}
/* строки в «О чате»: сводка всегда, поиск по голосовым */
{ const _oci2 = openChatInfo; openChatInfo = async function(){ await _oci2(); const body = $('chat-info-body'); if (!body || !curChat || body.querySelector('.vs-ci')) return;
  let h = `<button class="row vs-ci sm-ci2" data-ci3="sum"><div class="ri g-violet">${ic('file')}</div><div class="rl">Краткая сводка<small>О чём разговор за выбранный период</small></div></button>`;
  h += `<button class="row vs-ci" data-ci3="voice"><div class="ri g-blue">${ic('mic')}</div><div class="rl">Поиск по голосовым<small>По тексту расшифровок, с падежами</small></div></button>`;
  body.querySelectorAll('.sm-ci').forEach(x => { if (x.dataset.ci2 === 'sum') x.remove(); });
  body.insertAdjacentHTML('afterbegin', `<div class="grp" style="margin:10px 16px">${h}</div>`); }; }
document.addEventListener('click', e => { const b = e.target.closest('[data-ci3]'); if (!b || !curChat) return; if (b.dataset.ci3 === 'sum') openSummary(curChat); else openVoiceSearch(curChat); });

/* --- блокировка записи голосового --- */
{ const lock = document.createElement('div'); lock.id = 'rec-lock'; lock.innerHTML = ic('lock') + '<span>вверх</span>'; $('composer').appendChild(lock);
  const x = document.createElement('button'); x.id = 'rec-x'; x.setAttribute('aria-label', 'Отменить запись'); x.innerHTML = ic('del'); recStrip.appendChild(x);
  const unlockUI = () => { recStrip.classList.remove('locked'); cmpBox.classList.remove('rlocked'); lock.style.removeProperty('--ly'); };
  const _sp = stopRec; stopRec = function(send){ unlockUI(); return _sp(send); };
  x.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); buzz(10); if (rec) stopRec(false); });
  let sy0 = 0, finishTap = false;
  sendBtn.addEventListener('pointerdown', e => { sy0 = e.clientY; if (rec && rec.locked){ finishTap = true; e.stopImmediatePropagation(); } }, true);
  sendBtn.addEventListener('pointermove', e => { if (!rec || rec.locked) return; const dy = Math.max(0, sy0 - e.clientY); lock.style.setProperty('--ly', Math.min(1, dy / 70)); if (dy > 70){ rec.locked = true; rec.cancel = false; recStrip.classList.remove('cancel'); recStrip.classList.add('locked'); cmpBox.classList.add('rlocked'); sendBtn.classList.remove('press'); buzz(20); } });
  const fin = e => { if (finishTap){ finishTap = false; e.stopImmediatePropagation(); if (rec) stopRec(e.type !== 'pointercancel'); return; } if (rec && rec.locked){ e.stopImmediatePropagation(); } };
  sendBtn.addEventListener('pointerup', fin, true); sendBtn.addEventListener('pointercancel', fin, true);
}

/* ================= Build 57 ================= */
function migrate57(){
  if (settings.smartV57) return; settings.smartV57 = 1;
  settings.smart = { ...SM(), punct: true, punctDot: true, punctCap: true }; saveSettings();
}
/* --- токен: проверка перед признанием сессии устаревшей, резерв в IndexedDB --- */
let vsBusy = false;
async function verifySession(){
  if (vsBusy) return; vsBusy = true; const t = token;
  try {
    const r = await fetch(API + 'users.get?' + new URLSearchParams({ access_token: t, v: V })); const d = await r.json();
    if (d && d.error && d.error.error_code === 5 && acc && token === t) sessionExpired();
  } catch(e){}
  vsBusy = false;
}
async function idbRestore(){
  try {
    const cur = JSON.parse(localStorage.getItem('vkd_accounts') || '[]');
    if (!cur.some(a => a.token)){
      const b = await DB.get('kv', 'accbak');
      if (b && b.accounts && b.accounts.length){ localStorage.setItem('vkd_accounts', JSON.stringify(b.accounts)); if (b.cur) localStorage.setItem('vkd_cur', b.cur); }
    }
  } catch(e){}
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch(e){}
}

/* --- пауза анимаций на время прокрутки, чтобы не просаживался fps --- */
(function(){ let tm = 0; const r = document.documentElement;
  document.addEventListener('scroll', () => { if (!r.classList.contains('scr')) r.classList.add('scr'); clearTimeout(tm); tm = setTimeout(() => r.classList.remove('scr'), 180); }, { capture: true, passive: true }); })();

/* --- кнопка «Тт» в голосовом --- */
function ttBtnHTML(){ try { return SM().transcript ? '<button class="tt-btn" aria-label="Расшифровать">Тт</button>' : ''; } catch(e){ return ''; } }

/* --- анимация появления сообщений при прокрутке --- */
(function(){
  const ms = $('msgs'); if (!ms || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; const el = e.target; io.unobserve(el);
    if (settings.rvAnim === false || document.documentElement.dataset.anim === 'off') return;
    if (performance.now() - el._t0 < 260) return;
    const c = el.classList.contains('out') ? 'rvo' : 'rvi'; el.classList.add(c); setTimeout(() => el.classList.remove(c), 650);
  }), { root: ms, rootMargin: '140px 0px 140px 0px' });
  const add = n => { if (n.nodeType === 1 && n.classList.contains('m') && !n._o){ n._o = 1; n._t0 = performance.now(); io.observe(n); } };
  new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(add))).observe(ms, { childList: true });
})();

/* --- видео: предзагрузка ссылок, индикатор буферизации --- */
(function(){
  const q = [], seen = new Set(); let busy = false;
  async function pump(){ if (busy) return; busy = true; while (q.length){ const k = q.shift(); try { await resolveVideo(k); } catch(e){} await sleep(500); } busy = false; }
  const ms = $('msgs'); if (!ms || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.unobserve(e.target); const k = e.target.dataset.v; if (!k || seen.has(k) || vCache[k]) return; seen.add(k); q.push(k); pump(); }), { root: ms, rootMargin: '240px' });
  new MutationObserver(() => ms.querySelectorAll('.vthumb:not([data-pf])').forEach(el => { el.dataset.pf = '1'; io.observe(el); })).observe(ms, { childList: true, subtree: true });
})();
{ const _pi = playInline; playInline = async function(el){ await _pi(el); const v = el.querySelector('video'); if (!v) return; el.classList.add('buf'); const off = () => el.classList.remove('buf'); v.addEventListener('playing', off); v.addEventListener('canplay', off); v.addEventListener('waiting', () => el.classList.add('buf')); }; }

/* --- меню «Прикрепить» --- */
{
  const tile = (a, ico, col, t, s) => `<button class="at-t" data-a="${a}" style="--c:${col}"><i>${ic(ico)}</i><b>${t}</b><small>${s}</small></button>`;
  const fiCam = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true }); fiCam.setAttribute('capture', 'environment');
  const fiVid = Object.assign(document.createElement('input'), { type: 'file', accept: 'video/*', hidden: true, multiple: true });
  document.body.append(fiCam, fiVid);
  fiCam.onchange = () => { sendFiles(fiCam.files, 'photo'); fiCam.value = ''; };
  fiVid.onchange = () => { sendFiles(fiVid.files, 'doc'); fiVid.value = ''; };
  attBtn.onclick = () => { if (!curChat) return;
    openSheetHTML(`<h3>Прикрепить</h3><div class="at-grid">${tile('photo', 'image', '#ff5e8a', 'Фото', 'До 10')}${tile('cam', 'eye', '#ff8a1f', 'Камера', 'Снять')}${tile('vid', 'video', '#9b5cff', 'Видео', 'Как файл')}${tile('doc', 'file', '#3f6df2', 'Файл', 'Документ')}</div>
      <div class="at-more"><button data-a="sch">${ic('clock')}<span>Отправить позже</span></button><button data-a="tpl">${ic('text')}<span>Быстрые ответы</span></button></div>`, ev => {
      const b = ev.target.closest('[data-a]'); if (!b) return; closeMsgSheet(); const a = b.dataset.a;
      if (a === 'photo') fiPhoto.click(); else if (a === 'doc') fiDoc.click(); else if (a === 'cam') fiCam.click(); else if (a === 'vid') fiVid.click();
      else if (a === 'sch') setTimeout(openSchedule, 250); else if (a === 'tpl') setTimeout(openTemplates, 250); });
  };
}
function openTemplates(){
  const key = 'vkd_tpl:' + me, def = ['Скоро буду', 'Перезвоню позже', 'Спасибо', 'Договорились'];
  const draw = () => { const a = lsGet(key, null) || def;
    openSheetHTML(`<h3>Быстрые ответы</h3><div class="grp">${a.map((t, i) => `<div class="tpl-r"><button class="row" data-i="${i}"><div class="rl">${esc(t)}</div></button><button class="tpl-x" data-x="${i}" aria-label="Удалить">${ic('x')}</button></div>`).join('')}</div>
      <div class="line" style="margin-top:10px"><input id="tpl-new" placeholder="Новая заготовка" maxlength="200" style="flex:1"><button class="btn" id="tpl-add" style="height:40px;width:auto;padding:0 16px">Добавить</button></div>`, ev => {
      const x = ev.target.closest('[data-x]'), r = ev.target.closest('[data-i]');
      if (x){ const b = a.slice(); b.splice(+x.dataset.x, 1); lsSet(key, b); draw(); return; }
      if (ev.target.closest('#tpl-add')){ const v = $('tpl-new').value.trim(); if (!v) return; lsSet(key, a.concat(v).slice(0, 20)); draw(); return; }
      if (r){ const t = a[+r.dataset.i]; closeMsgSheet(); taEl.value = (taEl.value ? taEl.value + ' ' : '') + t; taEl.dispatchEvent(new Event('input')); taEl.focus(); } });
  };
  draw();
}

/* --- напоминания о сообщениях --- */
const mremKey = () => 'vkd_mrem:' + me;
const remGet = () => lsGet(mremKey(), []) || [];
function remSet(a){ lsSet(mremKey(), a); }
function remNotifId(id){ return Math.abs(parseInt(String(id).replace(/\D/g, '').slice(-9) || '1', 10)) % 2000000000 + 1; }
function remAdd(m, at){
  const a = remGet(), id = Date.now() + '' + Math.floor(Math.random() * 1000);
  const text = (m.text || (m.attachments && m.attachments.length ? 'Вложение' : 'Сообщение')).replace(/\s+/g, ' ').slice(0, 140);
  a.push({ id, at, peer: curChat, mid: m.id, text, name: nmOf(curChat) }); a.sort((x, y) => x.at - y.at); remSet(a);
  try { if (PL.LocalNotifications) PL.LocalNotifications.schedule({ notifications: [{ id: remNotifId(id), title: 'Напоминание · ' + nmOf(curChat), body: text, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'msgs', extra: { peer: curChat } }] }).catch(() => {}); } catch(e){}
  toast('Напомню ' + fmtDT(at));
}
function remChips(){
  const d = new Date(), at19 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 19, 0), tm9 = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 9, 0);
  const l = [['Через час', Date.now() + 36e5], ['Через 3 часа', Date.now() + 108e5]]; if (+at19 > Date.now() + 6e4) l.push(['Сегодня в 19:00', +at19]); l.push(['Завтра в 9:00', +tm9]);
  return l;
}
function openRemindSheet(m){
  const ch = remChips();
  openSheetHTML(`<h3>Напомнить о сообщении</h3><div class="note" style="margin:0 0 10px">${esc((m.text || 'Вложение').replace(/\s+/g, ' ').slice(0, 90))}</div>
    <div class="sch-chips">${ch.map(([t, v]) => `<button data-q="${v}">${t}</button>`).join('')}</div>
    <input id="rem-dt" type="datetime-local" value="${localInput(Math.ceil((Date.now() + 36e5) / 6e4) * 6e4)}" min="${localInput(Date.now())}"><button class="btn" id="rem-go" style="margin-top:12px;height:48px">Напомнить</button>`, ev => {
    const q = ev.target.closest('[data-q]'); if (q){ $('rem-dt').value = localInput(+q.dataset.q); document.querySelectorAll('.sch-chips button').forEach(b => b.classList.toggle('on', b === q)); buzz(6); return; }
    if (ev.target.closest('#rem-go')){ const v = $('rem-dt').value, ms = v ? new Date(v).getTime() : 0; if (!ms || ms < Date.now() + 20e3) return toast('Выберите время в будущем'); closeMsgSheet(); remAdd(m, ms); buzz(12); } });
}
function openReminders(){
  const draw = () => { const a = remGet();
    openSheetHTML(`<h3>Напоминания</h3>${a.length ? `<div class="grp">${a.map(r => `<div class="tpl-r"><button class="row" data-go="${r.id}"><div class="ri g-orange">${ic('bell')}</div><div class="rl">${esc(r.text)}<small>${esc(fmtDT(r.at))} · ${esc(r.name)}</small></div></button><button class="tpl-x" data-x="${r.id}" aria-label="Удалить">${ic('x')}</button></div>`).join('')}</div>` : '<div class="nothing" style="padding:20px">Напоминаний нет. Откройте сообщение долгим нажатием и выберите «Напомнить»</div>'}`, ev => {
      const x = ev.target.closest('[data-x]'), g = ev.target.closest('[data-go]');
      if (x){ remSet(remGet().filter(r => r.id !== x.dataset.x)); try { if (PL.LocalNotifications) PL.LocalNotifications.cancel({ notifications: [{ id: remNotifId(x.dataset.x) }] }); } catch(e){} draw(); return; }
      if (g){ const r = remGet().find(z => z.id === g.dataset.go); if (!r) return; closeMsgSheet(); remOpen(r, false); } });
  };
  draw();
}
async function remOpen(r, done){
  if (done){ remSet(remGet().filter(x => x.id !== r.id)); }
  prevScreen = screen === 'home' ? 'home' : 'main';
  if (screen !== 'chat' || curChat !== r.peer){ await openChat(r.peer); setTimeout(() => jumpTo(r.mid).catch(() => {}), 700); } else jumpTo(r.mid).catch(() => {});
}
function remTick(){
  const now = Date.now(), a = remGet(), due = a.filter(r => r.at <= now); if (!due.length) return;
  remSet(a.filter(r => r.at > now));
  due.forEach(r => { try { if (PL.LocalNotifications) PL.LocalNotifications.cancel({ notifications: [{ id: remNotifId(r.id) }] }); } catch(e){} });
  const r = due[0]; buzz([30, 60, 30]);
  openSheetHTML(`<h3>Напоминание</h3><div class="note" style="margin:0 0 10px">${esc(r.name)}</div><div class="rem-q">${esc(r.text)}</div>${due.length > 1 ? `<div class="note">И ещё ${due.length - 1}: ${esc(due.slice(1, 4).map(x => x.text.slice(0, 30)).join(' · '))}</div>` : ''}<button class="btn" id="rem-open" style="margin-top:12px;height:48px">Открыть сообщение</button>`, ev => { if (ev.target.closest('#rem-open')){ closeMsgSheet(); remOpen(r, false); } });
}
setInterval(() => { if (acc && !document.hidden) remTick(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && acc) setTimeout(remTick, 600); });
{ const _om = openMsgSheet; openMsgSheet = function(mid){ _om(mid); const m = chatAll.find(x => x.id === mid), g = $('msg-sheet-body').querySelector('.grp'); if (!m || !g || m.deleted) return;
  const b = document.createElement('button'); b.className = 'row'; b.innerHTML = `<div class="ri g-orange">${ic('bell')}</div><div class="rl">Напомнить</div>`; b.onclick = e => { e.stopPropagation(); openRemindSheet(m); }; g.appendChild(b); }; }

/* --- несколько закреплённых сообщений --- */
const pmList = peer => { const v = lsGet(pmKey(peer), null); return Array.isArray(v) ? v : (v ? [v] : []); };
const pmIdx = {};
renderPinBar = function(){
  const a = curChat ? pmList(curChat) : []; pinBar.classList.toggle('on', !!a.length && screen === 'chat'); document.getElementById('chat').classList.toggle('has-pins', !!a.length);
  if (!a.length) return; const i = (pmIdx[curChat] || 0) % a.length;
  pinBar.querySelector('b').textContent = a.length > 1 ? 'Закреплено ' + (i + 1) + ' из ' + a.length : 'Закреплённое сообщение'; pinBar.querySelector('span').textContent = a[i].text;
};
pinBar.onclick = e => {
  const a = pmList(curChat); if (!a.length) return; const i = (pmIdx[curChat] || 0) % a.length, p = a[i];
  if (e.target.closest('button')){ a.splice(i, 1); lsSet(pmKey(curChat), a.length ? a : null); pmIdx[curChat] = 0; renderPinBar(); if (!a.length) api('messages.unpin', { peer_id: curChat }).catch(() => {}); toast('Откреплено'); return; }
  pmIdx[curChat] = (i + 1) % a.length; renderPinBar();
  const el = document.getElementById('msg-' + p.id); if (el){ el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); } else jumpTo(p.id).catch(() => toast('Сообщение далеко в истории'));
};
{ const _om2 = openMsgSheet; openMsgSheet = function(mid){ _om2(mid); const m = chatAll.find(x => x.id === mid), g = $('msg-sheet-body').querySelector('.grp'); if (!m || !g || m.deleted) return;
  const old = [...g.children].find(x => /Закрепить сообщение|Открепить сообщение/.test(x.textContent)); const a = pmList(curChat), has = a.some(x => x.id === m.id);
  const b = old || document.createElement('button'); b.className = 'row'; b.innerHTML = `<div class="ri g-teal">${ic('sparkle')}</div><div class="rl">${has ? 'Открепить сообщение' : 'Закрепить сообщение'}<small>${a.length ? 'Закреплено: ' + a.length : 'Можно закрепить несколько'}</small></div>`;
  b.onclick = e => { e.stopPropagation(); closeMsgSheet(); const cur = pmList(curChat);
    if (has){ const n = cur.filter(x => x.id !== m.id); lsSet(pmKey(curChat), n.length ? n : null); toast('Откреплено'); if (!n.length) api('messages.unpin', { peer_id: curChat }).catch(() => {}); }
    else { cur.push({ id: m.id, text: (m.text || preview(m) || 'Вложение').replace(/\s+/g, ' ').slice(0, 120) }); lsSet(pmKey(curChat), cur.slice(-10)); pmIdx[curChat] = cur.length - 1; toast('Закреплено'); api('messages.pin', { peer_id: curChat, conversation_message_id: m.conversation_message_id || undefined, message_id: m.conversation_message_id ? undefined : m.id }).catch(() => {}); }
    renderPinBar(); buzz(10); };
  if (!old) g.appendChild(b); }; }

/* --- карточка перед встречей --- */
async function openPreMeet(peer){
  openSub('Перед встречей', '<div class="nothing">Собираем сведения…</div>');
  let items = [];
  try { await ensureHistory(peer); const c = await DB.get('chats', ck(peer)); items = c && c.items ? rowsOf(c) : []; } catch(e){}
  if (peer === curChat){ const have = new Set(items.map(x => x.id)); chatAll.forEach(m => { if (!m.action && m.date && !have.has(m.id)) items.push(m); }); items.sort((a, b) => a.date - b.date); }
  const nk = 'vkd_note:' + me + ':' + peer, now = Math.floor(Date.now() / 1000), nm = nmOf(peer);
  const recent = items.filter(m => m.date > now - 14 * 86400 && m.text);
  const words = {}; recent.forEach(m => { const seen = new Set(); m.text.toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z\s-]/g, ' ').split(/\s+/).forEach(w => { if (w.length < 4 || STOPW.has(w)) return; const st = ruStem(w); if (seen.has(st)) return; seen.add(st); const o = words[st] || (words[st] = { n: 0, w: w }); o.n++; }); });
  const top = Object.values(words).filter(o => o.n >= 2).sort((a, b) => b.n - a.n).slice(0, 8);
  const done = lsGet('vkd_plans:' + me, {}), plans = [];
  items.filter(m => m.date > now - 45 * 86400 && m.text).forEach(m => { const p = parsePlan(m.text, m.date); if (p && !done[peer + ':' + m.id] && p.when >= Date.now() - 36 * 3600000) plans.push({ m, ...p }); });
  const lastMine = items.filter(isOut).slice(-1)[0], lastTheirs = items.filter(m => !isOut(m)).slice(-1)[0];
  const open = []; for (let i = items.length - 1; i >= 0 && open.length < 3; i--){ const m = items[i]; if (!isOut(m) && m.text && m.text.includes('?') && !items.slice(i + 1).some(isOut)) open.push(m); else if (isOut(m)) break; }
  const lastMsgs = items.filter(m => m.text).slice(-5);
  const rem = remGet().filter(r => r.peer === peer);
  const D = ts => { const d = new Date(ts * 1000); return d.getDate() + ' ' + MON[d.getMonth()] + ', ' + fmtTime(ts); };
  const jm = m => `data-jm="${m.id}"`;
  const body = `<div class="pad"><div class="cd"><div class="cd-h">${esc(nm)}</div><p class="sm-p">${lastTheirs ? 'Последнее от собеседника: ' + D(lastTheirs.date) + '. ' : ''}${lastMine ? 'Ваше последнее: ' + D(lastMine.date) + '.' : ''} За 2 недели сообщений: ${recent.length}.</p></div>
    <div class="cd"><div class="cd-h">Ваши заметки</div><textarea id="pm-note" class="pm-note" rows="3" placeholder="Что важно помнить: дети, предпочтения, идеи подарков…">${esc(lsGet(nk, ''))}</textarea><small class="note">Хранится только на этом телефоне</small></div>
    ${open.length ? `<div class="cd"><div class="cd-h">Ждёт вашего ответа</div>${open.reverse().map(m => `<button class="sm-g" ${jm(m)}>${esc(m.text.replace(/\n/g, ' ').slice(0, 130))}</button>`).join('')}</div>` : ''}
    ${plans.length ? `<div class="cd"><div class="cd-h">Договорённости</div>${plans.slice(-5).map(p => `<button class="sm-g" ${jm(p.m)}>${esc(p.m.text.replace(/\n/g, ' ').slice(0, 120))}<small> · ${new Date(p.when).getDate()} ${MON[new Date(p.when).getMonth()]}</small></button>`).join('')}</div>` : ''}
    ${rem.length ? `<div class="cd"><div class="cd-h">Напоминания</div>${rem.map(r => `<button class="sm-g" ${jm({ id: r.mid })}>${esc(r.text.slice(0, 100))}<small> · ${esc(fmtDT(r.at))}</small></button>`).join('')}</div>` : ''}
    ${top.length ? `<div class="cd"><div class="cd-h">О чём говорили недавно</div><div class="chips-row" style="flex-wrap:wrap">${top.map(o => `<span class="pill">${esc(o.w)} · ${o.n}</span>`).join('')}</div></div>` : ''}
    <div class="cd"><div class="cd-h">Последние сообщения</div>${lastMsgs.map(m => `<button class="sm-g${isOut(m) ? ' o' : ''}" ${jm(m)}><b>${isOut(m) ? 'Вы' : esc(firstName(m.from_id) || nm)}:</b> ${esc(m.text.replace(/\n/g, ' ').slice(0, 130))}</button>`).join('') || '<div class="note">Сообщений пока нет</div>'}</div></div>`;
  $('sub-body').innerHTML = body;
  $('pm-note').oninput = e => lsSet(nk, e.target.value);
  $('sub-body').onclick = e => { const j = e.target.closest('[data-jm]'); if (!j) return; closePanel('sub-panel'); closePanel('chat-info-panel'); jumpTo(+j.dataset.jm).catch(() => {}); };
}
{ const _oci3 = openChatInfo; openChatInfo = async function(){ await _oci3(); const body = $('chat-info-body'); if (!body || !curChat || curChat < 0 || curChat > 2e9 || body.querySelector('.pm-ci')) return;
  const row = `<button class="row vs-ci pm-ci" data-ci3="pm"><div class="ri g-teal">${ic('users')}</div><div class="rl">Перед встречей<small>Заметки, договорённости, о чём говорили</small></div></button>`;
  const g = body.querySelector('.vs-ci'); if (g) g.insertAdjacentHTML('beforebegin', row); else body.insertAdjacentHTML('afterbegin', `<div class="grp" style="margin:10px 16px">${row}</div>`); }; }
document.addEventListener('click', e => { const b = e.target.closest('[data-ci3="pm"]'); if (b && curChat) openPreMeet(curChat); });

/* --- орбита друзей: ближний круг — недавние собеседники, второй — чаты и друзья, постоянная смена --- */
const OS = { r2: [], last: -1 };
function orbitPeople(){
  const chats = dialogs.filter(d => d.peer > 0 && d.peer < 2e9);
  const fm = {}; homeFriends.forEach(f => { fm[f.id] = f; });
  const onl = id => fm[id] ? +fm[id].online === 1 : false;
  const fromChat = d => ({ id: d.peer, name: d.name, photo: d.photo, online: onl(d.peer) || (d.online === 1), kind: 'chat' });
  const fromFr = f => ({ id: f.id, name: ((f.first_name || '') + ' ' + (f.last_name || '')).trim(), photo: f.photo_100, online: +f.online === 1, kind: 'friend' });
  const r1 = chats.slice(0, 6).map(fromChat), used = new Set(r1.map(x => x.id));
  const poolC = chats.slice(6, 40).filter(d => !used.has(d.peer)).map(fromChat), poolF = homeFriends.filter(f => !used.has(f.id) && !poolC.some(c => c.id === f.id)).map(fromFr);
  const pool = poolC.concat(poolF);
  OS.r2 = OS.r2.filter(x => !used.has(x.id) && pool.some(p => p.id === x.id));
  const mix = []; const c = poolC.slice(), f = poolF.slice(); while ((c.length || f.length) && OS.r2.length + mix.length < 8){ if (c.length && (mix.length % 3 !== 2 || !f.length)) mix.push(c.shift()); else if (f.length) mix.push(f.shift()); else if (c.length) mix.push(c.shift()); }
  OS.r2 = OS.r2.concat(mix.filter(x => !OS.r2.some(y => y.id === x.id))).slice(0, 8);
  return { r1, r2: OS.r2, pool };
}
const orbNode = (p, a, ring) => `<div class="fo-n${p.online ? ' on' : ''}" ${p.kind === 'friend' ? 'data-profile' : 'data-peer'}="${p.id}" data-k="${p.kind}" title="${esc(p.name)}" style="left:${(50 + 50 * Math.cos(a)).toFixed(2)}%;top:${(50 + 50 * Math.sin(a)).toFixed(2)}%"><div class="fo-i">${avatarHTML(p.id, p.name, p.photo)}</div></div>`;
orbitHTML = function(){
  const o = orbitPeople(), ring = (arr, cls, size, off) => `<div class="fo-r ${cls}" style="width:${size}%;height:${size}%">${arr.map((p, i) => orbNode(p, (i / arr.length) * 2 * Math.PI + off, cls)).join('')}</div>`;
  const on = homeFriends.filter(f => +f.online === 1).length;
  return `<div class="fo"><i class="fo-c1"></i><i class="fo-c2"></i>${ring(o.r2, 'r2', 82, .5)}${ring(o.r1, 'r1', 56, 0)}<div class="fo-me">${avatarHTML(acc.id, acc.name || 'VK', acc.photo, 's64')}</div><div class="fo-cap">${on ? 'В сети: ' + on : 'Никого в сети'} · недавние в центре, дальше чаты и друзья</div></div>`;
};
function orbitTick(){
  if (screen !== 'home' || document.hidden || document.documentElement.classList.contains('scr')) return;
  const fo = document.querySelector('.fo'); if (!fo) return; const nodes = [...fo.querySelectorAll('.fo-r.r2 .fo-n')]; if (!nodes.length) return;
  const o = orbitPeople(), shown = new Set([...o.r1, ...OS.r2].map(x => x.id)), cand = o.pool.filter(p => !shown.has(p.id)); if (!cand.length) return;
  let i = Math.floor(Math.random() * nodes.length); if (nodes.length > 1 && i === OS.last) i = (i + 1 + Math.floor(Math.random() * (nodes.length - 1))) % nodes.length; OS.last = i;
  const n = nodes[i], np = cand[Math.floor(Math.random() * cand.length)]; n.classList.add('out');
  setTimeout(() => { if (!n.isConnected) return; OS.r2[i] = np; n.classList.toggle('on', !!np.online); n.removeAttribute('data-peer'); n.removeAttribute('data-profile'); n.setAttribute(np.kind === 'friend' ? 'data-profile' : 'data-peer', np.id); n.title = np.name; n.querySelector('.fo-i').innerHTML = avatarHTML(np.id, np.name, np.photo); n.classList.remove('out'); }, 560);
}
setInterval(orbitTick, 2600);

/* --- нижнее меню: настройки --- */
const NAVD = { lbl: 'all', h: 56, side: 22, bot: 10, r: 28, ic: 21, op: 90, blur: true, ind: 'pill', hide: false, tabs: { home: 1, chats: 1, friends: 1, stats: 1, more: 1 } };
const navCfg = () => ({ ...NAVD, ...(settings.nav || {}), tabs: { ...NAVD.tabs, ...((settings.nav || {}).tabs || {}) } });
function applyNav(){
  const nav = $('bnav'); if (!nav) return; const c = navCfg(), r = document.documentElement;
  nav.style.setProperty('--nv-h', c.h + 'px'); nav.style.setProperty('--nv-side', c.side + 'px'); nav.style.setProperty('--nv-bot', c.bot + 'px'); nav.style.setProperty('--nv-r', c.r + 'px'); nav.style.setProperty('--nv-ic', c.ic + 'px'); nav.style.setProperty('--nv-op', c.op + '%');
  r.dataset.nvl = c.lbl; r.dataset.nvi = c.ind; r.dataset.nvb = c.blur ? '1' : '0';
  let vis = 0; nav.querySelectorAll('[data-nav]').forEach(b => { const on = c.tabs[b.dataset.nav] !== 0; b.style.display = on ? '' : 'none'; if (on) vis++; });
  const bs = [...nav.querySelectorAll('[data-nav]')].filter(b => b.style.display !== 'none'), i = bs.findIndex(b => b.classList.contains('on'));
  nav.style.setProperty('--nn', Math.max(1, vis)); nav.style.setProperty('--ni', Math.max(0, i));
}
new MutationObserver(() => applyNav()).observe($('bnav'), { subtree: true, attributes: true, attributeFilter: ['class'] });
{ const _al2 = applyLook; applyLook = function(){ _al2(); applyNav(); }; }
setTimeout(applyNav, 300);
(function(){ let last = 0; document.addEventListener('scroll', e => { const t = e.target; if (!t || !t.classList || !navCfg().hide) { $('bnav').classList.remove('nv-hide'); return; } if (!t.classList.contains('scroll') && t.id !== 'msgs' && t.id !== 'list') return; const y = t.scrollTop; if (y > last + 6 && y > 80) $('bnav').classList.add('nv-hide'); else if (y < last - 6) $('bnav').classList.remove('nv-hide'); last = y; }, { capture: true, passive: true }); })();
function openNavSettings(){
  const c = navCfg(), save = () => { settings.nav = c; saveSettings(); applyNav(); };
  const sl = (k, t, mn, mx, u) => `<div class="line"><span>${t}<small id="nvv-${k}">${c[k]}${u}</small></span><input type="range" data-nv="${k}" min="${mn}" max="${mx}" value="${c[k]}"></div>`;
  const op = (k, arr) => arr.map(([v, l]) => `<button data-nvo="${k}" data-v="${v}" class="${String(c[k]) === String(v) ? 'on' : ''}">${l}</button>`).join('');
  const TB = { home: 'Главная', chats: 'Чаты', friends: 'Друзья', stats: 'Статистика', more: 'Ещё' };
  openSub('Нижнее меню', `<div class="pad"><div class="cd"><div class="cd-h">Подписи</div><div class="sgx">${op('lbl', [['all', 'Везде'], ['active', 'У активной'], ['none', 'Нет']])}</div></div>
    <div class="cd"><div class="cd-h">Индикатор</div><div class="sgx">${op('ind', [['pill', 'Пилюля'], ['line', 'Линия'], ['none', 'Без']])}</div></div>
    <div class="cd"><div class="cd-h">Размеры</div>${sl('h', 'Высота', 44, 72, ' px')}${sl('ic', 'Размер значков', 18, 28, ' px')}${sl('r', 'Скругление', 0, 36, ' px')}${sl('side', 'Отступ по бокам', 0, 48, ' px')}${sl('bot', 'Отступ снизу', 0, 40, ' px')}${sl('op', 'Непрозрачность', 30, 100, '%')}</div>
    <div class="cd"><label class="line"><span>Размытие под меню</span><span class="switch"><input type="checkbox" data-nvt="blur" ${c.blur ? 'checked' : ''}><span></span></span></label>
      <label class="line"><span>Прятать при прокрутке вниз<small>Появляется при движении вверх</small></span><span class="switch"><input type="checkbox" data-nvt="hide" ${c.hide ? 'checked' : ''}><span></span></span></label></div>
    <div class="cd"><div class="cd-h">Вкладки</div>${Object.keys(TB).map(k => `<label class="line"><span>${TB[k]}</span><span class="switch"><input type="checkbox" data-nvtab="${k}" ${c.tabs[k] !== 0 ? 'checked' : ''}><span></span></span></label>`).join('')}</div>
    <button class="btn ghost" id="nv-reset" style="width:100%;margin-top:6px">Сбросить</button></div>`);
  const b = $('sub-body');
  b.oninput = e => { const k = e.target.dataset.nv; if (!k) return; c[k] = +e.target.value; const l = $('nvv-' + k); if (l) l.textContent = c[k] + (k === 'op' ? '%' : ' px'); save(); };
  b.onchange = e => { const t = e.target.dataset.nvt, tb = e.target.dataset.nvtab; if (t){ c[t] = e.target.checked; save(); } if (tb){ const n = Object.values(c.tabs).filter(v => v !== 0).length; if (!e.target.checked && n <= 2){ e.target.checked = true; return toast('Нужно оставить минимум две вкладки'); } c.tabs[tb] = e.target.checked ? 1 : 0; save(); } };
  b.onclick = e => { const o = e.target.closest('[data-nvo]'); if (o){ c[o.dataset.nvo] = o.dataset.v; save(); o.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === o)); buzz(6); return; } if (e.target.closest('#nv-reset')){ settings.nav = null; saveSettings(); applyNav(); openNavSettings(); } };
}
{ const _oc = openCustomization; openCustomization = function(){ _oc(); const body = $('customization-body'); if (!body) return; const t = [...body.querySelectorAll('.cd-h')].find(x => x.textContent === 'Нижнее меню'); if (t && !body.querySelector('#nv-open')) t.parentNode.insertAdjacentHTML('beforeend', '<button class="row" id="nv-open" style="margin-top:8px"><div class="ri g-blue">' + ic('gear') + '</div><div class="rl">Настроить меню<small>Размеры, подписи, вкладки, скрытие</small></div></button>'); }; }
document.addEventListener('click', e => { if (e.target.closest('#nv-open')) openNavSettings(); });

/* ================= Build 58 ================= */
/* --- журнал ошибок --- */
const LOGK = 'vkd_log';
function logErr(t){ try { const a = lsGet(LOGK, []) || []; a.push({ t: Date.now(), m: String(t).slice(0, 300) }); lsSet(LOGK, a.slice(-80)); } catch(e){} }
window.addEventListener('error', e => logErr('JS: ' + (e.message || '') + (e.filename ? ' @' + String(e.filename).split('/').pop() + ':' + e.lineno : '')));
window.addEventListener('unhandledrejection', e => { const r = e.reason; logErr('Promise: ' + (r && (r.error_msg || r.message) || r)); });
{ const _api = api; api = async function(m, p){ try { return await _api(m, p); } catch(e){ if (!(e && e.error_code === 5)) logErr('API ' + m + ': ' + ((e && (e.error_msg || e.message)) || e)); else logErr('API ' + m + ': токен отклонён (5)'); throw e; } }; }
function openLog(){
  const a = (lsGet(LOGK, []) || []).slice().reverse(), fmt = x => { const d = new Date(x.t); return p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) + '  ' + x.m; };
  openSub('Журнал ошибок', `<div class="pad"><p class="note" style="margin:0 0 10px">Сборка ${APP_BUILD}. Скопируйте журнал и пришлите мне, если что-то не работает.</p>
    <div class="lg-log">${a.length ? a.map(x => `<div>${esc(fmt(x))}</div>`).join('') : '<div class="nothing">Ошибок нет</div>'}</div>
    <div class="at-more" style="margin-top:12px"><button id="lg-copy">${ic('text')}<span>Скопировать</span></button><button id="lg-clear">${ic('del')}<span>Очистить</span></button></div></div>`);
  $('lg-copy').onclick = async () => { const t = 'Сборка ' + APP_BUILD + '\n' + a.map(fmt).join('\n'); try { await navigator.clipboard.writeText(t); toast('Скопировано'); } catch(e){ toast('Не удалось скопировать'); } };
  $('lg-clear').onclick = () => { lsSet(LOGK, []); openLog(); };
}
(function(){ const sc = $('set-scroll'); if (!sc || $('lg-open')) return; const g = document.createElement('div'); g.className = 'grp'; g.style.margin = '10px 16px';
  g.innerHTML = `<button class="row" id="lg-open"><div class="ri g-blue">${ic('db')}</div><div class="rl">Журнал ошибок<small>Для поиска причин сбоев</small></div></button>`; sc.appendChild(g); $('lg-open').onclick = openLog; })();

/* --- загрузка файлов: сжатие фото, прогресс, повтор --- */
async function squeezeImg(f){
  try {
    if (!f.type || !/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 700 * 1024) return f;
    const bmp = await createImageBitmap(f), k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .82)); if (!blob || blob.size >= f.size) return f;
    return new File([blob], (f.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch(e){ return f; }
}
{ const _sf = sendFiles; sendFiles = async function(files, kind){ let list = [...files]; if (kind === 'photo'){ const pr = document.createElement('div'); pr.className = 'sending'; pr.textContent = 'Подготовка…'; cmpBox.before(pr); try { list = await Promise.all(list.slice(0, 10).map(squeezeImg)); } finally { pr.remove(); } } return _sf(list, kind); }; }
function xhrUpload(url, field, file, tries){
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest(), fd = new FormData(); fd.append(field, file, file.name || 'file');
    x.open('POST', url);
    x.upload.onprogress = e => { if (!e.lengthComputable) return; const el = document.querySelector('.sending'); if (el) el.textContent = el.textContent.split(' · ')[0] + ' · ' + Math.round(e.loaded / e.total * 100) + '%'; };
    x.onload = () => { try { res(JSON.parse(x.responseText)); } catch(e){ rej({ error_msg: 'Сервер ВК вернул неверный ответ' }); } };
    x.onerror = x.ontimeout = () => rej({ error_msg: 'Нет связи при загрузке' });
    x.send(fd);
  });
}
upload = async function(url, field, file){ let last; for (let i = 0; i < 3; i++){ try { return await xhrUpload(url, field, file); } catch(e){ last = e; logErr('Загрузка, попытка ' + (i + 1) + ': ' + (e.error_msg || e)); await sleep(1200 * (i + 1)); } } throw last; };

/* --- Главная-лента --- */
const homeMode = () => settings.homeMode || 'feed';
function applyHomeMode(){ document.documentElement.dataset.home = homeMode(); }
{ const _al3 = applyLook; applyLook = function(){ _al3(); applyHomeMode(); }; }
setTimeout(applyHomeMode, 50); applyHomeMode();
function renderFeed(){
  const f = $('hf'); if (!f || !acc) return;
  const now = new Date(), WD = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const nu = dialogs.filter(d => d.unread).length, wait = dialogs.filter(d => d.unread && isUser(d.peer)).sort((a, b) => a.date - b.date), onl = homeFriends.filter(x => +x.online === 1).length;
  const st = [nu ? nu + ' ' + plural(nu, 'непрочитанный чат', 'непрочитанных чата', 'непрочитанных чатов') : 'Всё прочитано']; if (onl) st.push(onl + ' в сети');
  const row = (ico, tx, sub, em, attr) => `<button class="hf-r" ${attr}>${ic(ico)}<span><b>${esc(tx)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${em ? `<em>${esc(em)}</em>` : ''}</button>`;
  const tm = ts => { const d = new Date(ts); const same = d.toDateString() === now.toDateString(); return (same ? '' : d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ') + hm(d.getHours() * 60 + d.getMinutes()); };
  const rows = [];
  if (nu) rows.push(row('inbox', nu + ' ' + plural(nu, 'непрочитанный чат', 'непрочитанных чата', 'непрочитанных чатов'), '', '', 'data-go="unread"'));
  const rem = (remGet() || []).filter(r => r.at > Date.now()).slice(0, 1)[0]; if (rem) rows.push(row('bell', rem.text.slice(0, 60), rem.name, tm(rem.at), 'data-sm2="rem"'));
  (DG.plans || []).filter(p => p.when > Date.now() - 36e5).slice(0, 2).forEach(p => rows.push(row('check2', p.text.replace(/\n/g, ' ').slice(0, 60), nmOf(p.peer), p.allDay ? 'весь день' : tm(p.when), `data-peer="${p.peer}"${p.mid ? ` data-mid="${p.mid}"` : ''}`)));
  const sch = schGet().filter(x => x.at > Date.now()).sort((a, b) => a.at - b.at)[0]; if (sch) rows.push(row('sendup', 'Отправка: ' + sch.text.slice(0, 40), sch.name || nmOf(sch.peer), tm(sch.at), 'data-sm2="sched"'));
  wait.slice(0, 2).forEach(d => rows.push(row('chat', d.name, 'ждёт ответа', '', `data-peer="${d.peer}"`)));
  f.innerHTML = `<div class="hf-h"><div><b>${hour()}, ${esc((acc.name || 'Аккаунт').split(' ')[0])}</b><small>${WD[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]} · ${st.join(' · ')}</small></div><button class="hf-sw" data-go="accounts" aria-label="Аккаунты">${ic('swap')}</button></div>
    <div class="hf-act">${[['unans', 'chat', 'Без ответа'], ['plans', 'check2', 'Планы'], ['best', 'clock', 'Время'], ['close', 'heart', 'Молчат'], ['places', 'goto', 'Места'], ['sched', 'sendup', 'Отложено'], ['rem', 'bell', 'Напомин.'], ['bm', 'text', 'Закладки']].map(([k, i, t]) => `<button data-sm2="${k}">${ic(i)}<span>${t}</span></button>`).join('')}</div>
    <div class="hf-sec">Сегодня</div><div class="hf-list">${rows.length ? rows.join('') : '<div class="hf-e">На сегодня всё спокойно</div>'}</div>`;
}
let feedOpen = false;
function buildFeedMenu(){
  const m = $('hf-menu'); if (!m) return; const ts = [...document.querySelectorAll('.tiles .tile')];
  const html = ts.map((t, i) => { const at = t.dataset.open ? `data-open="${t.dataset.open}"` : `data-go="${t.dataset.go}"`; const ico = t.querySelector('.ic'); return `<button class="hf-m${i >= 4 && !feedOpen ? ' hid' : ''}" ${at}>${ico ? ico.innerHTML : ''}<span><b>${esc(t.querySelector('b').textContent)}</b><small>${esc((t.querySelector('small') || {}).textContent || '')}</small></span>${ic('right')}</button>`; }).join('');
  m.innerHTML = html + (ts.length > 4 ? `<button class="hf-more" id="hf-more">${feedOpen ? 'Свернуть' : 'Ещё разделы'}</button>` : '');
}
document.addEventListener('click', e => { if (e.target.closest('#hf-more')){ feedOpen = !feedOpen; buildFeedMenu(); } const h = e.target.closest('[data-hm]'); if (h){ settings.homeMode = h.dataset.hm; saveSettings(); applyHomeMode(); renderFeed(); buildFeedMenu(); h.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === h)); } });
{ const _rh58 = renderHome; renderHome = async function(){ await _rh58(); try { renderFeed(); buildFeedMenu(); } catch(e){ logErr('feed: ' + e.message); } }; }
setInterval(() => { if (screen === 'home' && !document.hidden) { try { renderFeed(); } catch(e){} } }, 30000);
{ const _oc2 = openCustomization; openCustomization = function(){ _oc2(); const body = $('customization-body'); if (!body || body.querySelector('#hm-card')) return; const c = homeMode();
  const card = document.createElement('div'); card.className = 'cd'; card.id = 'hm-card'; card.innerHTML = `<div class="cd-h">Главная</div><div class="sgx"><button data-hm="feed" class="${c === 'feed' ? 'on' : ''}">Лента</button><button data-hm="cards" class="${c === 'cards' ? 'on' : ''}">Карточки</button></div><small class="note">Карточки: прежний вид со слайдами и стопкой меню</small>`;
  const t = [...body.querySelectorAll('.cd-h')].find(x => x.textContent === 'Нижнее меню'); if (t) t.parentNode.before(card); else body.appendChild(card); }; }

/* --- Вход: вставка из буфера и восстановление из файла --- */
(function(){
  const paste = $('lg-paste'), fb = $('lg-file'); if (!paste || !fb) { if (paste) paste.onclick = async () => { try { const t = await navigator.clipboard.readText(); if (t){ $('link').value = t.trim(); $('lerr').textContent = ''; } else toast('Буфер пуст'); } catch(e){ toast('Нажмите в поле и вставьте вручную'); $('link').focus(); } }; return; }
  paste.onclick = async () => { try { const t = await navigator.clipboard.readText(); if (t){ $('link').value = t.trim(); $('lerr').textContent = ''; } else toast('Буфер пуст'); } catch(e){ toast('Нажмите в поле и вставьте вручную'); $('link').focus(); } };
  const fi = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json', hidden: true }); document.body.append(fi);
  fb.onclick = () => fi.click();
  fi.onchange = async () => { const f = fi.files[0]; fi.value = ''; if (!f) return;
    try { const v = JSON.parse(await f.text()); if (!v || !v.accounts || !v.accounts.some(a => a.token)) throw 0;
      localStorage.setItem('vkd_accounts', JSON.stringify(v.accounts)); localStorage.setItem('vkd_cur', v.cur || v.accounts[0].id); toast('Вход восстановлен'); setTimeout(() => location.reload(), 500);
    } catch(e){ $('lerr').textContent = 'В файле нет сохранённых аккаунтов. Нужен vault.json из папки Документы/SWIPER'; } };
})();

/* ================= Build 59: чат поднимается вместе с клавиатурой ================= */
(function(){
  const ms = $('msgs'); if (!ms) return; let gap = 0, lock = 0;
  const upd = () => { if (Date.now() < lock) return; gap = Math.max(0, ms.scrollHeight - ms.scrollTop - ms.clientHeight); };
  ms.addEventListener('scroll', upd, { passive: true });
  const keep = () => { if (screen !== 'chat') return; lock = Date.now() + 450; const t = Math.max(0, ms.scrollHeight - ms.clientHeight - gap); ms.scrollTop = t; };
  if ('ResizeObserver' in window) new ResizeObserver(() => keep()).observe(ms);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { keep(); setTimeout(keep, 120); setTimeout(keep, 320); });
  window.addEventListener('resize', () => { keep(); setTimeout(keep, 200); });
  taEl.addEventListener('focus', () => { upd(); lock = 0; setTimeout(keep, 250); setTimeout(keep, 500); });
  taEl.addEventListener('blur', () => { setTimeout(keep, 250); });
})();

/* ================= Build 60: перемотка голосового и расшифровка на телефоне ================= */
(function(){
  const ms = $('msgs'); let d = null;
  const frac = (w, x) => { const r = w.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left) / (r.width || 1))); };
  const paint = (el, f) => { const bars = el.querySelectorAll('.wave i'), on = Math.round(f * bars.length); bars.forEach((b, i) => b.classList.toggle('on', i < on)); const dur = (el === voiceEl && player.duration) || +el.dataset.dur || 0; const vt = el.querySelector('.vt'); if (vt) vt.textContent = fmtDur(f * dur); };
  const seek = (el, f) => {
    const go = () => { const dur = player.duration || +el.dataset.dur || 0; if (dur) player.currentTime = f * dur; };
    if (voiceEl !== el){ stopVoice(); voiceEl = el; player.src = el.dataset.src; player.playbackRate = voiceSpeed; player.addEventListener('loadedmetadata', function h(){ player.removeEventListener('loadedmetadata', h); go(); }); player.play().catch(() => toast('Не удалось воспроизвести')); }
    else go();
  };
  ms.addEventListener('pointerdown', e => { const w = e.target.closest('.voice .wave'); if (!w) return; d = { w, el: w.closest('.voice'), x: e.clientX, y: e.clientY, on: false, f: frac(w, e.clientX) }; }, true);
  ms.addEventListener('pointermove', e => { if (!d) return; if (!d.on){ const dx = Math.abs(e.clientX - d.x), dy = Math.abs(e.clientY - d.y); if (dx < 6 || dx < dy) return; d.on = true; scrubbing = true; try { d.w.setPointerCapture(e.pointerId); } catch(_){} buzz(6); d.el.classList.add('scrub'); } d.f = frac(d.w, e.clientX); paint(d.el, d.f); e.preventDefault(); }, { capture: true, passive: false });
  const end = e => { if (!d) return; const x = d; d = null; scrubbing = false; x.el.classList.remove('scrub'); if (e.type === 'pointercancel' && !x.on) return; seek(x.el, x.f); if (x.on) buzz(8); };
  ms.addEventListener('pointerup', end, true); ms.addEventListener('pointercancel', end, true);
})();

const ASR_MODEL = 'Xenova/whisper-base', ASR_LIB = 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';
let asrPipe = null, asrBusy = false;
function offerLocalASR(box, cell, mid){
  const ready = localStorage.getItem('vkd_asr') === '1';
  box.innerHTML = `<span>ВК не отдал расшифровку этого голосового.</span><br><button class="asr-go" data-asr>${ready ? 'Расшифровать на телефоне' : 'Расшифровать на телефоне (разово скачается модель около 80 МБ)'}</button>`;
  box.querySelector('[data-asr]').onclick = () => localASR(box, cell, mid);
}
async function localASR(box, cell, mid){
  if (asrBusy) return toast('Уже идёт расшифровка'); asrBusy = true;
  const set = t => { box.textContent = t; };
  try {
    set('Загружаем распознавание речи…');
    if (!asrPipe){
      const orig = window.fetch, web = window.CapacitorWebFetch; if (web) window.fetch = web.bind(window);
      try {
        const T = await import(ASR_LIB); T.env.allowLocalModels = false; T.env.useBrowserCache = true;
        let last = 0; asrPipe = await T.pipeline('automatic-speech-recognition', ASR_MODEL, { progress_callback: pr => { if (pr && pr.status === 'progress' && pr.progress - last > 3){ last = pr.progress; set('Скачиваем модель: ' + Math.round(pr.progress) + '%'); } } });
        localStorage.setItem('vkd_asr', '1');
      } finally { window.fetch = orig; }
    }
    set('Читаем запись…');
    const src = cell.dataset.src || (cell.querySelector('.voice') || {}).dataset.src; if (!src) throw new Error('нет ссылки на запись');
    const buf = await (await fetch(src)).arrayBuffer(), AC = window.AudioContext || window.webkitAudioContext, ac = new AC({ sampleRate: 16000 });
    const ab = await ac.decodeAudioData(buf); const f32 = ab.getChannelData(0); try { ac.close(); } catch(_){}
    set('Распознаём речь…');
    const r = await asrPipe(f32, { language: 'russian', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
    const text = ((r && r.text) || '').trim();
    if (!text){ set('Речь не распознана'); }
    else { box.textContent = text; try { const tr = lsGet(trKey(), {}); tr[curChat + ':' + mid] = text; lsSet(trKey(), tr); } catch(_){} }
  } catch(e){ logErr('ASR: ' + (e && (e.message || e))); box.innerHTML = 'Не удалось расшифровать на телефоне: ' + esc(String((e && e.message) || e).slice(0, 120)) + '<br><button class="asr-go" data-asr>Повторить</button>'; box.querySelector('[data-asr]').onclick = () => localASR(box, cell, mid); }
  asrBusy = false;
}

})();
