// Adds a menu button on phones for pages that use the older sidebar layout.
(function () {
    document.addEventListener('DOMContentLoaded', function () {
        var bar = document.querySelector('.top-bar');
        if (!bar || document.querySelector('.lm-menu-btn')) return;
        var b = document.createElement('button');
        b.className = 'lm-menu-btn'; b.type = 'button'; b.setAttribute('aria-label', 'Menu'); b.textContent = '☰';
        b.onclick = function (e) { e.stopPropagation(); document.body.classList.toggle('lm-open'); };
        bar.insertBefore(b, bar.firstChild);
        document.addEventListener('click', function (e) {
            if (document.body.classList.contains('lm-open') && !e.target.closest('.sidebar')) document.body.classList.remove('lm-open');
        });
    });
})();
