/* ============================================
   라이트 / 다크 모드
   - 색은 tokens.css 의 [data-theme="dark"] 에 있습니다. 여기서는 어느 쪽인지만 정합니다.
   - 직접 고른 적이 없으면 기기 설정을 따릅니다.
   - 화면이 그려지기 전에 정해야 깜빡이지 않아서 <head>에서 불러옵니다.
   - 공개 사이트와 관리자 화면이 함께 씁니다. 고치면 admin/theme.js 로 복사합니다.
   ============================================ */
(function () {
  const KEY = 'yrd-theme';
  const root = document.documentElement;
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const read = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  let chosen = ['light', 'dark'].includes(read()) ? read() : null;

  const apply = () => {
    const theme = chosen || (system.matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    document.querySelectorAll('.theme-toggle').forEach(btn => btn.setAttribute('aria-pressed', String(theme === 'dark')));
  };
  apply();
  system.addEventListener('change', apply);
  window.addEventListener('storage', e => { if (e.key === KEY) { chosen = e.newValue; apply(); } });

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.theme-toggle').forEach(btn => btn.addEventListener('click', () => {
      chosen = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, chosen); } catch (e) { /* 이번 화면에만 적용 */ }
      apply();
    }));
    apply();
  });
})();
