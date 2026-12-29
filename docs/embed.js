/*
 * Social Media Wall – Einbettung für das TYPO3-Element "Reines HTML"
 *
 *   <div class="dlrg-socialwall" data-anzahl="12" data-quelle="alle" data-text="ja"></div>
 *   <script src="https://BENUTZERNAME.github.io/REPO/embed.js" defer></script>
 *
 * data-anzahl: Anzahl Beiträge (Standard 12)
 * data-quelle: alle | account | hashtag
 * data-text:   ja | nein (Text unter den Bildern)
 * data-folgen: ja | nein (Button "Auf Instagram folgen")
 *
 * Die Wall wird in einem Shadow DOM gezeichnet, damit sich die Styles der
 * Vereinsseite und der Wall nicht gegenseitig stören.
 */
(function () {
    'use strict';

    var script = document.currentScript;
    var base = script && script.src ? script.src.replace(/[^\/]*(\?.*)?$/, '') : './';
    var dataPromise = null;

    function getData() {
        if (!dataPromise) {
            // data.js statt fetch(data.json): funktioniert auf jeder Seite ohne CORS-Freigabe
            dataPromise = new Promise(function (resolve, reject) {
                var done = false;
                var previous = window.dlrgSocialwallData;
                window.dlrgSocialwallData = function (d) {
                    done = true;
                    window.dlrgSocialwallData = previous;
                    resolve(d);
                };
                var s = document.createElement('script');
                // alle 10 Minuten neue URL, damit Browser-Caches nicht ewig alte Daten liefern
                s.src = base + 'data.js?t=' + Math.floor(Date.now() / 600000);
                s.async = true;
                s.onerror = function () { reject(new Error('data.js nicht ladbar')); };
                s.onload = function () { if (!done) { reject(new Error('data.js ohne Inhalt')); } };
                document.head.appendChild(s);
            });
        }
        return dataPromise;
    }

    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) { n.className = cls; }
        if (text !== undefined && text !== null) { n.textContent = text; }
        return n;
    }

    function url(path) {
        return /^https?:\/\//.test(path) ? path : base + path;
    }

    function safeLink(href) {
        return /^https:\/\/(www\.)?instagram\.com\//.test(href || '') ? href : null;
    }

    var dateFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

    function crop(text, max) {
        text = (text || '').trim();
        return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, '') + ' …' : text;
    }

    function render(host, data) {
        var opt = host.dataset;
        var limit = Math.max(1, Math.min(100, parseInt(opt.anzahl || opt.limit || '12', 10) || 12));
        var source = (opt.quelle || 'alle').toLowerCase();
        var showText = !/^(nein|no|0|false)$/i.test(opt.text || 'ja');
        var showFollow = !/^(nein|no|0|false)$/i.test(opt.folgen || 'ja');

        var posts = (data.posts || []).filter(function (p) {
            return source === 'alle' || source === 'all' || p.source === source;
        }).slice(0, limit);

        var root = host.shadowRoot || host.attachShadow({ mode: 'open' });
        root.innerHTML = '';
        var css = el('link');
        css.rel = 'stylesheet';
        css.href = base + 'wall.css';
        root.appendChild(css);

        var wall = el('section', 'sw-wall');
        wall.setAttribute('aria-label', 'Instagram-Beiträge');

        if (showFollow && data.profileName) {
            var head = el('header', 'sw-wall__head');
            var follow = el('a', 'sw-wall__follow');
            follow.href = safeLink(data.profileUrl) || ('https://www.instagram.com/' + encodeURIComponent(data.profileName) + '/');
            follow.target = '_blank';
            follow.rel = 'noopener';
            follow.innerHTML = '<svg class="sw-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5"/><circle cx="12" cy="12" r="4.3"/><circle cx="17.6" cy="6.4" r="1.1" class="sw-icon__dot"/></svg>';
            follow.appendChild(document.createTextNode('@' + data.profileName + ' auf Instagram folgen'));
            head.appendChild(follow);
            wall.appendChild(head);
        }

        if (!posts.length) {
            wall.appendChild(el('p', 'sw-wall__empty', 'Hier erscheinen bald unsere neuesten Instagram-Beiträge.'));
            root.appendChild(wall);
            return;
        }

        var grid = el('ul', 'sw-wall__grid');
        posts.forEach(function (p) {
            var li = el('li', 'sw-card');
            var a = el('a', 'sw-card__link');
            var link = safeLink(p.permalink);
            if (link) { a.href = link; a.target = '_blank'; a.rel = 'noopener'; }
            a.setAttribute('aria-label', 'Beitrag vom ' + dateFmt.format(new Date(p.date * 1000)) + ' auf Instagram öffnen');

            var media = el('span', 'sw-card__media');
            var img = el('img');
            img.src = url(p.media);
            img.alt = p.isVideo ? '' : crop(p.caption, 120);
            img.loading = 'lazy';
            img.decoding = 'async';
            media.appendChild(img);
            if (p.isVideo) { media.appendChild(el('span', 'sw-card__play', '▶')); }
            media.appendChild(el('span', 'sw-card__badge', p.source === 'hashtag' ? '#' + p.hashtag : '@' + (p.username || data.profileName || '')));
            a.appendChild(media);

            if (showText && p.caption) {
                var body = el('span', 'sw-card__body');
                body.appendChild(el('time', 'sw-card__date', dateFmt.format(new Date(p.date * 1000))));
                body.appendChild(el('span', 'sw-card__caption', crop(p.caption, 180)));
                a.appendChild(body);
            }
            li.appendChild(a);
            grid.appendChild(li);
        });
        wall.appendChild(grid);
        root.appendChild(wall);
    }

    function init() {
        var hosts = document.querySelectorAll('.dlrg-socialwall');
        if (!hosts.length) { return; }
        getData().then(function (data) {
            for (var i = 0; i < hosts.length; i++) { render(hosts[i], data); }
        }).catch(function () {
            for (var i = 0; i < hosts.length; i++) {
                if (!hosts[i].textContent.trim()) {
                    hosts[i].textContent = 'Die Instagram-Beiträge können gerade nicht geladen werden.';
                }
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
