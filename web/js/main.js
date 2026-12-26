/* ============================================
   YRD Portfolio - Main Script
   ============================================ */

// --- 방문 통계 (Google Analytics 4) ---
// GA4 웹 스트림의 측정 ID("G-"로 시작)를 넣으면 모든 페이지에서 켜집니다. 비워 두면 아무것도 불러오지 않습니다.
const GA_ID = 'G-EF853HX000';

(function () {
  if (!/^G-[A-Z0-9]+$/.test(GA_ID)) return;
  // 내 컴퓨터에서 띄운 화면과 관리자의 미리보기는 방문으로 세지 않습니다.
  const local = ['localhost', '127.0.0.1', ''].includes(window.location.hostname);
  const preview = new URLSearchParams(window.location.search).has('preview');
  if (local || preview) return;

  const tag = document.createElement('script');
  tag.async = true;
  tag.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(tag);

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', GA_ID);
})();

// --- Menu Overlay (mobile) ---
(function () {
  const menuBtn = document.getElementById('menuBtn');
  const menuClose = document.getElementById('menuClose');
  const menuOverlay = document.getElementById('menuOverlay');
  if (!menuBtn || !menuOverlay) return;

  const overlayBrand = menuOverlay.querySelector('.overlay-brand');
  let morphTimer = null;
  let resetTimer = null;

  function openMenu() {
    clearTimeout(resetTimer);
    menuOverlay.classList.add('is-open');
    document.body.classList.add('no-scroll');
    // Step 2: yrd spreads and full text fades in
    morphTimer = setTimeout(() => {
      if (overlayBrand) overlayBrand.classList.add('is-morphed');
    }, 550);
  }

  function closeMenu() {
    clearTimeout(morphTimer);
    menuOverlay.classList.remove('is-open');
    document.body.classList.remove('no-scroll');
    // Reset after overlay fades out so the reverse animation isn't visible
    resetTimer = setTimeout(() => {
      if (overlayBrand) overlayBrand.classList.remove('is-morphed');
    }, 420);
  }

  menuBtn.addEventListener('click', openMenu);
  if (menuClose) menuClose.addEventListener('click', closeMenu);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menuOverlay.classList.contains('is-open')) {
      closeMenu();
    }
  });
})();

