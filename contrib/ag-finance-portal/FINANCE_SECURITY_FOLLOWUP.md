# Finanzportal: vertiefte lokale Prüfung und Bedienkorrekturen

Stand: 27.12.2026. Schwerpunkt dieses Schritts ist das Finanzportal. Keine Bereitstellung, keine Live-Tests und keine Änderung von Bankumsätzen, Belegzuordnungen oder Konten. Der getrennte private SSH-Freigabeplan betrifft nur die spätere Absicherung des HTTPS-Servers.

## Finanzrechte und private Daten

Drei zusätzliche Integrationstests in `tests/finance-security-boundaries.test.ts` prüfen die tatsächliche API auf Loopback mit temporärer SQLite-Datenbank und zufälligen Testpasswörtern:

- Unangemeldete Anfragen und Kalender-Mitarbeiter erhalten keine Finanzkonten, Berichte, Originalbelege, Audit-/Sicherheitsdaten oder Bankverwaltung. Kalenderkonten bekommen aus `/api/state` nur ihren Benutzerkontext.
- Finanzmitglieder behalten die gemeinsame AG-Leseeinsicht, einschließlich Originaldownload und Jahresbericht. Administrative Bank-, Benutzer- und Finanzierungswege bleiben gesperrt.
- Gemeinsames Lesen erlaubt keine Änderungen an Belegen anderer Hochladender: Bearbeitung, gültiger Löschvorgang, erneute Extraktion und Verknüpfung werden ausdrücklich wegen fehlender Eigentümerrechte abgewiesen. Beleginhalt, Version und Links bleiben dabei unverändert. Der passende Vorgang des Eigentümers funktioniert; Bankumsätze werden durch Beleglöschung nicht entfernt.
- Die öffentliche Budgetausgabe wird unter einer lokalen SQL-Sperre gegen Original-BLOB-Abfragen geprüft. Sie enthält nur die erwarteten Summenfelder, keine Belegnamen, privaten Umsätze, OCR-Texte, Rechnungsnummern oder Benutzeridentitäten. Berichts-HTML behandelt Belegnamen als Text; Archivpfade bleiben im vorgesehenen Unterverzeichnis.

Das ergänzt die bisherigen Tests für Authentifizierung, Resetlinks, CSRF, konkurrierende Buchungen, Bankimport-Überlappungen, Budgetprüfungen, Uploadgrenzen und die gemeinsame Leseeinsicht. Es ist keine vollständige Prüfung aller denkbaren Anwendungen oder des Servers.

## Neuer Parser-Fund lokal behoben

Bei einer isolierten Prüfung der Betragsauswertung konnte eine lange fehlerhafte Ziffernfolge bis zur zulässigen Texterkennungslänge die bisherige Währungssuche länger als das gesetzte Zwei-Sekunden-Zeitlimit beschäftigen. Der Testprozess wurde beendet; kein Portal und kein Server wurden damit belastet.

Die Suche verwendet jetzt begrenzte Geldbetragstokens und Wortgrenzen statt einer unbeschränkt über OCR-Ziffernfolgen zurückspringenden Suche. Der gleiche Grenzfall beendet sich lokal einschließlich Prozessstart in ungefähr 0,2 Sekunden. Ein isolierter Regressionstest besitzt ein großzügigeres Fünf-Sekunden-Abbruchlimit, damit eine Wiederkehr des Problems nicht den gesamten Testrunner blockiert. Dezimal-/Tausendertrennung in EUR bleibt geprüft. **Risiko des ursprünglichen Funds: mittel**, da die synchrone Auswertung eines hochgeladenen Belegs den Portalprozess beschäftigen kann. Keine Ausnutzung im laufenden System nachgewiesen.

## Netto- statt Bruttosumme korrigiert

Anhand des gespeicherten Erkennungstexts eines gezielt lesend übernommenen Benutzerbelegs wurde der Fehler lokal reproduziert: „Gesamt netto“ wurde als Total erkannt; „Gesamtsumme“ war kein erkanntes Schlüsselwort. Sobald ein vermeintliches Total vorhanden war, wurde kein alternativer Währungsbetrag mehr berücksichtigt.

Die Auswertung erkennt jetzt „Gesamtsumme“ und verwirft ausdrücklich bezeichnete Netto-/Steuerzeilen als alleinige zahlbare Summe. Tests prüfen getrennte und tabellarische Netto-, Umsatzsteuer- und Bruttobeträge. Die neue Auswertung stimmt bei dem untersuchten Originaltext mit der bereits manuell korrigierten Bruttosumme überein. Original-PDF, private Erkennungstexte, echte Rechnungsnummern und persönliche Daten bleiben außerhalb von Git. Keine erneute Verarbeitung oder Überschreibung des laufenden Belegs ausgelöst.

Automatische Erkennung bleibt ein Vorschlag. Es wird keine fehlende Steuer erfunden und keine passende Bankbuchung ohne Prüfung erzeugt.

## Passwortanzeige beim Anmelden

Eine ausdrücklich anwählbare Checkbox zeigt das aktuell eingegebene Loginpasswort an und verdeckt es wieder. Standard bleibt verdeckt. Die Eingabe wird dadurch nicht gespeichert oder neu an den Server geschickt. Beim Absenden sowie Wechsel zur Wiederherstellung wird die Sichtbarkeit zurückgesetzt; der nächste Login beginnt wieder verdeckt. Autokorrektur und automatische Großschreibung sind für das Passwort deaktiviert.

