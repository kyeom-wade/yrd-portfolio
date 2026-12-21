/* ============================================
   YRD 관리자 — 화면 동작
   로그인·저장·이미지 올리기는 /api 서버 함수가 처리합니다.
   이 파일에는 비밀번호나 연결 키가 없습니다.
   ============================================ */

const state = {
  files: {},            // { projects: { sha, content }, kv, home, about, contact }
  repo: '',
  branch: '',
  siteUrl: '',
  pending: new Map(),   // 올렸지만 아직 저장하지 않은 이미지: 경로 → { sha, preview, saved }
  dirty: new Set(),     // 저장하지 않은 변경이 있는 탭
};

const projects = () => state.files.projects.content;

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
    showLogin('로그인이 풀렸어요. 다시 로그인해 주세요.');
  }
  if (!res.ok) throw new Error(data.error || `요청에 실패했어요 (${res.status})`);
  return data;
}

// ── 로그인 ────────────────────────────────────
function showLogin(message) {
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
  const errEl = document.getElementById('login-error');
  errEl.textContent = message || '';
  errEl.style.display = message ? 'block' : 'none';
}

async function doLogin() {
  const input = document.getElementById('input-password');
  const btn = document.getElementById('login-btn');
  if (!input.value) { showLogin('비밀번호를 입력해 주세요.'); return; }

  btn.disabled = true;
  btn.textContent = '확인 중...';
  try {
    await api('/api/session', { method: 'POST', body: { password: input.value } });
    input.value = '';
    await showApp();
  } catch (e) {
    showLogin(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '로그인';
  }
}

async function logout() {
  if (state.dirty.size && !confirm('저장하지 않은 내용이 있어요. 그래도 로그아웃할까요?')) return;
  await api('/api/session', { method: 'DELETE' }).catch(() => {});
  state.dirty.clear();
  showLogin();
}

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && document.getElementById('login-screen').style.display !== 'none') doLogin();
});

// ── 시작 ──────────────────────────────────────
async function showApp() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  try {
    const data = await api('/api/content');
    Object.assign(state, { files: data.files, repo: data.repo, branch: data.branch, siteUrl: data.siteUrl });
    renderProjects();
    fillHome();
    fillAbout();
    fillContact();
    clearDirty('kv'); clearDirty('about'); clearDirty('contact');
  } catch (e) {
    toast('내용을 불러오지 못했어요: ' + e.message, 'error');
    document.querySelectorAll('.loading').forEach(el => {
      el.innerHTML = '<span style="color:var(--danger)">불러오지 못했어요. 새로고침해 주세요.</span>';
    });
  }
}

function openSite() {
  window.open(state.siteUrl || 'https://kyeom-wade.github.io/yrd-portfolio/', '_blank');
}

// ── 저장 ──────────────────────────────────────
// 여러 파일과 새 이미지를 커밋 하나로 저장합니다. 성공하면 true.
async function save(names, message) {
  const files = names.map(name => ({
    name, sha: state.files[name].sha, content: state.files[name].content,
  }));
  const text = JSON.stringify(files.map(f => f.content));
  const images = [...state.pending]
    .filter(([path, img]) => !img.saved && text.includes(path))
    .map(([path, img]) => ({ path, sha: img.sha }));

  setSaveStatus(true);
  try {
    const res = await api('/api/save', { method: 'POST', body: { files, images, message } });
    names.forEach(name => { state.files[name].sha = res.files[name]; });
    images.forEach(i => { state.pending.get(i.path).saved = true; });
    toast('저장했어요. 사이트에는 1분쯤 뒤에 보여요 ✓', 'success');
    return true;
  } catch (e) {
    toast('저장하지 못했어요: ' + e.message, 'error');
    return false;
  } finally {
    setSaveStatus(false);
  }
}