// --- Header: active nav, scrolled style, hide on scroll down / show on scroll up ---
(function () {
  const header = document.querySelector('.site-header');
  if (!header) return;

  const page = location.pathname.split('/').pop() || 'index.html';
  const key = page.startsWith('project-detail') ? 'works' : page.replace('.html', '');
  const active = header.querySelector(`[data-nav="${key}"]`);
  if (active) active.classList.add('active');

  const SHOW_ABOVE = 56;   // 페이지 맨 위에서는 항상 보이게
  const THRESHOLD = 6;     // 손떨림 정도의 작은 움직임은 무시
  let lastY = Math.max(0, window.scrollY);

  const onScroll = () => {
    // iOS에서 끝까지 튕길 때 방향이 뒤집히지 않도록 범위 안으로 맞춥니다
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const y = Math.max(0, Math.min(window.scrollY, max));
    header.classList.toggle('is-scrolled', y > 4);
    if (y <= SHOW_ABOVE) {
      header.classList.remove('is-hidden');
      lastY = y;
    } else if (Math.abs(y - lastY) > THRESHOLD) {
      header.classList.toggle('is-hidden', y > lastY);
      lastY = y;
    }
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  // 키보드로 메뉴에 들어오면 다시 보이게
  header.addEventListener('focusin', () => header.classList.remove('is-hidden'));
})();

// --- Helpers ---
async function loadJSON(path) {
  try {
    const res = await fetch(path);
    const data = await res.json();
    // Decap CMS wraps list in { items: [...] }, plain array도 지원
    return Array.isArray(data) ? data : (data.items || data);
  } catch (e) {
    console.warn(`Failed to load ${path}:`, e);
    return null;
  }
}

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const detailUrl = project => `project-detail.html?id=${encodeURIComponent(project.id)}`;

// --- Cards ---
function postCard(project) {
  const meta = [project.location, project.year].filter(Boolean).map(esc).join(' · ');
  return `
    <a class="post-card" href="${detailUrl(project)}">
      <div class="post-thumb">
        <img src="${esc(project.thumbnail || project.image)}" alt="" loading="lazy">
      </div>
      <h3 class="post-title">${esc(project.title)}</h3>
      <p class="post-meta">${meta}</p>
    </a>`;
}

// --- Home Hero (single key visual) ---
function initHero(items) {
  const hero = document.querySelector('.hero-banner');
  if (!hero) return;

  const item = (items || []).find(i => i.image);
  if (!item) { hero.hidden = true; return; }

  hero.querySelector('.hero-image').src = item.image;
}

// 홈의 사진은 우클릭 메뉴와 끌어서 저장을 막습니다. 글이나 링크의 우클릭은 그대로 됩니다.
function protectHomeImages() {
  const isPhoto = el => el instanceof Element && (el.tagName === 'IMG' || el.classList.contains('hero-banner'));
  ['contextmenu', 'dragstart'].forEach(name =>
    document.addEventListener(name, e => { if (isPhoto(e.target)) e.preventDefault(); }));
}

// --- Home ---
function initHome(home, about) {
  const lead = document.querySelector('[data-home-lead]');
  if (lead && home && home.projectsBody) {
    // Split into words so each one can fill in as the visitor scrolls
    // Line breaks in the copy become real line breaks
    // 단어로 쪼개면 문장 단위 번역을 찾을 수 없어서, 언어가 바뀔 때마다 여기서 다시 그립니다
    const drawLead = () => {
      lead.innerHTML = window.YRD.t(home.projectsBody.trim()).split(/\n+/)
        .map(line => line.trim().split(/\s+/).map(w => `<span class="word">${esc(w)}</span>`).join(' '))
        .join('<br>');
    };
    drawLead();
    window.addEventListener('yrd:lang', drawLead);
  }

  // "How we work" story — uses `principles` in data/about.json
  // 홈에는 제목과 사진만, 설명 글은 회사 소개 페이지에만 나옵니다
  const steps = ((about && about.principles) || []).filter(p => p.title);
  const story = document.getElementById('story');
  if (story && steps.length) {
    story.querySelector('.story-steps').innerHTML = steps.map((p, i) => `
      <li class="story-step" data-img="${esc(p.image || '')}">
        ${p.image ? `<div class="story-step-img"><img src="${esc(p.image)}" alt="" loading="lazy"></div>` : ''}
        <h3 class="story-title">${esc(p.title)}</h3>
      </li>`).join('');
    story.hidden = false;
    initStoryHover(story);
  }

  initFaq(home);
  initHomeScroll();
}

// --- Home: FAQ accordion ---
// 관리자 화면의 홈 화면 탭에서 고치는 질문과 답. 하나도 없으면 구역을 숨깁니다.
function initFaq(home) {
  const section = document.getElementById('faq');
  const items = ((home && home.faq) || []).filter(f => f.title && f.body);
  if (!section || !items.length) return;

  section.querySelector('.faq-list').innerHTML = items.map((f, i) => `
    <li class="faq-item">
      <button class="faq-q" type="button" aria-expanded="false" aria-controls="faq-a-${i}">
        <span>${esc(f.title)}</span><span class="faq-icon" aria-hidden="true"></span>
      </button>
      <div class="faq-a" id="faq-a-${i}"><div><p>${esc(f.body)}</p></div></div>
    </li>`).join('');

  section.querySelectorAll('.faq-q').forEach(btn => btn.addEventListener('click', () => {
    const open = btn.closest('.faq-item').classList.toggle('is-open');
    btn.setAttribute('aria-expanded', open);
  }));
  section.hidden = false;
}

// --- Home: scroll-driven interactions ---
function initHomeScroll() {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktop = window.matchMedia('(min-width: 769px)');
  const reveals = document.querySelectorAll('[data-reveal]');

  // Fade-up reveal
  if (reduceMotion || !('IntersectionObserver' in window)) {
    reveals.forEach(el => el.classList.add('is-visible'));
  } else {
    document.body.classList.add('has-reveal');
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
    }), { rootMargin: '0px 0px -10% 0px' });
    reveals.forEach(el => io.observe(el));
  }

  let words = [];
  const findWords = () => {
    words = [...document.querySelectorAll('.home-statement .word')];
    if (reduceMotion) words.forEach(w => w.classList.add('is-on'));
  };
  findWords();
  window.addEventListener('yrd:lang', findWords); // 언어가 바뀌면 단어를 새로 그립니다
  if (reduceMotion) {
    return;
  }

  const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 56;
  const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));

  const stage = document.querySelector('.hero-stage');
  const banner = document.querySelector('.hero-banner');
  const statement = document.querySelector('.home-statement');

  document.body.classList.add('has-scroll-fx');

  function update() {
    const vh = window.innerHeight;

    // 1. 첫 화면의 둥근 카드가 스크롤하면 그 자리에서 화면을 꽉 채웁니다.
    //    마지막 1/4 구간은 꽉 찬 채로 잠깐 머문 뒤 다음 내용으로 넘어갑니다.
    if (stage && banner) {
      const distance = stage.offsetHeight - banner.offsetHeight;
      const p = clamp(-stage.getBoundingClientRect().top / Math.max(distance * 0.75, 1));
      const left = 1 - p; // 남은 여백의 비율
      const top = header * left;
      const side = (desktop.matches ? 16 : 12) * left;
      const bottom = (desktop.matches ? 24 : 16) * left;
      banner.style.clipPath = `inset(${top}px ${side}px ${bottom}px round ${28 * left}px)`;
      banner.style.setProperty('--hero-p', p.toFixed(3));
      banner.style.setProperty('--clip-top', `${top}px`);
      banner.style.setProperty('--clip-bottom', `${bottom}px`);
    }

    // 2. Statement fills in word by word
    if (statement && words.length) {
      const r = statement.getBoundingClientRect();
      // 문장이 화면에 다 들어온 뒤부터 천천히 채워, 화면 위쪽에 닿기 전에 끝냅니다
      const p = clamp((vh * 0.75 - r.top) / (vh * 0.52));
      const lit = Math.round(p * words.length);
      words.forEach((w, i) => w.classList.toggle('is-on', i < lit));
    }

  }

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { update(); ticking = false; });
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', update);
  desktop.addEventListener('change', update);
  update();
}

