# Sicherheitsprüfung des AG-Finanzportals

Stand: 12.12.2026. Dies ist eine Prüfung des Anwendungscodes und der eingerichteten Betriebsumgebung, kein unabhängiger Penetrationstest oder Sicherheitszertifikat.

## Geprüfte Schutzmaßnahmen

- Sechs getrennte Konten; gemeinsame Leseeinsicht, Änderungen nur an eigenen Belegen oder durch Admins. Bestehende Belegbesitzer bleiben bei der Kontenumstellung erhalten. E-Mail-Adressen erscheinen nicht in der gemeinsamen Benutzerliste.
- Zufällige Startpasswörter; vor Einsicht in Finanzdaten ist ein eigenes Passwort erforderlich. Neue Passwörter benötigen 15 bis 256 Zeichen. Speicherung mit gesalzenem scrypt (N=131072, r=8, p=1); HTTP-Anmeldungen berechnen den Hash asynchron mit höchstens zwei gleichzeitigen Vorgängen.
- Passwortänderung erfordert das bisherige Passwort und beendet alle Sitzungen. Resetlinks gelten 20 Minuten, sind einmalig verwendbar und nur als Hash gespeichert. Der Token steht im URL-Fragment, nicht im HTTP-Anfragepfad. Neue Anforderung ersetzt frühere Links. Antworten verraten nicht, ob ein Konto existiert.
- Persistente Anmeldebegrenzung nach Konto und Quelladresse, zusätzlich Begrenzung am HTTPS-Proxy. Weiterleitungsheader werden nur vom ausdrücklich eingetragenen Docker-Gateway akzeptiert; nginx überschreibt sie anhand der tatsächlichen Verbindung.
- HTTPS, HSTS, sichere `__Host-`-Cookies mit HttpOnly/SameSite=Strict, Herkunftsprüfung und erforderlicher Anfrageheader für Änderungen. CSP, Framing-Verbot, no-referrer und no-store. Private Daten und Originaldateien sind ohne Sitzung nicht abrufbar.
- Uploads mit Größenlimit, Signaturprüfung und Duplikaterkennung. Originale werden heruntergeladen; OCR erhält nur die jeweilige Datei. Der getrennte OCR-Container hat keine Datenbank, Secrets, Host-Volumes oder Internetverbindung. Eine Extraktion zur Zeit, Zeitlimits und native Prozessgrenzen; kein stiller Rückfall auf unisolierte Verarbeitung.
- Portal und OCR laufen ohne Root, mit schreibgeschütztem Root-Dateisystem, verworfenen Linux-Capabilities, no-new-privileges, PID-/CPU-Grenzen und begrenztem temporärem Speicher. Nur der Portal-Port ist an Host-Loopback gebunden. Der SSH-Tunnel erlaubt ausschließlich den vorgesehenen lokalen Gegenport.
- SQLite-Transaktionen, Versionsprüfung und Auditlog schützen vor stillen konkurrierenden Änderungen. Der Datenvergleich vor und nach der Konteneinrichtung umfasste Finanzdatensätze, Beziehungen, bestätigten Eröffnungssaldo und sämtliche Originaldateien.
- Täglicher konsistenter SQLite-Snapshot mit Integritätsprüfung, verschlüsselt zusammen mit privater Konfiguration und Mailkonfiguration. Externe Annahme ausschließlich durch einen eingeschränkten SSH-Befehl, ohne freie Pfade oder Shellbefehle. Verschlüsselungsschlüssel bleibt vom Sicherungsserver getrennt. Wiederherstellung wurde in einem neuen Verzeichnis geprüft.

## Ergebnisse