// ── 저장 안 한 변경 표시 ──────────────────────
function markDirty(tab) {
  state.dirty.add(tab);
  document.querySelector(`.tab-btn[data-tab="${tab}"]`)?.classList.add('dirty');
}
function clearDirty(tab) {
  state.dirty.delete(tab);
  document.querySelector(`.tab-btn[data-tab="${tab}"]`)?.classList.remove('dirty');
}
['kv', 'about', 'contact'].forEach(tab => {
  document.getElementById(`tab-${tab}`).addEventListener('input', () => markDirty(tab));
});
window.addEventListener('beforeunload', e => {
  if (state.dirty.size) { e.preventDefault(); e.returnValue = ''; }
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

function setPreview(imgId, value) {
  const img = document.getElementById(imgId);
  if (value) { img.src = imgSrc(value); img.style.display = 'block'; }
  else { img.style.display = 'none'; }
}

// ── 프로젝트 목록 ─────────────────────────────
function renderProjects() {
  const loading = document.getElementById('projects-loading');
  const list    = document.getElementById('project-list');
  const empty   = document.getElementById('projects-empty');
  loading.style.display = 'none';

  if (!projects().length) {
    list.style.display  = 'none';
    empty.style.display = 'block';
    return;
  }

  list.style.display  = 'flex';
  empty.style.display = 'none';
  list.innerHTML = projects().map((p, i) => `
    <div class="project-card" draggable="true" data-index="${i}"
         ondragstart="dragStart(event)" ondragover="dragOver(event)" ondrop="dragDrop(event)">
      <span class="drag-handle" title="드래그하여 순서 변경">⠿</span>
      ${p.thumbnail || p.image
        ? `<img class="project-thumb" src="${escHtml(imgSrc(p.thumbnail || p.image))}" alt="" onerror="this.style.display='none'">`
        : `<div class="project-thumb-placeholder">📷</div>`}
      <div class="project-info">
        <div class="project-name">${escHtml(p.title || '(제목 없음)')}</div>
        <div class="project-meta-line">
          ${p.location ? escHtml(p.location) + ' · ' : ''}${escHtml(p.year || '')}
          <span class="project-badge" style="margin-left:4px;">${escHtml(p.category || '')}</span>
        </div>
      </div>
      <div class="project-actions">
        <button class="btn btn-secondary btn-sm" title="위로" onclick="moveProject(${i}, -1)" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn btn-secondary btn-sm" title="아래로" onclick="moveProject(${i}, 1)" ${i === projects().length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn btn-secondary btn-sm" onclick="openEditProject(${i})">수정</button>
        <button class="btn btn-danger btn-sm" onclick="confirmDeleteProject(${i})">삭제</button>
      </div>
    </div>
  `).join('');
}

// 프로젝트 목록을 바꾸고 저장합니다. 저장에 실패하면 화면을 원래대로 되돌립니다.
async function changeProjects(next, message) {
  const before = projects();
  state.files.projects.content = next;
  renderProjects();
  const ok = await save(['projects'], message);
  if (!ok) {
    state.files.projects.content = before;
    renderProjects();
  }
  return ok;
}

function reorder(from, to) {
  const items = [...projects()];
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  return items;
}

function moveProject(i, dir) {
  const to = i + dir;
  if (to < 0 || to >= projects().length) return;
  changeProjects(reorder(i, to), '프로젝트 순서 변경');
}

let dragSrcIndex = null;
function dragStart(e) {
  dragSrcIndex = +e.currentTarget.dataset.index;
  e.dataTransfer.effectAllowed = 'move';
}
function dragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
}
function dragDrop(e) {
  e.preventDefault();
  const target = +e.currentTarget.dataset.index;
  if (dragSrcIndex === null || dragSrcIndex === target) return;
  changeProjects(reorder(dragSrcIndex, target), '프로젝트 순서 변경');
  dragSrcIndex = null;
}

// ── 프로젝트 편집 창 ──────────────────────────
const PROJECT_FIELDS = {
  'p-title': p => p.title, 'p-year': p => p.year, 'p-location': p => p.location,
  'p-description': p => p.description, 'p-client': p => p.specs?.client,
  'p-area': p => p.specs?.area, 'p-usage': p => p.specs?.usage,
  'p-structure': p => p.specs?.structure, 'p-materials': p => p.specs?.materials,
  'p-image': p => p.image, 'p-thumbnail': p => p.thumbnail,
};

function openProjectModal(title, index, p) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('p-index').value = index;
  Object.entries(PROJECT_FIELDS).forEach(([id, get]) => {
    document.getElementById(id).value = get(p) || '';
  });
  document.getElementById('p-category').value = p.category || 'Commercial';
  setPreview('p-image-preview', p.image);
  setPreview('p-thumb-preview', p.thumbnail);
  renderGalleryList(p.gallery || []);
  document.getElementById('project-modal').classList.add('open');
  document.body.style.overflow = 'hidden';
}

