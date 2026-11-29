// Draco Retro : les guides (guide-*.html, guides.html) affichent le bloc de la langue choisie, sinon le français.
// Fichier ajouté par Tanguy le pizzaiolo (C:\Users\matth\tanguy) au premier guide servi.
'use strict';
(() => {
  const montrer = () => {
    let l = (typeof LANG !== 'undefined' && LANG) || document.documentElement.lang || 'fr';
    const blocs = [...document.querySelectorAll('[data-lang]')];
    if (!blocs.some(b => b.dataset.lang === l)) l = 'fr';
    for (const b of blocs) b.hidden = b.dataset.lang !== l;
  };
  document.addEventListener('langchange', montrer);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montrer); else montrer();
})();
