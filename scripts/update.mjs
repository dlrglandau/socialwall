// Social Media Wall – Aktualisierung
// Läuft per GitHub Actions (oder lokal: IG_USER_ID=… IG_TOKEN=… node scripts/update.mjs)
// - holt Beiträge des eigenen Instagram-Accounts und der Hashtags (Graph API, Page Access Token)
// - speichert Bilder in docs/media/ (keine Abrufe bei Meta durch Besucher)
// - liest Termine, Ankündigungen, Freigaben und Einstellungen aus inhalte/*.txt
// - schreibt docs/data.json (öffentlich) und inhalte/warteschlange.md (zu prüfende Hashtag-Beiträge)
// Keine Abhängigkeiten, Node 20+.

import { readFile, writeFile, mkdir, readdir, unlink, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const P = (...p) => join(ROOT, ...p);

const GRAPH = process.env.GRAPH_BASE || 'https://graph.facebook.com';
const VERSION = process.env.GRAPH_VERSION || 'v23.0';
const IG_USER_ID = (process.env.IG_USER_ID || '').trim();
const TOKEN = (process.env.IG_TOKEN || '').trim();

const FIELDS_ACCOUNT = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,username,children{media_type,media_url,thumbnail_url}';
const FIELDS_HASHTAG = 'id,caption,media_type,media_url,permalink,timestamp,children{media_type,media_url}';

const log = [];
const warn = [];
const say = (m) => { log.push(m); console.log(m); };
const fail = (m) => { warn.push(m); console.log('::warning::' + m); };
const mask = (s) => (TOKEN ? String(s).split(TOKEN).join('***') : String(s));

/* ---------------- Textdateien ---------------- */

async function readText(rel) {
    try { return await readFile(P(rel), 'utf8'); } catch { return ''; }
}

function lines(text) {
    return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

async function readSettings() {
    const s = {};
    for (const l of lines(await readText('inhalte/einstellungen.txt'))) {
        const i = l.indexOf('=');
        if (i > 0) { s[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    }
    const num = (k, d, min, max) => {
        const n = parseInt(s[k], 10);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
    };
    return {
        profileName: (s.profilName || '').replace(/^@/, ''),
        profileUrl: s.profilUrl || '',
        hashtags: [...new Set((s.hashtags || '').split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean))],
        autoApprove: /^(ja|yes|1|true)$/i.test(s.hashtagsAutomatischFreigeben || ''),
        keep: num('beitraegeBehalten', 60, 10, 300),
        monitor: {
            headline: s.monitorTitel || '',
            logo: s.logo || '',
            qrImage: s.qrCode || '',
            qrLabel: s.qrText || '',
            slideDuration: num('anzeigedauer', 12, 4, 120),
            announcementEvery: num('ankuendigungAlle', 4, 1, 50),
            postsLimit: num('monitorBeitraege', 20, 1, 100),
            presentationUrl: s.praesentationUrl || '',
            presentationDuration: num('praesentationDauer', 60, 10, 3600),
            refreshMinutes: num('aktualisierenMinuten', 10, 1, 1440),
            reloadHours: num('neuLadenStunden', 6, 1, 168),
        },
    };
}

async function readModeration() {
    const approved = new Set();
    const hidden = new Set();
    for (const l of lines(await readText('inhalte/freigabe.txt'))) {
        const m = l.match(/^(frei|aus)\s*:\s*(\d+)/i);
        if (m) { (m[1].toLowerCase() === 'frei' ? approved : hidden).add(m[2]); }
    }
    return { approved, hidden };
}

// Ortszeit Europe/Berlin -> Unix-Zeit (Sommer-/Winterzeit korrekt)
function berlinEpoch(y, mo, d, h = 0, mi = 0) {
    const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Europe/Berlin', hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    const offsetAt = (ms) => {
        const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
        const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
        return asUtc - Math.floor(ms / 60000) * 60000;
    };
    const guess = Date.UTC(y, mo - 1, d, h, mi);
    let ms = guess - offsetAt(guess);
    ms = guess - offsetAt(ms);
    return Math.round(ms / 1000);
}

async function readAnnouncements() {
    const out = [];
    const now = Math.floor(Date.now() / 1000);

    for (const l of lines(await readText('inhalte/termine.txt'))) {
        const [when = '', title = '', location = '', text = ''] = l.split('|').map((x) => x.trim());
        const m = when.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2})[:.](\d{2}))?/);
        if (!m || !title) { fail(`Termin nicht lesbar: "${l}" (Format: TT.MM.JJJJ HH:MM | Titel | Ort | Text)`); continue; }
        const ts = berlinEpoch(+m[3], +m[2], +m[1], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0);
        const end = m[4] ? ts + 3 * 3600 : ts + 24 * 3600; // ganztägige Termine bis Tagesende
        if (end < now) { continue; }
        out.push({ title, text, date: ts, allDay: !m[4], location, image: '' });
    }
    out.sort((a, b) => a.date - b.date);

    for (const l of lines(await readText('inhalte/ankuendigungen.txt'))) {
        const [title = '', text = '', image = ''] = l.split('|').map((x) => x.trim());
        if (!title) { continue; }
        out.push({ title, text, date: 0, allDay: false, location: '', image: safeRel(image) });
    }
    return out;
}