function openNewProject() { openProjectModal('새 프로젝트', '', {}); }
function openEditProject(i) { openProjectModal('프로젝트 수정', i, projects()[i]); }

function closeModal() {
  document.getElementById('project-modal').classList.remove('open');
  document.body.style.overflow = '';
}

const val = id => document.getElementById(id).value.trim();
const slug = text => text.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9가-힣-]/g, '');

function buildProjectFromForm() {
  const title = val('p-title');
  const image = val('p-image');
  const specs = {
    client: val('p-client'), area: val('p-area'), usage: val('p-usage'),
    structure: val('p-structure'), materials: val('p-materials'),
  };
  if (!specs.client) delete specs.client;
  return {
    id: (slug(title) || 'project') + '-' + Date.now() % 10000,
    title,
    location: val('p-location'),
    year: val('p-year'),
    category: document.getElementById('p-category').value,
    image,
    // 썸네일을 비워 두면 대표 이미지를 그대로 씁니다
    thumbnail: val('p-thumbnail') || image.replace(/w=1920/, 'w=800'),
    description: val('p-description'),
    specs,
    gallery: getGalleryItems(),
  };
}

async function saveProject() {
  const title = val('p-title');
  if (!title) { toast('제목을 입력해 주세요', 'error'); return; }

  const indexVal = document.getElementById('p-index').value;
  const project  = buildProjectFromForm();
  const next     = [...projects()];

  if (indexVal === '') {
    next.unshift(project);
  } else {
    const i = parseInt(indexVal, 10);
    project.id = next[i].id; // 주소가 바뀌지 않도록 기존 id 유지
    next[i] = project;
  }

  const btn = document.getElementById('project-save-btn');
  btn.disabled = true;
  const ok = await changeProjects(next, indexVal === '' ? `새 프로젝트 추가: ${title}` : `프로젝트 수정: ${title}`);
  btn.disabled = false;
  if (ok) closeModal(); // 실패하면 창을 그대로 두어 입력한 내용을 잃지 않게 합니다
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
const UPLOAD_TARGETS = {
  main:  path => { document.getElementById('p-image').value = path;     setPreview('p-image-preview', path); },
  thumb: path => { document.getElementById('p-thumbnail').value = path; setPreview('p-thumb-preview', path); },
  kv:    path => { document.getElementById('kv-image').value = path;    setPreview('kv-image-preview', path); markDirty('kv'); },
  about: path => { document.getElementById('a-image').value = path;     setPreview('a-image-preview', path); markDirty('about'); },
  gallery: path => addGalleryItem(path),
};

async function processImageFiles(files, target) {
  const progressEl = document.getElementById(`${target}-upload-progress`);
  const textEl     = document.getElementById(`${target}-upload-text`);
  progressEl.classList.add('show');
  const folder = getUploadFolder(target);

  for (let i = 0; i < files.length; i++) {
    textEl.textContent = `올리는 중... (${i + 1}/${files.length})`;
    try {
      UPLOAD_TARGETS[target](await uploadImage(files[i], folder));
    } catch (e) {
      toast(`"${files[i].name}" 올리기 실패: ${e.message}`, 'error');
    }
  }
  progressEl.classList.remove('show');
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

// 입력칸에 주소를 직접 적었을 때 미리보기 갱신
function previewMainImage(input)   { setPreview('p-image-preview', input.value.trim()); }
function previewThumb(input)       { setPreview('p-thumb-preview', input.value.trim()); }
function previewKVImageSrc(src)    { setPreview('kv-image-preview', src.trim()); }
function previewAboutImageSrc(src) { setPreview('a-image-preview', src.trim()); }

// ── 갤러리 ────────────────────────────────────
function renderGalleryList(items) {
  document.getElementById('gallery-list').innerHTML = '';
  items.forEach(item => {
    if (typeof item === 'string') addGalleryItem(item);
    else if (item.type === 'text') addTextBlock(item.heading, item.body);
    else addGalleryItem(item.url || '');
  });
}

let galleryDragSrc = null;

function addGalleryItem(url = '') {
  const div = document.createElement('div');
  div.className = 'gallery-item';
  div.draggable = true;
  div.innerHTML = `
    <span class="gallery-drag-handle" title="드래그하여 순서 변경">⠿</span>
    <img class="gallery-preview" src="${escHtml(imgSrc(url))}" alt="" onerror="this.removeAttribute('src')">
    <input type="text" class="gallery-url" value="${escHtml(url)}" placeholder="이미지 주소" oninput="updateGalleryPreview(this)">
    <button class="gallery-move" onclick="moveGalleryItem(this, -1)" title="위로">↑</button>
    <button class="gallery-move" onclick="moveGalleryItem(this, 1)" title="아래로">↓</button>
    <button class="gallery-remove" onclick="this.closest('.gallery-item').remove()" title="삭제">&times;</button>
  `;
  attachGalleryDrag(div);
  document.getElementById('gallery-list').appendChild(div);
}

function updateGalleryPreview(input) {
  input.previousElementSibling.src = imgSrc(input.value.trim());
}

function addTextBlock(heading = '', body = '') {
  const div = document.createElement('div');
  div.className = 'gallery-item gallery-item--text';
  div.draggable = true;
  div.innerHTML = `
    <span class="gallery-drag-handle" title="드래그하여 순서 변경">⠿</span>
    <div class="gallery-text-fields">
      <input type="text" class="gallery-text-heading" value="${escHtml(heading)}" placeholder="제목 (선택)">
      <textarea class="gallery-text-body" placeholder="본문 텍스트" rows="3">${escHtml(body)}</textarea>
    </div>
    <button class="gallery-move" onclick="moveGalleryItem(this, -1)" title="위로">↑</button>
    <button class="gallery-move" onclick="moveGalleryItem(this, 1)" title="아래로">↓</button>
    <button class="gallery-remove" onclick="this.closest('.gallery-item').remove()" title="삭제">&times;</button>
  `;
  attachGalleryDrag(div);
  document.getElementById('gallery-list').appendChild(div);
}

function moveGalleryItem(btn, dir) {
  const item = btn.closest('.gallery-item');
  const sibling = dir < 0 ? item.previousElementSibling : item.nextElementSibling;
  if (!sibling) return;
  if (dir < 0) item.parentNode.insertBefore(item, sibling);
  else item.parentNode.insertBefore(sibling, item);
}

function attachGalleryDrag(div) {
  div.addEventListener('dragstart', e => {
    galleryDragSrc = div;
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => div.classList.add('dragging'), 0);
  });
  div.addEventListener('dragend', () => {
    div.classList.remove('dragging');
    document.querySelectorAll('.gallery-item').forEach(i => i.classList.remove('drag-over'));
  });
  div.addEventListener('dragover', e => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.gallery-item').forEach(i => i.classList.remove('drag-over'));
    if (div !== galleryDragSrc) div.classList.add('drag-over');
  });
  div.addEventListener('drop', e => {
    e.preventDefault();
    if (!galleryDragSrc || galleryDragSrc === div) return;
    div.classList.remove('drag-over');
    const list = document.getElementById('gallery-list');
    const items = [...list.children];
    if (items.indexOf(galleryDragSrc) < items.indexOf(div)) list.insertBefore(galleryDragSrc, div.nextSibling);
    else list.insertBefore(galleryDragSrc, div);
    galleryDragSrc = null;
  });
}

