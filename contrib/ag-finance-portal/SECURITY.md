# Sicherheitsprüfung des AG-Finanzportals

Stand: 14.12.2026, mit historischem Erstprüfstand vom 12.12.2026 und Nachtrag zur Ressourcenhärtung unten. Dies ist eine Prüfung des Anwendungscodes und der eingerichteten Betriebsumgebung, kein unabhängiger Penetrationstest oder Sicherheitszertifikat.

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

- Bis zum Ressourcenupdate vom 14.12.2026 waren Docker-Speicherlimits auf dem Pi unwirksam. Nach gesicherter Anpassung der Bootparameter und kontrolliertem Neustart ist der Memory-Controller aktiv. Die laufenden Containergrenzen wurden direkt im Kernel geprüft: Portal 768 MiB, OCR 512 MiB und jeweils kein zusätzlicher Swap. Node-Heap-Grenzen und `prlimit` bleiben zusätzliche Schutzmaßnahmen (512 MiB nativer Adressraum, 45 Sekunden CPU, 128 offene Dateien). Eine vollständige Ausfallsicherheit folgt daraus nicht; freie Kapazität und Dienstüberwachung bleiben erforderlich.
- SMTP ist noch nicht eingerichtet. Mailreset ist im öffentlichen Portal deaktiviert; eigene Passwortänderung und lokale administrative Wiederherstellung funktionieren. Eingerichtete Mailadressen allein aktivieren keinen Mailversand.
- Die öffentliche Zusammenfassung ist bewusst anonym erreichbar und auf das freigegebene virtuelle Budget und aggregierte Kategorien beschränkt. Keine Namen von Belegbesitzern, Empfänger, Buchungstexte oder Originale. CORS ist auf den konfigurierten Transparenz-Ursprung begrenzt; CORS ist keine Zugriffskontrolle für diese öffentlichen Summen.
- Uploadprüfung ist kein vollständiger Virenscanner. Administratoren von Pi oder Datenbank können das Auditlog verändern; es ist kein externer revisionssicherer Beweisspeicher.
- Ein Portalprozess, regelmäßige Sicherheitsupdates, freie Speicherkapazität und Kontrolle fehlgeschlagener Sicherungen bleiben erforderlich. Kein automatischer Produktivimport und keine Bankautorisierung wurden durchgeführt. Actual samt vorhandenen Daten und ursprünglichem Tunnel bleibt erhalten.

Orientierung: [OWASP Passwortwiederherstellung](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), [OWASP Authentifizierung](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [Nodemailer SMTP](https://nodemailer.com/smtp).

## Kalender und Übergang alter Chrome-Installationen

Die Erweiterung vom 13.12.2026 verwendet eine zusätzliche Tabelle `office_reservations` mit Fremdschlüssel zum bestehenden Benutzer, Versionsnummer, einmaligem Anfrageschlüssel und Stornierungskennzeichen. Neue APIs erfordern dieselbe Anmeldung, den abgeschlossenen Passwortwechsel und bei Änderungen dieselbe Herkunftsprüfung wie Finanz-APIs. Nur angemeldete Konten sehen Buchungsinhalt und Besitzer. Keine Kalenderdaten werden über die öffentliche Finanzzusammenfassung ausgeliefert.

Der Finanzdaten-Prüfstand schließt die separate Kalendertabelle ausdrücklich aus, damit neue Bürobuchungen keinen vermeintlichen Finanzdatenkonflikt erzeugen. Datenbanksicherungen enthalten weiterhin alle Tabellen einschließlich Kalender und Auditlog. Die Ablösung alter Actual-Worker entfernt nur deren Registrierung auf dieser Portal-Domain, nicht gespeicherte Budgets oder Browserdaten. Der Chrome-Test prüft den Erhalt beider Speichertypen.

## Ressourcenhärtung vom 14.12.2026

Die Nachprüfung bestätigte eine anonyme Verfügbarkeitslücke: Die öffentliche Budgetberechnung lud durch `SELECT *` auch sämtliche aktiven Originalbelege. Metadatenabfragen für Einzelbelege, Listen und Bankdateivorschauen projizieren jetzt ausdrücklich nur benötigte Spalten. Budgetberechnung und Jahresberichte laden zusätzlich keinen OCR-Rohtext. Originaldateien werden nur im dafür vorgesehenen Einzelzugriff geladen. Ungültige Finanzjahre werden vor Datenbankzugriffen abgewiesen.

Die öffentliche Berechnung verwendet einen auf acht Jahre begrenzten Prozesscache mit 60 Sekunden Ablaufzeit. Lokale Schreibzugriffe und Änderungen anderer SQLite-Verbindungen invalidieren ihn über `total_changes()` und `data_version`; auch Fortschritte bei der Belegerkennung werden dadurch berücksichtigt. HTTP-Antworten bleiben `no-store`, damit private Antworten und Browser keine veralteten Finanzdaten zwischenspeichern. Die nginx-Vorlagen begrenzen ausschließlich die öffentliche Budgetroute nach IP, insgesamt und nach gleichzeitigen Verbindungen. CORS bleibt eine Herkunftsfreigabe für öffentliche Summen, keine Zugriffskontrolle.

Das Basisimage wurde auf das fest gepinnte Node-Sicherheitsrelease 24.24.0 aktualisiert. Der private OCR-Dienst hat ein gemeinsames Zeitbudget von 105 Sekunden einschließlich Einlesen und aller Verarbeitungsschritte. Ein Verbindungsabbruch beendet den Auftrag. Unterprozesse werden ausdrücklich mit SIGKILL beendet und vor Freigabe des Arbeitsplatzes eingesammelt; ein bloßer Abbruch einer HTTP-Anfrage reicht dafür nicht. Die 45-Sekunden-Grenze je Unterprozess, Adressraumgrenze, Seiten- und Dateigrößenlimits bleiben zusätzlich bestehen.

Für die PDF-Schwachstelle [CVE-2026-93653](https://security-tracker.debian.org/tracker/CVE-2026-93653) bietet Debian aktuell kein korrigiertes Paket. Der produktive Renderpfad verwendet deshalb `pdftocairo` statt `pdftoppm` und vermeidet den betroffenen Splash-Renderer. Dies ist eine Gegenmaßnahme gegen diesen konkreten Verarbeitungspfad, keine Behauptung, sämtliche Schwachstellen der weiterhin installierten Poppler-Bibliothek seien korrigiert. Parserupdates und die bestehende Isolation bleiben erforderlich.

Prüfungen im endgültigen Image: 85 Tests lokal und auf ARM64 bestanden; Typprüfung und Build bestanden. Die sechs neuen Prüfungen erfassen BLOB-freie Metadaten, frühe Jahresprüfung, Cacheablauf/-begrenzung und Invalidierung auch über eine zweite Verbindung, anonymen HTTP-Schutz sowie OCR-Gesamtzeit und Abbruch. Ein echter künstlicher Unterprozess ignoriert SIGTERM; der Linux-Test bestätigt nach Abbruch ausdrücklich, dass seine Prozess-ID nicht mehr existiert. Native synthetische Text-PDF-, JPEG-, Scan-PDF- und Sparkassen-PDF-Verarbeitung mit dem Cairo-Pfad bestanden. Die ARM64-Kompatibilitätstests verwenden unveränderte Reporting-Quelldateien als reine Testreferenzen; kein produktiver Reportingdienst wird dafür verändert.

Wirksame Kernelgrenzen, Neustarts, Datenvergleich und öffentliche Abschlussprüfungen sind im aktuellen Betriebsnachtrag in [DEPLOYMENT.md](DEPLOYMENT.md) dokumentiert.