function safeRel(p) {
    p = (p || '').trim().replace(/^\/+/, '').replace(/^docs\//, '');
    if (!p || p.includes('..') || /^https?:/i.test(p)) { return /^https:/i.test(p) ? p : ''; }
    return p;
}

async function readSlides() {
    try {
        const files = (await readdir(P('docs/folien'))).filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
        files.sort((a, b) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' }));
        const out = [];
        for (const f of files) {
            const st = await stat(P('docs/folien', f));
            out.push(`folien/${encodeURIComponent(f)}?v=${Math.floor(st.mtimeMs / 1000)}`);
        }
        return out;
    } catch { return []; }
}

/* ---------------- Graph API ---------------- */

async function graph(path, params) {
    const url = new URL(`${GRAPH}/${VERSION}/${path}`);
    for (const [k, v] of Object.entries({ ...params, access_token: TOKEN })) { url.searchParams.set(k, String(v)); }
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) {
        const e = body.error || {};
        throw new Error(`${e.message || 'HTTP ' + res.status}${e.code ? ' (Code ' + e.code + ')' : ''}`);
    }
    return Array.isArray(body.data) ? body.data : [];
}

async function hashtagId(tag, cache) {
    if (cache[tag]) { return cache[tag]; }
    const data = await graph('ig_hashtag_search', { user_id: IG_USER_ID, q: tag });
    if (!data[0] || !data[0].id) { throw new Error('Hashtag nicht gefunden'); }
    cache[tag] = data[0].id;
    return cache[tag];
}

function resolveMedia(item) {
    let type = item.media_type || 'IMAGE';
    let url = item.media_url || '';
    let poster = item.thumbnail_url || '';
    if (type === 'CAROUSEL_ALBUM' && item.children && item.children.data && item.children.data[0]) {
        const c = item.children.data[0];
        type = c.media_type || 'IMAGE';
        url = c.media_url || url;
        poster = c.thumbnail_url || '';
    }
    if (type === 'VIDEO') {
        // Videos werden nicht gespeichert (Repository-Größe) – wir zeigen das Vorschaubild
        return poster ? { url: poster, isVideo: true } : null;
    }
    return url ? { url, isVideo: false } : null;
}

async function download(url, id) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) { throw new Error('HTTP ' + res.status); }
    const type = (res.headers.get('content-type') || '').toLowerCase();
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
    const name = `${String(id).replace(/[^0-9A-Za-z_-]/g, '')}.${ext}`;
    await writeFile(P('docs/media', name), Buffer.from(await res.arrayBuffer()));
    return `media/${name}`;
}

/* ---------------- Hauptablauf ---------------- */

async function loadJson(rel, fallback) {
    try { return JSON.parse(await readFile(P(rel), 'utf8')); } catch { return fallback; }
}