// --- Home: hover reveal ("우리가 일하는 방식") ---
// 줄에 마우스를 올리면 그 줄의 사진이 나타나 커서를 조금 늦게 따라옵니다.
// 마우스가 없는 기기에서는 켜지 않고, 사진을 줄마다 그대로 보여 줍니다.
function initStoryHover(story) {
  const float = story.querySelector('.story-float');
  const list = story.querySelector('.story-steps');
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 769px)');
  if (!float || !list || !canHover.matches) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const img = float.querySelector('img');
  const steps = [...list.querySelectorAll('.story-step')];
  steps.forEach(step => { if (step.dataset.img) new Image().src = step.dataset.img; }); // 미리 받아 둡니다
  story.classList.add('has-hover-reveal');

  // 커서 오른쪽 위에 두되, 화면 밖으로 나가지 않게 합니다
  const GAP = 24;
  const target = e => {
    const w = float.offsetWidth, h = float.offsetHeight;
    const x = e.clientX + GAP + w > window.innerWidth - 16 ? e.clientX - GAP - w : e.clientX + GAP;
    const y = Math.min(Math.max(e.clientY - h / 2, 16), window.innerHeight - h - 16);
    return [x, y];
  };

  let x = 0, y = 0, tx = 0, ty = 0, raf = 0, shown = false;
  const tick = () => {
    x += (tx - x) * 0.14;
    y += (ty - y) * 0.14;
    float.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    const moving = Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5;
    raf = shown && moving ? requestAnimationFrame(tick) : 0;
  };
  const follow = e => {
    [tx, ty] = target(e);
    if (reduceMotion) { x = tx; y = ty; }
    if (!raf) raf = requestAnimationFrame(tick);
  };
  const hide = () => { shown = false; float.classList.remove('is-visible'); };

  list.addEventListener('mousemove', e => { if (shown) follow(e); });
  steps.forEach(step => {
    step.addEventListener('mouseenter', e => {
      if (!canHover.matches || !step.dataset.img) { hide(); return; }
      img.src = step.dataset.img;
      if (!shown) [x, y] = target(e); // 처음 나타날 때는 커서 자리에서 바로 시작
      shown = true;
      follow(e);
      float.classList.add('is-visible');
      if (!reduceMotion && img.animate) {
        img.animate(
          [{ opacity: 0, transform: 'scale(0.92)' }, { opacity: 1, transform: 'scale(1)' }],
          { duration: 350, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
    });
    step.addEventListener('mouseleave', hide);
  });
  window.addEventListener('scroll', hide, { passive: true });
}

// 분류 이름: 데이터에는 영어로 저장하고 화면에는 한국어로 보여 줍니다.
// 영어 화면에서는 data/en.json 이 다시 영어로 바꿉니다. 분류를 늘리면 두 곳에 함께 적습니다.
const CATEGORY_NAMES = {
  Commercial: '상업 공간',
  Living: '주거 공간',
  Furniture: '가구',
  Public: '공공 공간',
};
const categoryName = c => CATEGORY_NAMES[c] || c || '';

// --- Works Page ---
const PAGE_SIZE = 9;

function initWorks(projects) {
  const grid = document.querySelector('.works-grid');
  if (!grid || !projects) return;

  // 로컬에서 페이지 버튼 모양을 볼 때만: works.html?demo=24 → 프로젝트를 24개로 늘려 보여줌 (데이터는 그대로)
  const demo = Number(new URLSearchParams(location.search).get('demo'));
  if (location.hostname === 'localhost' && demo > 0 && projects.length) {
    projects = Array.from({ length: Math.min(demo, 200) }, (_, i) => projects[i % projects.length]);
  }

  const pagination = document.querySelector('.pagination');
  const emptyState = document.querySelector('.empty-state');
  // 분류는 프로젝트에 적힌 것만 나옵니다
  const categories = [...new Set(projects.map(p => p.category).filter(Boolean))];

  // 상세를 보고 돌아와도 보던 분류와 페이지가 열리도록 주소에 남깁니다
  const params = new URLSearchParams(location.search);
  let category = categories.includes(params.get('category')) ? params.get('category') : '';
  let page = Math.max(Math.floor(Number(params.get('page'))) || 1, 1);

  function saveToUrl() {
    const url = new URL(location.href);
    if (category) url.searchParams.set('category', category); else url.searchParams.delete('category');
    if (page > 1) url.searchParams.set('page', page); else url.searchParams.delete('page');
    history.replaceState(history.state, '', url);
  }

  function render() {
    const list = category ? projects.filter(p => p.category === category) : projects;
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    page = Math.min(page, pages);
    const start = (page - 1) * PAGE_SIZE;
    grid.innerHTML = list.slice(start, start + PAGE_SIZE).map(postCard).join('');
    emptyState.hidden = list.length > 0;

    if (pages <= 1) { pagination.innerHTML = ''; return; }
    const nums = Array.from({ length: pages }, (_, i) => i + 1);
    pagination.innerHTML = `
      <button class="page-arrow" data-page="${page - 1}" ${page === 1 ? 'disabled' : ''} aria-label="이전 페이지">←</button>
      ${nums.map(n => `<button class="page-num${n === page ? ' active' : ''}" data-page="${n}"${n === page ? ' aria-current="page"' : ''}>${n}</button>`).join('')}
      <button class="page-arrow" data-page="${page + 1}" ${page === pages ? 'disabled' : ''} aria-label="다음 페이지">→</button>`;
  }

  pagination.addEventListener('click', e => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    page = Number(btn.dataset.page);
    saveToUrl();
    render();
    pagination.querySelector('.page-num.active').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  initFilter(categories, category, next => {
    category = next;
    page = 1;
    saveToUrl();
    render();
  });
  render();
}

// 프로젝트 제목 오른쪽의 분류 드롭다운
function initFilter(categories, current, onChange) {
  const box = document.querySelector('.filter');
  if (!box || categories.length < 2) return;

  const btn = box.querySelector('.filter-btn');
  const label = box.querySelector('.filter-label');
  const menu = box.querySelector('.filter-menu');
  menu.innerHTML = ['', ...categories].map(c =>
    `<button type="button" role="menuitemradio" tabindex="-1" data-category="${esc(c)}">${esc(categoryName(c) || '전체')}</button>`).join('');
  const items = [...menu.children];

  const paint = () => {
    label.textContent = categoryName(current) || '전체';
    items.forEach(item => item.setAttribute('aria-checked', String(item.dataset.category === current)));
  };
  const open = () => {
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    items.find(item => item.dataset.category === current).focus({ preventScroll: true });
  };
  const close = refocus => {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus({ preventScroll: true });
  };

  btn.addEventListener('click', () => (menu.hidden ? open() : close()));
  btn.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && menu.hidden) { e.preventDefault(); open(); }
  });
  menu.addEventListener('click', e => {
    const item = e.target.closest('[data-category]');
    if (!item) return;
    const changed = item.dataset.category !== current;
    current = item.dataset.category;
    paint();
    close(true);
    if (changed) onChange(current);
  });
  menu.addEventListener('keydown', e => {
    const at = items.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      items[(to + items.length) % items.length].focus();
    } else if (e.key === 'Escape') {
      close(true);
    } else if (e.key === 'Tab') {
      close();
    }
  });
  document.addEventListener('pointerdown', e => {
    if (!menu.hidden && !box.contains(e.target)) close();
  });

  paint();
  box.hidden = false;
}

