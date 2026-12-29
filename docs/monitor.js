/*
 * Social Media Wall – Monitor
 * Lädt Beiträge, Ankündigungen, Folien und Einstellungen aus data.json und spielt sie als Endlos-Diashow ab.
 * Bewusst ohne Bibliotheken und ohne moderne Syntax-Sonderfälle, damit es auch
 * auf älteren iPads, Fire-TV-Sticks und Raspberry Pis zuverlässig läuft.
 */
(function () {
    'use strict';

    var cfg = {};
    var DATA_URL = 'data.json';
    var STORAGE_KEY = 'socialwall-data';
    var stage = document.getElementById('stage');
    var progress = document.getElementById('progress');
    var emptyEl = document.getElementById('empty');
    var statusEl = document.getElementById('status');

    var data = null;
    var pendingData = null;
    var playlist = [];
    var index = -1;
    var current = null;
    var timer = null;
    var startedAt = Date.now();

    /* ---------- Hilfsfunktionen ---------- */

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) { node.className = className; }
        if (text !== undefined && text !== null) { node.textContent = text; }
        return node;
    }

    var dateFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    var dayFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    var shortDay = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
    var timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

    function formatEvent(ts, allDay) {
        var d = new Date(ts * 1000);
        var hasTime = !allDay;
        return dayFmt.format(d) + (hasTime ? ', ' + timeFmt.format(d) + ' Uhr' : '');
    }

    function relativeDay(ts) {
        var d = new Date(ts * 1000);
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        var diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
        if (diff === 0) { return 'Heute'; }
        if (diff === 1) { return 'Morgen'; }
        return null;
    }

    /* ---------- Uhr ---------- */

    function tickClock() {
        var now = new Date();
        document.getElementById('time').textContent = timeFmt.format(now);
        document.getElementById('date').textContent = dayFmt.format(now);
    }

    /* ---------- Termine in der Seitenleiste ---------- */

    function renderEvents() {
        var box = document.getElementById('events');
        var list = document.getElementById('eventsList');
        var items = (data && data.announcements ? data.announcements : []).filter(function (a) { return a.date > 0; })
            .sort(function (x, y) { return x.date - y.date; }).slice(0, 4);
        list.innerHTML = '';
        if (!items.length) { box.hidden = true; return; }
        items.forEach(function (a) {
            var d = new Date(a.date * 1000);
            var li = el('li');
            var day = el('div', 'ev__day');
            day.appendChild(el('small', null, shortDay.format(d)));
            day.appendChild(document.createTextNode(d.getDate() + '.' + (d.getMonth() + 1) + '.'));
            var info = el('div', 'ev__info');
            info.appendChild(el('div', 'ev__title', a.title));
            var rel = relativeDay(a.date);
            var hasTime = !a.allDay;
            var sub = [rel, hasTime ? timeFmt.format(d) + ' Uhr' : null, a.location || null].filter(Boolean).join(' · ');
            if (sub) { info.appendChild(el('div', 'ev__sub', sub)); }
            li.appendChild(day);
            li.appendChild(info);
            list.appendChild(li);
        });
        box.hidden = false;
    }

    /* ---------- Playlist ---------- */

    function buildPlaylist() {
        var list = [];
        var posts = (data && data.posts ? data.posts : []).slice(0, cfg.postsLimit || 20);
        var anns = data && data.announcements ? data.announcements : [];
        var every = cfg.announcementEvery || 4;
        var a = 0;

        posts.forEach(function (p, i) {
            list.push({ type: 'post', item: p });
            if (anns.length && (i + 1) % every === 0) {
                list.push({ type: 'announcement', item: anns[a % anns.length] });
                a++;
            }
        });
        // Ohne (genügend) Beiträge: alle Ankündigungen zeigen
        if (anns.length && a === 0) {
            anns.forEach(function (x) { list.push({ type: 'announcement', item: x }); });
        }
        (data && data.slides ? data.slides : []).forEach(function (src) {
            list.push({ type: 'slide', item: src });
        });
        if (cfg.presentationUrl) {
            list.push({ type: 'iframe', item: cfg.presentationUrl });
        }
        return list;
    }

    /* ---------- Folien bauen ---------- */

    function buildPost(p) {
        var s = el('div', 'slide post');
        var bgSrc = p.isVideo ? (p.poster || '') : p.media;
        if (bgSrc) {
            var bg = el('div', 'post__bg');
            bg.style.backgroundImage = 'url("' + bgSrc.replace(/"/g, '%22') + '")';
            s.appendChild(bg);
        }
        var media = el('div', 'post__media');
        if (p.isVideo) {
            var v = document.createElement('video');
            v.src = p.media;
            if (p.poster) { v.poster = p.poster; }
            v.muted = true;
            v.setAttribute('muted', '');
            v.setAttribute('playsinline', '');
            v.preload = 'auto';
            media.appendChild(v);
        } else {
            var img = el('img');
            img.src = p.media;
            img.alt = '';
            media.appendChild(img);
        }
        s.appendChild(media);

        var cap = el('div', 'post__caption');
        var meta = el('div', 'post__meta');
        var tag = p.source === 'hashtag' ? '#' + p.hashtag : '@' + (p.username || cfg.profileName || '');
        meta.appendChild(el('span', 'post__tag', tag));
        meta.appendChild(el('span', null, dateFmt.format(new Date(p.date * 1000))));
        cap.appendChild(meta);
        if (p.caption) { cap.appendChild(el('div', 'post__text', p.caption)); }
        s.appendChild(cap);
        return s;
    }

    function buildAnnouncement(a) {
        var s = el('div', 'slide ann');
        var body = el('div', 'ann__body');
        body.appendChild(el('div', 'ann__label', a.date ? 'Termin' : 'Ankündigung'));
        body.appendChild(el('h1', 'ann__title', a.title));
        if (a.date) {
            var rel = relativeDay(a.date);
            body.appendChild(el('div', 'ann__when', (rel ? rel + ' · ' : '') + formatEvent(a.date, a.allDay)));
        }
        if (a.location) { body.appendChild(el('div', 'ann__where', a.location)); }
        if (a.text) { body.appendChild(el('div', 'ann__text', a.text)); }
        s.appendChild(body);
        if (a.image) {
            var img = el('div', 'ann__image');
            img.style.backgroundImage = 'url("' + a.image.replace(/"/g, '%22') + '")';
            s.appendChild(img);
        }
        return s;
    }

    function buildSlide(src) {
        var s = el('div', 'slide deck');
        var img = el('img');
        img.src = src;
        img.alt = '';
        s.appendChild(img);
        return s;
    }

    function buildIframe(url) {
        var s = el('div', 'slide deck');
        var f = document.createElement('iframe');
        f.src = url;
        f.setAttribute('allow', 'autoplay; fullscreen');
        f.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
        s.appendChild(f);
        return s;
    }

    /* ---------- Abspielen ---------- */

    function runProgress(ms) {
        progress.style.transition = 'none';
        progress.style.width = '0';
        // Reflow erzwingen, damit die Animation neu startet
        void progress.offsetWidth;
        progress.style.transition = 'width ' + ms + 'ms linear';
        progress.style.width = '100%';
    }

    function show(entry) {
        var node;
        var duration = (cfg.slideDuration || 12) * 1000;
        var fullbleed = false;

        if (entry.type === 'post') {
            node = buildPost(entry.item);
        } else if (entry.type === 'announcement') {
            node = buildAnnouncement(entry.item);
            duration = Math.round(duration * 1.25);
        } else if (entry.type === 'slide') {
            node = buildSlide(entry.item);
            fullbleed = true;
        } else {
            node = buildIframe(entry.item);
            duration = (cfg.presentationDuration || 60) * 1000;
            fullbleed = true;
        }

        stage.insertBefore(node, progress);
        document.body.classList.toggle('is-fullbleed', fullbleed);

        var previous = current;
        current = node;
        // Ein Frame später einblenden, damit die Transition greift
        window.requestAnimationFrame(function () {
            window.requestAnimationFrame(function () { node.classList.add('is-active'); });
        });
        if (previous) {
            previous.classList.remove('is-active');
            window.setTimeout(function () {
                var vids = previous.getElementsByTagName('video');
                for (var i = 0; i < vids.length; i++) { vids[i].pause(); vids[i].removeAttribute('src'); vids[i].load(); }
                if (previous.parentNode) { previous.parentNode.removeChild(previous); }
            }, 1200);
        }

        var video = node.getElementsByTagName('video')[0];
        if (video) {
            // Videos laufen bis zum Ende (max. 60 s), mindestens aber die normale Anzeigedauer
            var done = false;
            var finish = function () { if (!done && current === node) { done = true; next(); } };
            video.addEventListener('loadedmetadata', function () {
                if (current !== node) { return; }
                var ms = Math.max(duration, Math.min(60000, Math.round(video.duration * 1000)));
                if (isFinite(ms)) { clearTimeout(timer); timer = setTimeout(finish, ms); runProgress(ms); }
            });
            video.addEventListener('ended', finish);
            video.addEventListener('error', finish);
            var p = video.play();
            if (p && p.catch) { p.catch(function () { /* Autoplay verweigert – Poster bleibt stehen */ }); }
        }

        clearTimeout(timer);
        timer = setTimeout(next, duration);
        runProgress(duration);
    }

    function next() {
        clearTimeout(timer);
        index++;
        if (index >= playlist.length) {
            index = 0;
            if (pendingData) {
                data = pendingData;
                pendingData = null;
                renderEvents();
            }
            playlist = buildPlaylist();
            // Nach einigen Stunden komplett neu laden (Speicher freigeben, neue Version holen)
            if (Date.now() - startedAt > (cfg.reloadHours || 6) * 3600000) {
                window.location.reload();
                return;
            }
        }
        if (!playlist.length) {
            emptyEl.style.display = '';
            document.body.classList.remove('is-fullbleed');
            timer = setTimeout(next, 30000);
            return;
        }
        emptyEl.style.display = 'none';
        show(playlist[index]);
    }

    /* ---------- Daten laden ---------- */

    function save(d) {
        try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch (e) { /* egal */ }
    }

    function restore() {
        try {
            var raw = window.localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    function load(first) {
        var url = DATA_URL + '?_=' + Date.now();
        return fetch(url, { cache: 'no-store', credentials: 'same-origin' })
            .then(function (r) {
                if (!r.ok) { throw new Error('HTTP ' + r.status); }
                return r.json();
            })
            .then(function (d) {
                statusEl.classList.remove('is-offline');
                save(d);
                applySettings(d);
                if (first || !data) {
                    data = d;
                    renderEvents();
                } else {
                    pendingData = d; // wird am Ende des Durchlaufs übernommen
                }
            })
            .catch(function () {
                statusEl.classList.add('is-offline');
                if (first && !data) {
                    data = restore();
                    if (data) { applySettings(data); }
                    renderEvents();
                }
            });
    }

    /* ---------- Einstellungen aus data.json ---------- */

    function applySettings(d) {
        cfg = d.monitor || {};
        var headline = document.getElementById('headline');
        headline.textContent = cfg.headline || '';
        headline.hidden = !cfg.headline;
        if (cfg.headline) { document.title = cfg.headline + ' – Monitor'; }
        setImage('logo', cfg.logo);
        setImage('emptyLogo', cfg.logo);
        setImage('qrImg', cfg.qrImage);
        document.getElementById('qr').hidden = !cfg.qrImage;
        document.getElementById('qrLabel').textContent = cfg.qrLabel || '';
    }

    function setImage(id, src) {
        var img = document.getElementById(id);
        if (!src) { img.hidden = true; img.removeAttribute('src'); return; }
        if (img.getAttribute('src') !== src) { img.src = src; }
        img.hidden = false;
    }

    /* ---------- Bildschirm wachhalten ---------- */

    var wakeLock = null;
    function keepAwake() {
        if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') { return; }
        navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; }).catch(function () {});
    }
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') { keepAwake(); }
    });

    /* ---------- Start ---------- */

    tickClock();
    setInterval(tickClock, 1000);
    keepAwake();

    load(true).then(function () {
        playlist = buildPlaylist();
        index = -1;
        next();
        setInterval(function () { load(false); }, (cfg.refreshMinutes || 10) * 60000);
    });
    // Termine ("Heute"/"Morgen") nach Mitternacht aktualisieren
    setInterval(renderEvents, 15 * 60000);
})();