async function main() {
    await mkdir(P('docs/media'), { recursive: true });
    await mkdir(P('daten'), { recursive: true });

    const settings = await readSettings();
    const moderation = await readModeration();
    const store = await loadJson('daten/beitraege.json', { posts: {} });
    const hashCache = await loadJson('daten/hashtags.json', {});
    let accountOk = true;

    const upsert = async (item, source, tag) => {
        const id = String(item.id || '');
        if (!id) { return false; }
        const existing = store.posts[id];
        if (existing && existsSync(P('docs', existing.media))) {
            existing.permalink = item.permalink || existing.permalink;
            if (source === 'account' && existing.source !== 'account') { existing.source = 'account'; existing.hashtag = ''; }
            return false;
        }
        const media = resolveMedia(item);
        if (!media) { return false; }
        let file;
        try { file = await download(media.url, id); } catch (e) { fail(`Bild für ${id} nicht geladen: ${mask(e.message)}`); return false; }
        store.posts[id] = {
            id, source, hashtag: tag, username: item.username || '',
            caption: item.caption || '', permalink: item.permalink || '',
            isVideo: media.isVideo, media: file,
            date: item.timestamp ? Math.floor(Date.parse(item.timestamp) / 1000) : Math.floor(Date.now() / 1000),
        };
        return true;
    };

    if (!IG_USER_ID || !TOKEN) {
        fail('IG_USER_ID oder IG_TOKEN fehlt (GitHub: Settings → Secrets and variables → Actions). Es werden nur Termine/Ankündigungen aktualisiert.');
        accountOk = false;
    } else {
        // Eigener Account
        try {
            const items = await graph(`${IG_USER_ID}/media`, { fields: FIELDS_ACCOUNT, limit: 25 });
            let n = 0;
            for (const it of items) { if (await upsert(it, 'account', '')) { n++; } }
            say(`Eigener Account: ${items.length} Beiträge geprüft, ${n} neu.`);

            // Auf Instagram gelöschte/archivierte eigene Beiträge entfernen
            const ids = new Set(items.map((i) => String(i.id)));
            const oldest = Math.min(...items.map((i) => Math.floor(Date.parse(i.timestamp) / 1000)).filter(Number.isFinite));
            if (items.length && Number.isFinite(oldest)) {
                for (const p of Object.values(store.posts)) {
                    if (p.source === 'account' && p.date >= oldest && !ids.has(p.id)) {
                        await removePost(store, p.id);
                        say(`Entfernt (auf Instagram gelöscht): ${p.id}`);
                    }
                }
            }
        } catch (e) {
            accountOk = false;
            fail('Eigener Account: ' + mask(e.message));
        }

        // Hashtags
        for (const tag of settings.hashtags) {
            try {
                const hid = await hashtagId(tag, hashCache);
                const items = await graph(`${hid}/recent_media`, { user_id: IG_USER_ID, fields: FIELDS_HASHTAG, limit: 25 });
                let n = 0;
                for (const it of items) { if (await upsert(it, 'hashtag', tag)) { n++; } }
                say(`#${tag}: ${items.length} Beiträge geprüft, ${n} neu.`);
            } catch (e) {
                fail(`#${tag}: ${mask(e.message)}`);
            }
        }
    }

    // Aufräumen: pro Quelle nur die neuesten N behalten
    for (const source of ['account', 'hashtag']) {
        const list = Object.values(store.posts).filter((p) => p.source === source).sort((a, b) => b.date - a.date);
        for (const p of list.slice(settings.keep)) { await removePost(store, p.id); }
    }

    // Sichtbare Beiträge bestimmen
    const all = Object.values(store.posts).sort((a, b) => b.date - a.date);
    const visible = all.filter((p) => !moderation.hidden.has(p.id)
        && (p.source === 'account' || settings.autoApprove || moderation.approved.has(p.id)));
    const pending = all.filter((p) => p.source === 'hashtag' && !settings.autoApprove
        && !moderation.approved.has(p.id) && !moderation.hidden.has(p.id));

    const data = {
        generated: Math.floor(Date.now() / 1000),
        profileName: settings.profileName,
        profileUrl: settings.profileUrl,
        monitor: { ...settings.monitor, profileName: settings.profileName },
        posts: visible.slice(0, 100).map((p) => ({
            id: p.id, source: p.source, hashtag: p.hashtag, username: p.username,
            caption: p.caption, permalink: p.permalink, isVideo: p.isVideo, media: p.media, date: p.date,
        })),
        announcements: await readAnnouncements(),
        slides: await readSlides(),
    };

    const jsonChanged = await writeIfChanged('docs/data.json', JSON.stringify(data, null, 1), ['generated']);
    if (jsonChanged || !existsSync(P('docs/data.js'))) {
        // Zusätzlich als Skript, damit die Einbettung auf fremden Seiten ohne CORS auskommt
        await writeFile(P('docs/data.js'), 'window.dlrgSocialwallData && window.dlrgSocialwallData(' + JSON.stringify(data) + ');\n');
    }
    await writeIfChanged('daten/beitraege.json', JSON.stringify(store, null, 1));
    await writeIfChanged('daten/hashtags.json', JSON.stringify(hashCache, null, 1));
    await writeIfChanged('inhalte/warteschlange.md', pendingMarkdown(pending));
    // Lebenszeichen einmal pro Tag (GitHub pausiert Zeitpläne sonst nach 60 Tagen ohne Änderungen)
    await writeIfChanged('daten/letzter-lauf.txt', new Date().toISOString().slice(0, 10) + '\n');

    say(`Sichtbar: ${data.posts.length} Beiträge, ${data.announcements.length} Termine/Ankündigungen, ${data.slides.length} Folien. Wartend: ${pending.length}.`);
    await summary(pending);

    if (!accountOk && IG_USER_ID && TOKEN) { process.exitCode = 1; }
}

