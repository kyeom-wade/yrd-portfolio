/* ============================================
   YRD 관리자 — 화면 동작
   로그인·저장·이미지 올리기는 /api 서버 함수가 처리합니다.
   이 파일에는 비밀번호나 연결 키가 없습니다.

   저장 규칙
   - 저장 한 번 = 커밋 한 번 = 사이트 배포 한 번입니다.
   - 그래서 프로젝트 순서와 공개 상태는 바로 저장하지 않고 모아 두었다가
     "변경 저장"을 누를 때 한 번에 올립니다.
   ============================================ */

const state = {
  files: {},            // { projects: { sha, content }, kv, home, about, contact }
  repo: '',
  branch: '',
  siteUrl: '',
  pending: new Map(),   // 올렸지만 아직 저장하지 않은 이미지: 경로 → { sha, preview, saved }
  dirty: new Set(),     // 저장하지 않은 변경이 있는 탭
  savedProjects: '[]',  // 마지막으로 저장된 프로젝트 목록 (되돌리기·변경 비교용)
  filter: { q: '', seg: 'all', sort: 'site' },
  ordering: false, // 순서 편집을 켰는지
  editorDirty: false,
};

const projects = () => state.files.projects.content;
const $ = id => document.getElementById(id);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// ── 서버 요청 ─────────────────────────────────
async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error('인터넷 연결을 확인해 주세요.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/session') {
    showLogin('로그인이 풀렸어요. 다시 로그인하면 하던 일을 이어서 할 수 있어요.', true);
  }
  if (!res.ok) {
    const err = new Error(data.error || `요청에 실패했어요 (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ── 로그인 ────────────────────────────────────
// keep 을 주면 하던 화면을 그대로 둔 채 로그인 창만 위에 덮습니다(작업 중에 로그인이 풀린 경우).
let resumeAfterLogin = false;
function showLogin(message, keep = false) {
  resumeAfterLogin = keep && Boolean(state.files.projects);
  $('login-screen').style.display = 'flex';
  if (!resumeAfterLogin) {
    $('app').style.display = 'none';
    $('project-editor').classList.remove('open');
    document.body.style.overflow = '';
  }
  const errEl = $('login-error');
  errEl.textContent = message || '';
  errEl.hidden = !message;
}

async function doLogin() {
  const input = $('input-password');
  const btn = $('login-btn');
  if (!input.value) { showLogin('비밀번호를 입력해 주세요.'); return; }

  btn.disabled = true;
  btn.textContent = '확인 중…';
  try {
    await api('/api/session', { method: 'POST', body: { password: input.value } });
    input.value = '';
    if (resumeAfterLogin) {
      // 고치던 내용은 화면에 그대로 있습니다. 다시 불러오지 않습니다.
      resumeAfterLogin = false;
      $('login-screen').style.display = 'none';
      toast('다시 로그인했어요. 하던 저장을 한 번 더 눌러 주세요', 'success');
    } else {
      await showApp();
    }
  } catch (e) {
    showLogin(e.message, resumeAfterLogin);
  } finally {
    btn.disabled = false;
    btn.textContent = '로그인';
  }
}

async function logout() {
  if (hasUnsaved() && !await ask({
    title: '저장하지 않은 내용이 있어요',
    msg: '로그아웃하면 고친 내용이 사라져요.',
    ok: '로그아웃',
  })) return;
  await api('/api/session', { method: 'DELETE' }).catch(() => {});
  [...state.dirty].forEach(clearDirty);
  state.editorDirty = false;
  showLogin();
}

// ── 시작 ──────────────────────────────────────
async function showApp() {
  $('login-screen').style.display = 'none';
  $('app').style.display = 'block';
  try {
    const data = await api('/api/content');
    Object.assign(state, { files: data.files, repo: data.repo, branch: data.branch, siteUrl: data.siteUrl });
    state.savedProjects = JSON.stringify(projects());
    renderProjects();
    fillHome();
    fillAbout();
    fillContact();
    ['kv', 'projects', 'about', 'contact'].forEach(clearDirty);
    loadInquiries(); // 새 문의 수를 메뉴에 보여 주려고 미리 불러옵니다
  } catch (e) {
    toast('내용을 불러오지 못했어요: ' + e.message, 'error');
    document.querySelectorAll('.loading').forEach(el => {
      el.innerHTML = '<span class="load-error">불러오지 못했어요. 새로고침해 주세요.</span>';
    });
  }
}

// SITE_URL 환경변수가 없을 때 쓰는 공개 사이트 주소
const DEFAULT_SITE = 'https://yeorumdesign.vercel.app';
const siteBase = () => (state.siteUrl || DEFAULT_SITE).replace(/\/+$/, '');

function openSite() {
  window.open(siteBase() + '/', '_blank');
}

// ── 저장 ──────────────────────────────────────
// 여러 파일과 새 이미지를 커밋 하나로 저장합니다. 성공하면 true.
// retry: 'first' 는 겹쳤을 때 'stale' 을 돌려주고, 'second' 는 다시 얹어 저장하는 중이라 성공 안내를 부른 쪽에 맡깁니다.
async function save(names, message, retry = '') {
  const files = names.map(name => ({
    name, sha: state.files[name].sha, content: state.files[name].content,
  }));
  const text = JSON.stringify(files.map(f => f.content));
  const images = [...state.pending]
    .filter(([path, img]) => !img.saved && text.includes(path))
    .map(([path, img]) => ({ path, sha: img.sha }));

  setSaveStatus('saving');
  try {
    const res = await api('/api/save', { method: 'POST', body: { files, images, message } });
    names.forEach(name => { state.files[name].sha = res.files[name]; });
    images.forEach(i => { state.pending.get(i.path).saved = true; });
    setSaveStatus('saved');
    if (retry !== 'second') toast('저장했어요. 사이트에는 1분쯤 뒤에 보여요', 'success');
    return true;
  } catch (e) {
    setSaveStatus('');
    if (e.status === 409 && retry === 'first') return 'stale';
    toast('저장하지 못했어요: ' + e.message, 'error');
    return false;
  }
}

// 다른 곳에서 먼저 저장했을 때: 최신 내용을 받아 와 그 위에 내 변경을 다시 얹어 한 번 더 저장합니다.
// apply() 는 지금의 state.files 를 바탕으로 내 변경을 적용하고 저장할 파일 이름들을 돌려줍니다.
// 저장할 것이 없으면 빈 배열을 돌려주고, 그때는 저장하지 않고 'none' 을 돌려줍니다.
async function saveOnLatest(apply, message) {
  let names = apply();
  if (!names.length) return 'none';
  let result = await save(names, message, 'first');
  if (result !== 'stale') return result;
  try {
    await loadLatest(names);
  } catch (e) {
    toast('저장하지 못했어요: ' + e.message, 'error');
    return false;
  }
  names = apply();
  if (!names.length) return 'none';
  result = await save(names, message, 'second');
  if (result) toast('다른 곳의 수정 위에 내 변경을 얹어 저장했어요. 사이트에는 1분쯤 뒤에 보여요', 'success');
  return result;
}

// 최신 내용을 받아 옵니다. 지금 저장하려는 파일과, 고치지 않은 화면의 파일만 바꿉니다.
// 고치는 중인 다른 화면은 건드리지 않습니다(그쪽은 저장할 때 같은 방식으로 맞춰집니다).
async function loadLatest(saving) {
  const { files } = await api('/api/content');
  const fresh = name => saving.includes(name) || !state.dirty.has(name === 'projects' ? 'projects' : 'contact');
  Object.keys(files).filter(fresh).forEach(name => { state.files[name] = files[name]; });
  if (fresh('projects') && !saving.includes('projects')) {
    state.savedProjects = JSON.stringify(projects());
    renderProjects();
  }
  if (!state.dirty.has('contact') && !saving.some(n => n !== 'projects')) { fillHome(); fillAbout(); fillContact(); clearDirty('contact'); }
}

// 머리줄에 마지막 저장 시각을 남겨, 방금 저장이 됐는지 다시 확인할 수 있게 합니다.
function setSaveStatus(kind) {
  const el = $('save-status');
  if (kind === 'saving') {
    el.innerHTML = '<span class="spinner"></span>저장 중…';
  } else if (kind === 'saved') {
    const time = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    el.textContent = `${time} 저장됨`;
  } else {
    el.textContent = '';
  }
}

// ── 저장 안 한 변경 표시 ──────────────────────
// 홈·회사 소개 파일의 항목도 "회사 정보 관리" 한 화면에서 고치므로, 셋을 한 묶음으로 봅니다.
const COMPANY_FILES = ['kv', 'about', 'contact'];
const dirtyKey = tab => (COMPANY_FILES.includes(tab) ? 'contact' : tab);

function markDirty(tab) {
  tab = dirtyKey(tab);
  state.dirty.add(tab);
  document.querySelector(`.tab-btn[data-tab="${tab}"]`)?.classList.add('dirty');
  const btn = document.querySelector(`[data-save="${tab}"]`);
  if (btn) btn.disabled = false;
}
function clearDirty(tab) {
  tab = dirtyKey(tab);
  state.dirty.delete(tab);
  document.querySelector(`.tab-btn[data-tab="${tab}"]`)?.classList.remove('dirty');
  const btn = document.querySelector(`[data-save="${tab}"]`);
  if (btn) btn.disabled = true;
}
const hasUnsaved = () => state.dirty.size > 0 || state.editorDirty;

['kv', 'about', 'contact'].forEach(tab => {
  $(`tab-${tab}`).addEventListener('input', () => markDirty(tab));
});
window.addEventListener('beforeunload', e => {
  if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; }
});

// ── 이미지 주소 ───────────────────────────────
// 저장된 값은 "images/uploads/..." 같은 상대 경로입니다.
// 화면에 보여 줄 때는 방금 올린 사진이면 내 컴퓨터의 미리보기를,
// 아니면 저장소에 있는 원본을 씁니다. 그래서 사이트 배포를 기다리지 않아도 바로 보입니다.
function imgSrc(value) {
  if (!value) return '';
  if (/^(https?:|data:|blob:)/.test(value)) return value;
  const pending = state.pending.get(value);
  if (pending) return pending.preview;
  return `https://raw.githubusercontent.com/${state.repo}/${encodeURIComponent(state.branch)}/web/${encodeURI(value)}`;
}

// ── 이미지 한 장 넣는 칸 ──────────────────────
// 올리는 자리와 미리보기가 같은 상자입니다. 사진이 있으면 그 사진이 보이고,
// 다시 누르거나 끌어다 놓으면 바뀝니다.
const IMAGE_FIELDS = {
  kv:    { input: 'kv-image',    dirty: () => markDirty('kv') },
  about: { input: 'a-image',     dirty: () => markDirty('about') },
  main:  { input: 'p-image',     dirty: () => markEditorDirty() },
  thumb: { input: 'p-thumbnail', dirty: () => markEditorDirty() },
};

function initImageFields() {
  document.querySelectorAll('.image-field').forEach(el => {
    const target = el.dataset.target;
    const { input } = IMAGE_FIELDS[target];
    el.innerHTML = `
      <div class="drop-zone drop-zone--image is-${el.dataset.ratio}"
           ondragover="handleDragOver(event)" ondragleave="handleDragLeave(event)" ondrop="handleDrop(event, '${target}')">
        <input type="file" accept="image/*" aria-label="사진 올리기" onchange="handleFileSelect(event, '${target}')">
        <img alt="" hidden onerror="this.hidden = true">
        <div class="drop-zone-empty">
          ${icon('image')}
          <strong>사진 올리기</strong>
          <span>눌러서 고르거나 끌어다 놓으세요</span>
        </div>
        <span class="drop-zone-swap">사진 바꾸기</span>
      </div>
      <div class="upload-progress" id="${target}-upload-progress"><div class="spinner"></div><span id="${target}-upload-text"></span></div>
      <div class="image-url">
        <input type="text" id="${input}" placeholder="또는 이미지 주소 붙여넣기" aria-label="이미지 주소"
               oninput="refreshImageField('${target}')">
        <button type="button" class="btn btn-quiet btn-sm" onclick="setImage('${target}', ''); IMAGE_FIELDS['${target}'].dirty()">지우기</button>
      </div>`;
  });
}

function refreshImageField(target) {
  const field = document.querySelector(`.image-field[data-target="${target}"]`);
  const value = $(IMAGE_FIELDS[target].input).value.trim();
  const img = field.querySelector('img');
  field.classList.toggle('has-image', Boolean(value));
  if (value) { img.hidden = false; img.src = imgSrc(value); }
  else { img.hidden = true; img.removeAttribute('src'); }
}

function setImage(target, value) {
  $(IMAGE_FIELDS[target].input).value = value || '';
  refreshImageField(target);
}

// ── 프로젝트 목록 ─────────────────────────────
const CATEGORIES = ['Commercial', 'Living', 'Furniture', 'Public'];

// 사이트에 내보내기 전에 채워야 할 것들
function missingOf(p) {
  const missing = [];
  if (!p.image && !p.thumbnail) missing.push('대표 이미지');
  if (!p.year) missing.push('연도');
  if (!p.description) missing.push('설명');
  if (!(p.gallery || []).length) missing.push('갤러리');
  return missing;
}

function matchesFilter(p) {
  const { q, seg } = state.filter;
  if (seg === 'hidden' && !p.hidden) return false;
  if (seg.startsWith('cat:') && p.category !== seg.slice(4)) return false;
  if (!q) return true;
  return [p.title, p.location, p.category, p.year].join(' ').toLowerCase().includes(q.toLowerCase());
}

function setFilter(key, value) {
  state.filter[key] = key === 'q' ? value.trim() : value;
  renderProjects();
}

// 보는 순서만 바꿉니다. 사이트에 보이는 순서는 "순서 편집"에서 바꿉니다.
const yearKey = p => { const [y, m] = String(p.year || '').split('.'); return (+y || 0) * 100 + (+m || 0); };
const SORTS = {
  site: null,
  newest: (a, b) => yearKey(b.p) - yearKey(a.p),
  oldest: (a, b) => (yearKey(a.p) || Infinity) - (yearKey(b.p) || Infinity),
  name: (a, b) => (a.p.title || '').localeCompare(b.p.title || '', 'ko'),
};

function toggleOrdering(on = !state.ordering) {
  state.ordering = on;
  renderProjects();
}

function renderFilters() {
  const all = projects();
  const segs = [
    ['all', '전체', all.length],
    ...CATEGORIES.map(c => [`cat:${c}`, c, all.filter(p => p.category === c).length]).filter(s => s[2]),
    ['hidden', '숨김', all.filter(p => p.hidden).length],
  ].filter(s => s[0] === 'all' || s[2]);
  if (!segs.some(s => s[0] === state.filter.seg)) state.filter.seg = 'all';
  $('project-filters').innerHTML = segs.map(([key, label, count]) => `
    <button class="segment ${state.filter.seg === key ? 'active' : ''}" aria-pressed="${state.filter.seg === key}"
            onclick="setFilter('seg', '${key}')">${label}<span class="count">${count}</span></button>`).join('');
}

function renderProjects() {
  const all = projects();
  $('projects-loading').hidden = true;
  const ordering = state.ordering && all.length > 1;
  $('projects-toolbar').hidden = !all.length || ordering;
  $('projects-search').hidden = !all.length || ordering;
  $('project-sort').value = state.filter.sort;
  $('order-btn').hidden = all.length < 2;
  $('order-btn').innerHTML = ordering ? `${icon('check')}편집 완료` : `${icon('grip')}순서 편집`;
  $('order-btn').setAttribute('aria-pressed', ordering);
  $('tab-projects').classList.toggle('is-ordering', ordering);
  renderFilters();
  renderPending();

  const hiddenCount = all.filter(p => p.hidden).length;
  $('projects-summary').textContent = all.length
    ? (ordering
      ? '위에서부터 사이트에 보이는 순서예요. 카드를 끌어서 바꿔 주세요'
      : `프로젝트를 누르면 내용을 고칠 수 있어요${hiddenCount ? ` · 숨김 ${hiddenCount}개` : ''}`)
    : '사이트의 프로젝트 목록과 상세 페이지';

  // 순서 편집 중에는 전부를 사이트 순서대로 보여 줍니다. 평소에는 걸러 보고 정렬해 봅니다.
  const filtering = !ordering;
  const rows = all.map((p, i) => ({ p, i }));
  const shown = ordering ? rows : rows.filter(r => matchesFilter(r.p));
  if (!ordering && SORTS[state.filter.sort]) shown.sort(SORTS[state.filter.sort]);

  $('project-ledger').hidden = !shown.length;
  $('projects-empty').hidden = shown.length > 0;
  $('projects-empty-title').textContent = all.length ? '조건에 맞는 프로젝트가 없어요' : '아직 프로젝트가 없어요';
  $('projects-empty-sub').textContent = all.length
    ? '다른 말로 찾거나 전체를 눌러 보세요.'
    : '프로젝트 추가를 누르면 사이트의 프로젝트 목록 맨 위에 추가돼요.';


  $('project-list').innerHTML = shown.map(({ p, i }) => {
    const missing = missingOf(p);
    const src = p.thumbnail || p.image;
    const link = siteBase() && !p.hidden
      ? `<a class="icon-btn act-view" href="${escHtml(siteBase())}/project-detail.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" title="사이트에서 보기" aria-label="사이트에서 보기">${icon('arrow-up-right')}</a>`
      : '';
    return `
    <div class="ledger-row ${p.hidden ? 'is-hidden' : ''} ${filtering ? '' : 'is-sortable'}" data-index="${i}" data-id="${escHtml(p.id)}"
         ${filtering ? '' : 'onpointerdown="rowPointerDown(event)"'}>
      <span class="thumb">${src ? `<img src="${escHtml(imgSrc(src))}" alt="" loading="lazy" draggable="false" onerror="this.remove()">` : ''}</span>
      <button class="row-main" onclick="openEditProject(${i})">
        <span class="row-title">${escHtml(p.title || '(제목 없음)')}</span>
        <span class="row-sub">${escHtml(p.location || '위치 없음')}<span class="row-inline">${[p.category, p.year].filter(Boolean).map(v => ' · ' + escHtml(v)).join('')}</span></span>
        ${missing.length ? `<span class="row-missing">${missing.join(', ')} 없음</span>` : ''}
      </button>
      <span class="col-cat">${escHtml(p.category || '')}</span>
      <span class="col-year">${escHtml(p.year || '–')}</span>
      <span class="status ${p.hidden ? 'status--hidden' : ''}">${p.hidden ? '숨김' : '공개'}</span>
${filtering ? `<span class="row-actions">
        ${link}
        <button class="icon-btn act-view" title="${p.hidden ? '공개로 바꾸기' : '숨기기'}" aria-label="${p.hidden ? '공개로 바꾸기' : '숨기기'}" onclick="toggleHidden(${i})">${icon(p.hidden ? 'eye-off' : 'eye')}</button>
      </span>` : `<span class="grip" title="카드를 끌어서 순서 바꾸기">${icon('grip')}</span>`}
    </div>`;
  }).join('');
}

// ── 프로젝트 목록 변경: 모아 두었다가 한 번에 저장 ──
function describeListChanges() {
  const saved = JSON.parse(state.savedProjects);
  const now = projects();
  const changes = [];
  if (saved.map(p => p.id).join('|') !== now.map(p => p.id).join('|')) changes.push('순서');
  const wasHidden = new Map(saved.map(p => [p.id, Boolean(p.hidden)]));
  if (now.some(p => wasHidden.has(p.id) && wasHidden.get(p.id) !== Boolean(p.hidden))) changes.push('공개 상태');
  return changes;
}

function renderPending() {
  const changes = state.dirty.has('projects') ? describeListChanges() : [];
  $('projects-pending').hidden = !changes.length;
  $('projects-pending-text').textContent = `${changes.join('·')} 변경을 아직 저장하지 않았어요`;
  // 저장할 것이 있으면 저장이 주 버튼이고, 새 프로젝트는 한 걸음 물러납니다.
  $('new-project-btn').className = `btn btn-sm ${changes.length ? 'btn-secondary' : 'btn-primary'}`;
}

// 화면에서만 바꿉니다. 저장은 "변경 저장"을 누를 때 합니다.
function stageProjects(next) {
  const before = cardTops();
  state.files.projects.content = next;
  if (JSON.stringify(next) === state.savedProjects) clearDirty('projects');
  else markDirty('projects');
  renderProjects();
  slideCards(before);
}

// 순서가 바뀌면 카드가 제자리로 미끄러져 가게 합니다.
// 다시 그리기 전 위치를 적어 두고, 새 위치에서 옛 위치만큼 되돌려 놓은 뒤 풀어 줍니다.
const cardTops = () => new Map([...$('project-list').children].map(el => [el.dataset.id, el.getBoundingClientRect().top]));
function slideCards(before) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const moved = [...$('project-list').children].map(el => [el, before.get(el.dataset.id) - el.getBoundingClientRect().top])
    .filter(([, dy]) => dy);
  moved.forEach(([el, dy]) => { el.style.transition = 'none'; el.style.transform = `translateY(${dy}px)`; });
  if (!moved.length) return;
  $('project-list').offsetHeight; // 되돌려 놓은 위치를 먼저 그리게 합니다
  moved.forEach(([el]) => { el.style.transition = ''; el.style.transform = ''; });
}