function getGalleryItems() {
  return [...document.querySelectorAll('#gallery-list .gallery-item')].map(item => {
    if (item.classList.contains('gallery-item--text')) {
      const heading = item.querySelector('.gallery-text-heading').value.trim();
      const body    = item.querySelector('.gallery-text-body').value.trim();
      return heading || body ? { type: 'text', heading, body } : null;
    }
    const url = item.querySelector('.gallery-url').value.trim();
    return url ? { type: 'image', url } : null;
  }).filter(Boolean);
}

// ── 삭제 확인 ─────────────────────────────────
let pendingDeleteIndex = null;
function confirmDeleteProject(i) {
  pendingDeleteIndex = i;
  const name = projects()[i]?.title || '이 프로젝트';
  document.getElementById('confirm-title').textContent = '프로젝트 삭제';
  document.getElementById('confirm-msg').textContent   = `"${name}" 프로젝트를 삭제할까요? 삭제하면 되돌릴 수 없어요.`;
  document.getElementById('confirm-ok').onclick = doDeleteProject;
  document.getElementById('confirm-overlay').classList.add('open');
}
function closeConfirm() {
  document.getElementById('confirm-overlay').classList.remove('open');
  pendingDeleteIndex = null;
}
function doDeleteProject() {
  if (pendingDeleteIndex === null) return;
  const i = pendingDeleteIndex;
  const name = projects()[i]?.title;
  closeConfirm();
  changeProjects(projects().filter((_, idx) => idx !== i), `프로젝트 삭제: ${name}`);
}