async function removePost(store, id) {
    const p = store.posts[id];
    if (p && p.media && p.media.startsWith('media/')) {
        try { await unlink(P('docs', p.media)); } catch { /* schon weg */ }
    }
    delete store.posts[id];
}

async function writeIfChanged(rel, content, ignoreKeys = []) {
    const old = await readText(rel);
    const strip = (s) => {
        if (!ignoreKeys.length) { return s; }
        try { const o = JSON.parse(s); ignoreKeys.forEach((k) => delete o[k]); return JSON.stringify(o); } catch { return s; }
    };
    if (old && strip(old) === strip(content)) { return false; }
    await writeFile(P(rel), content);
    return true;
}

function pendingMarkdown(pending) {
    const fmt = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' });
    let md = '# Warteschlange: Hashtag-Beiträge zur Freigabe\n\n';
    md += 'Diese Datei wird automatisch erstellt. Zum Freigeben die Zeile `frei: …` in `inhalte/freigabe.txt` kopieren, zum Ablehnen `aus: …`.\n\n';
    if (!pending.length) { return md + '_Zurzeit nichts zu prüfen._\n'; }
    for (const p of pending) {
        const text = (p.caption || '').replace(/\s+/g, ' ').slice(0, 140);
        md += `## #${p.hashtag} · ${fmt.format(new Date(p.date * 1000))}\n\n`;
        md += `![Vorschau](../docs/${p.media})\n\n`;
        md += `${text || '_(ohne Text)_'}\n\n[Auf Instagram ansehen](${p.permalink})\n\n`;
        md += '```\nfrei: ' + p.id + '\n```\n\n';
    }
    return md;
}

async function summary(pending) {
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (!file) { return; }
    let s = '### Social Media Wall\n\n' + log.map((l) => '- ' + l).join('\n') + '\n';
    if (warn.length) { s += '\n**Hinweise:**\n' + warn.map((l) => '- ⚠️ ' + l).join('\n') + '\n'; }
    if (pending.length) { s += `\n**${pending.length} Hashtag-Beiträge warten auf Freigabe** – siehe \`inhalte/warteschlange.md\`.\n`; }
    await writeFile(file, s, { flag: 'a' });
}

main().catch((e) => {
    console.error('::error::' + mask(e.stack || e.message));
    process.exitCode = 1;
});