async function saveProjectList() {
  const btn = $('projects-save-btn');
  btn.disabled = true;
  // 저장이 겹치면, 최신 목록에 내 순서와 공개 상태를 다시 입힙니다. 그 사이 새로 생긴 프로젝트는 맨 위에 둡니다.
  const mine = projects();
  const ok = await saveOnLatest(() => {
    const latest = projects();
    if (latest !== mine) {
      const byId = new Map(latest.map(p => [p.id, p]));
      const kept = mine.filter(p => byId.has(p.id)).map(p => withHidden(byId.get(p.id), Boolean(p.hidden)));
      const mineIds = new Set(mine.map(p => p.id));
      state.files.projects.content = [...latest.filter(p => !mineIds.has(p.id)), ...kept];
    }
    return ['projects'];
  }, `프로젝트 ${describeListChanges().join('·')} 변경`);
  btn.disabled = false;
  if (!ok) { state.files.projects.content = mine; return; }
  state.savedProjects = JSON.stringify(projects());
  clearDirty('projects');
  renderProjects();
}

function revertProjects() {
  stageProjects(JSON.parse(state.savedProjects));
}

// 프로젝트 내용을 바꾸고 바로 저장합니다(편집기 저장·삭제). 실패하면 화면을 원래대로 되돌립니다.
// change 는 목록을 받아 바뀐 목록을 돌려줍니다. 저장이 겹치면 최신 목록에 다시 적용합니다.
async function commitProjects(change, message) {
  const before = projects();
  let base = before;
  const ok = await saveOnLatest(() => {
    if (projects() !== before) base = projects(); // 최신 내용을 새로 받아 온 경우
    state.files.projects.content = change(base);
    return ['projects'];
  }, message);
  if (ok) {
    state.savedProjects = JSON.stringify(projects());
    clearDirty('projects');
  } else {
    state.files.projects.content = before;
  }
  renderProjects();
  return ok;
}