// ── 홈 화면 (메인배너 + 소개 문구) ────────────
function fillHome() {
  const kv    = state.files.kv.content;
  const items = Array.isArray(kv) ? kv : (kv ? [kv] : []);
  const item  = items.find(i => i.image) || items[0] || {}; // 사이트는 이미지가 있는 첫 항목을 보여 줍니다
  document.getElementById('kv-image').value = item.image || '';
  setPreview('kv-image-preview', item.image);
  document.getElementById('home-lead').value = state.files.home.content.projectsBody || '';
  document.getElementById('kv-loading').style.display = 'none';
  document.getElementById('kv-form').style.display    = 'block';
}

async function saveKV() {
  const image = val('kv-image');
  if (!image) { toast('메인배너 이미지를 넣어 주세요', 'error'); return; }
  state.files.kv.content   = [{ image }];
  state.files.home.content = { ...state.files.home.content, projectsBody: val('home-lead') };
  if (await save(['kv', 'home'], '홈 화면 수정')) clearDirty('kv');
}

// ── 연락처 ────────────────────────────────────
const CONTACT_FIELDS = ['phone', 'email', 'instagram', 'address', 'hours'];

function fillContact() {
  const content = state.files.contact.content;
  CONTACT_FIELDS.forEach(f => { document.getElementById(`c-${f}`).value = content[f] || ''; });
  document.getElementById('contact-loading').style.display = 'none';
  document.getElementById('contact-form').style.display    = 'block';
}

async function saveContact() {
  state.files.contact.content = Object.fromEntries(CONTACT_FIELDS.map(f => [f, val(`c-${f}`)]));
  if (await save(['contact'], '연락처 수정')) clearDirty('contact');
}

// ── 회사 소개 ─────────────────────────────────
const ABOUT_FIELDS = ['headline', 'tagline', 'visionTitle', 'historyTitle', 'image'];

function fillAbout() {
  const content = state.files.about.content;
  ABOUT_FIELDS.forEach(f => { document.getElementById(`a-${f}`).value = content[f] || ''; });
  document.getElementById('a-intro').value = content.intro || content.body || '';
  setPreview('a-image-preview', content.image);
  renderAboutItems('principles', content.principles || []);
  renderAboutItems('history', content.history || []);
  document.getElementById('about-loading').style.display = 'none';
  document.getElementById('about-form').style.display    = 'block';
}

function renderAboutItems(type, items) {
  document.getElementById(`a-${type}`).innerHTML = '';
  items.forEach(item => addAboutItem(type, item, false));
}

