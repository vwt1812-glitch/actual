# Öffentlicher Betrieb

## Eingerichteter Stand

Nach ausdrücklicher Freigabe am 12.12.2026 wurde `https://budget.rpiblog.de` auf das eigenständige AG-Portal umgeschaltet. Actual, Receipt-API, dessen Daten und Reporting-Verzeichnis wurden nicht verändert. Das Portal verwendet die übernommene lokale Finanzdatenbank; direkte Bank- und Actual-Schreibzugriffe bleiben deaktiviert. Umsätze erscheinen nach Buchungsdatum absteigend, unabhängig vom Zeitpunkt ihres Imports.

Auf dem Pi liegt die Installation unter `/home/lukas/ag-finance-portal`. `current` verweist seit dem Mehrfachrechnungsupdate vom 13.12.2026 auf `releases/20261213-multi-invoice-1`, gemeinsame Daten liegen in `shared/data`, private Konfiguration in `shared/config.json`. Laufzeit-Secrets liegen ausschließlich in `shared/mail`; administrative Schlüssel und Startzugänge in `shared/ops-secrets` werden nicht in den Portalcontainer eingebunden. `.env`, Datenbanken, echte Kontenlisten und Startpasswörter gehören niemals in Git.

Aktives, getestetes ARM64-Abbild: `ag-finance-portal:20261213-multi-invoice-1`, SHA256 `65ac5487f553a4e45141f3ef8bbd160d1b403c81ed66cf154df285da7de3d228`. Die vorherige Portalversion `ag-finance-portal:20261213-refinements-1` bleibt für eine Rückkehr erhalten. Ein Quellcode-Update benötigt einen neuen Build und erneute Freigabe der Betriebsprüfung; ein Git-Push ändert keinen laufenden Container.

## Konten und Passwörter

Es gibt ein Administrationskonto, zwei persönliche Konten für die politbande und jeweils eines für Tierschutzpartei, Linke Liste und PIRATEN & Humanisten e.V. E-Mail-Adressen und zufällige Startpasswörter liegen nur in geschützten privaten Dateien. Vor Finanzzugriff muss das Startpasswort geändert werden. Den Benutzern jeweils ausschließlich ihren eigenen Zugang vertraulich übergeben.

In der Oberfläche öffnet der eigene Name die Passwortverwaltung. Ohne eingerichtetes SMTP ist bei vergessenem Passwort eine lokale Wiederherstellung erforderlich: `src/users.ts password NAME`, mit `PORTAL_DB` und `PORTAL_CONFIG` auf die richtige Installation gesetzt. Neues Passwort ausschließlich über Standardeingabe, nicht als Befehlsargument liefern. Im Produktionsbetrieb Node 24 aus dem getesteten Container verwenden. Der Befehl invalidiert bestehende Sitzungen und verlangt anschließend einen erneuten eigenen Passwortwechsel. Niemals unbekannte lokale Datenbanken als Produktionsziel verwenden.

## SMTP später aktivieren

Die Vorlage `deploy/smtp.example.json` enthält ausschließlich Beispiele. Auf dem Pi unter `shared/mail/smtp.json` eine echte Konfiguration und separat `shared/mail/smtp-password` hinterlegen, Eigentümer entsprechend der Container-UID, Verzeichnis 0700 und Dateien 0600. `passwordFile` bezeichnet den Containerpfad `/run/portal-secrets/smtp-password`. Zulässig sind Port 465 mit direktem TLS oder Port 587 mit verpflichtendem STARTTLS. Zertifikatsprüfung bleibt aktiv.

Vor Aktivierung mit der Konfiguration im Container `node scripts/mail-verify.ts` ausführen; dies prüft Verbindung und Anmeldung und versendet keine Mail. Erst nach erfolgreicher Prüfung in der privaten `shared/runtime.env` `PORTAL_SMTP_CONFIG=/run/portal-secrets/smtp.json` setzen und den Portaldienst mit Compose neu erstellen. Anschließend einen ausdrücklich autorisierten Resetablauf samt Zustellung testen. SMTP-Zugangsdaten ausschließlich lokal eintragen.

## Sicherung und Wiederherstellung

