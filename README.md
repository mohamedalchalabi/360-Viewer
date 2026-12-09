# 360°-Rundgang – Bedienungsanleitung

Mit diesem Programm machen Sie aus 360°-Fotos einen begehbaren Rundgang, ähnlich wie Google Street View.
Gedacht ist es für die Dokumentation von Technikräumen (Heizung, Lüftung, Sanitär, Elektro).

**Datenschutz:** Die Fotos verlassen Ihren Computer nie. Es gibt keinen Upload, keinen Server und kein Tracking.
Alles wird nur im Browser auf diesem Gerät gespeichert.

---

## 1. Programm öffnen

Es gibt zwei Möglichkeiten:

- **Einfachste Variante:** Die Datei `rundgang.html` doppelklicken. Sie öffnet sich im Browser (Chrome oder Edge empfohlen).
- **Über den internen Webserver:** Die Adresse aufrufen, die Ihnen die IT genannt hat.

Wichtig: Die Rundgänge werden **im Browser dieses Computers** gespeichert.
Wenn Sie einen anderen Browser oder PC verwenden, sehen Sie dort Ihre Rundgänge nicht.
Für den Wechsel nutzen Sie **Exportieren → Projekt (.zip)** (siehe Kapitel 7).

## 2. Bilder laden

1. Klicken Sie auf **Neuer Rundgang** und geben Sie einen Namen ein, z. B. «Technikzentrale UG Haus B».
2. Ziehen Sie die 360°-Fotos mit der Maus irgendwo auf die Seite.
   Alternativ klicken Sie **Bilder hinzufügen** und wählen die Fotos aus (mehrere gleichzeitig möglich).
3. Pro Bild erscheint ein Fortschrittsbalken. Grosse Bilder werden automatisch verkleinert.
   Das dauert pro Bild einige Sekunden.

Gut zu wissen:

- Erlaubt sind JPG, PNG und WebP. Die Bilder sollten doppelt so breit wie hoch sein (Format 2:1), so wie es 360°-Kameras liefern.
  Bei anderen Bildern erscheint eine Warnung.
- Die Reihenfolge richtet sich nach der Aufnahmezeit, danach nach dem Dateinamen.
- Der **Titel** ist zuerst der Dateiname. Klicken Sie im Reiter **Standorte** in den Titel, um ihn umzubenennen, z. B. «Heizungsverteiler».

## 3. Lageplan: Standorte platzieren

Die Pfeile zum Weitergehen entstehen **automatisch aus dem Lageplan**. Sie müssen sie nicht in jedes Bild einzeln setzen.

1. Öffnen Sie rechts den Reiter **Lageplan**.
2. Laden Sie optional mit **Grundriss laden** einen Plan als Hintergrund (PNG, JPG oder PDF; bei PDF wird die erste Seite verwendet).
3. Klicken Sie unten bei **Nicht platziert** auf das erste Bild.
   Klicken Sie dann im Plan auf die Stelle, wo das Foto aufgenommen wurde.
   Danach ist automatisch das nächste Bild an der Reihe.
4. Punkte lassen sich jederzeit mit der Maus verschieben.
5. Optional, aber empfohlen: Werkzeug **Massstab**. Klicken Sie zwei Punkte mit bekannter Distanz an, z. B. die Enden einer Wand, und geben Sie die Distanz in Metern ein.

**Mehrere Geschosse:** Mit **+** neben «Geschoss» fügen Sie weitere Pläne hinzu, z. B. «UG» und «1. OG».
Im Reiter **Standort** wählen Sie, auf welchem Geschoss ein Foto liegt.

## 4. Verbindungen (Wege)

- **Auto-Verbinden:** Verbindet jeden Standort mit seinen nächsten Nachbarn innerhalb der eingestellten Distanz.
  Das ist nur ein Vorschlag: Automatische Verbindungen sind **gestrichelt**.
  Eine falsche Verbindung klicken Sie an und entfernen sie mit **Entfernen** oder der Taste **Entf**.
- **Wände:** Mit dem Werkzeug **Wand** zeichnen Sie Wände in den Plan. Auto-Verbinden legt nie einen Weg durch eine Wand.
- **Von Hand verbinden:** Werkzeug **Verbinden** wählen und zwei Standorte nacheinander anklicken.
  Oder: **Shift-Taste** gedrückt halten und von einem Punkt zum anderen ziehen.
- Jede Verbindung gilt **in beide Richtungen**. Von A nach B heisst automatisch auch von B nach A.

## 5. Bild ausrichten (wichtig für richtige Pfeile)

Damit die Pfeile im Bild in die richtige Richtung zeigen, muss das Programm wissen, wie das Foto zum Plan gedreht ist:

1. Gehen Sie zum Standort und öffnen Sie den Reiter **Standort**.
2. Schieben Sie den Regler **Bild ausrichten**, bis die orange Blicklinie im Lageplan in dieselbe Richtung zeigt wie Ihr Blick im Foto.
3. **Einfacher geht es so:** Drehen Sie das Foto, bis Sie genau auf einen Nachbarstandort schauen, z. B. die Tür zum nächsten Raum.
   Wählen Sie diesen Standort bei «Ich schaue im Bild gerade genau auf:» aus und klicken Sie **Ausrichten**.

Zeigt ein einzelner Pfeil danach nicht genau auf die Tür, gibt es zwei Möglichkeiten:

