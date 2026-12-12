# Öffentlicher Betrieb

## Eingerichteter Stand

Nach ausdrücklicher Freigabe am 12.12.2026 wurde `https://budget.rpiblog.de` auf das eigenständige AG-Portal umgeschaltet. Actual, Receipt-API, dessen Daten und Reporting-Verzeichnis wurden nicht verändert. Das Portal verwendet die übernommene lokale Finanzdatenbank; direkte Bank- und Actual-Schreibzugriffe bleiben deaktiviert. Umsätze erscheinen nach Buchungsdatum absteigend, unabhängig vom Zeitpunkt ihres Imports.

Auf dem Pi liegt die Installation unter `/home/lukas/ag-finance-portal`. `current` verweist auf `releases/20261204-security-1`, gemeinsame Daten liegen in `shared/data`, private Konfiguration in `shared/config.json`. Laufzeit-Secrets liegen ausschließlich in `shared/mail`; administrative Schlüssel und Startzugänge in `shared/ops-secrets` werden nicht in den Portalcontainer eingebunden. `.env`, Datenbanken, echte Kontenlisten und Startpasswörter gehören niemals in Git.

Getestetes ARM64-Abbild: `ag-finance-portal:20261204-security-3`, SHA256 `72521bd1651647dbe62208d0470a2f042d4fa7307e39ad77713e6f54602861b8`. Ein Quellcode-Update benötigt einen neuen Build und erneute Freigabe der Betriebsprüfung; ein Git-Push ändert keinen laufenden Container.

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
