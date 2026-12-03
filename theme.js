// Runs in <head> before the page draws, so a saved light/dark choice shows without a flash.
try {
  const t = localStorage.getItem('theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch (e) { /* storage blocked: follow the device setting */ }
