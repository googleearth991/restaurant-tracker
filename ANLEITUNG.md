# Restaurant Tracker: Einrichtung

Dauer: etwa 20 Minuten, einmalig. Danach braucht die andere Person nur den Link und den Gruppencode.

## 1. Firebase (Datenbank und Sync)

1. https://console.firebase.google.com öffnen und mit dem Google-Konto anmelden.
2. **Projekt erstellen**, Name z. B. `restaurant-tracker`. Google Analytics kann aus bleiben.
3. Links **Build → Authentication → Jetzt starten**. Unter **Anmeldemethode** den Anbieter **Anonym** aktivieren und speichern.
4. Links **Build → Firestore Database → Datenbank erstellen**.
   - Standort: `eur3 (europe-west)` oder `europe-west3 (Frankfurt)`
   - Modus: **Produktionsmodus**
5. In Firestore den Tab **Regeln** öffnen, alles durch den Inhalt von `firestore.rules` ersetzen und **Veröffentlichen** klicken.
6. Links oben auf das Zahnrad → **Projekteinstellungen** → unten bei „Meine Apps“ auf das Web-Symbol `</>` klicken.
   - Spitzname: `restaurant-tracker`. Firebase Hosting **nicht** anhaken.
   - Es erscheint ein Block `const firebaseConfig = { apiKey: "...", ... }`.
   - Diese sechs Werte in `firebase-config.js` eintragen. Oder den Block an Claude schicken, Claude trägt sie ein.

Die Werte in `firebase-config.js` sind keine Geheimnisse: Jede Firebase-Web-App hat sie öffentlich im Code. Geschützt werden die Daten durch die Regeln und den Gruppencode.

## 2. GitHub Pages (App online stellen)

1. Auf https://github.com ein Konto anlegen, falls noch keins da ist.
2. Oben rechts **+ → New repository**:
   - Name `restaurant-tracker`
   - **Public** (GitHub Pages ist für private Repos nur im Bezahlplan verfügbar)
   - Häkchen bei „Add a README file“ setzen
3. Im Repo auf **Add file → Upload files** klicken und diese Dateien hineinziehen:
   - `index.html`
   - `app.js`
   - `sw.js`
   - `manifest.webmanifest`
   - `firebase-config.js`
   - den kompletten Ordner `icons`

   Danach **Commit changes** klicken.
4. **Settings → Pages**: Bei „Source“ **Deploy from a branch** wählen, dann Branch `main` und Ordner `/ (root)` → **Save**.
5. Nach 1–2 Minuten ist die App erreichbar unter `https://<dein-github-name>.github.io/restaurant-tracker/`.
6. Zurück in Firebase: **Authentication → Einstellungen → Autorisierte Domains → Domain hinzufügen** → `<dein-github-name>.github.io`.

## 3. Aufs Handy

- **Android (Edge):** Link öffnen → Menü `…` → **Zum Telefon hinzufügen** bzw. **App installieren**.
- **iPhone (Safari):** Link öffnen → Teilen-Symbol → **Zum Home-Bildschirm**.

Danach die App **vom Homescreen aus** öffnen, nicht im Browser. Auf dem iPhone haben Safari und die Homescreen-App getrennte Speicher.

1. Robin: **Neue Gruppe erstellen**. Die App zeigt den Gruppencode (Zentrale → Einstellungen → „Code teilen“).
2. Die andere Person: App installieren → **Gruppe beitreten** → Code eingeben.

Der erste Start braucht Internet, danach funktioniert alles auch offline.

## Updates

Geänderte Dateien wieder über **Add file → Upload files** ins Repo laden (gleiche Namen überschreiben).
- GitHub Pages braucht 1–2 Minuten, bis die neue Version online ist.
- Die App holt bei jedem Start mit Internet automatisch die neueste Version.
- Sofort geht es über Zentrale → Einstellungen → **Neu laden**.
- Die Daten bleiben bei Updates unberührt, sie liegen in Firebase.

## Kosten und Grenzen

- Firebase-Gratistarif (Spark): 50.000 Lesevorgänge, 20.000 Schreibvorgänge pro Tag und 1 GB Speicher. Das reicht für diese App um ein Vielfaches.
- Wer den Gruppencode kennt, kann die Liste lesen und ändern. Den Code also nur an Leute geben, die mitmachen sollen.