function reorder(from, to) {
  const items = [...projects()];
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  return items;
}

function toggleHidden(i) {
  stageProjects(projects().map((p, idx) => (idx === i ? withHidden(p, !p.hidden) : p)));
}

// hidden 은 숨길 때만 적습니다. 공개 프로젝트의 데이터는 예전 모양 그대로 둡니다.
function withHidden(p, hidden) {
  const next = { ...p };
  if (hidden) next.hidden = true;
  else delete next.hidden;
  return next;
}

// 갤러리의 끌어다 놓기가 쓰는 표시
const clearDropMarks = () => document.querySelectorAll('.drop-before, .drop-after')
  .forEach(el => el.classList.remove('drop-before', 'drop-after'));
const dropsAfter = e => {
  const rect = e.currentTarget.getBoundingClientRect();
  return e.clientY > rect.top + rect.height / 2;
};

// 카드 끌어서 순서 바꾸기.
// 잡은 카드는 떠서 커서를 따라오고, 지나친 카드들은 그 자리만큼 밀려납니다.
// 마우스는 카드 어디든, 터치는 손잡이만 잡습니다(카드 위에서 화면을 넘길 수 있어야 해서).
let sort = null;

function rowPointerDown(e) {
  if (e.button !== 0 || sort) return;
  if (e.target.closest('.row-actions')) return;
  if (e.pointerType !== 'mouse' && !e.target.closest('.grip')) return;
  sort = { row: e.currentTarget, startY: e.clientY, lastY: e.clientY, active: false };
  window.addEventListener('pointermove', sortMove);
  window.addEventListener('pointerup', sortEnd);
  window.addEventListener('pointercancel', sortEnd);
}

function sortStart() {
  const rows = [...$('project-list').children];
  const from = rows.indexOf(sort.row);
  const rects = rows.map(r => r.getBoundingClientRect());
  const gap = rects.length > 1 ? rects[1].top - rects[0].bottom : 0;
  Object.assign(sort, { active: true, rows, rects, from, to: from, step: rects[from].height + gap, scroll0: window.scrollY });
  sort.row.classList.add('is-lifted');
  document.body.classList.add('is-sorting');
  window.addEventListener('scroll', sortUpdate, { passive: true });
  sort.raf = requestAnimationFrame(sortAutoScroll);
}

function sortMove(e) {
  sort.lastY = e.clientY;
  if (!sort.active) {
    if (Math.abs(e.clientY - sort.startY) < 5) return; // 그냥 누른 것과 구분
    sortStart();
  }
  e.preventDefault();
  sortUpdate();
}

function sortUpdate() {
  const { row, rows, rects, from, step } = sort;
  const dy = sort.lastY - sort.startY + window.scrollY - sort.scroll0;
  row.style.transform = `translateY(${dy}px) scale(1.01)`;
  const center = rects[from].top + rects[from].height / 2 + dy;
  let to = from;
  rows.forEach((r, i) => {
    if (i === from) return;
    const mid = rects[i].top + rects[i].height / 2;
    let shift = 0;
    if (i > from && center > mid) { shift = -step; to = Math.max(to, i); }
    if (i < from && center < mid) { shift = step; to = Math.min(to, i); }
    r.style.transform = shift ? `translateY(${shift}px)` : '';
  });
  sort.to = to;
}

// 화면 위아래 끝 가까이로 끌면 목록을 넘깁니다
function sortAutoScroll() {
  if (!sort || !sort.active) return;
  const edge = 96;
  const top = (document.querySelector('#tab-projects .page-head')?.getBoundingClientRect().bottom || 0) + edge / 2;
  if (sort.lastY < top) window.scrollBy(0, -10);
  else if (sort.lastY > window.innerHeight - edge) window.scrollBy(0, 10);
  sort.raf = requestAnimationFrame(sortAutoScroll);
}

function sortEnd() {
  window.removeEventListener('pointermove', sortMove);
  window.removeEventListener('pointerup', sortEnd);
  window.removeEventListener('pointercancel', sortEnd);
  const s = sort;
  if (!s.active) { sort = null; return; }
  window.removeEventListener('scroll', sortUpdate);
  cancelAnimationFrame(s.raf);
  s.active = false;

  // 끌고 난 뒤의 클릭이 편집 화면을 열지 않게 한 번 막습니다
  const swallow = ev => { ev.stopPropagation(); ev.preventDefault(); };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);

  // 놓은 카드가 제 자리로 들어간 다음 실제 순서를 바꿉니다
  const { row, rects, from, to } = s;
  const settle = to > from ? rects[to].bottom - rects[from].bottom : rects[to].top - rects[from].top;
  row.classList.add('is-settling');
  row.style.transform = `translateY(${settle}px)`;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    document.body.classList.remove('is-sorting');
    sort = null;
    if (to !== from) stageProjects(reorder(from, to));
    else { row.classList.remove('is-lifted', 'is-settling'); row.style.transform = ''; }
  };
  row.addEventListener('transitionend', finish, { once: true });
  setTimeout(finish, 260);
}

// ── 프로젝트 편집기 ───────────────────────────
const PROJECT_FIELDS = {
  'p-title': p => p.title, 'p-year': p => p.year, 'p-location': p => p.location,
  'p-description': p => p.description, 'p-client': p => p.specs?.client,
  'p-area': p => onlyNumber(p.specs?.area), 'p-usage': p => p.specs?.usage,
  'p-structure': p => p.specs?.structure, 'p-materials': p => p.specs?.materials,
};