// --- Project Detail Page ---
// preview 를 주면 주소의 id 대신 그 프로젝트를 그립니다(관리자 화면 미리보기).
function initProjectDetail(projects, preview) {
  const detailPage = document.querySelector('.project-detail-page');
  if (!detailPage || !projects) return;

  const projectId = preview ? preview.id : new URLSearchParams(window.location.search).get('id');
  const projectIndex = preview ? projects.indexOf(preview) : projects.findIndex(p => p.id === projectId);
  if (!preview && (!projectId || projectIndex === -1)) {
    window.location.href = 'works.html';
    return;
  }

  const project = preview || projects[projectIndex];
  document.title = `${project.title} — YRD`;

  const heroImage = detailPage.querySelector('.detail-hero-image');
  if (heroImage) {
    heroImage.src = project.image;
    heroImage.alt = project.title;
  }

  const setText = (sel, val) => {
    const el = detailPage.querySelector(sel);
    if (!el) return;
    el.textContent = val || '';
    el.hidden = !val;
  };

  setText('.detail-title', project.title);
  setText('.description-text', project.description);

  // Specs — hide rows without a value
  const specs = {
    '.spec-client': project.specs?.client,
    '.spec-category': categoryName(project.category),
    '.spec-location': project.location,
    '.spec-year': project.year,
    '.spec-area': project.specs?.area,
    '.spec-usage': project.specs?.usage,
    '.spec-structure': project.specs?.structure,
    '.spec-materials': project.specs?.materials,
  };
  Object.entries(specs).forEach(([sel, val]) => {
    const dd = detailPage.querySelector(sel);
    if (!dd) return;
    dd.textContent = val || '';
    dd.closest('.spec-item').hidden = !val;
  });

  // Gallery
  const galleryContainer = detailPage.querySelector('.gallery-container');
  if (galleryContainer && project.gallery) {
    galleryContainer.innerHTML = '';
    // 블록 하나가 한 줄입니다. layout: (없음) 한 단 · 사진 "pair" 두 장을 나란히 · 글 "cols" 글 두 덩이를 나란히(ratio 로 너비 비율)
    const image = (url) => {
      const img = document.createElement('img');
      img.className = 'gallery-image';
      img.src = url;
      img.alt = project.title;
      img.loading = 'lazy';
      return img;
    };
    const build = (item) => {
      if (typeof item === 'string') return image(item);
      if (item.type === 'image') {
        if (item.layout !== 'pair' || !item.url2) return image(item.url);
        const row = document.createElement('div');
        row.className = 'gallery-row';
        row.append(image(item.url), image(item.url2));
        return row;
      }
      if (item.type !== 'text') return null;
      const cols = [[item.heading, item.body]];
      if (item.layout === 'cols') cols.push([item.heading2, item.body2]);
      const block = document.createElement('div');
      block.className = 'gallery-text-block';
      if (cols.length === 2) {
        block.classList.add('gallery-text-block--cols');
        if (item.ratio === '1:2' || item.ratio === '2:1') block.dataset.ratio = item.ratio;
      }
      cols.forEach(([heading, body]) => {
        const col = document.createElement('div');
        col.className = 'gallery-text-block__col';
        if (heading) {
          const h = document.createElement('p');
          h.className = 'gallery-text-block__heading';
          h.textContent = heading;
          col.appendChild(h);
        }
        if (body) {
          const p = document.createElement('p');
          p.className = 'gallery-text-block__body';
          p.textContent = body;
          col.appendChild(p);
        }
        block.appendChild(col);
      });
      return block;
    };
    project.gallery.forEach((item) => {
      const el = build(item);
      if (el) galleryContainer.appendChild(el);
    });
  }

  // Prev / next
  const linkNav = (el, target) => {
    if (!el || !target) return;
    el.href = detailUrl(target);
    el.querySelector('.nav-title').textContent = target.title;
    el.hidden = false;
  };
  linkNav(detailPage.querySelector('.nav-prev'), projects[projectIndex - 1]);
  linkNav(detailPage.querySelector('.nav-next'), projects[projectIndex + 1]);
}

