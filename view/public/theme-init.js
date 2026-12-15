(function () {
  if (localStorage.getItem('praxis-transparency') === 'reduced') {
    document.documentElement.dataset.transparency = 'reduced';
  }
  const storedTheme = localStorage.getItem('praxis-theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark =
    storedTheme === 'dark' ||
    ((!storedTheme || storedTheme === 'system') && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', isDark ? '#1a1a1e' : '#ffffff');
})();