// 면적은 숫자만 받고, 단위는 화면에 늘 보이게 둡니다. 저장할 때 "280㎡"처럼 붙입니다.
const AREA_UNIT = '㎡';
function onlyNumber(text) {
  const [whole, ...rest] = String(text || '').replace(/[^0-9.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('')}` : whole;
}

function openEditor(index, p) {
  const isNew = index === '';
  $('p-index').value = index;
  Object.entries(PROJECT_FIELDS).forEach(([id, get]) => { $(id).value = get(p) || ''; });
  $('p-category').value = p.category || 'Commercial';
  document.querySelector(`[name="p-visibility"][value="${p.hidden ? 'hidden' : 'public'}"]`).checked = true;
  setImage('main', p.image);
  setImage('thumb', autoThumb(p) ? '' : p.thumbnail);
  renderGalleryList(p.gallery || []);

  const view = $('editor-view');
  view.hidden = isNew || p.hidden || !siteBase();
  if (!view.hidden) view.href = `${siteBase()}/project-detail.html?id=${encodeURIComponent(p.id)}`;
  $('editor-danger').hidden = isNew;

  setEditorDirty(false);
  refreshEditorSummary();
  $('project-editor').classList.add('open');
  $('project-editor').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  if (isNew) $('p-title').focus();
}

function openNewProject() { openEditor('', {}); }
function openEditProject(i) { openEditor(i, projects()[i]); }

function setEditorDirty(on) {
  state.editorDirty = on;
  $('editor-state').textContent = on ? '저장하지 않은 변경이 있어요' : '';
}
function markEditorDirty() { setEditorDirty(true); refreshEditorSummary(); }
$('project-editor').addEventListener('input', markEditorDirty);

// 고친 내용이 있으면 닫기 전에 한 번 묻습니다.
async function closeEditor(force = false) {
  if (!force && state.editorDirty && !await ask({
    title: '저장하지 않고 나갈까요?',
    msg: '이 프로젝트에서 고친 내용이 사라져요.',
    ok: '나가기',
  })) return;
  setEditorDirty(false);
  $('project-editor').classList.remove('open');
  document.body.style.overflow = '';
}

const val = id => $(id).value.trim();
const slug = text => text.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9가-힣-]/g, '');

// 썸네일이 따로 고른 사진이 아니라 대표 이미지에서 자동으로 채워진 값인지
const autoThumb = p => Boolean(p.thumbnail && p.image)
  && (p.thumbnail === p.image || p.thumbnail === p.image.replace(/w=1920/, 'w=800'));

function buildProjectFromForm(existing = {}) {
  const title = val('p-title');
  const image = val('p-image');
  const specs = {
    client: val('p-client'), area: val('p-area') && val('p-area') + AREA_UNIT, usage: val('p-usage'),
    structure: val('p-structure'), materials: val('p-materials'),
  };
  if (!specs.client) delete specs.client;
  const hidden = document.querySelector('[name="p-visibility"]:checked').value === 'hidden';
  return withHidden({
    ...existing,
    // 주소가 바뀌지 않도록 기존 id 는 그대로 둡니다
    id: existing.id || (slug(title) || 'project') + '-' + Date.now() % 10000,
    title,
    location: val('p-location'),
    year: val('p-year'),
    category: $('p-category').value,
    image,
    // 썸네일을 비워 두면 사이트가 대표 이미지를 대신 씁니다. 대표 이미지를 바꾸면 목록 사진도 따라 바뀝니다.
    // (예전에 대표 이미지에서 자동으로 만들어 둔 값은, 대표 이미지가 그대로인 동안만 남겨 둡니다)
    thumbnail: val('p-thumbnail') || (autoThumb(existing) && image === existing.image ? existing.thumbnail : ''),
    description: val('p-description'),
    specs,
    gallery: getGalleryItems(),
  }, hidden);
}

// 완공 연도: 2024 또는 2024.05
const YEAR = /^\d{4}(\.(0?[1-9]|1[0-2]))?$/;

async function saveProject() {
  const title = val('p-title');
  if (!title) { toast('제목을 입력해 주세요', 'error'); $('p-title').focus(); return; }

  const year = val('p-year');
  if (year && !YEAR.test(year)) {
    toast('완공 연도는 2024 또는 2024.05처럼 적어 주세요', 'error');
    $('p-year').focus();
    return;
  }

  const indexVal = $('p-index').value;
  const mine = buildProjectFromForm(indexVal === '' ? {} : projects()[parseInt(indexVal, 10)]);
  // 자리(번호)가 아니라 id 로 찾아 바꿉니다. 그 사이 목록이 달라졌어도 같은 프로젝트를 고칩니다.
  const change = list => (list.some(p => p.id === mine.id)
    ? list.map(p => (p.id === mine.id ? mine : p))
    : [mine, ...list]);

  const btn = $('project-save-btn');
  btn.disabled = true;
  const ok = await commitProjects(change, indexVal === '' ? `새 프로젝트 추가: ${title}` : `프로젝트 수정: ${title}`);
  btn.disabled = false;
  if (ok) closeEditor(true); // 실패하면 편집기를 그대로 두어 입력한 내용을 잃지 않게 합니다
}

async function confirmDeleteProject() {
  const i = parseInt($('p-index').value, 10);
  const id = projects()[i]?.id;
  const name = projects()[i]?.title || '이 프로젝트';
  if (!await ask({
    title: '프로젝트를 삭제할까요?',
    msg: `“${name}”이(가) 사이트와 관리자 화면에서 모두 사라져요. 여기서는 되돌릴 수 없어요.`,
    ok: '삭제',
    danger: true,
  })) return;
  closeEditor(true);
  commitProjects(list => list.filter(p => p.id !== id), `프로젝트 삭제: ${name}`);
}

// ── 이미지 올리기 ─────────────────────────────
function handleDragOver(e) {
  e.preventDefault();
  e.currentTarget.classList.add('dragover');
}
function handleDragLeave(e) {
  e.currentTarget.classList.remove('dragover');
}
function handleDrop(e, target) {
  e.preventDefault();
  e.currentTarget.classList.remove('dragover');
  const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
  if (files.length) processImageFiles(files, target);
}
function handleFileSelect(e, target) {
  const files = [...e.target.files];
  if (files.length) processImageFiles(files, target);
  e.target.value = '';
}

function getUploadFolder(target) {
  if (target === 'kv' || target === 'about') return target;
  return slug(val('p-title')) || 'misc';
}

// 올린 사진을 어느 칸에 넣을지
function placeUpload(target, path) {
  if (target === 'gallery') { addGalleryItem(path, galleryInsertBefore); markEditorDirty(); return; }
  setImage(target, path);
  IMAGE_FIELDS[target].dirty();
}

async function processImageFiles(files, target) {
  const progressEl = $(`${target}-upload-progress`);
  const textEl     = $(`${target}-upload-text`);
  progressEl.classList.add('show');
  const folder = getUploadFolder(target);
  // 한 장만 받는 칸에 여러 장을 놓으면 첫 장만 씁니다
  const list = target === 'gallery' ? files : files.slice(0, 1);

  for (let i = 0; i < list.length; i++) {
    textEl.textContent = list.length > 1 ? `올리는 중… ${i + 1}/${list.length}` : '올리는 중…';
    try {
      placeUpload(target, await uploadImage(list[i], folder));
    } catch (e) {
      toast(`“${list[i].name}”을(를) 올리지 못했어요: ${e.message}`, 'error');
    }
  }
  progressEl.classList.remove('show');
  galleryInsertBefore = null;
}

// 사진을 줄여서 서버에 맡기고, 저장할 때 쓸 경로를 돌려줍니다.
// 이 시점에는 아직 사이트에 반영되지 않습니다. 저장을 눌러야 함께 올라갑니다.
async function uploadImage(file, folder) {
  const dataUrl  = await compressImage(file, 1920, 0.85);
  const { sha }  = await api('/api/upload', { method: 'POST', body: { data: dataUrl.split(',')[1] } });
  const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpeg`;
  const path     = `images/uploads/${folder}/${filename}`;
  state.pending.set(path, { sha, preview: dataUrl, saved: false });
  return path;
}

function compressImage(file, maxWidth, quality) {
  return new Promise((resolve, reject) => {
    const unreadable = () => reject(new Error('사진 파일을 열지 못했어요. JPG나 PNG로 올려 주세요.'));
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const scale  = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width  = Math.round(img.width  * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; // 투명 배경 PNG가 검게 바뀌지 않도록
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = unreadable;
      img.src = e.target.result;
    };
    reader.onerror = unreadable;
    reader.readAsDataURL(file);
  });
}

// ── 갤러리 ────────────────────────────────────
// 사진과 글을 위에서 아래로 쌓습니다. 상세 페이지에 보이는 순서 그대로입니다.
// 블록 사이의 "+ 사진 / + 글"로 원하는 자리에 끼워 넣을 수 있습니다.
// 번호는 CSS 카운터가 매기므로, 순서를 바꿔도 따로 다시 그릴 필요가 없습니다.
function renderGalleryList(items) {
  $('gallery-list').innerHTML = '';
  items.forEach(item => {
    if (typeof item === 'string') addGalleryItem(item);
    else if (item.type === 'text') addTextBlock(item.heading, item.body, null, item.layout, item);
    else addGalleryItem(item.url || '', null, item.layout, item.url2 || '');
  });
}

const blockButton = (name, label, handler) =>
  `<button type="button" class="icon-btn" onclick="${handler}" title="${label}" aria-label="${label}">${icon(name)}</button>`;
const blockInserter = `
    <div class="inserter">
      <button type="button" onclick="insertPhotosBefore(this)">${icon('plus')}사진</button>
      <button type="button" onclick="insertTextBefore(this)">${icon('plus')}글</button>
    </div>`;
const blockSide = `<span class="block-side"><span class="grip" title="끌어서 순서 바꾸기">${icon('grip')}</span><span class="no"></span></span>`;
const blockControls = `
      <span class="block-controls">
        ${blockButton('arrow-up', '위로', 'moveGalleryItem(this, -1)')}
        ${blockButton('arrow-down', '아래로', 'moveGalleryItem(this, 1)')}
        ${blockButton('x', '빼기', 'removeGalleryItem(this)')}
      </span>`;

// 블록 하나가 상세 페이지의 한 줄입니다. 블록마다 배치를 고르고, 값은 저장되는 layout 그대로입니다(빈 값이 기본인 한 단).
const LAYOUTS = {
  image: [['', '한 단'], ['pair', '두 단']],
  text:  [['', '한 단'], ['cols', '두 단']],
};
// 배치마다 권장 사진 크기와 놓이는 방식. 사이트의 갤러리 폭(최대 760px, 두 단은 한 칸 368px)의 두 배를 기준으로 잡았습니다.
const LAYOUT_HINTS = {
  image: {
    '':   '권장 1600×1067 (가로 3:2). 세로 길이는 자유예요',
    pair: '사진 2장이 한 줄에 나란히 놓여요. 장당 권장 1080×1350 (세로 4:5). 다른 비율은 가운데 기준으로 잘려요',
  },
  text: {
    '':    '',
    cols: '1단과 2단이 한 줄에 나란히 놓여요. 비율은 사이트에서 두 단의 너비예요',
  },
};
// 글 두 단의 컬럼 너비 비율. 빈 값이 기본(같은 너비)입니다.
const RATIOS = [['', '1 : 1'], ['1:2', '1 : 2'], ['2:1', '2 : 1']]; // 1단 : 2단. 편집 화면의 칸 너비는 바뀌지 않고 사이트에만 적용됩니다
const ratioPick = current => `
        <span class="layout-pick ratio-pick" role="group" aria-label="컬럼 비율"><span class="pick-label">비율</span>${RATIOS.map(([value, label]) =>
          `<button type="button" data-ratio="${value}" aria-pressed="${value === current}" onclick="setBlockRatio(this)">${label}</button>`).join('')}</span>`;
function setBlockRatio(btn) {
  btn.closest('.gallery-item').dataset.ratio = btn.dataset.ratio;
  btn.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn));
  markEditorDirty();
}

const knownLayout = (kind, layout) => (LAYOUTS[kind].some(([v]) => v === layout) ? layout : '');
const layoutPick = (kind, current) => `
        <span class="layout-pick" role="group" aria-label="배치">${LAYOUTS[kind].map(([value, label]) =>
          `<button type="button" data-layout="${value}" aria-pressed="${value === current}" onclick="setBlockLayout(this, '${kind}')">${label}</button>`).join('')}</span>
        <span class="layout-hint">${LAYOUT_HINTS[kind][current]}</span>`;

function setBlockLayout(btn, kind) {
  const item = btn.closest('.gallery-item');
  item.dataset.layout = btn.dataset.layout;
  item.querySelector('.layout-hint').textContent = LAYOUT_HINTS[kind][btn.dataset.layout];
  btn.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn));
  markEditorDirty();
}

// before 를 주면 그 블록 앞에, 없으면 맨 끝에 넣습니다.
function placeBlock(div, before) {
  attachGalleryDrag(div);
  $('gallery-list').insertBefore(div, before || null);
}

// 사진은 파일로만 넣습니다. 주소는 저장할 때 쓰려고 블록 안에 보이지 않게 들고 있습니다.
// 칸을 누르면 그 자리의 사진을 넣거나 바꿉니다. 둘째 칸은 두 단일 때만 보입니다.
const photoSlot = (n, url) => `
        <button type="button" class="block-image" data-slot="${n}" onclick="pickSlotPhoto(this)" title="사진 넣기 · 바꾸기" aria-label="${n === 1 ? '첫째' : '둘째'} 사진 넣기 · 바꾸기">
          <img src="${escHtml(imgSrc(url))}" alt="" onerror="this.removeAttribute('src')">${icon('plus')}
          <input type="hidden" class="gallery-url" value="${escHtml(url)}">
        </button>`;

function addGalleryItem(url, before = null, layout = '', url2 = '') {
  layout = knownLayout('image', layout);
  const div = document.createElement('div');
  div.className = 'gallery-item';
  div.dataset.layout = layout;
  div.innerHTML = `${blockInserter}
    <div class="block">
      ${blockSide}
      <span class="block-images">${photoSlot(1, url)}${photoSlot(2, url2)}</span>
      <div class="block-body">
        <span class="block-kind">사진</span>${layoutPick('image', layout)}
      </div>
      ${blockControls}
    </div>`;
  placeBlock(div, before);
}