// --- 공유하기 · 문의하기 (프로젝트 상세) ---
// 문의는 관리자 화면의 서버로 보내고, 관리자 화면의 "문의" 탭에 쌓입니다.
// 내 컴퓨터에서 띄운 화면은 실제 문의함에 쌓이지 않도록 내 컴퓨터의 관리자 서버로 보냅니다.
const INQUIRY_API = window.location.hostname === 'localhost'
  ? 'http://localhost:8081/api/inquiry'
  : 'https://yeorumdesign-admin.vercel.app/api/inquiry';

function siteToast(message) {
  let el = document.querySelector('.site-toast');
  if (!el) {
    el = document.createElement('p');
    el.className = 'site-toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  requestAnimationFrame(() => el.classList.add('is-on'));
  clearTimeout(el.timer);
  el.timer = setTimeout(() => el.classList.remove('is-on'), 2500);
}

async function shareProject(project) {
  const url = `${window.location.origin}${window.location.pathname}?id=${encodeURIComponent(project.id)}${window.YRD.lang === 'en' ? '&lang=en' : ''}`;
  // 휴대폰에서는 카카오톡 등을 고르는 기본 공유 창을, 컴퓨터에서는 링크 복사를 씁니다.
  if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: `${project.title} — YRD`, url });
    } catch (e) { /* 공유 창을 그냥 닫은 경우 */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    siteToast('링크를 복사했어요');
  } catch (e) {
    window.prompt(window.YRD.t('아래 링크를 복사해 주세요'), url);
  }
}

