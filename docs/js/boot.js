// boot.js (pack 24): the first screen of app.html says "Loading…" until the app's code has arrived. On a slow phone
// connection that can take a while; after 12 seconds it says so and offers a reload, instead of a spinner for ever.
// No network calls, nothing stored. js/app.js sets window.__turndownUp when its code has loaded.
(function () {
  setTimeout(function () {
    if (window.__turndownUp) return;
    var line = document.querySelector('.boot .boot-line span:last-child');
    if (!line || document.getElementById('boot-slow')) return;
    line.textContent = 'Still loading… This is taking longer than usual (a slow connection?).';
    var p = document.createElement('p');
    p.id = 'boot-slow';
    p.className = 'small muted';
    p.style.margin = '10px 0 0';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn small';
    b.textContent = 'Reload the page';
    b.addEventListener('click', function () { location.reload(); });
    p.appendChild(b);
    line.parentNode.parentNode.insertBefore(p, line.parentNode.nextSibling);
  }, 12000);
})();