// 블록 안의 사진 칸 하나를 채우거나 바꿉니다
let slotTarget = null;
function pickSlotPhoto(btn) {
  slotTarget = btn;
  $('gallery-slot-file').click();
}
async function handleSlotFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  const slot = slotTarget;
  slotTarget = null;
  if (!file || !slot) return;
  slot.classList.add('is-loading');
  try {
    const path = await uploadImage(file, getUploadFolder('gallery'));
    slot.querySelector('.gallery-url').value = path;
    slot.querySelector('img').src = imgSrc(path);
    markEditorDirty();
  } catch (err) {
    toast(`“${file.name}”을(를) 올리지 못했어요: ${err.message}`, 'error');
  }
  slot.classList.remove('is-loading');
}

// 글 한 덩이는 제목 아래 본문입니다. 둘째 덩이는 두 단일 때만 보입니다.
const textCol = (n, heading, body) => `
          <div class="text-col" data-col="${n}">
            <span class="col-label">${n}단</span>
            <input type="text" class="gallery-text-heading" value="${escHtml(heading)}" placeholder="글 제목 (없어도 돼요)" aria-label="${n === 1 ? '' : '둘째 '}글 제목">
            <textarea class="gallery-text-body" placeholder="본문" aria-label="${n === 1 ? '' : '둘째 '}글 본문" rows="3">${escHtml(body)}</textarea>
          </div>`;

function addTextBlock(heading = '', body = '', before = null, layout = '', more = {}) {
  layout = knownLayout('text', layout);
  const ratio = RATIOS.some(([v]) => v === more.ratio) ? more.ratio : '';
  const div = document.createElement('div');
  div.className = 'gallery-item gallery-item--text';
  div.dataset.layout = layout;
  div.dataset.ratio = ratio;
  div.innerHTML = `${blockInserter}
    <div class="block">
      ${blockSide}
      <div class="block-body">
        <span class="block-kind">글</span>
        <div class="text-cols">${textCol(1, heading, body)}${textCol(2, more.heading2 || '', more.body2 || '')}
        </div>
        <div class="block-picks">${layoutPick('text', layout)}${ratioPick(ratio)}</div>
      </div>
      ${blockControls}
    </div>`;
  placeBlock(div, before);
  if (!heading && !body) div.querySelector('.gallery-text-heading').focus();
}

// 블록 사이에 끼워 넣기
let galleryInsertBefore = null; // 사진을 고르는 동안 기억해 둘 자리
function insertPhotosBefore(btn) {
  galleryInsertBefore = btn.closest('.gallery-item');
  $('gallery-insert-file').click();
}
function insertTextBefore(btn) {
  addTextBlock('', '', btn.closest('.gallery-item'));
  markEditorDirty();
}

function removeGalleryItem(btn) {
  btn.closest('.gallery-item').remove();
  markEditorDirty();
}

function moveGalleryItem(btn, dir) {
  const item = btn.closest('.gallery-item');
  const sibling = dir < 0 ? item.previousElementSibling : item.nextElementSibling;
  if (!sibling) return;
  if (dir < 0) item.parentNode.insertBefore(item, sibling);
  else item.parentNode.insertBefore(sibling, item);
  markEditorDirty();
}

let galleryDragSrc = null;
function attachGalleryDrag(div) {
  // 손잡이를 잡았을 때만 끌리게 해서, 입력칸 안의 글자는 평소처럼 고를 수 있습니다.
  const grip = div.querySelector('.grip');
  grip.addEventListener('mousedown', () => { div.draggable = true; });
  grip.addEventListener('mouseup', () => { div.draggable = false; });
  div.addEventListener('dragstart', e => {
    galleryDragSrc = div;
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => div.classList.add('dragging'), 0);
  });
  div.addEventListener('dragend', () => {
    galleryDragSrc = null;
    div.draggable = false;
    div.classList.remove('dragging');
    clearDropMarks();
  });
  div.addEventListener('dragover', e => {
    if (!galleryDragSrc) return; // 파일을 끌어 올 때는 블록이 반응하지 않습니다
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearDropMarks();
    if (div !== galleryDragSrc) div.classList.add(dropsAfter(e) ? 'drop-after' : 'drop-before');
  });
  div.addEventListener('drop', e => {
    if (!galleryDragSrc || galleryDragSrc === div) return;
    e.preventDefault();
    $('gallery-list').insertBefore(galleryDragSrc, dropsAfter(e) ? div.nextSibling : div);
    clearDropMarks();
    markEditorDirty();
  });
}

function getGalleryItems() {
  return [...document.querySelectorAll('#gallery-list .gallery-item')].map(item => {
    // 기본 배치(한 단)는 적지 않아서, 예전에 저장한 데이터와 모양이 같습니다.
    const layout = item.dataset.layout ? { layout: item.dataset.layout } : {};
    if (item.classList.contains('gallery-item--text')) {
      // 두 단은 글 두 덩이. 한 덩이만 썼으면 한 단으로 저장해서 반쪽만 비어 보이지 않게 합니다.
      const cols = [...item.querySelectorAll('.text-col')].map(col => ({
        heading: col.querySelector('.gallery-text-heading').value.trim(),
        body:    col.querySelector('.gallery-text-body').value.trim(),
      })).filter(c => c.heading || c.body);
      const [a, b] = item.dataset.layout === 'cols' ? cols : cols.slice(0, 1);
      if (!a) return null;
      if (!b) return { type: 'text', heading: a.heading, body: a.body };
      const ratio = item.dataset.ratio ? { ratio: item.dataset.ratio } : {};
      return { type: 'text', heading: a.heading, body: a.body, heading2: b.heading, body2: b.body, layout: 'cols', ...ratio };
    }
    // 두 단은 사진 2장. 한 장만 넣었으면 한 단으로 저장해서 반쪽만 비어 보이지 않게 합니다.
    const [a, b] = [...item.querySelectorAll('.gallery-url')].map(i => i.value.trim());
    if (item.dataset.layout !== 'pair') return a ? { type: 'image', url: a } : null;
    if (a && b) return { type: 'image', url: a, url2: b, layout: 'pair' };
    return a || b ? { type: 'image', url: a || b } : null;
  }).filter(Boolean);
}

// ── 편집기 오른쪽: 목록 카드 미리보기와 채울 것 ──
// 입력할 때마다 다시 계산합니다. 목록의 "○○ 없음" 표시와 같은 기준입니다.
const CHECKS = [
  ['제목', () => val('p-title'), 'p-title'],
  ['대표 이미지', () => val('p-image') || val('p-thumbnail'), 'main'],
  ['완공 연도', () => val('p-year'), 'p-year'],
  ['설명', () => val('p-description'), 'p-description'],
  ['갤러리', () => getGalleryItems().length, 'gallery-drop-zone'],
];

function refreshEditorSummary() {
  const title = val('p-title');
  $('editor-title').textContent = title || ($('p-index').value === '' ? '새 프로젝트' : '(제목 없음)');

  // 썸네일을 따로 넣지 않았으면 사이트처럼 대표 이미지를 보여 줍니다.
  const thumb = document.querySelector('.image-field[data-target="thumb"]');
  const fallback = !val('p-thumbnail') && val('p-image');
  thumb.classList.toggle('is-fallback', Boolean(fallback));
  if (fallback) {
    const img = thumb.querySelector('img');
    img.hidden = false;
    img.src = imgSrc(fallback);
  } else {
    refreshImageField('thumb');
  }

  const results = CHECKS.map(([label, filled, target]) => ({ label, target, ok: Boolean(filled()) }));
  const left = results.filter(r => !r.ok).length;
  $('checks-title').textContent = left ? `채울 것 ${left}개` : '모두 채웠어요';
  $('checks').innerHTML = results.map(r => `
    <button type="button" class="check ${r.ok ? 'is-done' : ''}" onclick="focusField('${r.target}')">
      <span class="check-mark">${r.ok ? icon('check') : ''}</span>${r.label}${r.ok ? '' : '<span class="check-state">비어 있음</span>'}
    </button>`).join('');

  const hidden = document.querySelector('[name="p-visibility"]:checked').value === 'hidden';
  $('visibility-hint').textContent = hidden
    ? '관리자 화면에만 남아요. 사이트의 목록·상세·연혁에 나오지 않아요.'
    : '저장하면 1분쯤 뒤 사이트에 보여요.';
  const blocks = getGalleryItems();
  const photoBlocks = blocks.filter(b => b.type === 'image');
  const photos = photoBlocks.length + photoBlocks.filter(b => b.url2).length;
  $('gallery-count').textContent = blocks.length
    ? [photos && `사진 ${photos}`, blocks.length - photoBlocks.length && `글 ${blocks.length - photoBlocks.length}`].filter(Boolean).join(' · ')
    : '';
}

function focusField(target) {
  const el = $(target) || document.querySelector(`.image-field[data-target="${target}"]`);
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (el.matches('input, textarea')) el.focus({ preventScroll: true });
}

// ── 미리보기 ──────────────────────────────────
// 저장하기 전의 내용을 공개 사이트의 실제 상세 페이지에 넣어, 브라우저의 새 탭으로 보여 줍니다.
// 사이트 쪽(web/js/main.js)이 준비됐다고 알려 오면 지금 편집기에 있는 내용을 보내고,
// 그 뒤로는 편집기에서 고칠 때마다 열려 있는 탭에 다시 보냅니다.
function draftForPreview() {
  const i = $('p-index').value;
  const p = buildProjectFromForm(i === '' ? {} : projects()[parseInt(i, 10)]);
  // 아직 사이트에 없는 사진도 보이도록 주소를 바로 열 수 있는 것으로 바꿉니다
  return {
    ...p,
    image: imgSrc(p.image),
    thumbnail: imgSrc(p.thumbnail),
    gallery: p.gallery.map(g => (g.type === 'image'
      ? { ...g, url: imgSrc(g.url), ...(g.url2 ? { url2: imgSrc(g.url2) } : {}) } : g)),
  };
}

let previewWin = null;
const previewOpen = () => previewWin && !previewWin.closed;

function openPreview() {
  if (previewOpen()) { sendPreview(); previewWin.focus(); return; }
  previewWin = window.open(`${siteBase()}/project-detail.html?preview=1`, 'yrd-preview');
  if (!previewWin) toast('브라우저가 새 탭을 막았어요. 주소창의 팝업 허용을 눌러 주세요', 'error');
}

function sendPreview() {
  if (!previewOpen() || !$('project-editor').classList.contains('open')) return;
  previewWin.postMessage(
    { type: 'yrd-preview', project: draftForPreview() },
    new URL(siteBase(), location.href).origin,
  );
}

window.addEventListener('message', e => {
  if (!previewOpen() || e.source !== previewWin || e.data?.type !== 'yrd-preview-ready') return;
  sendPreview();
});

// 글자를 치거나 블록을 더하고 빼고 옮기면, 잠깐 기다렸다가 열려 있는 미리보기 탭에 보냅니다
let previewTimer = null;
function queuePreview() {
  if (!previewOpen()) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(sendPreview, 250);
}
$('project-editor').addEventListener('input', queuePreview);
$('project-editor').addEventListener('change', queuePreview);
new MutationObserver(queuePreview).observe($('project-editor'), {
  childList: true, subtree: true, attributes: true, attributeFilter: ['data-layout', 'data-ratio', 'src'],
});

