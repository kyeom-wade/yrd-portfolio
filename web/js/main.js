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

// --- Header: active nav + scrolled border ---
(function () {
  const header = document.querySelector('.site-header');
  if (!header) return;

  const page = location.pathname.split('/').pop() || 'index.html';
  const key = page.startsWith('project-detail') ? 'works' : page.replace('.html', '');
  const active = header.querySelector(`[data-nav="${key}"]`);
  if (active) active.classList.add('active');

  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 4);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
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

// --- Home ---
// 홈에 보여 줄 프로젝트 수. 나머지는 "전체 보기"로 갑니다.
const HOME_PROJECTS = 6;

function initHome(home, projects) {
  const lead = document.querySelector('[data-home-lead]');
  if (lead && home && home.projectsBody) {
    // Split into words so each one can fill in as the visitor scrolls
    // Line breaks in the copy become real line breaks
    lead.innerHTML = home.projectsBody.trim().split(/\n+/)
      .map(line => line.trim().split(/\s+/).map(w => `<span class="word">${esc(w)}</span>`).join(' '))
      .join('<br>');
  }

  // 프로젝트를 연도별로 보여 줍니다(회사 소개의 연혁과 같은 구조). 줄을 누르면 상세 페이지로 갑니다.
  // 넓은 화면에서는 줄에 마우스를 올리면 그 프로젝트의 사진이 커서를 따라옵니다.
  const list = (projects || []).filter(p => p.year).slice(0, HOME_PROJECTS);
  const story = document.getElementById('story');
  if (story && list.length) {
    story.querySelector('.timeline').innerHTML = timelineHTML(list.map(projectEntry));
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

  const words = [...document.querySelectorAll('.home-statement .word')];
  if (reduceMotion) {
    words.forEach(w => w.classList.add('is-on'));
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

    // 1. Hero shrinks from full-screen into a shorter, inset rounded card.
    //    It sits behind the header, so the card's top clears the compact header.
    if (stage && banner) {
      const distance = stage.offsetHeight - banner.offsetHeight;
      const p = clamp(-stage.getBoundingClientRect().top / Math.max(distance, 1));
      const W = window.innerWidth;
      const H = banner.offsetHeight;
      const containerEdge = Math.max(24, (W - 1100) / 2);
      const x = (desktop.matches ? containerEdge : 20) * p;
      const topEnd = header + (desktop.matches ? 24 : 16);
      // Final card height: ~60% of the screen on desktop, a 4:5 card on mobile
      const cardEnd = desktop.matches
        ? Math.max(360, Math.min(vh * 0.6, 640))
        : Math.min((W - 40) * 1.25, H - topEnd - 16);
      const bottomEnd = Math.max(0, H - topEnd - cardEnd);
      const top = topEnd * p;
      const bottom = bottomEnd * p;
      banner.style.clipPath = `inset(${top}px ${x}px ${bottom}px round ${28 * p}px)`;
      banner.style.setProperty('--hero-p', p.toFixed(3));
      banner.style.setProperty('--clip-top', `${top}px`);
      banner.style.setProperty('--clip-bottom', `${bottom}px`);
      // Pull the next section up so there's no empty gap under the finished card
      stage.style.marginBottom = `${-bottomEnd}px`;
    }

    // 2. Statement fills in word by word
    if (statement && words.length) {
      const r = statement.getBoundingClientRect();
      const p = clamp((vh * 0.85 - r.top) / (vh * 0.5 + r.height * 0.5));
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

// --- Home: hover reveal (프로젝트 목록) ---
// 줄에 마우스를 올리면 그 줄의 사진이 나타나 커서를 조금 늦게 따라옵니다.
// 마우스가 없는 기기에서는 켜지 않고, 사진을 줄마다 그대로 보여 줍니다.
function initStoryHover(story) {
  const float = story.querySelector('.story-float');
  const list = story.querySelector('.timeline');
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 769px)');
  if (!float || !list || !canHover.matches) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const img = float.querySelector('img');
  const steps = [...list.querySelectorAll('.tl-row')];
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

  // 줄 전체(왼쪽 연도 칸 포함)에서 걸리도록, 커서의 높이로 어느 줄인지 찾습니다.
  let active = null;
  const rowAt = clientY => steps.find(step => {
    const r = step.parentElement.getBoundingClientRect(); // li: 줄 사이 선까지 포함
    return clientY >= r.top && clientY < r.bottom;
  }) || null;
  const setActive = step => {
    if (step === active) return false;
    active?.classList.remove('is-active');
    active?.closest('.tl-group').classList.remove('has-active');
    active = step;
    step?.classList.add('is-active');
    step?.closest('.tl-group').classList.add('has-active');
    list.classList.toggle('is-hovering', Boolean(step));
    return true;
  };

  list.addEventListener('mousemove', e => {
    if (!canHover.matches) return;
    const step = rowAt(e.clientY);
    const changed = setActive(step);
    if (!step || !step.dataset.img) { hide(); return; }
    if (changed) {
      img.src = step.dataset.img;
      if (!shown) [x, y] = target(e); // 처음 나타날 때는 커서 자리에서 바로 시작
      shown = true;
      float.classList.add('is-visible');
      if (!reduceMotion && img.animate) {
        img.animate(
          [{ opacity: 0, transform: 'scale(0.92)' }, { opacity: 1, transform: 'scale(1)' }],
          { duration: 350, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
    }
    follow(e);
  });
  list.addEventListener('mouseleave', () => { setActive(null); hide(); });
  // 연도 칸을 눌러도 그 줄의 프로젝트로 갑니다
  list.addEventListener('click', e => {
    if (!e.target.closest('a') && active?.href) window.location.href = active.href;
  });
  window.addEventListener('scroll', () => { setActive(null); hide(); }, { passive: true });
}

// --- Works Page ---
const PAGE_SIZE = 9;

function initWorks(projects) {
  const grid = document.querySelector('.works-grid');
  if (!grid || !projects) return;

  const pagination = document.querySelector('.pagination');
  const emptyState = document.querySelector('.empty-state');
  const pages = Math.max(1, Math.ceil(projects.length / PAGE_SIZE));
  let page = 1;

  function render() {
    const start = (page - 1) * PAGE_SIZE;
    grid.innerHTML = projects.slice(start, start + PAGE_SIZE).map(postCard).join('');
    emptyState.hidden = projects.length > 0;

    if (pages <= 1) { pagination.innerHTML = ''; return; }
    const nums = Array.from({ length: pages }, (_, i) => i + 1);
    pagination.innerHTML = `
      <button class="page-arrow" data-page="${page - 1}" ${page === 1 ? 'disabled' : ''} aria-label="이전 페이지">←</button>
      ${nums.map(n => `<button class="page-num${n === page ? ' active' : ''}" data-page="${n}">${n}</button>`).join('')}
      <button class="page-arrow" data-page="${page + 1}" ${page === pages ? 'disabled' : ''} aria-label="다음 페이지">→</button>`;
  }

  pagination.addEventListener('click', e => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    page = Number(btn.dataset.page);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  render();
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
  setText('.meta-item.category', project.category);
  setText('.meta-item.location', project.location);
  setText('.meta-item.year', project.year);
  setText('.description-text', project.description);

  // Specs — hide rows without a value
  const specs = {
    '.spec-client': project.specs?.client,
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

// --- 관리자 화면 미리보기 ---
// 관리자 화면이 이 페이지를 새 탭으로 열고, 저장하기 전의 프로젝트 내용을 보내 줍니다.
// 편집기에서 고칠 때마다 다시 보내 주므로, 받을 때마다 보던 위치를 지킨 채 새로 그립니다.
// 아무나 내용을 바꿔 보여 주지 못하도록, 관리자 화면 주소에서 온 것만 받습니다.
const PREVIEW_ORIGINS = ['https://yrd-portfolio-admin-two.vercel.app'];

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
  set('visionTitle', data.visionTitle);
  set('historyTitle', data.historyTitle);
  set('intro', data.intro || data.body);
  document.querySelectorAll('[data-about="tagline"], [data-about="visionTitle"]').forEach(el => {
    el.hidden = !el.textContent.trim();
  });

  // Studio photo — fall back to the first project image until one is uploaded
  const heroSrc = data.image || projects[0]?.image;
  const hero = document.querySelector('.about-hero');
  if (hero && heroSrc) {
    hero.querySelector('img').src = heroSrc;
    hero.hidden = false;
  }

  const principles = (data.principles || []).filter(p => p.title || p.body);
  if (principles.length) {
    document.getElementById('principleGrid').innerHTML = principles.map(p => `
      <div class="principle">
        ${p.image ? `<div class="principle-img"><img src="${esc(p.image)}" alt="" loading="lazy"></div>` : ''}
        <h3 class="principle-title">${esc(p.title)}</h3>
        <p class="principle-body">${esc(p.body)}</p>
      </div>`).join('');
    document.querySelector('[data-about-section="principles"]').hidden = false;
  }

  initHistory(data, projects);
}

// --- 연도별 목록 (회사 소개의 연혁, 홈의 프로젝트) ---
// entries: { year, title, body, image, href }. 연도는 최신부터, 같은 해 안에서는 받은 순서대로 놓습니다.
const yearOf = v => String(v || '').slice(0, 4);
const projectEntry = p => ({
  year: yearOf(p.year),
  title: p.title,
  body: [p.location, p.category].filter(Boolean).join(' · '),
  image: p.thumbnail || p.image,
  href: detailUrl(p),
});

function timelineHTML(entries) {
  const years = [...new Set(entries.map(e => e.year))].sort((a, b) => b - a);
  return years.map(year => {
    const rows = entries.filter(e => e.year === year).map(e => {
      const tag = e.href ? 'a' : 'div';
      const href = e.href ? ` href="${e.href}"` : '';
      return `
        <li>
          <${tag} class="tl-row"${href} data-img="${esc(e.image || '')}">
            <span class="tl-thumb">${e.image ? `<img src="${esc(e.image)}" alt="" loading="lazy">` : ''}</span>
            <span class="tl-title">${esc(e.title)}</span>
            <span class="tl-meta">${esc(e.body)}</span>
            ${e.href ? '<span class="tl-arrow" aria-hidden="true">→</span>' : '<span></span>'}
          </${tag}>
        </li>`;
    }).join('');
    return `
      <div class="tl-group">
        <p class="tl-year">${year}</p>
        <ul class="tl-rows">${rows}</ul>
      </div>`;
  }).join('');
}

// --- About: History timeline ---
function initHistory(data, projects) {
  const section = document.querySelector('[data-about-section="history"]');
  if (!section) return;

  // Custom milestones from the CMS + completed projects
  const entries = [
    ...(data.history || []).filter(h => h.year && h.title).map(h => ({
      year: yearOf(h.year), title: h.title, body: h.body || '', image: h.image || '',
    })),
    ...projects.filter(p => p.year).map(projectEntry),
  ];
  if (!entries.length) return;

  section.querySelector('.timeline').innerHTML = timelineHTML(entries);

  section.hidden = false;
}

// --- Init ---
document.addEventListener('DOMContentLoaded', async () => {
  const [allProjects, contact] = await Promise.all([
    loadJSON('data/projects.json'),
    loadJSON('data/contact.json'),
  ]);
  // 관리자 화면에서 "숨김"으로 둔 프로젝트는 목록·상세·연혁 어디에도 내보내지 않습니다.
  const projects = allProjects && allProjects.filter(p => !p.hidden);

  initFooter(contact);

  if (document.querySelector('.home-page')) {
    const [home, kv, about] = await Promise.all([
      loadJSON('data/home.json'), loadJSON('data/kv.json'), loadJSON('data/about.json'),
    ]);
    initHero(kv && kv.length ? kv : projects);
    initHome(home, projects);
  }

  if (document.querySelector('.works-page')) {
    initWorks(projects);
  }

  if (document.querySelector('.project-detail-page')) {
    if (!initPreview()) initProjectDetail(projects);
  }

  if (document.querySelector('.contact-page')) {
    initContact(contact);
  }

  if (document.querySelector('.about-page')) {
    initAbout(await loadJSON('data/about.json'), projects);
  }
});
