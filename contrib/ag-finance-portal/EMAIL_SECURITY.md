# Lokale Behebung der Mail-Sicherheitsfunde

Stand: 20.12.2026. Nur lokal implementiert und getestet; nicht bereitgestellt. Keine echte SMTP-Verbindung, kein Mailversand, keine Änderung bestehender Konten oder Produktivdaten.

## Änderung

Nodemailer ist in `package.json` und `package-lock.json` exakt auf **10.6.8** gesetzt. Laut [Herstellerhinweisen](https://github.com/nodemailer/nodemailer/releases/tag/v10.6.8) enthält diese Version die zu den untersuchten Adressparser- und Unicode-Domain-Funden gehörenden Korrekturen. Das Paket wurde aus der offiziellen npm-Registry mit ausgeschalteten Installationsskripten bezogen. Nur dieses Laufzeitpaket wurde aktualisiert. Das inzwischen überflüssige `@types/nodemailer` wurde entfernt, da Nodemailer seine eigenen Typen bereitstellt.

`src/email.ts` ist die gemeinsame Prüfstelle für Mitarbeiteranlage, private Konten-Provisionierung, SMTP-Absender, bestehende Resetempfänger und den eigentlichen Mailversand:

- Genau eine unquotierte ASCII-Adresse mit zulässigem Dot-Atom-Lokalteil und DNS-Domain. Lokalteile sind höchstens 64 Zeichen lang; die gesamte Eingabe höchstens 254 Zeichen, Domainlabels höchstens 63 Zeichen.
- Keine Anzeigenamen, Adresslisten, Kommentare, Steuerzeichen, eingebetteten Leerzeichen, IP-Adressen, Domain-Literale oder mehrdeutigen Unicode-Zeichen. Unicode-Mailboxen und direkt geschriebene Umlaut-Domains werden abgewiesen. Bereits ausdrücklich als gültiges Punycode geschriebene Domains sind zulässig; es gibt keine automatische Unicode-Umwandlung.
- Nur äußere ASCII-Leerzeichen werden entfernt und die Domain kleingeschrieben. Die Groß-/Kleinschreibung des potenziell case-sensitiven Lokalteils bleibt erhalten. Plus-Tags, Punkte, Bindestriche und weitere zulässige Dot-Atom-Zeichen funktionieren weiterhin.
- Die Domain muss auch durch Nodes Domainprüfung unverändert akzeptiert werden. Unzulässige Eingaben werden verworfen und nicht in eine vermeintlich passende Empfängeradresse repariert.

Der Versand verwendet zusätzlich eine strukturierte Empfängeradresse und einen ausdrücklich festgelegten SMTP-Umschlag mit genau einem geprüften Empfänger. Absender und Empfänger werden im Versandweg erneut geprüft. Die vorhandenen TLS-Anforderungen, Zertifikatsprüfung und Verbote von Datei-/URL-Zugriff bleiben wirksam.

## Bestehende Konten und Datenschutz

Unzulässige bereits gespeicherte Adressen werden nicht automatisch verändert. Ein Resetversuch stellt dafür weder Token noch Mail aus; im Auditlog steht lediglich `mail.address-invalid` mit der internen Kontoreferenz, ohne Adresse oder Token. Die Kontoeinstellungen zeigen dafür keinen Adresshinweis und keinen verfügbaren Mailreset. Der normale Passwortzugang bleibt erhalten.

Öffentliche Resetantworten unterscheiden weiterhin nicht zwischen unbekanntem Konto, unzulässiger hinterlegter Adresse und zulässigem Konto. Die Korrektur einer Bestandsadresse muss später gezielt administrativ erfolgen; das Provisionierungsskript ist kein Reparaturwerkzeug für bestehende Konten, da es Startpasswörter neu ausstellt. In dieser Änderung wurde es nur mit synthetischen Konten ausgeführt.

## Lokale Nachweise

`tests/email-security.test.ts` enthält sechs zusätzliche Tests:

1. Zulässige Adressen und Grenzen; Abweisung von Unicode-Verwechslungen, Kommentaren, Listen, Kontrollzeichen, IP-Adressen und anderen mehrdeutigen Formen.
2. Der frühere Unicode-Domain-Fehler erzeugt mit dem tatsächlich installierten Nodemailer 10.6.8 keine andere Domain mehr. Ausschließlich `streamTransport`, keine Zustellung.
3. Absender-/Empfängerprüfung im echten Resetmail-Code; strukturierte Header, exakter Umschlag und TLS-/Zugriffsoptionen für 465/587. Ein abgefangener Transport verwendet nur einen echten lokalen Speichertransport.
4. Ungültige Bestandsadressen erzeugen keine Tokens oder Mails und landen nicht im Auditdetail. Gültige bestehende Adressen werden für den Versand normalisiert, ohne gespeicherte Werte umzuschreiben.
5. Tatsächliche Konto- und Reset-API auf Loopback mit temporärer Datenbank: problematische Adressen werden abgewiesen, optionale leere Adressen bleiben möglich, gültige Domains werden normalisiert, Resetantworten bleiben allgemein.
6. Tatsächliches Provisionierungsskript gegen ausschließlich temporäre Testpfade: unzulässige Adresse verhindert Startzugangsausgabe; zulässige Adresse wird mit erhaltenem Lokalteil gespeichert.

**Abschlussprüfung: 114/114 lokale Tests bestanden**, darunter die sechs neuen Mailtests. Portal-Build und strikte Typprüfung erfolgreich; Gesamtprojekt-Typprüfung über die vorhandene lokale Yarn-Version erfolgreich, mit zehn unveränderten Lage-Zielen aus dem Cache. Geänderte TypeScript-Dateien mit dem vorhandenen Formatter und Linter geprüft. Keine Neuinstallation des Betriebssystems oder Prüfung eines ARM-/Docker-Laufzeitabbilds behauptet.

Logs bleiben unter dem ausgeschlossenen `test-results/`. Keine Live-Tests oder Freigabe für eine Bereitstellung. Die anderen offenen Betriebs-, Historien- und WordPress-Fragen aus [SECURITY_EVIDENCE_NEEDED.md](SECURITY_EVIDENCE_NEEDED.md) bleiben bestehen; diese gezielte Korrektur ist kein vollständiger aktueller Schwachstellenabgleich der gesamten Umgebung.