// ── 확인 창 ───────────────────────────────────
// 눌러서 고른 답(true/false)을 돌려줍니다.
let answer = null;
function ask({ title, msg, ok, danger = false }) {
  $('confirm-title').textContent = title;
  $('confirm-msg').textContent = msg;
  const okBtn = $('confirm-ok');
  okBtn.textContent = ok;
  okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
  $('confirm-overlay').classList.add('open');
  $('confirm-cancel').focus();
  return new Promise(resolve => {
    answer = value => {
      answer = null;
      $('confirm-overlay').classList.remove('open');
      resolve(value);
    };
  });
}
$('confirm-ok').addEventListener('click', () => answer?.(true));
$('confirm-cancel').addEventListener('click', () => answer?.(false));

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && $('login-screen').style.display !== 'none') doLogin();
  if (e.key !== 'Escape') return;
  if (answer) answer(false);
  else if ($('project-editor').classList.contains('open')) closeEditor();
});

// ── 홈 화면 (메인배너 + 소개 문구) ────────────
// 사이트는 kv.json 에서 이미지가 있는 첫 항목을 보여 줍니다.
const kvItems = () => {
  const kv = state.files.kv.content;
  return Array.isArray(kv) ? kv : (kv ? [kv] : []);
};
const kvShownIndex = items => Math.max(0, items.findIndex(i => i.image));

function fillHome() {
  const items = kvItems();
  setImage('kv', (items[kvShownIndex(items)] || {}).image);
  $('home-lead').value = state.files.home.content.projectsBody || '';
  $('home-faq').innerHTML = '';
  (state.files.home.content.faq || []).forEach(f => addFaqItem(f, false));
  $('kv-loading').hidden = true;
  $('kv-form').hidden = false;
}

async function saveKV() {
  const image = val('kv-image');
  if (!image) { toast('메인배너 이미지를 넣어 주세요', 'error'); return; }
  // 보여 주는 항목의 이미지만 바꾸고, 나머지 항목과 문구는 그대로 둡니다.
  const items = [...kvItems()];
  const shown = kvShownIndex(items);
  items[shown] = { ...items[shown], image };
  state.files.kv.content   = items;
  state.files.home.content = { ...state.files.home.content, projectsBody: val('home-lead'), faq: getFaqItems() };
  if (await save(['kv', 'home'], '홈 화면 수정')) clearDirty('kv');
}

// 홈 맨 아래의 "자주 묻는 질문"
function addFaqItem(item = {}, changed = true) {
  const div = document.createElement('div');
  div.className = 'item';
  div.innerHTML = `
    <span class="no"></span>
    <div class="item-fields">
      <div class="field">
        <label>질문</label>
        <input type="text" data-field="title" value="${escHtml(item.title)}">
      </div>
      <div class="field">
        <label>답</label>
        <textarea data-field="body" rows="2">${escHtml(item.body)}</textarea>
      </div>
    </div>
    <div class="item-actions">
      <button type="button" class="icon-btn" title="위로" aria-label="위로" onclick="moveAboutItem(this, -1)">${icon('arrow-up')}</button>
      <button type="button" class="icon-btn" title="아래로" aria-label="아래로" onclick="moveAboutItem(this, 1)">${icon('arrow-down')}</button>
      <button type="button" class="icon-btn" title="빼기" aria-label="빼기" onclick="removeAboutItem(this)">${icon('x')}</button>
    </div>`;
  $('home-faq').appendChild(div);
  if (changed) { markDirty('kv'); div.querySelector('input').focus(); }
}

function getFaqItems() {
  return [...document.querySelectorAll('#home-faq .item')].map(div => ({
    title: div.querySelector('[data-field="title"]').value.trim(),
    body: div.querySelector('[data-field="body"]').value.trim(),
  })).filter(f => f.title && f.body);
}

// ── 연락처 ────────────────────────────────────
const CONTACT_FIELDS = ['phone', 'email', 'instagram', 'address', 'hours'];

$('c-address').addEventListener('input', () => refreshMapLink());

function fillContact() {
  const content = state.files.contact.content;
  CONTACT_FIELDS.forEach(f => { $(`c-${f}`).value = content[f] || ''; });
  $('contact-loading').hidden = true;
  $('contact-form').hidden = false;
  refreshMapLink();
}

// 적은 주소가 지도에서 제대로 찾아지는지 눌러서 확인하는 링크
function refreshMapLink() {
  const address = val('c-address');
  $('c-map-link').hidden = !address;
  $('c-map-link').href = `https://map.naver.com/p/search/${encodeURIComponent(address)}`;
}

// 회사 정보 관리의 저장: 바뀐 파일만 골라 한 번에 저장합니다(저장 한 번 = 사이트 배포 한 번).
async function saveCompany() {
  const image = val('kv-image');
  if (!image) { toast('메인배너 이미지를 넣어 주세요', 'error'); return; }
  const email = val('c-email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    toast('이메일 주소를 다시 확인해 주세요', 'error');
    $('c-email').focus();
    return;
  }
  // 반만 쓴 항목은 저장할 때 빠지므로, 말없이 사라지지 않게 먼저 알려 줍니다.
  const half = halfFilled('#home-faq', ['title', 'body'], '자주 묻는 질문은 질문과 답을 모두 적어 주세요')
    || halfFilled('#a-people', ['name'], '사람 카드에 이름을 적어 주세요')
    || halfFilled('#a-values', ['label', 'title'], '이름과 제목을 모두 적어 주세요')
    || halfFilled('#a-history', ['year', 'title'], '연혁은 연도(또는 매체 이름)와 제목을 모두 적어 주세요')
    || badLink('#a-history');
  if (half) return;

  const before = {};
  const ok = await saveOnLatest(() => {
    // 메인배너는 보여 주는 항목의 이미지만 바꾸고, 나머지 항목은 그대로 둡니다.
    const kv = [...kvItems()];
    const shown = kvShownIndex(kv);
    kv[shown] = { ...kv[shown], image };
    const next = {
      kv,
      home: { ...state.files.home.content, projectsBody: val('home-lead'), faq: getFaqItems() },
      about: { ...state.files.about.content, historyTitle: val('a-historyTitle'), history: getAboutItems('history'), peopleTitle: val('a-peopleTitle'), peopleBody: val('a-peopleBody'), people: getAboutItems('people'), values: getAboutItems('values') },
      contact: Object.fromEntries(CONTACT_FIELDS.map(f => [f, val(`c-${f}`)])),
    };
    const changed = Object.keys(next).filter(name => JSON.stringify(next[name]) !== JSON.stringify(state.files[name].content));
    changed.forEach(name => { before[name] = state.files[name].content; state.files[name].content = next[name]; });
    return changed;
  }, '회사 정보 수정');
  if (ok === 'none') { clearDirty('contact'); toast('바뀐 내용이 없어요'); return; }
  if (ok) clearDirty('contact');
  else Object.keys(before).forEach(name => { state.files[name].content = before[name]; }); // 실패하면 다시 저장할 수 있게 되돌립니다
}

// 무언가 적었는데 꼭 필요한 칸이 빈 항목을 찾아 그 칸으로 데려갑니다. 찾으면 true.
function halfFilled(list, required, message) {
  for (const item of document.querySelectorAll(`${list} .item`)) {
    const fields = [...item.querySelectorAll('[data-field]')];
    if (!fields.some(f => f.value.trim())) continue; // 통째로 빈 항목은 그냥 뺍니다
    const empty = fields.find(f => required.includes(f.dataset.field) && !f.value.trim());
    if (!empty) continue;
    toast(message, 'error');
    empty.scrollIntoView({ block: 'center', behavior: 'smooth' });
    empty.focus({ preventScroll: true });
    return true;
  }
  return false;
}