`ag-finance-portal-backup.timer` sichert täglich gegen 03:30 Uhr mit bis zu 15 Minuten Streuung. `systemctl status ag-finance-portal-backup.timer` zeigt den nächsten Lauf; `journalctl -u ag-finance-portal-backup.service` das Ergebnis. Die erste Sicherung wurde extern angenommen und ihre Wiederherstellung mit dem ursprünglichen Finanzdaten-Prüfstand verglichen. Originaldateien sind BLOBs im konsistenten Datenbanksnapshot enthalten.

`deploy/backup-production.sh` benötigt die private Umgebungsvariable `PORTAL_BACKUP_TARGET` für das eingeschränkte externe SSH-Ziel. Lokale verschlüsselte Sicherungen verbleiben 30 Tage, die externe Annahme behält Dateien 15 Tage, höchstens 256 MiB pro Datei und 1 GiB insgesamt. Größere Datenbestände benötigen eine bewusst angepasste Sicherungsplanung. Der Dienst schlägt bei Übertragungsfehlern sichtbar fehl; kein Erfolg wird vorgetäuscht. Der Schlüssel in `shared/ops-secrets/backup-passphrase` wird nicht auf den Sicherungsserver übertragen. Eine zusätzliche vertrauliche Offlinekopie dieses Schlüssels ist für den Verlust des Pi erforderlich.

Wiederherstellung zunächst in ein neues privates Verzeichnis: GPG mit `--passphrase-file` entschlüsseln, Archiv dort entpacken und Snapshot als `portal.sqlite` bereitstellen. SQLite benötigt für WAL-Hilfsdateien gegebenenfalls ein schreibbares Verzeichnis, auch bei lesendem Zugriff. `PRAGMA integrity_check`, Datensätze, Originale, Eigentümer und Berechtigungen prüfen; `scripts/finance-manifest.ts verify` vergleicht einen zuvor privat erstellten Prüfsummenstand. Keine Wiederherstellung über eine laufende Datenbank. Für eine tatsächliche Rückübernahme zuerst Dienst stoppen und den aktuellen Stand separat sichern.

## HTTPS, Tunnel und Rückkehr

Der Portalport ist ausschließlich `127.0.0.1:5010`; der Dienst `ag-finance-portal-tunnel.service` vermittelt ihn an einen separaten lokalen Gegenport auf dem HTTPS-Server. Der ursprüngliche Actual-Tunnel bleibt erhalten. nginx überschreibt Quelladressheader und begrenzt Authentifizierungsanfragen. `PORTAL_TRUSTED_PROXIES` enthält ausschließlich das tatsächlich verwendete Docker-Gateway. Nach Neuerstellung des Docker-Netzes erneut prüfen.

Vorherige Domainkonfiguration auf dem HTTPS-Server: `/root/ag-finance-portal-backups/nginx-budget-before-20261212.conf`. Für eine freigegebene Rückkehr diese Datei über `/etc/nginx/sites-available/budget.rpiblog.de` wiederherstellen, `nginx -t` prüfen und nginx neu laden. Das führt zur ursprünglichen Actual-Route zurück; Portaldateien und Buchungen bleiben erhalten. Andere Domains und bestehende Actual-Container werden dafür nicht geändert.

Betriebliche Grenzen und Prüfresultate stehen in [SECURITY.md](SECURITY.md).

## Kalenderupdate vom 13.12.2026

Vor dem Update wurde eine verschlüsselte Sicherung lokal und extern erstellt. Danach Finanzdaten, Verknüpfungen, bestätigter Eröffnungssaldo und Originaldateien per Prüfsummenstand vor/nach der Umstellung verglichen: unverändert. Konten und Passwörter wurden nicht neu eingerichtet. Alle 73 Tests bestanden im endgültigen ARM64-Abbild. Der Testcontainer braucht neben `/tmp` einen getrennten beschreibbaren temporären Ordner `/app/test-results` für synthetische Berichtsdateien; keine Produktivpfade einbinden. Runtime-Programmdateien werden im Dockerfile ausdrücklich dem unprivilegierten Benutzer zugewiesen, damit auch restriktiv entpackte Quellarchive funktionieren.

