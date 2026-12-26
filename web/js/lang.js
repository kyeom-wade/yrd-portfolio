/* ============================================
   한국어 / 영어 전환
   - 번역은 data/en.json 에 "한국어 문장": "영어 문장" 으로 짝지어 둡니다.
   - 짝이 없는 문장은 한국어 그대로 나옵니다. (관리자 화면에서 새로 쓴 글 등)
   - 화면은 항상 한국어로 그리고, 영어일 때 글자만 바꿔 끼웁니다. 그래서 새로고침 없이 전환됩니다.
   - 화면이 그려지기 전에 언어를 정해야 해서 <head>에서 불러옵니다.
   ============================================ */
window.YRD = (function () {
  const KEY = 'yrd-lang';
  const ATTRS = ['placeholder', 'aria-label', 'alt'];
  const root = document.documentElement;
  const param = new URLSearchParams(window.location.search).get('lang'); // 공유한 영어 링크: ?lang=en
  const remember = value => { try { localStorage.setItem(KEY, value); } catch (e) { /* 저장이 막힌 브라우저 */ } };
  const saved = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };

  let lang = (['en', 'ko'].includes(param) ? param : saved()) === 'en' ? 'en' : 'ko';
  if (['en', 'ko'].includes(param)) remember(param);

  let dict = {};
  let loading = null;
  const load = () => {
    loading = loading || fetch('data/en.json').then(r => r.json()).then(d => { dict = d; })
      .catch(e => { loading = null; console.warn('Failed to load data/en.json:', e); });
    return loading;
  };

  // 한국어 문장 → 지금 언어의 문장. "서울 중구 · 2023"처럼 이어 붙인 글은 조각마다 바꿉니다.
  const t = text => {
    if (lang !== 'en' || typeof text !== 'string') return text;
    const key = text.trim();
    if (!key) return text;
    const found = dict[key]
      || (key.includes(' · ') && key.split(' · ').map(part => dict[part] || part).join(' · '))
      || (key.endsWith(' — YRD') && `${dict[key.slice(0, -6)] || key.slice(0, -6)} — YRD`);
    return found ? text.replace(key, () => found) : text;
  };

  // 글자마다 원래 한국어를 기억해 두었다가 되돌릴 때 씁니다: 글자 → { ko, shown }
  const texts = new WeakMap();
  const attrs = new WeakMap();
  const swap = (store, key, now, write) => {
    const known = store.get(key);
    const ko = known && known.shown === now ? known.ko : now; // 그 사이 다른 글로 바뀌었으면 새 글이 원문
    const shown = t(ko);
    if (known || shown !== ko) store.set(key, { ko, shown });
    if (shown !== now) write(shown);
  };
  const applyText = node => {
    const parent = node.parentElement;
    if (!parent || parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE') return;
    swap(texts, node, node.nodeValue, v => { node.nodeValue = v; });
  };
  const applyAttrs = el => ATTRS.forEach(name => {
    if (!el.hasAttribute(name) || el.classList.contains('lang-toggle')) return;
    if (!attrs.has(el)) attrs.set(el, new Map());
    swap(attrs.get(el), name, el.getAttribute(name), v => el.setAttribute(name, v));
  });
  const apply = node => {
    if (node.nodeType === Node.TEXT_NODE) return applyText(node);
    if (node.nodeType !== Node.ELEMENT_NODE) return undefined;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) applyText(walker.currentNode);
    applyAttrs(node);
    node.querySelectorAll(ATTRS.map(a => `[${a}]`).join()).forEach(applyAttrs);
    return undefined;
  };

  const markToggle = () => document.querySelectorAll('.lang-toggle').forEach(btn => {
    btn.querySelectorAll('[data-lang]').forEach(el => el.classList.toggle('is-on', el.dataset.lang === lang));
    btn.setAttribute('aria-label', lang === 'en' ? '한국어로 보기' : 'View in English');
  });

  async function setLang(next) {
    await load();
    lang = next;
    root.lang = lang;
    remember(lang);
    const url = new URL(window.location.href);
    if (lang === 'en') url.searchParams.set('lang', 'en');
    else url.searchParams.delete('lang');
    window.history.replaceState(window.history.state, '', url);
    apply(root);
    markToggle();
    window.dispatchEvent(new Event('yrd:lang'));
    window.dispatchEvent(new Event('resize')); // 글 길이가 달라져 바뀐 자리를 다시 계산하게 합니다
  }

  if (lang === 'en') {
    root.lang = 'en';
    // 영어로 처음 들어올 때만: 번역 전의 한국어가 보이지 않게 잠깐 가립니다. 늦어도 1.5초 뒤에는 보입니다.
    root.classList.add('is-translating');
    setTimeout(() => root.classList.remove('is-translating'), 1500);
  }
  const ready = lang === 'en' ? load() : Promise.resolve();

  const start = () => {
    markToggle();
    document.querySelectorAll('.lang-toggle').forEach(btn => {
      btn.addEventListener('click', () => setLang(lang === 'en' ? 'ko' : 'en'));
      // 누르기 직전에 번역을 받아 두어 바로 바뀌게 합니다
      ['pointerenter', 'focus', 'touchstart'].forEach(name => btn.addEventListener(name, load, { passive: true }));
    });
    apply(root);
    // 나중에 그려지는 글(목록, 알림, 오류 안내)도 바로 바꿉니다
    new MutationObserver(list => {
      if (lang !== 'en') return;
      list.forEach(m => (m.type === 'characterData' ? applyText(m.target) : m.addedNodes.forEach(apply)));
    }).observe(root, { childList: true, characterData: true, subtree: true });
    root.classList.remove('is-translating');
  };

  return { ready, start, t, get lang() { return lang; } };
})();