// 링크 칸에 http로 시작하지 않는 주소가 있으면 그 칸으로 데려갑니다. 찾으면 true.
function badLink(list) {
  const field = [...document.querySelectorAll(`${list} [data-field="link"]`)]
    .find(f => f.value.trim() && !/^https?:\/\//.test(f.value.trim()));
  if (!field) return false;
  toast('링크는 https:// 로 시작하는 주소를 붙여 넣어 주세요', 'error');
  field.scrollIntoView({ block: 'center', behavior: 'smooth' });
  field.focus({ preventScroll: true });
  return true;
}

// ── 회사 소개 ─────────────────────────────────
const ABOUT_FIELDS = ['headline', 'tagline', 'historyTitle', 'peopleTitle', 'peopleBody'];

function fillAbout() {
  const content = state.files.about.content;
  ABOUT_FIELDS.forEach(f => { $(`a-${f}`).value = content[f] || ''; });
  setImage('about', content.image);
  renderAboutItems('principles', content.principles || []);
  renderAboutItems('history', content.history || []);
  renderAboutItems('people', content.people || []);
  renderAboutItems('values', content.values || []);
  $('about-loading').hidden = true;
  $('about-form').hidden = false;
}

function renderAboutItems(type, items) {
  $(`a-${type}`).innerHTML = '';
  items.forEach(item => addAboutItem(type, item, false));
}

function addAboutItem(type, item = {}, changed = true) {
  const div = document.createElement('div');
  div.className = 'item';
  const imageField = ['people', 'principles'].includes(type) ? `
      <div class="field">
        <label>사진</label>
        <div class="inline-upload">
          <span class="thumb"><img src="${escHtml(imgSrc(item.image))}" alt="" onerror="this.removeAttribute('src')"></span>
          <input type="text" data-field="image" placeholder="이미지 주소" aria-label="이미지 주소" value="${escHtml(item.image)}"
                 oninput="this.closest('.inline-upload').querySelector('img').src = imgSrc(this.value.trim())">
          <label class="btn btn-secondary btn-sm">사진 올리기
            <input type="file" accept="image/*" hidden onchange="uploadInline(this)">
          </label>
        </div>
      </div>` : '';
  const yearField = type === 'history' ? `
      <div class="field field--short">
        <label>연도 또는 매체</label>
        <input type="text" data-field="year" placeholder="2015" value="${escHtml(item.year)}">
      </div>` : '';
  const field = (name, label, placeholder = '') => `
      <div class="field">
        <label>${label}</label>
        <input type="text" data-field="${name}" placeholder="${placeholder}" value="${escHtml(item[name])}">
      </div>`;
  const textFields = {
    people: () => field('name', '이름') + `${field('role', '직함', '공간 디자이너')}
      <div class="field">
        <label>소개 글 <span class="req">본인이 말하듯 한두 문장</span></label>
        <textarea data-field="body" rows="3">${escHtml(item.body)}</textarea>
      </div>`,
    values: () => field('label', '이름', '비전') + `${field('title', '제목')}
      <div class="field">
        <label>설명</label>
        <textarea data-field="body" rows="3">${escHtml(item.body)}</textarea>
      </div>`,
    history: () => field('title', '제목') + field('body', '덧붙일 말 (없어도 돼요)') + field('link', '링크 (없어도 돼요)', 'https://'),
    principles: () => `${field('title', '제목')}
      <div class="field">
        <label>설명</label>
        <textarea data-field="body" rows="2">${escHtml(item.body)}</textarea>
      </div>`,
  }[type]();
  div.innerHTML = `
    <span class="no"></span>
    <div class="item-fields">
      ${yearField}${imageField}${textFields}
    </div>
    <div class="item-actions">
      <button type="button" class="icon-btn" title="위로" aria-label="위로" onclick="moveAboutItem(this, -1)">${icon('arrow-up')}</button>
      <button type="button" class="icon-btn" title="아래로" aria-label="아래로" onclick="moveAboutItem(this, 1)">${icon('arrow-down')}</button>
      <button type="button" class="icon-btn" title="빼기" aria-label="빼기" onclick="removeAboutItem(this)">${icon('x')}</button>
    </div>`;
  $(`a-${type}`).appendChild(div);
  if (changed) { markDirty('about'); div.querySelector('input[type="text"]').focus(); }
}

// "우리가 일하는 방식" 항목 안의 사진 올리기
async function uploadInline(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const wrap  = input.closest('.inline-upload');
  const label = input.closest('label');
  label.classList.add('is-busy');
  try {
    const path = await uploadImage(file, 'about');
    wrap.querySelector('[data-field="image"]').value = path;
    wrap.querySelector('img').src = imgSrc(path);
    markDirty('about');
  } catch (e) {
    toast('사진을 올리지 못했어요: ' + e.message, 'error');
  } finally {
    label.classList.remove('is-busy');
  }
}

// 항목이 들어 있는 탭을 찾아 저장 안 한 변경으로 표시합니다(회사 소개, 홈 화면이 함께 씁니다).
const markItemDirty = el => markDirty(el.closest('.tab-panel').id.replace('tab-', ''));

function removeAboutItem(btn) {
  const panel = btn.closest('.tab-panel');
  btn.closest('.item').remove();
  markItemDirty(panel);
}

function moveAboutItem(btn, dir) {
  const item = btn.closest('.item');
  const sibling = dir < 0 ? item.previousElementSibling : item.nextElementSibling;
  if (!sibling) return;
  if (dir < 0) item.parentNode.insertBefore(item, sibling);
  else item.parentNode.insertBefore(sibling, item);
  markItemDirty(item);
}

function getAboutItems(type) {
  return [...document.querySelectorAll(`#a-${type} .item`)].map(div => {
    const item = {};
    div.querySelectorAll('[data-field]').forEach(f => { item[f.dataset.field] = f.value.trim(); });
    return item;
  }).filter(item => item.title || item.body || item.name);
}

async function saveAbout() {
  state.files.about.content = {
    ...state.files.about.content,
    headline:     val('a-headline'),
    tagline:      val('a-tagline'),
    values:       getAboutItems('values'),
    image:        val('a-image'),
    principles:   getAboutItems('principles'),
    historyTitle: val('a-historyTitle'),
    history:      getAboutItems('history'),
    peopleTitle:  val('a-peopleTitle'),
    peopleBody:   val('a-peopleBody'),
    people:       getAboutItems('people'),
  };
  if (await save(['about'], '회사 소개 수정')) clearDirty('about');
}

// ── 탭 ────────────────────────────────────────
function switchTab(name) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  window.scrollTo(0, 0);
  if (name === 'stats' && !stats.data) loadStats();
  if (name === 'inquiries') loadInquiries();
}