69 automatisierte Tests lokal und auf ARM64 bestanden; Portal-Build und Actual-Typprüfung bestanden. Browserabläufe prüfen Passwortänderung, erzwungenen Erstwechsel, Uploads, Zuordnungen, mobile Navigation und die absteigende Umsatzsortierung. Native Text-PDF-, Bild-, Scan-PDF- und Sparkassen-PDF-Verarbeitung funktioniert auf dem Pi über den privaten OCR-Dienst. Nach der Umschaltung wurden öffentliche HTTPS-Antworten, gesperrte private APIs, Herkunftsprüfung, Cookie-Eigenschaften, Erstwechsel-Sperre und Abmeldung erneut geprüft. `npm audit --omit=dev` meldete am Prüftag keine bekannten Schwachstellen. Dies bewertet npm-Abhängigkeiten, nicht sämtliche Betriebssystempakete oder unbekannte Schwachstellen.

## Betriebsgrenzen und offene Punkte

- Der Pi-Kernel unterstützt aktuell keine Docker-Speicherlimits. `mem_limit` ist für geeignete Hosts konfiguriert, wird auf diesem Pi aber verworfen. Deshalb sind zusätzlich Node-Heap-Grenzen sowie `prlimit` für native OCR-Prozesse aktiv (512 MiB Adressraum, 45 Sekunden CPU, 128 offene Dateien). Diese Grenzen ersetzen keine gemeinsame harte RAM-Grenze für den gesamten Dienst. Kernel-/Bootänderungen wurden nicht vorgenommen.
- SMTP ist noch nicht eingerichtet. Mailreset ist im öffentlichen Portal deaktiviert; eigene Passwortänderung und lokale administrative Wiederherstellung funktionieren. Eingerichtete Mailadressen allein aktivieren keinen Mailversand.
- Die öffentliche Zusammenfassung ist bewusst anonym erreichbar und auf das freigegebene virtuelle Budget und aggregierte Kategorien beschränkt. Keine Namen von Belegbesitzern, Empfänger, Buchungstexte oder Originale. CORS ist auf den konfigurierten Transparenz-Ursprung begrenzt; CORS ist keine Zugriffskontrolle für diese öffentlichen Summen.
- Uploadprüfung ist kein vollständiger Virenscanner. Administratoren von Pi oder Datenbank können das Auditlog verändern; es ist kein externer revisionssicherer Beweisspeicher.
- Ein Portalprozess, regelmäßige Sicherheitsupdates, freie Speicherkapazität und Kontrolle fehlgeschlagener Sicherungen bleiben erforderlich. Kein automatischer Produktivimport und keine Bankautorisierung wurden durchgeführt. Actual samt vorhandenen Daten und ursprünglichem Tunnel bleibt erhalten.

Orientierung: [OWASP Passwortwiederherstellung](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), [OWASP Authentifizierung](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [Nodemailer SMTP](https://nodemailer.com/smtp).

## Kalender und Übergang alter Chrome-Installationen

Die Erweiterung vom 13.12.2026 verwendet eine zusätzliche Tabelle `office_reservations` mit Fremdschlüssel zum bestehenden Benutzer, Versionsnummer, einmaligem Anfrageschlüssel und Stornierungskennzeichen. Neue APIs erfordern dieselbe Anmeldung, den abgeschlossenen Passwortwechsel und bei Änderungen dieselbe Herkunftsprüfung wie Finanz-APIs. Nur angemeldete Konten sehen Buchungsinhalt und Besitzer. Keine Kalenderdaten werden über die öffentliche Finanzzusammenfassung ausgeliefert.

Der Finanzdaten-Prüfstand schließt die separate Kalendertabelle ausdrücklich aus, damit neue Bürobuchungen keinen vermeintlichen Finanzdatenkonflikt erzeugen. Datenbanksicherungen enthalten weiterhin alle Tabellen einschließlich Kalender und Auditlog. Die Ablösung alter Actual-Worker entfernt nur deren Registrierung auf dieser Portal-Domain, nicht gespeicherte Budgets oder Browserdaten. Der Chrome-Test prüft den Erhalt beider Speichertypen.
