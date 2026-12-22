// Runs before first paint: the opening plays once per visit, and a tap or key skips it.
const root = document.documentElement;
const skip = () => root.classList.add('booted');
try {
  if (sessionStorage.getItem('poke-route:booted')) skip();
  sessionStorage.setItem('poke-route:booted', '1');
} catch { /* storage blocked: play it every time */ }
addEventListener('keydown', skip, { once: true });
addEventListener('click', event => { if (event.target.closest('#boot')) skip(); });