// ── 문의 ──────────────────────────────────────
// 사이트의 문의하기 창에서 들어온 내용입니다. 저장소가 아니라 별도 보관함에 있어서 저장·배포와는 상관이 없습니다.
const inquiries = { ready: true, mailReady: false, items: null, filter: 'new', drafts: {}, sending: '' };
const INQUIRY_FILTERS = [
  ['new', '새 문의', i => !i.done],
  ['done', '확인함', i => i.done],
  ['all', '전체', () => true],
];
const inquiryTime = iso => new Date(iso).toLocaleString('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

async function loadInquiries() {
  const body = $('inquiries-body');
  try {
    Object.assign(inquiries, await api('/api/inquiries'));
    renderInquiries();
  } catch (e) {
    $('inquiry-filters').hidden = true;
    body.innerHTML = `<div class="empty-state"><h3>문의를 불러오지 못했어요</h3><p>${escHtml(e.message)}</p></div>`;
  }
}

function setInquiryFilter(name) {
  inquiries.filter = name;
  renderInquiries();
}

function inquiryCard(i) {
  // 프로젝트 이름이 바뀌었으면 지금 이름을, 지워졌으면 문의할 때의 이름을 보여 줍니다.
  const project = projects().find(p => p.id === i.projectId);
  const title = project ? project.title : i.projectTitle;
  const link = project && !project.hidden
    ? `<a href="${escHtml(`${siteBase()}/project-detail.html?id=${encodeURIComponent(i.projectId)}`)}" target="_blank" rel="noopener">${escHtml(title)}</a>`
    : escHtml(title || '프로젝트 정보 없음');
  const href = i.contact.includes('@') ? `mailto:${i.contact}` : `tel:${i.contact.replace(/[^\d+]/g, '')}`;
  return `
    <article class="card inquiry-card${i.done ? ' is-done' : ''}">
      <p class="inquiry-from">${link}<span>${inquiryTime(i.createdAt)}</span></p>
      <h2 class="inquiry-name">${escHtml(i.name)} <a href="${escHtml(href)}">${escHtml(i.contact)}</a></h2>
      <p class="inquiry-message">${escHtml(i.message)}</p>
      ${(i.replies || []).map(r => `
      <div class="inquiry-reply"><p class="hint">보낸 답장 · ${inquiryTime(r.sentAt)}</p><p>${escHtml(r.message)}</p></div>`).join('')}
      ${replyForm(i)}
      <div class="inquiry-actions">
        <button class="btn btn-sm btn-secondary" onclick="toggleInquiry('${escHtml(i.id)}')">${i.done ? '새 문의로 되돌리기' : '확인함으로 표시'}</button>
        <button class="btn btn-sm btn-quiet" onclick="deleteInquiry('${escHtml(i.id)}')">삭제</button>
      </div>
    </article>`;
}

// 답장 칸. 메일로 남긴 문의에만 나옵니다. 쓰던 글은 목록을 새로 그려도 남습니다.
function replyForm(i) {
  if (!i.contact.includes('@')) return '<p class="hint inquiry-nomail">전화번호로 남긴 문의라 메일 대신 전화나 문자로 답해 주세요.</p>';
  const sending = inquiries.sending === i.id;
  return `
      <div class="inquiry-write">
        <textarea rows="4" maxlength="5000" aria-label="${escHtml(i.name)} 님에게 답장" placeholder="${escHtml(i.name)} 님에게 답장을 써 주세요"
          oninput="inquiries.drafts['${escHtml(i.id)}'] = this.value"${sending ? ' disabled' : ''}>${escHtml(inquiries.drafts[i.id])}</textarea>
        <div class="inquiry-send">
          <span class="hint">${inquiries.mailReady ? '받은 문의 내용이 답장 아래에 함께 담겨요' : '메일이 아직 연결되지 않아 쓰시는 메일 앱으로 열려요'}</span>
          <button class="btn btn-sm btn-primary" onclick="sendReply('${escHtml(i.id)}')"${sending ? ' disabled' : ''}>${sending ? '보내는 중…' : '답장 보내기'}</button>
        </div>
      </div>`;
}

async function sendReply(id) {
  const item = inquiries.items.find(i => i.id === id);
  const message = (inquiries.drafts[id] || '').trim();
  if (!item || inquiries.sending) return;
  if (!message) { toast('답장 내용을 입력해 주세요', 'error'); return; }

  if (!inquiries.mailReady) {
    const body = `${message}\n\n----------\n${inquiryTime(item.createdAt)}에 남겨주신 문의\n${item.projectTitle}\n\n${item.message}`;
    const subject = `[여름디자인] ${item.projectTitle ? `${item.projectTitle} ` : ''}문의에 답변드립니다`;
    window.location.href = `mailto:${encodeURIComponent(item.contact)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return;
  }

  inquiries.sending = id;
  renderInquiries();
  try {
    const res = await api('/api/reply', { method: 'POST', body: { id, message } });
    Object.assign(item, res.item);
    delete inquiries.drafts[id];
    toast(res.recorded ? '답장을 보냈어요' : '답장은 보냈지만 기록하지 못했어요. 다시 보내지 마세요', res.recorded ? 'success' : 'error');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    inquiries.sending = '';
    renderInquiries();
  }
}

function renderInquiries() {
  const { ready, items, filter } = inquiries;
  const fresh = items.filter(i => !i.done).length;
  $('inquiry-count').textContent = fresh;
  $('inquiry-count').hidden = !fresh;
  $('inquiry-filters').hidden = !items.length;
  $('inquiry-filters').innerHTML = INQUIRY_FILTERS.map(([key, label, test]) => `
    <button class="segment${key === filter ? ' active' : ''}" aria-pressed="${key === filter}" onclick="setInquiryFilter('${key}')">${label} ${items.filter(test).length}</button>`).join('');

  const list = items.filter(INQUIRY_FILTERS.find(([key]) => key === filter)[2]);
  $('inquiries-body').innerHTML = !ready
    ? '<div class="empty-state"><h3>문의 보관함이 아직 연결되지 않았어요</h3><p>Vercel에서 저장 공간을 연결하면 문의가 여기에 쌓여요. 방법은 README에 있어요.</p></div>'
    : list.length
      ? `<div class="stack">${list.map(inquiryCard).join('')}</div>`
      : `<div class="empty-state"><h3>${items.length ? '여기에 해당하는 문의가 없어요' : '아직 들어온 문의가 없어요'}</h3></div>`;
}

async function toggleInquiry(id) {
  const item = inquiries.items.find(i => i.id === id);
  if (!item) return;
  try {
    const res = await api('/api/inquiries', { method: 'PATCH', body: { id, done: !item.done } });
    Object.assign(item, res.item);
    renderInquiries();
  } catch (e) {
    toast(e.message, 'error');
  }
}

async function deleteInquiry(id) {
  const item = inquiries.items.find(i => i.id === id);
  if (!item || !await ask({
    title: '문의를 삭제할까요?',
    msg: `${item.name} 님의 문의를 지우면 되돌릴 수 없어요.`,
    ok: '삭제',
    danger: true,
  })) return;
  try {
    await api('/api/inquiries', { method: 'DELETE', body: { id } });
    inquiries.items = inquiries.items.filter(i => i.id !== id);
    renderInquiries();
    toast('문의를 삭제했어요', 'success');
  } catch (e) {
    toast(e.message, 'error');
  }
}

// ── 방문 통계 ─────────────────────────────────
// 숫자는 Google Analytics 에서 옵니다. 탭을 처음 열 때와 기간을 바꿀 때만 불러옵니다.
const stats = { days: 28, data: null };
const num = n => Number(n || 0).toLocaleString('ko-KR');
const dayLabel = iso => { const [, m, d] = iso.split('-'); return `${Number(m)}월 ${Number(d)}일`; };

const PAGE_NAMES = { '/': '홈', '/index.html': '홈', '/works.html': '프로젝트 목록', '/about.html': '회사 소개', '/contact.html': '문의' };
function pageName(path) {
  const [base, query = ''] = String(path).split('?');
  if (base.endsWith('/project-detail.html')) {
    const found = projects().find(p => p.id === new URLSearchParams(query).get('id'));
    return found ? found.title : '프로젝트 상세';
  }
  return PAGE_NAMES[base] || base;
}
const SOURCE_NAMES = { '(direct)': '주소를 직접 입력', '(not set)': '알 수 없음' };

function setStatsRange(days) {
  if (days === stats.days && stats.data) return;
  stats.days = days;
  loadStats();
}

async function loadStats() {
  const body = $('stats-body');
  body.classList.add('is-loading');
  try {
    stats.data = await api(`/api/analytics?days=${stats.days}`);
    renderStats();
  } catch (e) {
    stats.data = null;
    $('stats-range').hidden = true;
    body.innerHTML = `<div class="empty-state"><h3>숫자를 불러오지 못했어요</h3><p>${escHtml(e.message)}</p>
      <p><button class="btn btn-sm btn-secondary" onclick="loadStats()">다시 불러오기</button></p></div>`;
  } finally {
    body.classList.remove('is-loading');
  }
}

// 위에서 아래로 긴 순위 목록 한 줄: 이름, 가는 막대, 숫자
function rankRows(items, max) {
  if (!items.length) return '<p class="hint">이 기간에는 아직 숫자가 없어요.</p>';
  return `<ol class="rank">${items.map(i => `
    <li>
      <span class="rank-name">${escHtml(i.name)}${i.sub ? `<span class="rank-sub">${escHtml(i.sub)}</span>` : ''}</span>
      <span class="rank-value">${num(i.value)}</span>
      <span class="rank-bar"><span style="width:${max ? Math.max(2, Math.round(i.value / max * 100)) : 0}%"></span></span>
    </li>`).join('')}</ol>`;
}

// 눈금 맨 위 값: 최댓값보다 조금 큰, 읽기 쉬운 수
function niceMax(v) {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 4, 5, 10].map(m => m * pow).find(n => n >= v);
}

function renderStats() {
  const d = stats.data;
  const body = $('stats-body');
  $('stats-range').hidden = !d.configured;
  document.querySelectorAll('#stats-range .segment').forEach(b => b.classList.toggle('active', Number(b.dataset.days) === stats.days));

  if (!d.configured) {
    body.innerHTML = `
      <div class="sheet narrow"><section class="sheet-section">
        <div class="section-head"><h2>아직 연결 전이에요</h2>
          <p class="hint">Google Analytics 와 연결하면 하루 방문자, 한 달 방문자, 많이 본 페이지를 여기서 볼 수 있어요.</p></div>
        <ol class="steps">
          <li>Google Analytics 에서 속성을 만들고, 측정 ID(G-…)를 사이트에 넣어 배포해요.</li>
          <li>Google Cloud 에서 서비스 계정을 만들고, 그 이메일을 GA 속성에 뷰어로 초대해요.</li>
          <li>Vercel 관리자 프로젝트의 환경변수에 GA_PROPERTY_ID, GA_CLIENT_EMAIL, GA_PRIVATE_KEY 를 넣어요.</li>
        </ol>
      </section></div>`;
    return;
  }

  const top = niceMax(Math.max(...d.daily.map(x => x.users), 0));
  const pageMax = Math.max(...d.pages.map(p => p.views), 0);
  const sourceMax = Math.max(...d.sources.map(s => s.sessions), 0);
  const first = d.daily[0], last = d.daily[d.daily.length - 1];
  const summary = `${stats.days}일 동안 ${num(d.users)}명`;

  body.innerHTML = `
    ${d.sample ? '<p class="notice">예시 숫자예요. 화면 모양을 보여 주려고 넣은 값이라 실제 방문과는 관계없어요.</p>' : ''}
    <div class="stat-row">
      <div class="stat"><span class="stat-label">어제 방문자</span><strong>${num(d.dau)}</strong><span class="stat-note">하루 동안 다녀간 사람 (DAU)</span></div>
      <div class="stat"><span class="stat-label">한 달 방문자</span><strong>${num(d.mau)}</strong><span class="stat-note">어제까지 28일 동안 (MAU)</span></div>
      <div class="stat"><span class="stat-label">본 페이지 수</span><strong>${num(d.views)}</strong><span class="stat-note">최근 ${stats.days}일 · 한 사람당 ${d.users ? (d.views / d.users).toFixed(1) : '0'}쪽</span></div>
    </div>
    <div class="sheet">
      <section class="sheet-section">
        <div class="section-head section-head--row">
          <h2>날짜별 방문자</h2>
          <span class="chart-readout" id="chart-readout" data-default="${escHtml(summary)}">${escHtml(summary)}</span>
        </div>
        <div class="chart" style="--top: '${num(top)}'; --mid: '${num(top / 2)}'">
          <div class="chart-bars" onpointerover="chartHover(event)" onpointerleave="chartHover()" onfocusin="chartHover(event)" onfocusout="chartHover()">
            ${d.daily.map(x => `<span class="bar" tabindex="0" data-label="${escHtml(`${dayLabel(x.date)} · 방문자 ${num(x.users)}명 · ${num(x.views)}쪽`)}" aria-label="${escHtml(`${dayLabel(x.date)} 방문자 ${num(x.users)}명`)}"><i style="height:${top ? x.users / top * 100 : 0}%"></i></span>`).join('')}
          </div>
          <div class="chart-axis"><span>${first ? dayLabel(first.date) : ''}</span><span>${last ? dayLabel(last.date) : ''}</span></div>
        </div>
      </section>
      <section class="sheet-section stats-cols">
        <div>
          <div class="section-head"><h2>많이 본 페이지</h2><p class="hint">최근 ${stats.days}일 동안 열린 횟수</p></div>
          ${rankRows(d.pages.map(p => ({ name: pageName(p.path), value: p.views })), pageMax)}
        </div>
        <div>
          <div class="section-head"><h2>들어온 곳</h2><p class="hint">어디서 사이트로 넘어왔는지, 방문 횟수</p></div>
          ${rankRows(d.sources.map(s => ({ name: SOURCE_NAMES[s.name] || s.name, value: s.sessions })), sourceMax)}
        </div>
      </section>
    </div>`;
}

// 막대에 올리면 제목 옆 글자가 그날 숫자로 바뀝니다.
function chartHover(e) {
  const readout = $('chart-readout');
  if (!readout) return;
  const bar = e && e.target.closest('.bar');
  readout.textContent = bar ? bar.dataset.label : readout.dataset.default;
}


// ── 알림 ──────────────────────────────────────
let toastTimer;
function toast(msg, type = 'default') {
  const el = $('toast');
  el.textContent = msg;
  el.className   = 'show ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, type === 'error' ? 7000 : 3500);
}

function escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── 고르는 칸(드롭다운) ───────────────────────
// 브라우저 기본 <select> 대신 화면 모양에 맞춘 목록을 씁니다.
// 원래 <select>는 감춰 둔 채 값만 맞춰 주므로, 값을 읽고 쓰는 다른 코드는 그대로입니다.
function enhanceSelect(select) {
  const wrap = document.createElement('div');
  wrap.className = 'dropdown';
  const options = [...select.options];
  wrap.innerHTML = `
    <button type="button" class="dropdown-btn" aria-haspopup="listbox" aria-expanded="false">
      <span class="dropdown-label"></span>${icon('chevron-down')}
    </button>
    <ul class="dropdown-menu" role="listbox" tabindex="-1" hidden>
      ${options.map(o => `<li role="option" data-value="${escHtml(o.value)}">${icon('check')}<span>${escHtml(o.textContent)}</span></li>`).join('')}
    </ul>`;
  select.hidden = true;
  select.after(wrap);
  const btn = wrap.querySelector('.dropdown-btn');
  const menu = wrap.querySelector('.dropdown-menu');
  const items = [...menu.children];
  const label = select.getAttribute('aria-label') || select.closest('label, .prop')?.querySelector('span, label')?.textContent;
  if (label) btn.setAttribute('aria-label', label);

  const refresh = () => {
    items.forEach(li => li.setAttribute('aria-selected', li.dataset.value === select.value));
    wrap.querySelector('.dropdown-label').textContent = select.selectedOptions[0]?.textContent || '';
  };
  // 코드가 select.value 를 바꿔도 버튼 글자가 따라오게 합니다
  const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(select, 'value', {
    get() { return native.get.call(this); },
    set(v) { native.set.call(this, v); refresh(); },
  });

  let active = -1;
  const setActive = i => {
    active = (i + items.length) % items.length;
    items.forEach((li, n) => li.classList.toggle('is-active', n === active));
    items[active].scrollIntoView({ block: 'nearest' });
  };
  const close = (focus = true) => {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    if (focus) btn.focus();
  };
  const outside = e => { if (!wrap.contains(e.target)) close(false); };
  const open = () => {
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    // 아래에 자리가 모자라면 위로 엽니다
    const room = window.innerHeight - btn.getBoundingClientRect().bottom;
    wrap.classList.toggle('opens-up', room < menu.offsetHeight + 16);
    setActive(Math.max(0, items.findIndex(li => li.dataset.value === select.value)));
    menu.focus();
    document.addEventListener('pointerdown', outside, true);
  };
  const pick = li => {
    close();
    if (li.dataset.value === select.value) return;
    select.value = li.dataset.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  btn.addEventListener('click', () => (menu.hidden ? open() : close()));
  btn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
  });
  menu.addEventListener('click', e => { const li = e.target.closest('li'); if (li) pick(li); });
  menu.addEventListener('pointermove', e => { const li = e.target.closest('li'); if (li) setActive(items.indexOf(li)); });
  menu.addEventListener('keydown', e => {
    const moves = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: items.length - 1 };
    if (e.key in moves) { e.preventDefault(); setActive(moves[e.key]); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(items[active]); }
    else if (e.key === 'Escape') { e.stopPropagation(); close(); } // 편집 화면까지 닫히지 않게
    else if (e.key === 'Tab') close(false);
  });
  refresh();
}

// ── 이미 로그인돼 있으면 바로 시작 ────────────
initImageFields();
document.querySelectorAll('select').forEach(enhanceSelect);
api('/api/session')
  .then(s => {
    if (s.authed) return showApp();
    showLogin(s.configured ? '' : '관리자 설정이 아직 끝나지 않았어요. 담당자에게 알려 주세요.');
  })
  .catch(() => showLogin());