function addAboutItem(type, item = {}, changed = true) {
  const div = document.createElement('div');
  div.className = 'about-item';
  const imageField = type === 'principles' ? `
      <div class="form-group">
        <label>사진</label>
        <div class="inline-upload">
          <img class="inline-preview" src="${escHtml(imgSrc(item.image))}" alt="" onerror="this.removeAttribute('src')">
          <label class="btn btn-secondary btn-sm">사진 올리기
            <input type="file" accept="image/*" hidden onchange="uploadInline(this)">
          </label>
          <input type="text" data-field="image" placeholder="이미지 주소 (올리면 자동으로 채워져요)" value="${escHtml(item.image)}"
                 oninput="this.closest('.inline-upload').querySelector('img').src = imgSrc(this.value.trim())">
        </div>
      </div>` : '';
  const yearField = type === 'history' ? `
      <div class="form-group">
        <label>연도</label>
        <input type="text" data-field="year" inputmode="numeric" placeholder="2015" value="${escHtml(item.year)}">
      </div>` : '';
  div.innerHTML = `
    <div class="about-item-fields">
      ${yearField}${imageField}
      <div class="form-group">
        <label>제목</label>
        <input type="text" data-field="title" value="${escHtml(item.title)}">
      </div>
      <div class="form-group">
        <label>설명</label>
        <textarea data-field="body" rows="2">${escHtml(item.body)}</textarea>
      </div>
    </div>
    <div class="about-item-actions">
      <button class="btn btn-secondary btn-sm" title="위로" onclick="moveAboutItem(this, -1)">↑</button>
      <button class="btn btn-secondary btn-sm" title="아래로" onclick="moveAboutItem(this, 1)">↓</button>
      <button class="btn btn-secondary btn-sm" title="삭제" onclick="removeAboutItem(this)">삭제</button>
    </div>`;
  document.getElementById(`a-${type}`).appendChild(div);
  if (changed) markDirty('about');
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
    toast('올리기 실패: ' + e.message, 'error');
  } finally {
    label.classList.remove('is-busy');
  }
}

function removeAboutItem(btn) {
  btn.closest('.about-item').remove();
  markDirty('about');
}

function moveAboutItem(btn, dir) {
  const item = btn.closest('.about-item');
  const sibling = dir < 0 ? item.previousElementSibling : item.nextElementSibling;
  if (!sibling) return;
  if (dir < 0) item.parentNode.insertBefore(item, sibling);
  else item.parentNode.insertBefore(sibling, item);
  markDirty('about');
}

function getAboutItems(type) {
  return [...document.querySelectorAll(`#a-${type} .about-item`)].map(div => {
    const item = {};
    div.querySelectorAll('[data-field]').forEach(f => { item[f.dataset.field] = f.value.trim(); });
    return item;
  }).filter(item => item.title || item.body);
}

async function saveAbout() {
  state.files.about.content = {
    headline:     val('a-headline'),
    tagline:      val('a-tagline'),
    visionTitle:  val('a-visionTitle'),
    intro:        val('a-intro'),
    image:        val('a-image'),
    principles:   getAboutItems('principles'),
    historyTitle: val('a-historyTitle'),
    history:      getAboutItems('history'),
  };
  if (await save(['about'], '회사 소개 수정')) clearDirty('about');
}

// ── 탭 ────────────────────────────────────────
function switchTab(name, btn) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById(`tab-${name}`).classList.add('active');
}

// ── 알림 ──────────────────────────────────────
let toastTimer;
function toast(msg, type = 'default') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className   = 'show ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, type === 'error' ? 7000 : 3500);
}

function setSaveStatus(on) {
  document.getElementById('save-status').style.display = on ? 'flex' : 'none';
}

function escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── 이미 로그인돼 있으면 바로 시작 ────────────
api('/api/session')
  .then(s => {
    if (s.authed) return showApp();
    showLogin(s.configured ? '' : '관리자 설정이 아직 끝나지 않았어요. 담당자에게 알려 주세요.');
  })
  .catch(() => showLogin());