- Ziehen Sie den Pfeil im Bild mit der Maus seitlich an die richtige Stelle.
- Oder schauen Sie auf die Tür und klicken Sie beim Weg **Pfeil = Blickrichtung**.

## 6. Info-Hotspots, Startansicht

- **Hotspot setzen** (Reiter Standort): Klicken Sie danach ins Bild, z. B. auf eine Pumpe.
  Geben Sie Titel, Text und optional einen Link zum Datenblatt ein. Hotspots erscheinen als orange Kreise mit «i».
- **Aktuelle Ansicht als Start:** Mit dieser Blickrichtung öffnet sich der Standort, wenn man direkt hinspringt.
- **Als Startstandort:** Hier beginnt der Rundgang.
- **Link kopieren:** Ein direkter Link auf diesen Standort, z. B. für eine Störungsmeldung.

**Rückgängig/Wiederholen:** Strg+Z / Strg+Y oder die Pfeiltasten oben.
Alles wird **automatisch gespeichert**. Oben steht dann «Gespeichert».

## 7. Ansehen, Speichern, Weitergeben

Oben rechts wechseln Sie zwischen **Bearbeiten** und **Ansehen**. Die Ansicht «Ansehen» zeigt nur den Rundgang.

**Im Rundgang bewegen:**

| Aktion | Maus / Touch | Tastatur |
|---|---|---|
| Umsehen | Ziehen | Pfeil links/rechts |
| Vorwärts gehen | Pfeil am Boden anklicken bzw. antippen | Pfeil hoch oder W |
| Zurück gehen (Pfeil hinter Ihnen) | – | Pfeil runter oder S |
| Vorheriger Standort | Taste **Zurück** oder Browser-Zurück | – |
| Zoom | Mausrad bzw. zwei Finger | + / − |
| Nach Norden schauen | Klick auf den Kompass | – |
| Zu Standort springen | Minikarte oder Bildleiste | – |

Beim Weitergehen bleibt die Blickrichtung erhalten. Wer nach Osten läuft, schaut auch im nächsten Bild nach Osten.

Unter **Exportieren** gibt es zwei Arten der Weitergabe:

- **Projekt (.zip):** Sicherung zum Weiterbearbeiten.
  Auf einem anderen PC in der Übersicht **Rundgang importieren (.zip)** wählen oder die .zip einfach auf die Seite ziehen.
- **Viewer-Paket (.zip):** Nur zum Ansehen, für den internen Webserver oder SharePoint.
  Die .zip entpacken und den ganzen Ordner (index.html, tour.json, images, thumbs, plans) hochladen.
  Danach `index.html` öffnen. Es wird kein Internet benötigt.
  Hinweis: Per Doppelklick direkt von der Festplatte zeigt der Browser das Viewer-Paket aus Sicherheitsgründen nicht an.
  Es muss über einen Webserver geöffnet werden.

**Tipp:** Exportieren Sie Ihre Rundgänge regelmässig als Projekt (.zip).
Löscht jemand die Browserdaten, sind die Rundgänge sonst weg.

---

## Für die IT

| Befehl | Zweck |
|---|---|
| `npm install` | Abhängigkeiten installieren (einmalig) |
| `npm run dev` | Entwicklungsserver |
| `npm test` | Unit-Tests (Vitest): Geometrie, Auto-Verbinden, Metadaten, Undo, Schema |
| `npm run typecheck` | TypeScript prüfen |
| `npm run build` | Alle Builds (siehe unten) |

Ergebnis von `npm run build`:

- `dist/`: statische App (Bearbeiten + Ansehen) mit relativen Pfaden, für jeden Webserver.
- `dist-single/rundgang.html`: die ganze App als **eine** Datei, auch offline per Doppelklick.
- `dist-viewer/viewer.html`: der reine Viewer als eine Datei. Er dient als Vorlage für das Viewer-Paket und ist in die App eingebettet.

Technik:

- Vite, TypeScript, Photo Sphere Viewer 5 mit VirtualTourPlugin (3D-Bodenpfeile), Markers, Gallery und Autorotate.
- Speicherung in IndexedDB. Zip-Dateien mit fflate, PDF-Grundrisse mit pdf.js. Alles ist lokal gebündelt, es gibt keine CDN-Zugriffe.
- Content-Security-Policy ohne externe Quellen.
- Bilder werden in einem Web Worker verkleinert: Viewer-Version max. 8192 px bzw. `MAX_TEXTURE_SIZE`, auf Mobilgeräten 4096 px; Vorschaubild 480×240 px.
- Im Speicher sind nur das aktuelle Bild und seine Nachbarn.

Datenformat: `tour.json` (Versionsfeld `version`), Schema in [`docs/tour.schema.json`](docs/tour.schema.json).
Die Geometrie ist in `src/core/geo.ts` beschrieben (Plan-Peilung = Bild-Yaw + Heading-Offset).

Abweichungen vom Plugin-Standard (begründet im Code `src/viewer/tour-viewer.ts`):

- **Übergang:** Das Plugin übernimmt den Pfeil-Yaw unverändert ins Zielbild. Für die erhaltene Blickrichtung wird `setCurrentNode` umhüllt und der Ziel-Yaw über die Heading-Offsets beider Bilder berechnet.
- **Bilder laden:** Panoramen kommen aus IndexedDB über einen eigenen LRU-Cache statt aus dem Netz.
- **Kompass:** Er ist eine eigene Anzeige, weil Nord vom Heading-Offset abhängt.