Der lokale Browsertest prüft Ein-/Ausblenden, erhaltene Eingabe, Tastaturbedienung und die mobile Ansicht bei 320 Pixeln. Es werden ausschließlich zufällige Testpasswörter verwendet und keine Screenshots sichtbarer Passwörter erstellt.

## SSH-Vorbereitung bleibt getrennt

Privat vorbereitet sind ein früh geladener Konfigurationskandidat, ein Rückfallskript mit Hash-/Symlinkschutz und gemeinsamem Lock, ein öffentlicher Schlüsselkandidat sowie ein Freigabeplan. Ablauf: zusätzlichen administrativen Schlüsselzugang zuerst in neuen Sitzungen nachweisen, unabhängigen 15-Minuten-Rollback vorbereiten, danach Passwortanmeldung abschalten. Der bisherige Root-Schlüsselzugang bleibt zunächst als zusätzlicher Rückweg bestehen; Root-SSH wird nicht sofort vollständig abgeschaltet. Keine Root-Passwort-, Benutzer- oder Serverkonfiguration heute geändert.

16 lokale statische Prüfungen und die Shell-Syntaxprüfung bestehen. **Ein nativer sshd ist auf diesem PC nicht vorhanden:** Ubuntu-Syntax-/Matchprüfung, neuer Serverlogin, sudo und systemd-Rollback sind noch nicht praktisch geprüft und müssen erst nach gesonderter Freigabe erfolgen. Die Grundlage ist der gelesene Serverstand vom 20.12.2026, nicht eine neue heutige Erhebung. Vollständiges passwortloses sudo für das vorgeschlagene Linux-Administrationskonto ist im privaten Plan ausdrücklich ausgewiesen; AG-Finanzkonten erhalten dadurch keine Rechte.

## Abschlussnachweise und verbleibende Grenzen

**121/121 lokale Anwendungstests bestanden**, einschließlich vier neuer Extraktions-/Parserfälle und drei neuer Finanzrechte-/Ausgabefälle. Portal-Build, Typprüfung und Linter erfolgreich; Gesamtprojekt-Typprüfung über die vorhandene lokale Yarn-Version erfolgreich, mit zehn unveränderten Lage-Zielen aus dem Cache. Der lokale Browsertest bestätigt Passwortanzeige, Tastaturbedienung und mobile Darstellung sowie Adminwarnungen und Rollensperren; keine Browserfehler. Er verwendet ausschließlich einen lokalen temporären Server und verwirft fremde Seitenanfragen. Anwendungstests greifen weder auf Pi-Datenbanken noch Bank-/Actual-Dienste zu.

Nodemailer-/Ressourcen-/Alarmkorrekturen aus den vorherigen Schritten bleiben Teil des lokalen Entwicklungsstands. Welche Version inzwischen tatsächlich läuft, wurde heute nicht erneut abgefragt. Live-Bereitstellung, Mailversand, Rettungskonsole, fremde Dienste und tatsächliche Alarmzustellung bleiben außerhalb dieser Freigabe. Gemeinsame AG-Leseeinsicht, Finanzierungsanteile, Belegspeicher und bestehende manuelle Korrekturen bleiben erhalten.

## Nachtrag: freigegebener Rollout · 27.12.2026

Die oben als lokal beschriebenen Änderungen wurden nach anschließender ausdrücklicher Freigabe als Source `598d7396` auf dem Pi bereitgestellt. 121 Anwendungstests auf ARM64, endgültiger Build und synthetische native OCR-Prüfung bestanden. Zwei zunächst fehlende Jahresbericht-Testdateien wurden schreibgeschützt ergänzt; beide betroffenen Kompatibilitätstests bestanden unverändert. Finanzdaten und Originalbelege, Konten und Kalenderdaten unverändert; Sicherungen vor/nach Update erfolgreich. HTTPS-Buildidentität, Anmeldeschutz und Speichergrenzen bestätigt. Vollständiger Betriebsnachweis und Rückfall: DEPLOYMENT.md.

SSH-Freigabe umfasste ausschließlich einen zusätzlichen Schlüsselzugang und dessen Prüfung. Beides erfolgreich, bisheriger Zugang und vorherige SSH-Konfiguration unverändert. Kein SSH-Neustart, keine Abschaltung von Passwort-/Root-Zugängen. Der globale SSH-Fund und die Prüfung einer späteren Umstellung bleiben offen; SMTP und externe Alarmzustellung bleiben uneingerichtet.

## Nachtrag: gesondert freigegebene SSH-Härtung abgeschlossen · 27.12.2026

Die spätere ausdrückliche Freigabe umfasste jetzt auch das Abschalten der Passwort- und Keyboard-Interactive-Anmeldung auf dem HTTPS-Server. Schlüsselanmeldung einschließlich bisherigem Root-Schlüssel bleibt möglich und wurde vor/nach Neuladen in neuen Verbindungen nachgewiesen. 24 native Benutzer-/Adressprüfungen bestätigten die neue Authentifizierung und sonst unveränderte Beschränkungen; bisherige SSH-Konfigurations- und Schlüsseldateien unverändert. Unabhängiger 15-Minuten-Rückfall vor der Aktivierung, erst nach erneuten Admin-/Root-/sudo-Prüfungen bestätigt und gestoppt. Geschützter manueller Rückfall vorbereitet, nicht ausgeführt. Details in DEPLOYMENT.md. Die in früheren Abschnitten als offen beschriebene SSH-Passwortanmeldung ist damit behoben. Andere offene Sicherheitsfragen werden dadurch nicht geschlossen.
