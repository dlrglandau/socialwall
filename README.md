# Social Media Wall für das TYPO3-Element „Reines HTML“

Instagram-Wall für landau.dlrg.de und den Monitor im Vereinsheim, **ohne TYPO3-Erweiterung**.

**So funktioniert es:**

1. GitHub ruft alle 30 Minuten automatisch und kostenlos eure Instagram-Beiträge ab.
2. Bilder, Termine und Ankündigungen landen als fertige Dateien auf GitHub Pages.
3. Auf der Vereinsseite fügt ihr **zwei Zeilen Code** in ein Element „Reines HTML“ ein. Der Monitor öffnet einfach eine Adresse.

Der Instagram-Zugangsschlüssel liegt nur verschlüsselt bei GitHub (als „Secret“) und erscheint nie im HTML der Vereinsseite.

```
inhalte/        ← hier pflegt ihr alles (Textdateien, auch am Handy bearbeitbar)
  einstellungen.txt   Instagram-Name, Hashtags, Monitor-Optionen
  termine.txt         Termine für den Monitor
  ankuendigungen.txt  Ankündigungen für den Monitor
  freigabe.txt        Hashtag-Beiträge freigeben / Beiträge ausblenden
  warteschlange.md    (automatisch) Hashtag-Beiträge, die auf Freigabe warten
docs/           ← wird veröffentlicht
  bilder/             Logo, QR-Code, Bilder für Ankündigungen
  folien/             Präsentationsfolien als Bilder (PNG/JPG)
  embed.js, monitor.html, …   (nicht ändern)
scripts/update.mjs  ← Abruf-Skript (nicht ändern)
```

---

## 1. GitHub einrichten (ca. 15 Minuten, einmalig)

1. Auf <https://github.com> ein **Vereinskonto** anlegen (z. B. mit der Vorstands-E-Mail), damit es nicht an einer Einzelperson hängt.
2. **New repository** → Name z. B. `socialwall` → **Public** → *Create repository*.
   (Für GitHub Pages im kostenlosen Tarif muss das Repository öffentlich sein. Der Zugangsschlüssel ist trotzdem geschützt.)
3. Dateien hochladen: *Add file → Upload files* → den **Inhalt** des entpackten ZIP-Ordners hineinziehen → *Commit changes*.
   ⚠️ Der Ordner `.github` ist auf dem Mac/PC oft unsichtbar und wird beim Hochladen gern vergessen. Prüft danach, ob `.github/workflows/aktualisieren.yml` im Repository liegt. Falls nicht: *Add file → Create new file* → als Namen `.github/workflows/aktualisieren.yml` eintippen und den Inhalt der Datei hineinkopieren.
   (Bequemer geht es mit **GitHub Desktop**, das auch versteckte Ordner mitnimmt.)
4. **Settings → Pages** → bei *Source* **„GitHub Actions“** auswählen.
5. **Settings → Secrets and variables → Actions → New repository secret**, zweimal:
   - `IG_USER_ID` = Instagram-Business-Account-ID
   - `IG_TOKEN` = Page Access Token
   (Wie ihr beides bekommt: Abschnitt 2.)
6. **Actions** → ggf. „I understand my workflows, enable them“ → *Wall aktualisieren* → **Run workflow**.
   Nach ca. 1 Minute ist ein grüner Haken da.
7. Die Übersichtsseite öffnen: `https://VEREINSKONTO.github.io/socialwall/`
   Dort stehen der **fertige Code für TYPO3** (mit Kopier-Button), die Monitor-Adresse und eine Vorschau.

## 2. Instagram-Zugang besorgen (einmalig)

Für Hashtags braucht die Instagram-API eine **Facebook-Seite**, die mit dem Instagram-Profi-Konto verknüpft ist.

1. Instagram-App → Einstellungen → *Konto-Center* → Instagram mit der **Facebook-Seite** des Vereins verknüpfen.
2. <https://developers.facebook.com> → mit einem Facebook-Konto, das Admin der Seite ist → **App erstellen** → Typ **Business** → Produkt **Instagram** → *API-Einrichtung mit Facebook-Login*.
3. **Graph API Explorer** (Tools → Graph API Explorer):
   - App wählen → „User Token“ mit `instagram_basic`, `pages_show_list`, `pages_read_engagement`, `business_management` erzeugen.
   - Im **Access Token Debugger** → **„Extend Access Token“** → langlebiges User-Token.
   - Mit diesem Token im Explorer abfragen: `me/accounts` → beim Eintrag eurer Seite steht `access_token` = **Page Access Token** (`IG_TOKEN`). Im Debugger prüfen: *Expires: Never*.
   - Abfragen: `{page-id}?fields=instagram_business_account` → die `id` ist die **`IG_USER_ID`**.

> **Hashtags:** Meta liefert nur Beiträge der **letzten 24 Stunden** und erlaubt **30 verschiedene Hashtags pro 7 Tage**. Die Wall sammelt die Beiträge deshalb laufend. Meldet der Abruf beim Hashtag einen Berechtigungsfehler, muss die App bei Meta unter *App-Review* das Feature **„Instagram Public Content Access“** beantragen. Der eigene Account funktioniert unabhängig davon.
>
> Schlägt der Abruf fehl (z. B. weil das Token nach einer Passwortänderung ungültig wurde), schickt GitHub dem Vereinskonto eine E-Mail. Die Wall zeigt dann einfach die letzten Beiträge weiter.

## 3. Auf der Vereinsseite einbauen

TYPO3 → Seite „Neuigkeiten & Newsletter“ → *Neues Inhaltselement* → **Reines HTML** → Code von der Übersichtsseite einfügen. Er sieht so aus:

```html
<div class="dlrg-socialwall" data-anzahl="12" data-quelle="alle" data-text="ja"></div>
<script src="https://VEREINSKONTO.github.io/socialwall/embed.js" defer></script>
```

| Option | Werte |
|---|---|
| `data-anzahl` | Anzahl Beiträge, z. B. `6`, `12` |
| `data-quelle` | `alle`, `account` (nur eigene), `hashtag` |
| `data-text` | `ja` / `nein` (Text unter den Bildern) |
| `data-folgen` | `ja` / `nein` (Button „Auf Instagram folgen“) |

Die Wall übernimmt die Schrift der Vereinsseite, passt sich an Handy und Desktop an und ist gegen das Seiten-Design abgeschottet (Shadow DOM). Nichts verrutscht, in beide Richtungen.

**Falls Skripte im HTML-Element nicht ausgeführt werden** (die Wall bleibt leer), nehmt stattdessen ein iframe:

```html
<iframe src="https://VEREINSKONTO.github.io/socialwall/wall.html?anzahl=8"
        style="width:100%;height:1100px;border:0" loading="lazy" title="Instagram-Beiträge"></iframe>
```

## 4. Inhalte pflegen

Alles geht im Browser oder in der GitHub-App: Datei öffnen → Stift-Symbol → ändern → *Commit changes*. Nach 1–2 Minuten ist die Änderung auf Webseite und Monitor.

- **Termine** (`inhalte/termine.txt`): `15.01.2027 19:00 | Jahreshauptversammlung | Vereinsheim | Alle Mitglieder sind eingeladen.` Vergangene Termine verschwinden automatisch.
- **Ankündigungen** (`inhalte/ankuendigungen.txt`): `Titel | Text` oder `Titel | Text | bilder/foto.jpg`.
- **Hashtag-Beiträge freigeben:** In `inhalte/warteschlange.md` stehen neue Beiträge mit Vorschau. Die Zeile `frei: 1790…` in `inhalte/freigabe.txt` kopieren. Mit `aus: 1790…` wird ein Beitrag ausgeblendet, auch ein eigener.
- **Logo/QR-Code:** Bilder in `docs/bilder/` hochladen, Dateinamen in `einstellungen.txt` eintragen. Den QR-Code erzeugt die Instagram-App (Profil → ☰ → QR-Code → speichern).
- **Einstellungen** (`inhalte/einstellungen.txt`): Instagram-Name, Hashtags, Anzeigedauer usw. Jede Zeile ist dort erklärt.

### Präsentation

- **Empfohlen:** PowerPoint → *Datei → Exportieren → PNG* → alle Folien in `docs/folien/` hochladen. Die Reihenfolge richtet sich nach dem Dateinamen (Folie1, Folie2 …). Zum Aktualisieren die Bilder austauschen.
- **Alternativ:** `praesentationUrl` in den Einstellungen setzen. Das geht nur mit Links, die **ohne Anmeldung** einbettbar sind, z. B. Google Präsentationen („Im Web veröffentlichen“) oder ein privates OneDrive („Einbetten“). **SharePoint aus Microsoft 365 verlangt fast immer eine Anmeldung und blockiert die Einbettung.**

## 5. Monitor im Vereinsheim

Adresse: `https://VEREINSKONTO.github.io/socialwall/monitor.html`

| Gerät | Einrichtung |
|---|---|
| **Fire-TV-Stick 4K** (empfohlen) | App **„Fully Kiosk Browser“**, Start-URL = Monitor-Adresse, „Start on Boot“ und „Keep Screen On“ an |
| **Raspberry Pi** | Autostart: `chromium-browser --kiosk --noerrdialogs --disable-infobars https://…/monitor.html` |
| **iPad** | Safari → Adresse → Teilen → *Zum Home-Bildschirm*. *Automatische Sperre: Nie*. Bedienungshilfen → **Geführter Zugriff**. Netzteil dauerhaft anschließen, für den TV einen HDMI-Adapter verwenden. |

Der Monitor zeigt Instagram-Beiträge, zwischendurch Ankündigungen und Termine, dann die Folien. Rechts stehen Logo, Uhr, Datum, die nächsten Termine und der QR-Code. Er lädt alle 10 Minuten neue Daten und läuft bei WLAN-Ausfall mit den letzten Daten weiter (oranger Punkt unten rechts). Alle 6 Stunden lädt er sich komplett neu.

## 6. Datenschutz und Grenzen

- Die Wall lädt **nichts von Instagram/Meta** und setzt keine Cookies. Die Dateien kommen von GitHub Pages (GitHub Inc., USA), dabei wird die IP-Adresse der Besucher an GitHub übertragen. Das sollte in der **Datenschutzerklärung** stehen. Da die DLRG-Seiten zentral verwaltet werden, am besten kurz mit dem Datenschutzbeauftragten des Bundesverbands abstimmen.
- Beiträge fremder Nutzer erst nach Prüfung freigeben (Bildrechte, erkennbare Personen, Kinder). Die automatische Freigabe ist standardmäßig aus.
- Das Repository ist öffentlich: Einstellungen, Termine und die Warteschlange kann jeder lesen. Tragt dort keine internen Informationen ein.
- Videos und Reels erscheinen mit Vorschaubild und ▶-Symbol, ein Klick öffnet sie auf Instagram.
- GitHub startet geplante Abläufe manchmal einige Minuten verspätet. Damit GitHub den Zeitplan nicht nach 60 Tagen ohne Änderungen pausiert, schreibt der Ablauf einmal täglich ein kleines Lebenszeichen (`daten/letzter-lauf.txt`).