function initProjectActions(project) {
  const actions = document.getElementById('quickActions');
  const dialog = document.getElementById('inquiry');
  if (!actions || !dialog || !project) return;

  const form = dialog.querySelector('.inquiry-form');
  const errorEl = dialog.querySelector('.inquiry-error');
  const submit = form.querySelector('[type="submit"]');
  const opener = actions.querySelector('[data-action="inquiry"]');
  dialog.querySelector('.inquiry-project').textContent = project.title;
  actions.hidden = false;

  const showError = (message, field) => {
    errorEl.textContent = message;
    errorEl.hidden = !message;
    form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    const input = field && form.elements[field];
    if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
  };

  // 뒤 화면을 막지 않는 작은 창이라 show()로 엽니다. 닫아도 쓰던 내용은 남아 있습니다.
  const open = () => {
    showError('');
    dialog.show();
    // 휴대폰에서는 열자마자 키보드가 화면을 가리지 않게 합니다
    if (window.matchMedia('(pointer: fine)').matches) form.elements.name.focus();
  };
  dialog.addEventListener('toggle', () => opener.setAttribute('aria-expanded', String(dialog.open)));

  opener.addEventListener('click', () => (dialog.open ? dialog.close() : open()));
  actions.querySelector('[data-action="share"]').addEventListener('click', () => shareProject(project));
  dialog.querySelector('.inquiry-close').addEventListener('click', () => dialog.close());
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && dialog.open) dialog.close(); });
  document.addEventListener('pointerdown', e => {
    if (dialog.open && !dialog.contains(e.target) && !opener.contains(e.target)) dialog.close();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const value = name => form.elements[name].value.trim();
    if (!value('name')) return showError('이름을 입력해 주세요.', 'name');
    if (!value('contact')) return showError('전화번호나 이메일을 입력해 주세요.', 'contact');
    if (!value('message')) return showError('문의 내용을 입력해 주세요.', 'message');

    showError('');
    submit.disabled = true;
    submit.textContent = '보내는 중…';
    try {
      const res = await fetch(INQUIRY_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          projectTitle: project.title,
          name: value('name'),
          contact: value('contact'),
          message: value('message'),
          website: value('website'),
          lang: window.YRD.lang,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(data.error || '문의를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.', data.field);
      form.reset();
      dialog.close();
      siteToast('문의가 전달됐어요. 곧 연락드릴게요');
    } catch (err) {
      showError('문의를 보내지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    } finally {
      submit.disabled = false;
      submit.textContent = '보내기';
    }
  });
}

// --- 관리자 화면 미리보기 ---
// 관리자 화면이 이 페이지를 새 탭으로 열고, 저장하기 전의 프로젝트 내용을 보내 줍니다.
// 편집기에서 고칠 때마다 다시 보내 주므로, 받을 때마다 보던 위치를 지킨 채 새로 그립니다.
// 아무나 내용을 바꿔 보여 주지 못하도록, 관리자 화면 주소에서 온 것만 받습니다.
const PREVIEW_ORIGINS = [
  'https://yeorumdesign-admin.vercel.app',
  'https://yrd-portfolio-admin-two.vercel.app', // 예전 주소
];

function initPreview() {
  const asked = new URLSearchParams(window.location.search).has('preview');
  const admin = window.opener || (window.parent !== window ? window.parent : null);
  if (!asked || !admin) return false;
  window.addEventListener('message', e => {
    if (e.source !== admin) return;
    if (e.origin !== window.location.origin && !PREVIEW_ORIGINS.includes(e.origin)) return;
    if (e.data && e.data.type === 'yrd-preview' && e.data.project) {
      const y = window.scrollY;
      initProjectDetail([e.data.project], e.data.project);
      window.scrollTo(0, y);
    }
  });
  admin.postMessage({ type: 'yrd-preview-ready' }, '*');
  return true;
}

// --- Contact Page ---
function initContact(data) {
  const page = document.querySelector('.contact-page');
  if (!page || !data) return;

  const set = (sel, val) => {
    const el = page.querySelector(sel);
    if (el && val) el.innerHTML = val;
  };

  set('[data-field="phone"]', `<a href="tel:${data.phone.replace(/-/g, '')}">${data.phone}</a>`);
  set('[data-field="email"]', `<a href="mailto:${data.email}">${data.email}</a>`);
  set('[data-field="instagram"]', `<a href="https://instagram.com/${data.instagram.replace('@', '')}" target="_blank" rel="noopener">${data.instagram}</a>`);
  set('[data-field="address"]', data.address.replace(/\n/g, '<br>'));
  set('[data-field="hours"]', data.hours.replace(/\n/g, '<br>'));
}

// --- Footer ---
function initFooter(contact) {
  document.querySelectorAll('[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });
  const info = document.querySelector('[data-footer-info]');
  if (!info || !contact) return;
  // 인스타그램은 계정으로 바로 갈 수 있게 링크로 넣습니다
  const handle = (contact.instagram || '').trim().replace(/^@/, '');
  const instagram = handle
    && `<a href="https://instagram.com/${encodeURIComponent(handle)}" target="_blank" rel="noopener">@${esc(handle)}</a>`;
  info.innerHTML = [contact.address, contact.phone, contact.email]
    .map(v => v && esc(v).replace(/\n/g, ' '))
    .concat(instagram)
    .filter(Boolean)
    .map(v => `<span>${v}</span>`)
    .join('');
}

// --- About Page ---
function initAbout(data, projects) {
  if (!data) return;
  projects = projects || [];

  const set = (key, val) => {
    const el = document.querySelector(`[data-about="${key}"]`);
    if (el && val) el.textContent = val;
  };
  set('headline', data.headline);
  set('tagline', data.tagline);
  set('historyTitle', data.historyTitle);
  set('peopleTitle', data.peopleTitle);
  set('peopleBody', data.peopleBody);
  const tagline = document.querySelector('[data-about="tagline"]');
  if (tagline) tagline.hidden = !tagline.textContent.trim();

  // 비전, 소통, 꼼꼼함…: 왼쪽 이름, 오른쪽 제목과 글
  const values = (data.values || []).filter(v => v.title);
  const valuesEl = document.querySelector('.about-values');
  if (valuesEl && values.length) {
    valuesEl.innerHTML = values.map(v => `
      <div class="value-row">
        <p class="value-label">${esc(v.label)}</p>
        <div>
          <h2 class="value-title">${esc(v.title)}</h2>
          ${v.body ? `<p class="value-text">${esc(v.body)}</p>` : ''}
        </div>
      </div>`).join('');
    valuesEl.hidden = false;
  }

  // Studio photo — fall back to the first project image until one is uploaded
  const heroSrc = data.image || projects[0]?.image;
  const hero = document.querySelector('.about-hero');
  if (hero && heroSrc) {
    hero.querySelector('img').src = heroSrc;
    hero.hidden = false;
  }

  initPeople(data.people);
  initRecords(data.history);
  initHistory(projects);
}

// 함께 일하는 사람들: 스크롤을 내리면 화면이 멈춘 채 카드가 오른쪽에서 아치를 그리며 한 장씩 돌아와 3D로 뒤집히며 열립니다.
// 마우스를 움직이면 카드가 따라 기울고, 잡아 돌리거나 누르면 앞뒤로 뒤집힙니다.
function initPeople(people) {
  const section = document.querySelector('.people');
  people = (people || []).filter(p => p.name);
  if (!section || !people.length) return;

  const stage = section.querySelector('.people-stage');
  const track = section.querySelector('.people-track');
  const ARCH = 14 * Math.PI / 180; // 옆 카드까지의 각도: 클수록 둥글게 돕니다
  const HOLD = 0.5; // 가운데에 멈춰 있는 비율 (style.css 의 .people.is-pinned 높이와 같은 값)
  const EDGES = [-4, -3, -2, -1, 0, 1, 2, 3, 4]; // 겹겹이 쌓아 카드 두께를 만듭니다(px)
  const sides = `
          ${EDGES.map(z => `<span class="card3d-edge" style="transform: translateZ(${z}px)"></span>`).join('')}
          <div class="card3d-face card3d-back" aria-hidden="true"></div>`;
  track.innerHTML = people.map(p => `
    <li class="person">
      <div class="person-photo">
        <div class="card3d">${sides}
          <div class="card3d-face card3d-front">${p.image
            ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" draggable="false">`
            : '<svg class="person-blank" viewBox="0 0 120 160" aria-hidden="true"><circle cx="60" cy="68" r="24"/><path d="M12 160c0-32 20-52 48-52s48 20 48 52z"/></svg>'}
            <div class="person-text">
              <h3 class="person-name">${esc(p.name)}</h3>
              ${p.role ? `<p class="person-role">${esc(p.role)}</p>` : ''}
              ${p.body ? `<p class="person-body">${esc(p.body)}</p>` : ''}
            </div>
          </div>
        </div>
      </div>
    </li>`).join('');
  section.hidden = false;

  // 움직임을 줄인 기기에서는 멈추거나 돌지 않고, 손으로 옆으로 넘겨 봅니다
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  section.classList.add('is-pinned');

  // 첫 사람 왼쪽과 마지막 사람 오른쪽이 비지 않게, 뒷면만 있는 카드로 아치를 끝까지 잇습니다
  const last = people.length - 1;
  const EXTRA = 3;
  const extra = `<li class="person" aria-hidden="true"><div class="person-photo"><div class="card3d">${sides}</div></div></li>`.repeat(EXTRA);
  track.insertAdjacentHTML('afterbegin', extra);
  track.insertAdjacentHTML('beforeend', extra);

  const cards = [...track.children].map((li, n) => ({
    li,
    i: n - EXTRA, // 0 = 첫 사람
    blank: n < EXTRA || n - EXTRA > last,
    box: li.querySelector('.person-photo'),
    body: li.querySelector('.card3d'),
    spin: 0,      // 손으로 돌린 각도
    spinTo: 0,
  }));
  section.style.setProperty('--turns', last);

  const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
  const smooth = t => t * t * (3 - 2 * t);
  const tilt = { x: 0, y: 0, toX: 0, toY: 0 };
  let at = -0.5;     // 지금 보이는 자리: 0 = 첫 사람, -0.5 = 첫 카드가 아직 옆면
  let grab = null;
  let frame = 0;
  let before = 0;

  // 스크롤 위치 → 가야 할 자리
  function target() {
    const top = section.getBoundingClientRect().top;
    if (top > 0) return -0.5 * smooth(clamp(top / (window.innerHeight * 0.8)));
    // 한 사람 몫의 스크롤 중 절반은 가운데에 걸려 멈춰 있고, 나머지 절반 동안 다음 사람으로 넘어갑니다
    const progress = clamp(-top / Math.max(section.offsetHeight - stage.offsetHeight, 1));
    const raw = clamp(progress * (last + HOLD) - HOLD / 2, 0, last);
    const from = Math.floor(raw);
    return from + smooth(clamp((raw - from - HOLD / 2) / (1 - HOLD)));
  }

  function draw(now) {
    const dt = Math.min((now - before) / 1000, 0.1);
    before = now;
    const ease = speed => 1 - Math.exp(-dt * speed);
    at += (target() - at) * ease(6);
    tilt.x += (tilt.toX - tilt.x) * ease(8);
    tilt.y += (tilt.toY - tilt.y) * ease(8);

    const radius = cards[0].box.offsetWidth * 1.15 / Math.sin(ARCH); // 아치를 이루는 큰 원의 반지름

    cards.forEach(card => {
      const i = card.i;
      const angle = (i - at) * ARCH;
      card.li.style.transform = `translate3d(${(Math.sin(angle) * radius).toFixed(1)}px, ${((1 - Math.cos(angle)) * radius).toFixed(1)}px, 0) rotate(${angle.toFixed(4)}rad)`;
      card.li.style.visibility = Math.abs(i - at) > 3 ? 'hidden' : '';

      // 가운데에서 멀수록 계속 돌아가 있습니다: 한가운데 0도, 반 칸 90도(옆면), 옆자리 127도, 그다음 152도.
      // 반 칸에서 정확히 옆면이라 얼굴이 보이는 카드는 늘 한 장입니다
      const d = i - at;
      const turn = Math.atan(d * 2) * 360 / Math.PI;
      const here = smooth(clamp(1 - Math.abs(d)));
      if (here < 0.05 && !(grab && grab.card === card)) card.spinTo = 0; // 다시 돌아오면 앞면부터
      card.spin += (card.spinTo - card.spin) * ease(grab && grab.card === card ? 30 : 7);

      const sway = Math.sin(now / 1400 + i) * 4 * here; // 가만히 있어도 살짝 숨 쉬듯
      const rotY = turn + (tilt.x * 16 - 6) * here + sway + card.spin;
      const rotX = -tilt.y * 10 * here;
      card.body.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
      card.box.classList.toggle('is-here', here > 0.5 && !card.blank);
    });
    frame = requestAnimationFrame(draw);
  }

  // 화면에 보일 때만 움직입니다
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry.isIntersecting) return;
    before = performance.now();
    frame = requestAnimationFrame(draw);
  }).observe(section);

  // 마우스를 따라 기울기
  stage.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || grab) return;
    const card = cards[EXTRA + clamp(Math.round(at), 0, last)].box.getBoundingClientRect();
    tilt.toX = clamp((e.clientX - card.left - card.width / 2) / card.width, -1, 1);
    tilt.toY = clamp((e.clientY - card.top - card.height / 2) / card.height, -1, 1);
  });
  stage.addEventListener('pointerleave', () => { tilt.toX = 0; tilt.toY = 0; });

  // 잡아서 돌리기, 눌러서 뒤집기
  cards.forEach(card => {
    card.box.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !card.box.classList.contains('is-here')) return;
      grab = { card, x: e.clientX, from: card.spinTo, moved: 0 };
      tilt.toX = 0;
      tilt.toY = 0;
      card.box.setPointerCapture(e.pointerId);
    });
    card.box.addEventListener('pointermove', e => {
      if (!grab || grab.card !== card) return;
      grab.moved = e.clientX - grab.x;
      card.spinTo = grab.from + grab.moved * 0.6;
    });
    const drop = e => {
      if (!grab || grab.card !== card) return;
      const tapped = e.type === 'pointerup' && Math.abs(grab.moved) < 6;
      card.spinTo = tapped ? grab.from + 180 : Math.round(card.spinTo / 180) * 180; // 가까운 면에서 멈춤
      grab = null;
    };
    card.box.addEventListener('pointerup', drop);
    card.box.addEventListener('pointercancel', drop);
  });
}

// 회사 연혁: 왼쪽 상자(연도나 매체 이름)마다 오른쪽에 줄 목록
function initRecords(items) {
  const section = document.querySelector('[data-about-section="records"]');
  items = (items || []).filter(h => h.title);
  if (!section || !items.length) return;

  const labels = [...new Set(items.map(h => String(h.year || '')))];
  // 모두 연도면 최근 것부터, 이름이 섞여 있으면 관리자에서 정한 순서 그대로
  if (labels.every(l => /^\d{4}$/.test(l))) labels.sort((a, b) => b - a);

  section.querySelector('.records').innerHTML = labels.map(label => `
    <div class="record-group">
      <p class="record-label">${esc(label)}</p>
      <ul class="record-rows">${items.filter(h => String(h.year || '') === label).map(h => {
        const link = /^https?:\/\//.test(h.link || '') ? h.link : '';
        const inner = `
            <span class="record-title">${esc(h.title)}</span>
            ${h.body ? `<span class="record-meta">${esc(h.body)}</span>` : ''}
            ${link ? '<span class="tl-arrow" aria-hidden="true">→</span>' : ''}`;
        return `
        <li>${link
          ? `<a class="record-row" href="${esc(link)}" target="_blank" rel="noopener">${inner}</a>`
          : `<div class="record-row">${inner}</div>`}</li>`;
      }).join('')}</ul>
    </div>`).join('');
  section.hidden = false;
}

// --- About: History timeline ---
// 완공한 프로젝트를 연도별로 자동으로 보여 줍니다
function initHistory(projects) {
  const section = document.querySelector('[data-about-section="history"]');
  if (!section) return;

  const yearOf = v => String(v || '').slice(0, 4);
  const entries = projects.filter(p => p.year).map(p => ({
    year: yearOf(p.year),
    title: p.title,
    body: [p.location, categoryName(p.category)].filter(Boolean).join(' · '),
    image: p.thumbnail || p.image,
    href: detailUrl(p),
  }));
  if (!entries.length) return;

  const years = [...new Set(entries.map(e => e.year))].sort((a, b) => b - a);

  section.querySelector('.timeline').innerHTML = years.map(year => {
    const rows = entries.filter(e => e.year === year).map(e => {
      return `
        <li>
          <a class="tl-row" href="${e.href}">
            <span class="tl-thumb">${e.image ? `<img src="${esc(e.image)}" alt="" loading="lazy">` : ''}</span>
            <span class="tl-title">${esc(e.title)}</span>
            <span class="tl-meta">${esc(e.body)}</span>
            <span class="tl-arrow" aria-hidden="true">→</span>
          </a>
        </li>`;
    }).join('');
    return `
      <div class="tl-group">
        <p class="tl-year">${year}</p>
        <ul class="tl-rows">${rows}</ul>
      </div>`;
  }).join('');

  section.hidden = false;
}

// --- Init ---
document.addEventListener('DOMContentLoaded', async () => {
  await window.YRD.ready;
  window.YRD.start();
  const [allProjects, contact] = await Promise.all([
    loadJSON('data/projects.json'),
    loadJSON('data/contact.json'),
  ]);
  // 관리자 화면에서 "숨김"으로 둔 프로젝트는 목록·상세·연혁 어디에도 내보내지 않습니다.
  const projects = allProjects && allProjects.filter(p => !p.hidden);

  initFooter(contact);

  if (document.querySelector('.home-page')) {
    protectHomeImages();
    const [home, kv, about] = await Promise.all([
      loadJSON('data/home.json'), loadJSON('data/kv.json'), loadJSON('data/about.json'),
    ]);
    initHero(kv && kv.length ? kv : projects);
    initHome(home, about);
  }

  if (document.querySelector('.works-page')) {
    initWorks(projects);
  }

  if (document.querySelector('.project-detail-page')) {
    if (!initPreview()) {
      initProjectDetail(projects);
      const id = new URLSearchParams(window.location.search).get('id');
      initProjectActions((projects || []).find(p => p.id === id));
    }
  }

  if (document.querySelector('.contact-page')) {
    initContact(contact);
  }

  if (document.querySelector('.about-page')) {
    let about = await loadJSON('data/about.json');
    // 로컬에서 모양을 볼 때만: about.html?demo → 예시 사람과 연혁 (demo-about.json 은 커밋하지 않습니다)
    if (location.hostname === 'localhost' && new URLSearchParams(location.search).has('demo')) {
      about = { ...about, ...(await loadJSON('data/demo-about.json')) };
    }
    initAbout(about, projects);
  }
});
