# Entwicklungsprotokoll · 2. Dezember 2026

## Branch-Prüfung

Zum Beginn der Arbeit:

| Stand                       | Commit                                     | Abweichung zu Fork-master              |
| --------------------------- | ------------------------------------------ | -------------------------------------- |
| Fork `master`               | `b6285a3c6e0617d743b12d1c0a5b5726d987cf52` | Basis                                  |
| `puh/receipt-upload`        | `3c85c529b04d46ec19a74966f9377869eb1a776f` | 765 hinter, 27 eigene                  |
| `puh/receipt-upload-latest` | `53d11b64eda1c436fb6852c3086046fdd0087ffa` | 14 hinter, 1 eigener                   |
| Upstream `master`           | `150ac3c102c8a2addcdfe1576fe0ec3e2574b0a4` | Fork hat 13 eigene, Upstream 83 eigene |

Ein frischer Checkout wurde verwendet; der ältere veränderte Arbeitsordner `AG-Budget-Integration/actual-fork-worktree` blieb unangetastet. `puh/ag-finance-automation` basiert auf `receipt-upload-latest` und enthält die Zusammenführungen mit Fork-master und dem genannten Upstream. Keine bestehenden Branch-Referenzen wurden durch diese Arbeit geändert. Der Konflikt in `index.html` wurde mit dem neuen Upstream-CSS für deaktivierte Eingaben und dem vorhandenen skalierbaren Viewport gelöst. Ein bereits im Receipt-Port falsch platzierter mobiler Belegknopf wurde aus der Split-Unterkomponente in den Haupteditor verschoben; so stehen die benötigten Draft-/Dispatch-Werte wieder zur Verfügung.

Der bisherige Berichtsdienst, `app-receipts.ts` und `receipt-store.ts` wurden gegenüber `receipt-upload-latest` inhaltlich nicht geändert. Die Receipt-API ist weiterhin nicht Teil des Upstream-Produkts, sondern eine Fork-Erweiterung. Künftige Upstream-Merges müssen deshalb weiterhin deren Integration prüfen.

## Portal-Prüfung

Strikte Portal-Typprüfung und Build erfolgreich. Automatisierte Tests prüfen Cent-Rundung, Mehrdeutigkeit, persönliche Zuständigkeiten, Rollen, fünf Konten, Sitzung/Logout, sichere Dateitypen, persistente Originale, Duplikate, atomare Stapel, zwei konkurrierende Datenbankverbindungen, Import-Idempotenz, Teil-/Sammelzahlungen, nicht förderfähige Umsätze, CSV, Workerfehler, Receipt-API-Wiederholung, HTTP-Herkunftsschutz, unveränderte Berichtsberechnungen, Zuordnungsentwürfe und Backup-Wiederherstellung.

Browserablauf mit echtem Microsoft Edge, eigener temporärer Datenbank und synthetischer Rechnung: Anmeldung, Upload, Zuordnung, Rechnungsdaten, bestätigte Kontoverknüpfung und Jahresprüfung bestanden. Breiten 390 und 1280 Pixel; keine JavaScript-Seitenfehler und kein horizontaler Seitenüberlauf am mobilen Prüfpunkt. Aufnahmen im ignorierten `test-results`-Ordner wurden visuell geprüft. Noch kein physisches Smartphone getestet.

## Actual-Receipt-Prüfung

Die acht vorhandenen Receipt-API-Tests bestanden gegen den integrierten Stand. Tests verwenden ausschließlich eine isolierte Testdatenbank.

## Actual-Build und Typprüfung

Sync-Server-Build erfolgreich. Browser-Build über `lage build:browser --to=@actual-app/web` erfolgreich. Der Shell-Wrapper `yarn build:server` lässt sich auf diesem Windows-Host wegen seiner Bash-/Windows-Pfadübergabe nicht direkt ausführen; seine Builds wurden getrennt angestoßen. Übersetzungen wurden für diesen Browser-Build nicht aktualisiert.

Die vollständige Typprüfung ist nach Korrektur des mobilen Receipt-Fehlers erfolgreich (alle zehn Workspaces erfolgreich oder mit gültigem Cache geprüft). Die 16 Portaltests und die 15 vorhandenen Receipt-UI-Tests sind grün. Letztere deckten zuvor beschädigte Umlaute in den übernommenen Beschriftungen auf: Die drei Receipt-UI-Dateien wurden textlich korrigiert, ohne Receipt-API oder Dateispeicher zu verändern. Scoped Lint wurde ohne Fehler ausgeführt; der Commit-Hook bleibt aktiv. Der erweiterte Browserablauf prüft außerdem Admin-Protokoll, Kontowechsel, gemeinsame Leseeinsicht und gesperrte Fremdbearbeitung. Dabei wurden die Rücksetzung persönlicher Vorgaben beim Abmelden und ein schmaler 320-Pixel-Umbruch korrigiert.

## Noch vor Produktivfreigabe

- Echte fünf Identitäten, private Kategorien/IDs und bestätigte Positivlisten-Konfiguration lokal setzen; Passwörter/Secrets nicht im Repository speichern.
- Docker-/ARM64-Build, lokale Poppler-/Tesseract-Ausführung mit Text-PDF, Scan-PDF und Handyfoto sowie Restore in ein separates Volume prüfen.
- Actual-API 26.10.0 gegen die Zielinstanz und die vorhandene Receipt-API mit einem **separaten Testbudget** prüfen; keine Bankautorisierung voraussetzen.
- Kategorie-/Tag-Entwürfe bislang manuell in Actual übernehmen; sichere automatische Übernahme benötigt ein Konzept für konkurrierende Änderungen außerhalb des Portals.
- Enable Banking für das Geschäftskonto separat einrichten und erst nach Freigabe aktivieren; End-to-End-Banktest noch ausstehend.
- Gemeinsames OpenID-Login, E-Rechnungen und Nextcloud sind noch nicht implementiert.
- HTTPS-Proxy, Secret-Mounts, tägliche verschlüsselte Sicherung, Aufbewahrung und Wiederherstellung organisatorisch und technisch einrichten.

Es gab kein Deployment, keine Bankanmeldung, keinen Produktivimport und keinen Zugriff auf Pi-Daten. Diese Version ist eine überprüfbare Entwicklungsbasis, keine Freigabe zur produktiven Finanzabrechnung.
