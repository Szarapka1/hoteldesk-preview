// img-fallback.js: a classic script in the page head, so it is ready before any picture can fail.
// Demo pictures are AI-made files in img/. Missing .jpg: try .png. Missing both: a plain warm tile, never a label.
// A hero picture (data-final="hero") that is missing shows the drawn scene behind it instead.
(function () {
  var TILE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 4 3'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%23f3e6d1'/%3E%3Cstop offset='1' stop-color='%23e3cfb0'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='4' height='3' fill='url(%23g)'/%3E%3C/svg%3E";
  window.tdImg = function (img) {
    var src = img.getAttribute('src') || '';
    if (/\.jpg$/i.test(src)) { img.setAttribute('src', src.replace(/\.jpg$/i, '.png')); return; }
    img.onerror = null;
    if (img.dataset.final === 'hero') {
      var box = img.closest('.hero-visual');
      if (box) box.classList.remove('has-photo');
      img.remove();
      return;
    }
    img.classList.add('ph-warm');
    img.setAttribute('src', TILE);
  };
})();