Das Update wurde erst nach erfolgreicher Startprüfung aktiv gesetzt. Die Prüfung wartet begrenzt auch bei während des Containerstarts zurückgesetzten Verbindungen; bei einem echten Startfehler wird die vorherige Version wieder gestartet. Die vorherige Compose-Umgebung liegt privat in `shared/runtime-before-office.env`, das vorige Versionsverzeichnis und dessen Abbild bleiben erhalten. Für eine freigegebene Rückkehr die vorherige Umgebung verwenden, Compose gegen das vorige Verzeichnis starten und erst nach erfolgreicher Prüfung `current` zurücksetzen. Die additive Kalendertabelle bleibt dabei erhalten, auch wenn die alte Oberfläche sie nicht anzeigt; niemals für eine Rückkehr Finanzdaten zurückkopieren.

Öffentlich geprüft: aktuelle Versionshashes von JavaScript/CSS, HTTPS-Weiterleitung und Schutzheader, Aktualisierungspfad `/account/portal-update`, Ablösungsskript unter `/sw.js` und 401 ohne Sitzung für die Kalender-API. Native OCR gegen den privaten Dienst sowie Sicherung nach dem Update erfolgreich. Vorhandenes Actual bleibt gesund.

## Anzeigeupdate und Ausstellerkorrektur vom 13.12.2026

Uhrzeitreihenfolge und kompakter Kalender sind aktiv, mit 76 erfolgreichen lokalen und ARM64-Tests sowie Browserprüfung bei 320/390 Pixel Breite. Finanzdaten-Prüfsummen vor/nach der Versionsumstellung unverändert. Danach wurde genau ein fehlender Ausstellername aus einem eindeutig wiederholten Originalbriefkopf ergänzt. Die reguläre Bearbeitung prüfte dabei innerhalb einer Transaktion unveränderte Beträge, Budgets, Zahlung, Verknüpfungen und Originaldatei; Auditlog vorhanden. Die aktuelle Datenbank wurde danach erneut verschlüsselt lokal und extern gesichert. Persönliche Angaben und betroffene IDs sind ausschließlich in den privaten Verwaltungsdateien enthalten.

Die vorherige Compose-Umgebung liegt in `shared/runtime-before-refinements.env`; die davor aktive Version ist `releases/20261213-office-1`. Aktuelle Konten und Passwörter sowie bestehende Kalenderreservierungen bleiben erhalten. Native OCR und öffentliche HTTPS-Antworten nach dem Update geprüft. Die UI-Sortierung verarbeitet auch alte Buchungstexte, ohne erneuten Import oder Änderung von Duplikatschlüsseln.

## Mehrfachrechnungsupdate vom 13.12.2026

79 Tests lokal und auf ARM64 bestanden; Browserprüfung bei 320/390/1280 Pixeln einschließlich zweier Rechnungen, Summenkorrektur, vorbereiteter Teilzahlungsbeträge und Bankverknüpfung bestanden. Nach verschlüsselter Sicherung aktiviert, Finanzdaten vor/nach der Versionsumstellung unverändert verglichen. Anschließend wurde genau ein bestehender unvollständig erkannter Beleg anhand der Originalprüfsumme identifiziert und versionsgesichert korrigiert. Nur Rechnungsstruktur, Gesamtsumme und daraus folgende offene Reservierung wurden angepasst. Kategorie, Gruppierung, Originaldatei, Bankumsätze, vorhandene Zahlungsverknüpfungen und tatsächlich gebuchte Ausgaben wurden innerhalb der Korrekturtransaktion als unverändert geprüft. Private IDs und PDF-Inhalte sind nicht Teil des Repositorys.

Die vorherige Compose-Umgebung liegt in `shared/runtime-before-multi-invoice.env`, das vorige Versionsverzeichnis ist `releases/20261213-refinements-1`. Originale bleiben unverändert in der Datenbank. Die neuen `invoiceItems` sind zusätzliche JSON-Metadaten an bestehenden Belegen, ohne neue Bankbuchungen oder Dokumentkopien. Rückkehr zu einer älteren Oberfläche entfernt diese Metadaten nicht; ältere Bearbeitungssoftware sollte strukturierte Mehrfachbelege nicht ändern. Nach Update und nach Korrektur erneut erfolgreich verschlüsselt lokal und extern gesichert. Native OCR und öffentliche HTTPS-Antworten geprüft; bestehendes Actual unverändert gesund.
