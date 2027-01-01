# Entwicklungsprotokoll · 2. Dezember 2026

## Fotoerkennung und Pfandrückzahlungen · 29.12.2026

Ursachen anhand gezielt nur lesend kopierter privater Handyfotos lokal bestätigt: EXIF-Drehrichtung wurde ignoriert, Seiteneinteilung ließ Betragsspalten aus. Begrenztes JPEG-Headerlesen, korrekte Dreh-/Spiegelmatrizen und lokales Cairo-Rendering ergänzen den bestehenden OCR-Pfad. Tesseract erhält bei fehlendem Betrag einen zweiten begrenzten Lesemodus mit adaptivem Schwellwert. Keine neue Abhängigkeit, kein externer Belegversand, keine Lockerung von Sicherheitsgrenzen und keine Änderung der Originalbilder. Kassenbons unterscheiden Rechnungssumme von gegebenem Bargeld; Pfandvorschläge bleiben bei unvollständigen Zeilen offen. Datums- und IBAN-Erkennung verbessert.

Pfandfeld, persönliche/administrative Zuordnung tatsächlicher Zahlungseingänge zu einem oder mehreren Belegen, Teilrückzahlungen, Rücknahme, Doppel-/Überzahlungsschutz und Audit ergänzt. Virtuelle Konten und Kategorien zeigen Nettokosten nach tatsächlicher Rückzahlung; Bankkontostand und Originalrechnung bleiben erhalten. Die Gutschrift folgt dem ursprünglichen Budgetjahr und den ursprünglichen Gemeinschaftsanteilen. Jahresbericht enthält offene Ansprüche, Rückzahlungen und Originale auch über Jahresgrenzen. Gemeinsame Leseeinsicht erhalten; Kalenderkonten bleiben ausgeschlossen. Bedienung und Grenzen in [PHOTO_OCR_AND_DEPOSITS.md](PHOTO_OCR_AND_DEPOSITS.md).

142 lokale Tests, Portal-Build, Linter und Hauptprojekt-Typprüfung bestanden. Browserablauf prüft Sammelrückzahlung, exakte Summe, Budgetkorrektur, Aufheben und 320/390/1280 Pixel. Native lokale PDF-/Bildprüfung einschließlich seitlich gespeichertem JPEG mit EXIF-Drehung erfolgreich. Private Fotos, Texte, IDs und spätere individuelle Korrekturpläne bleiben aus Git ausgeschlossen. Bereitstellung und bewahrte Bestandsdaten werden nach erfolgreichem Abschluss gesondert dokumentiert.

## Vorläufige Admin-Budgetzuordnung und verfügbare Jahresmittel · 29.12.2026

Eigener Adminweg für gebuchte Auszahlungen mit noch ausstehender Rechnung ergänzt: Verantwortliche Person und Budget, sofortige Belastung im Buchungsjahr, offene Kostenart und fehlender Nachweis, Audit und kontrolliertes Aufheben. Bestehende Belege, Personalzuordnungen, Gebühren und Rückzahlungen sind gegen Doppelbelastung gesperrt. Spätere vollständige Einzel-/Sammelbelege desselben Budgets ersetzen die vorläufige Zuordnung transaktional. Fehlerhafte oder veraltete Auswahl lässt den ursprünglichen Stand erhalten. Keine automatische Förderfreigabe. Die optimistische Umsatzprüfung ignoriert ausschließlich den vorübergehenden Anzeigerang aus der Sortierkorrektur; tatsächliche Änderungen bleiben Konflikte.

Kontenseite ergänzt um verfügbare Jahresmittel nach importierten Auszahlungen und offenen Belegreservierungen; unzugeordnete Auszahlungen werden im Gesamtwert vorsorglich abgezogen. Bestätigte Zuschüsse für spätere Budgetjahre separat, unabhängig vom Bankbuchungsjahr. Bankkontostand und Finanzierungsmodell unverändert.

134 lokale Anwendungstests einschließlich neuer Rechte-, Summen-, Konflikt-, Ersatz-/Doppelbelastungs- und Jahresgrenztests bestanden; nochmals alle 134 im fertigen Linux-Container. Browserablauf mit synthetischem Adminkonto und 320/390/1280 Pixeln bestanden. Auf dem Pi vor der Umschaltung 29 isolierte Regressionstests, Paketprüfung und synthetische PDF/OCR-Verarbeitung erfolgreich. Aktiv als `20261229-pending-budget-1`, Source `615541db`. Private Vorher-Nachher-Prüfung bestätigt unveränderte Finanzdaten, Benutzer und Kalender bei der Bereitstellung; Sicherungen vor/nach Wechsel erfolgreich. HTTPS liefert den exakten Build; private Bereiche weiter nur nach Anmeldung, öffentliche Aggregatfelder unverändert.

Anschließend die ausdrücklich beauftragten Nachzuordnungen als eigener, transaktionaler Lauf ausgeführt: sieben neue vorläufige Zuordnungen, eine bereits korrekt belegte Zahlung erhalten. Alle übrigen Finanzdaten, Originalbelege, Bankumsätze, Benutzer und Kalender unverändert; verfügbares Gesamtjahresbudget unverändert, weil die bisherigen unzugeordneten Auszahlungen dort bereits abgezogen waren. Wiederholschutz zuvor mit acht simulierten Zahlungen und zweitem Lauf ohne weitere Zuordnungen geprüft. Erneute Sicherungen vor/nach Zuordnung erfolgreich. Januarvorauszahlung von 536.800 Cent bestätigt, vom Budgetjahr 2026 getrennt; beide Dienste gesund, RAM-/Swap-Grenzen wirksam. Private Empfängerlisten, IDs, Laufpläne und Prüfmanifeste bleiben aus Git ausgeschlossen. Betriebsdetails in [DEPLOYMENT.md](DEPLOYMENT.md).

## Containerupdate und Sortierung live · 28.12.2026

Nach ausdrücklicher Bereitstellungsfreigabe Source `b0e5ad42` als `20261228-package-sort-1` aktiviert, für Portal und getrennten OCR-Dienst. Exakt den lokal geprüften ARM64-Export übernommen, Prüfsumme und Quell-/Buildgleichheit bestätigt; keine abweichende Neuerstellung auf dem Pi. Vor der Umschaltung bestanden dort Paket-Mindeststände, native synthetische PDF-/OCR-Verarbeitung und 17 Regressionstests ohne Produktionsdaten oder Netzverbindung.

Frische verschlüsselte Sicherungen vor und nach dem Wechsel erfolgreich. Privater Vorher-Nachher-Vergleich bestätigt unveränderte Finanzdaten, Originalbelege, Verknüpfungen, Benutzer und Kalender; bestehende Passwortänderungen erhalten. Keine Bankimporte, automatische Zuordnungen oder Testkonten erzeugt. Die Sortierkorrektur verwendet nur Anzeigemetadaten, keine erfundenen Uhrzeiten oder veränderten Import-IDs.

HTTPS liefert die exakt getestete Oberfläche; fünf private Lesewege antworten ohne Sitzung mit 401, öffentliche Aggregatfelder unverändert. Portal und OCR gesund; RAM-Grenzen von 768/512 MiB und jeweils kein Swap direkt im Kernel bestätigt. Ein zehnminütiger automatischer Rückfall war vor der Umschaltung scharf und wurde nach vollständiger Prüfung beendet. Vorherige Version und geschützter manueller Rückfall bleiben verfügbar; dessen Voraussetzungen nochmals ausschließlich lesend geprüft. Keine Datenbankrücksicherung nötig. Actual, WordPress, SSH und HTTPS-Serverkonfiguration unverändert. Betriebsdetails: [DEPLOYMENT.md](DEPLOYMENT.md).

## Finanzportal vertieft geprüft, Login und Bruttosummen · 27. Dezember 2026 · nicht bereitgestellt

Gemeinsame AG-Leseeinsicht, Mitarbeitersperren, Eigentümer-Schreibrechte und administrative Finanzwege mit neuen lokalen API-Tests abgesichert. Öffentliche Summen lesen keine Originaldateien und enthalten keine privaten Belegdetails. Berichts-HTML und Archivpfade mit synthetischen Eingaben geprüft.

Login um eine standardmäßig ausgeschaltete Passwortanzeige ergänzt, per Tastatur und mobil bedienbar. Die Erkennung von „Gesamtsumme“ korrigiert die Verwechslung mit „Gesamt netto“; am gezielt nur lesend übernommenen Benutzerbeleg lokal bestätigt, ohne bestehende Korrekturen zu überschreiben. Zusätzlich einen im isolierten Test bestätigten Hänger bei langen OCR-Ziffernfolgen durch begrenzte Geldbetragstokens behoben.

121 lokale Anwendungstests, Build, Typprüfung, Linter und lokaler Browsertest bestanden. SSH-Schlüsselzugang mit gestufter Freigabe und 15-Minuten-Rücknahme separat privat vorbereitet: 16 statische Prüfungen und Shell-Syntaxprüfung bestanden; echter neuer Serverzugang, sudo, systemd-Rollback und nativer sshd bleiben vor einer Freigabe ungeprüft. Keine Serverkonfiguration, kein Bankimport und keine laufenden Beleg-/Kontendaten geändert. Details: [FINANCE_SECURITY_FOLLOWUP.md](FINANCE_SECURITY_FOLLOWUP.md).

## Nodemailer und eindeutige E-Mail-Adressen · 20. Dezember 2026 · nicht bereitgestellt

Den zusätzlich bestätigten Mail-Fund lokal behoben: Nodemailer exakt auf 10.6.8 aktualisiert, überflüssiges Typenpaket entfernt, zentrale ASCII-Mailboxprüfung für Anlage, Provisionierung, Absender und Resetversand eingeführt. Ungültige Bestandsadressen erzeugen keine neuen Resetlinks und keinen Versand. Domain kleingeschrieben, Lokalteil erhalten; strukturierter Empfänger und exakter Umschlag. Keine automatische Änderung vorhandener Konten und keine echten Mails.

114 lokale Tests einschließlich sechs neuer Regressionstests, Portal-Build, Typprüfung und Gesamtprojekt-Typprüfung erfolgreich. Alle Mailtests verwenden Speichertransport oder abgefangenen Versand; API und Provisionierung nur temporäre Testdaten. Kein Push oder Live-Update. Befund, Behebung und weiter fehlende Nachweise in [EMAIL_SECURITY.md](EMAIL_SECURITY.md), [LOCAL_SECURITY_REVIEW.md](LOCAL_SECURITY_REVIEW.md) und [SECURITY_EVIDENCE_NEEDED.md](SECURITY_EVIDENCE_NEEDED.md).

## Lokale Sicherheitsnachbesserung · 20. Dezember 2026 · nicht bereitgestellt

Nach Freigabe des 27-Punkte-Berichts: `.env`-Ausschluss ergänzt, persönliche Raten- und Prozess-/Benutzergrenzen für aufwendige Schnittstellen eingeführt, Sicherheitsereignisse begrenzt und dauerhaft aggregiert sowie Adminwarnungen und strukturierte Servermeldungen ergänzt. Docker-Produktionsmodus ausdrücklich gesetzt. Gemeinsame AG-Leseeinsicht bleibt; Mitarbeiterrechte unverändert. Keine Live-Tests, Serverzugriffe oder Bereitstellung.

108 lokale Tests, Portal-Build, Gesamtprojekt-Typprüfung und Browserprüfung der Adminwarnungen bei 320/390/768/1440 Pixeln bestanden. Finanzdaten-Prüfmanifest ignoriert die neue operative Tabelle. Erweiterter Muster-Scan umfasst 4.503 lokale historische Textobjekte; kein echter Leak bestätigt, jedoch 68.328 fehlende Git-Objekte. Aktuelle CVE-Daten, gesamte WordPress-/Betriebsumgebung, externe Alarmzustellung und Schlüsselverwendungsstand bleiben ausdrücklich unklar. Details: [LOCAL_SECURITY_REVIEW.md](LOCAL_SECURITY_REVIEW.md).

## Aktivierung der lokalen Testinstanz · 4. Dezember 2026

57 Portaltests, strikter Build, Hauptprojekt-Typprüfung und mobiler Browserablauf erfolgreich. Der Browser prüft inzwischen auch das automatische Nachladen von OCR-Ergebnissen und die Sammelzuordnung zweier Rechnungen mit gesperrtem Bestätigen bei falscher Summe. Echte lokale Text-PDF-, Scan-PDF-, JPEG- und Sparkassen-PDF-Verarbeitung sowie ZIP-Integrität geprüft. Die Transparenzwebsite besteht 17 Tests und wird auf einem separaten Entwicklungsbranch vorbereitet.

Vor Aktivierung wurden Datenbank und private Konfiguration gesichert. Die Testinstanz arbeitet ohne Actual-Verbindung mit fünf Jahreskonten und 32 konfigurierten Kostenarten einschließlich der vorhandenen Kategorien. Die 44 Bankumsätze, Originaldatei-Hashes, Eigentümer, Zuordnungen und vorhandenen Verknüpfungen blieben erhalten. Der unverknüpfte, nicht manuell korrigierte Beleg wurde erneut ausgelesen; Bruttobetrag, Datum, Empfänger und ein Buchungsvorschlag werden jetzt erkannt. Keine Rechnung automatisch mit einer Bankbuchung verknüpft. Die lokale öffentliche Schnittstelle gibt nur das ausdrücklich freigegebene Gruppenkonto aus; keine produktive Website-/Pi-Bereitstellung erfolgt.

## Eigenständige Jahreskonten, Rechnungsauswertung und Jahresbericht · 3. Dezember 2026

Das Portal arbeitet jetzt ohne Actual-Verbindung mit fünf virtuellen Jahreskonten. Bestätigte Fördermonate werden centgenau verteilt; Vorjahresguthaben wird nicht übertragen. Ausgaben folgen ihrem tatsächlichen Bankbuchungsjahr, offene Belege reservieren Budget. AG Allgemein besitzt eine serverseitige, transaktionale Guthabensperre einschließlich Schutz vor Umgehung durch eine andere Zuordnungsart. OCR-Überziehungen werden sichtbar gesperrt. Vorjahresrückzahlungen bleiben Bankumsätze, belasten aber keine neuen Jahresmittel.

Ursache der fehlerhaften Beispielrechnung gefunden: Der alte Parser erkannte den Nettobetrag statt des Zahlbetrags und kein ausgeschriebenes Datum. Der neue Parser erkennt Bruttogesamtbetrag, benannte Monatsdaten und Verkäuferangaben. Ausstehende Jobs aktualisieren die Oberfläche automatisch; erneutes Auslesen ist mit Auditlog möglich. Neue Uploads benötigen Kostenart, Kostenträger und Budgetjahr. Sammelzuordnung mehrerer Rechnungen prüft exakte Gesamtsumme und Versionen; ein Konflikt rollt alle Verknüpfungen zurück.

Jahresexport als ZIP mit HTML-Bericht, JSON, Originalbelegen, Zuordnungen, Personen, Bankumsätzen, Endständen und vorläufigen Rückzahlungsvorschlägen ergänzt. ZIP-Integrität mit einem unabhängigen ZIP-Leser geprüft. Die Referenz-Positivliste enthält die 28 Kostenarten der bisherigen Projektdokumentation, Stand 01.05.2014; aktuelle Bescheidsprüfung bleibt erforderlich. Die öffentliche Schnittstelle projiziert nur das freigegebene eigene virtuelle Konto und Kategoriesummen. Ihre Datenschutzgrenze wird getestet. Die Transparenzwebsite erhält dafür eine getrennte Entwicklungsbranch-Anbindung, ohne Veröffentlichung auf main.

## Vorauszahlungen für den Folgemonat · 3. Dezember 2026

Die Monatsregel zeigt jetzt bereits den folgenden Fördermonat an. Dadurch lassen sich Vorauszahlungen Ende November dem Dezember und Ende Dezember dem Januar zuordnen. Kommende Fördermonate werden ausdrücklich gekennzeichnet. Das tatsächliche Bankbuchungsdatum bleibt einschließlich Jahresgrenzen unverändert; eine separate Förderzuordnung erzeugt keinen weiteren Kontoumsatz. Bestätigung bleibt erforderlich, es wird keine automatische Monatsend-Vermutung gespeichert. Monatswechsel-, Bestands- und Browserprüfungen decken die Vorauszahlung über den Jahreswechsel ab. Vor dem Aktualisieren der lokalen Testinstanz wurde eine konsistente Sicherung angelegt.

## Fortlaufende Monatszuschüsse · 3. Dezember 2026

Klarstellung umgesetzt: Nur Mai bis November 2026 wurde einmalig rückwirkend im November ausgezahlt; ab Dezember erfolgt die Förderung laufend monatlich. Eine Kalenderregel ergänzt neue Fördermonate beim Monatswechsel nach Europe/Berlin ohne Konfigurationspflege oder Serverneustart. Vorhandene Zeitraum-Schlüssel und Zahlungszuordnungen bleiben erhalten. Erwartete Monatsmittel erzeugen keine tatsächlichen Zahlungseingänge. Zeitzonenwechsel, Jahreswechsel, Monatsfortschritt und Wiederöffnen bestätigter Zuordnungen werden mit einer kontrollierten Testuhr geprüft. Die lokale Testkonfiguration wurde nach Sicherung um die Regel ergänzt; produktive Dienste bleiben unverändert.

46 Portaltests erfolgreich, strikter Build und Typprüfung erfolgreich. Im Browser wird der Jahreswechsel simuliert: Januar erscheint nach Aktualisieren, Mai–November und Dezember bleiben bestätigt, und es entsteht kein zusätzlicher Kontoumsatz.

## Zuschuss Dezember 2026 · 3. Dezember 2026

Dezember 2026 als separaten Fördermonat mit 5.368 EUR ergänzt. Aufteilung unverändert: Politbande 2.000 EUR, Linke Liste 1.000 EUR, Tierschutzpartei 1.000 EUR, PIRATEN & Humanisten e.V. 1.000 EUR und AG Allgemein 368 EUR. Die Sammelzahlung für Mai bis November bleibt getrennt. Zahlungsauswahl ist je Förderzeitraum unabhängig; dieselbe Buchung kann nicht beide Zeiträume zugleich decken. Die lokale Testkonfiguration wurde nach einer Sicherung ergänzt, bestehende Umsätze und Zuschusszuordnungen bleiben erhalten. Keine echte Zahlung automatisch zugeordnet. Browserfluss mit beiden Förderzeiträumen erfolgreich geprüft.

## Sparkassen-CSV aus dem Praxistest · 3. Dezember 2026

Die bereitgestellte Originaldatei zeigte ein zusätzliches leeres Abschlussfeld in allen Umsatzzeilen, das in der Kopfzeile fehlt. Der Parser akzeptiert jetzt genau dieses zusätzliche Leerfeld; zusätzliche Inhalte und fehlende Spalten bleiben Fehler. Gemischte Dateien mit gebuchten und vorgemerkten Umsätzen liefern eine Vorschau der gebuchten Umsätze mit einem ausdrücklichen Hinweis auf ausgelassene Vormerkungen. Eine spätere endgültige Buchung wird beim erneuten Export einmal übernommen. Die Prüfungen für eigene Konten, EUR, Datums-/Betragswerte und Doppelimporte bleiben erhalten. Die Originaldatei wurde nur lokal geprüft und nicht ins Repository übernommen. Regressionstests verwenden ausschließlich synthetische Daten mit derselben Spaltenstruktur.

43 Portaltests und strikter Build erfolgreich. Die Originaldatei liefert 44 gebuchte Umsätze und einen Hinweis auf eine ausgelassene Vormerkung; der reine Wiederholungsabgleich erkennt dieselben 44 Importschlüssel. Dabei wurden keine echten Umsätze gebucht. Vor dem Neustart der lokalen Testinstanz wurde eine konsistente SQLite-Sicherung im privaten Testverzeichnis erstellt; produktive Dienste bleiben unverändert.

## Lokale Testinstanz und Zuschussregeln · 3. Dezember 2026

Eine leere Testinstanz mit fünf separaten Zufallspasswörtern und ohne Actual-/Bankverbindung eingerichtet. Daten, private Konfiguration, Passwörter und portable OCR-Werkzeuge liegen ausschließlich im ignorierten Datenverzeichnis. Der Windows-Starter setzt nur Prozessvariablen und bindet an Loopback; kein Pi-Zugriff und kein Produktivdeployment. Die lokale Verarbeitung wurde mit echten Text-PDF-, Scan-PDF-, JPEG- und Sparkassen-PDF-Beispielen geprüft.

Die Nutzerangabe für Mai bis November **2026** ist als Förderzeitraum mit 37.576 EUR hinterlegt. Zahlungseingang muss nach dem CSV-Import bestätigt werden; Zeitraum und Buchungsdatum bleiben getrennt. Monatlich unverändert 2.000 / 1.000 / 1.000 / 1.000 / 368 EUR. Bankgebühren werden konservativ erkannt und AG Allgemein belastet, mit Admin-Korrektur, Auditlog und Konfliktprüfung. Keine erfundenen Monatsbuchungen oder Förderfreigaben. Belege verhindern keine Gebührenzuordnung und verursachen keine Doppelzählung; fehlende Nachweise bleiben sichtbar. Zuschusszuordnungen und Gebührenkorrekturen bleiben bei der späteren Auflösung lokaler Import-IDs erhalten. Der bestehende Berichtsdienst bleibt unverändert.

Validierung: 41 Portaltests erfolgreich, strikter Portal-Build und Hauptprojekt-Typprüfung erfolgreich. Browserfluss mit CSV-/PDF-Import, Zuschussbestätigung, Gebührenkorrektur und schmalen Ansichten geprüft. Die tatsächlich laufende lokale Testinstanz separat geprüft: Anmeldung funktioniert, fünf Konten, null Umsätze, null Belege, Testmodus aktiv und noch kein Zuschusseingang bestätigt. Keine Nutzerdateien importiert.

## Sparkassen-Dateiimport · 3. Dezember 2026

CSV-/PDF-Upload mit persistenter Vorschau, Kontoabgleich, expliziter Buchungsbestätigung, Importhistorie und Wiederholschutz ergänzt. Sparkassen-CSV-Spalten und Kodierungen werden erkannt. PDF-Zeilen bleiben prüfpflichtig; unlesbare Layouts führen zu keinem Import. Die alte technische CSV-Schnittstelle bleibt kompatibel, ist aber nicht mehr der sichtbare Uploadweg.

Das Importjournal verwendet dauerhafte, vom Dateinamen und Zeitraum unabhängige Schlüssel. Identische echte Zahlungen werden als Vorkommen gezählt. Der Test „90 Tage, danach überlappende 28 Tage“ ergibt 21 vorhandene und sieben neue Umsätze. Unterbrochene Actual-Übertragungen, später hinzugekommene Bank-/Handbuchungen, verschiedene Beschreibungen, Kontoänderungen und veraltete Vorschauen werden geprüft. Belegverknüpfungen bleiben beim Auflösen lokaler Zwischen-IDs erhalten.

Die Buchung über Actuals echte additive API wird mit einer vollständig isolierten lokalen Actual-Testdatei geprüft; Netzwerksynchronisation und Unterbrechungen zusätzlich mit einem simulierten Gegenüber. Bankzugänge und produktive Daten bleiben unberührt. Direkte Bankanbindung ist für diesen Dateipfad nicht erforderlich. Die Actual-Übertragung bleibt im ausgelieferten Compose bis zur Einrichtung/Freigabe deaktiviert (`PORTAL_ENABLE_FILE_BOOKING=0`); die private Zuordnung über `actual.statementAccount` schützt das Zielkonto.

Lokal bestehen 35 Portaltests einschließlich der echten lokalen Actual-Buchung, der 90-/28-Tage-Überschneidung, gleicher echter Zahlungen, abgebrochener Übertragung, Belegverknüpfungen, HTTP-Rechten und Herkunftsschutz. Ganze Buchungsstapel werden bei einem ungeklärten späteren Eintrag zurückgerollt; gleichzeitiges Bestätigen derselben Datei ruft die Actual-Buchung nur einmal auf. Der mobile Browserablauf prüft zwei überlappende CSV-Dateien und einen prüfpflichtigen PDF-Upload. Der Linux-Container-Test wurde um eine synthetische Sparkassen-Umsatz-PDF ergänzt; er läuft nach dem Push erneut. Strikte Portal-Typprüfung und Build sowie die Typprüfung der vorhandenen Actual-Workspaces wurden ausgeführt.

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

### Ergänzung vom 3. Dezember 2026

Die erste GitHub-Prüfung deckte einen Containerfehler auf: npm ließ die zunächst optionale Actual-API nach einem nativen Installationsproblem im schlanken Basisimage weg. Die API ist jetzt eine erforderliche Abhängigkeit; die Build-Stufe enthält Python, Make, G++ und CA-Zertifikate. Die Laufzeitstufe enthält weiterhin keine Compiler. Der korrigierte Lauf [47088493587](https://github.com/vwt1812-glitch/actual/actions/runs/47088493587) bestand: 16 Tests, TypeScript-/Portal-Build, Docker-Imagebau und reale lokale Texterkennung für Text-PDF, JPEG und Scan-PDF ohne Netzwerk. Auch die native SQLite-Bibliothek der Actual-API wurde dabei erfolgreich mit einer reinen In-Memory-Datenbank geprüft. ARM64 und Handyfotos aus dem tatsächlichen Einsatz bleiben gesonderte Freigabepunkte.

Die Förderprüfung wurde ergänzt: Alle Kontoausgaben bleiben sichtbar; förderfähig zugeordnete, nicht förderfähige und ungeklärte Anteile werden getrennt summiert. Ein Test mit 21000 Cent tatsächlichen Ausgaben prüft 11000 Cent förderfähige und 10000 Cent nicht förderfähige Zuordnung, ohne eine Buchung zu löschen. Der Altdienst bleibt unverändert; seine Restmittelberechnung aus allen Ist-Ausgaben muss vor einer endgültigen Förderabrechnung separat korrigiert oder fachlich abgeglichen werden.

### Verbleibende Freigabepunkte

- Echte fünf Identitäten, private Kategorien/IDs und bestätigte Positivlisten-Konfiguration lokal setzen; Passwörter/Secrets nicht im Repository speichern.
- ARM64-Build, reale Handyfotos und Restore in ein separates Deployment-Volume prüfen. Der Linux-amd64-Container sowie synthetische Text-PDF-, Scan-PDF- und JPEG-Verarbeitung sind in GitHub CI geprüft.
- Förderfähige Endabrechnung vom vollständigen Konto-Istbestand trennen; die vorhandene Restmittel-/Rückzahlungsberechnung nicht ungeprüft verwenden.
- Actual-API 26.10.0 gegen die Zielinstanz und die vorhandene Receipt-API mit einem **separaten Testbudget** prüfen; keine Bankautorisierung voraussetzen.
- Kategorie-/Tag-Entwürfe bislang manuell in Actual übernehmen; sichere automatische Übernahme benötigt ein Konzept für konkurrierende Änderungen außerhalb des Portals.
- Enable Banking für das Geschäftskonto separat einrichten und erst nach Freigabe aktivieren; End-to-End-Banktest noch ausstehend.
- Gemeinsames OpenID-Login, E-Rechnungen und Nextcloud sind noch nicht implementiert.
- HTTPS-Proxy, Secret-Mounts, tägliche verschlüsselte Sicherung, Aufbewahrung und Wiederherstellung organisatorisch und technisch einrichten.

Es gab kein Deployment, keine Bankanmeldung, keinen Produktivimport und keinen Zugriff auf Pi-Daten. Diese Version ist eine überprüfbare Entwicklungsbasis, keine Freigabe zur produktiven Finanzabrechnung.

## Ergänzung vom 4. Dezember 2026: Konten und einzelne Rechnungen

Die Seite „Konten“ zeigt das Gesamtkonto und die fünf virtuellen Jahresbudgets. Auf anderen Seiten wird die Kontenübersicht nicht mehr eingeblendet. Der Gesamtsaldo entsteht aus einem ausdrücklich bestätigten Anfangssaldo und allen importierten gebuchten Umsätzen. Ohne bestätigten Anfangssaldo bleibt er unbekannt. Adminänderungen sind versioniert, gegen zwischenzeitliche Importe abgesichert und protokolliert. Überlappende Exporte erhöhen den Saldo nicht doppelt. Der Jahresbericht enthält auch Anfangs- und Schlussbestand des Gesamtkontos.

Jede Rechnung hat unmittelbar sichtbare Felder für Kostenart, Budget und Jahr. „Eigene Gruppierung“ verwendet die Vorgabe der hochladenden Person. Gespeicherte Zuordnung, verknüpfter Betrag und Reservierung werden angezeigt. Ein Wechsel zwischen AG Allgemein und Gruppierung aktualisiert die verfügbaren Budgets atomar. Ein gemeinsamer Beleg bleibt nach 2:1:1:1 aufgeteilt.

Die Texterkennung unterstützt Rechnungsbeträge unter einer Tabellenspalte „Rg.-Betrag“ und Firmenangaben im Briefkopf. Beim Empfängerabgleich werden auch Zahlungszweck und unterschiedliche Umlautschreibweisen berücksichtigt. Vorschläge benötigen weiterhin Bestätigung.

Prüfungen: 60 Tests erfolgreich; Portal-Build und Actual-Typprüfung erfolgreich. Browserablauf prüft die eigene Kontenseite, Anfangssaldo und direkte Umzuordnung sowie bestehende Upload-, Matching- und Importabläufe bei mobilen und großen Ansichten. Native Texterkennung für Text-PDF, JPEG, Scan-PDF und Sparkassen-PDF erfolgreich. Die lokale Testinstanz wurde vor dem Update gesichert. Originaldateien, Eigentümer, Zuordnungen, Bankumsätze und Zuschussverknüpfungen bleiben erhalten. Keine Produktivbereitstellung.

## Ergänzung vom 4. Dezember 2026: verständlicher Belegupload

Die bisher vor der Kategorienwahl gesperrte Dateiauswahl ist jetzt sofort bedienbar. Dateien werden zunächst ausgewählt und anschließend mit „Belege hochladen“ ausdrücklich übertragen. Die erforderliche Kategorie wird vor dem Absenden geprüft. Das Formular zeigt die ausgewählten Dateinamen, Uploadstatus, gespeicherte Dateien und Duplikate. Fehler erscheinen als Warnung; fehlgeschlagene Dateien bleiben für einen erneuten Versuch ausgewählt. Die alte zweispaltige Anordnung wurde entfernt, damit Dateiauswahl und Zuordnung auch auf kleinen Bildschirmen klar angeordnet sind. Bei AG Allgemein verwendet der Upload den allgemeinen Kostenträger unabhängig von der persönlichen Gruppierung.

Browserprüfung: Auswahl vor Kategorie, Pflichtfeldprüfung ohne Speicherung, Upload, mehrfacher Duplikatupload, ungültige PDF mit erneuter Auswahl, eigene Gruppierung und AG Allgemein mit Mitgliedskonto. Portal-Build und Actual-Typprüfung erfolgreich. Die lokale Testinstanz wird mit unveränderten Daten aktualisiert; Produktion bleibt unberührt.

## Sammelzahlung aus dem Belegeingang

Ausgewählte Belege werden centgenau addiert. Die Sammelzuordnung zeigt passende freie Auszahlungen zur Gesamtsumme, bewertet anhand der Daten aller ausgewählten Rechnungen: Empfänger einschließlich Verwendungszweck und Umlautvarianten, Datum, Rechnungsnummer und IBAN. Wiederholte Datenhinweise erhöhen den Wert nicht unbegrenzt. Fehlende oder ungültige Beträge verhindern Vorschläge auf Basis einer unvollständigen Teilsumme. Bereits belegte Bankzahlungen und erfasste Rückzahlungen werden nicht angeboten. Bereits verknüpfte Belege müssen aus einer neuen Sammelauswahl entfernt werden.

Die Auswahl bleibt beim Speichern der Kategorien erhalten. Anschließend eine Sammelzahlung ausdrücklich auswählen, Differenz prüfen und die gemeinsame Verknüpfung bestätigen. Der bestehende Server prüft alle Belegversionen und den erwarteten Umsatz erneut und speichert atomar; Fehler verändern keinen Teil des Stapels. Kategorien und Budgets können je Beleg verschieden bleiben, wenn nur die gemeinsame Zahlung bestätigt wird.

Prüfungen: 61 Tests erfolgreich, einschließlich Centgenauigkeit, gewichteter Hinweise aus verschiedenen Rechnungen, fehlender Beträge, Mehrdeutigkeit und atomarer Sammelverknüpfung. Portal-Build und Actual-Typprüfung erfolgreich. Browserprüfung ergänzt um 10 € + 20 € = 30 €, gesperrte Bestätigung vor Zahlungsauswahl, Erhalt der Belegauswahl nach Kategoriezuordnung und Bestätigung von zwei Belegen an einer Bankzahlung. Keine Produktivbereitstellung.

## Belegkorrektur, Papierkorb und Schutz vor erneuter Zahlungsverknüpfung

„Zuordnung aufheben“ entfernt Kategorie, Budget und Zahlungsverknüpfungen nach ausdrücklicher Bestätigung. „Beleg löschen“ verschiebt das Original in einen Papierkorb und entfernt dieselben finanziellen Zuordnungen. Beide Aktionen sind für eigene Belege oder Admins einzeln und als atomarer Stapel verfügbar. Alle Versionsnummern werden geprüft; fremde und bereits in Actual veröffentlichte Belege bleiben geschützt. Auditlog und Originaldateien bleiben erhalten. Bankumsätze werden niemals gelöscht; fehlende Belege erscheinen erneut in der Prüfung.

Wiederherstellen bringt das Original und erkannte Rechnungsfelder zurück, aktiviert aber keine frühere Kategorie oder Zahlung erneut. Gelöschte Dateien lassen sich nicht durch erneuten Upload als zusätzliche Kopie anlegen. Ein eventuell noch laufender OCR-Abschluss kann einen gelöschten Beleg nicht wieder aktivieren.

Ein bereits mit einer Zahlung verknüpfter Beleg ist für eine weitere Zahlungsverknüpfung gesperrt: im Belegeingang, in Teilzahlungen, bei der Sammelauswahl und serverseitig. Erst nach ausdrücklichem Aufheben der bisherigen Zuordnung kann er neu zugeordnet werden. Vorhandene Zuordnungen werden nicht mehr still durch einen erneuten Link-Aufruf ersetzt. Die bestehende Sperre gegen Überbelegung eines Bankumsatzes bleibt erhalten. Eine Änderung der Kategorie ersetzt weiterhin genau eine bestehende Kategorie und erzeugt keine zusätzliche Belastung.

Prüfungen: 64 Tests erfolgreich, einschließlich Budgetfreigabe, unveränderter Bankumsätze, Originalerhalt, Wiederherstellen ohne alte Belastung, versionsgesicherter Stapel, fremder/veröffentlichter Belege sowie Anmeldung und Herkunftsprüfung der Korrektur-API. Portal-Build und Actual-Typprüfung erfolgreich. Die Browserprüfung deckt Aufheben mit Abbruch/Bestätigung, Löschen, Papierkorb, Wiederherstellen und gesperrte bereits verknüpfte Belege ab. Änderungen werden ausschließlich in der lokalen Testinstanz aktiviert; keine Belege werden dabei automatisch korrigiert oder gelöscht.

## Verknüpfte Originale, Kontoausgaben und zugelassene Kostenarten

Kontoumsätze zeigen die verknüpften Rechnungen unmittelbar mit Download, zugeordnetem Teilbetrag, Kategorie und Budget. Auch bei einer Sammelzahlung sind alle Originale einzeln sichtbar. Eine Gebührenzuordnung zeigt den tatsächlichen Kostenträger AG Allgemein unabhängig von einer abweichenden alten Belegkategorie.

Virtuelle Konten enthalten unter „Abbuchungen und offene Belege“ datierte Einzelpositionen mit Empfänger, Zahlungszweck, Kostenart und Originalbelegen. Bezahlte Ausgaben, Reservierungen, Kontoführungsgebühren und Rückzahlungen sind unterscheidbar. Gemeinschaftsausgaben zeigen nur den jeweiligen centgenauen Anteil. Die Positionen entstehen direkt in derselben Berechnung wie Kontostände und Summen. Der aktuelle Jahrgang verwendet nach Aktualisierungen stets den aktuellen Stand. Die öffentliche Zusammenfassungs-API enthält weiterhin keine Einzelpositionen oder Belegdetails.

Die vorgelegte Positiv-/Negativliste wurde auf beiden Seiten visuell und anhand des Textes abgeglichen. Nur 24 ausdrücklich mit „Ja“ bzw. „Ja, eingeschränkt“ bezeichnete Kostenarten sind für neue Zuordnungen auswählbar. Die drei eingeschränkten Arten sind Beiträge an kommunalpolitische Vereinigungen, Bewirtung und Fraktionszeitung; die Bedingungen werden angezeigt. Haushaltsklausur hat keine Ja-Angabe und ist deshalb gesperrt. Nein-Einträge und generische Beispielkategorien sind ebenfalls gesperrt. Alte Tags bleiben für bestehende Berichte erhalten; neue Zuordnungen mit gesperrten Kostenarten werden auch serverseitig abgelehnt. Die Förderprüfung eingeschränkter oder erläuterter Fälle bleibt separat.

Der konfigurierte städtische Leitfaden verwendet für Bankgebühren die Kostenart Kontoführungsgebühren und AG Allgemein. Importierte Entgeltabrechnungen werden jeweils nur einmal AG Allgemein belastet. Ein verknüpfter Gebührenbeleg belastet keine Gruppierung zusätzlich. Keine Bankbuchung oder bestehende Belegzuordnung wird durch das Update geändert.

Prüfprotokoll: 65 Tests erfolgreich, einschließlich Zulassung der 24 Kostenarten, Erhalt gesperrter Alttags, serverseitiger Sperre, Summengleichheit von Kontopositionen und Budgets sowie einmaliger Gebührenbelastung trotz verknüpftem Beleg. Portal-Build und Actual-Typprüfung erfolgreich. Browserprüfung mit dem städtischen Leitfaden prüft ausgeschlossene Kostenarten, Einschränkungshinweise, beide Originale einer Sammelzahlung und die Abbuchungslisten bei 390 Pixel Breite. Die öffentliche Zusammenfassungs-API bleibt auf aggregierte Werte begrenzt. Keine Produktivbereitstellung.

## Übersicht und mobile Bedienung

Belegkarten zeigen zunächst Empfänger/Dateiname, Rechnungsbetrag, Datum, Bearbeitungsstatus und Budget. Kategorie/Budget, Rechnungsdaten und Korrekturen sind getrennt aufklappbar. Fehlende Zuordnungen öffnen ihren Bearbeitungsbereich weiterhin direkt. Löschen und Aufheben bleiben ausdrücklich bestätigte Aktionen. Suche nach Name, Empfänger, Rechnungsnummer oder Betrag sowie Statusfilter verkürzen die Belegliste; ein Filterwechsel verwirft die bisherige Sammelauswahl, damit keine unsichtbaren Belege bearbeitet werden.

Kontoumsätze können nach Datum, Empfänger, Verwendungszweck, Betrag und verknüpftem Dateinamen durchsucht werden. Filter unterscheiden fehlende Belege, Auszahlungen und Eingänge. Alle gespeicherten Umsätze bleiben erhalten. Die Filter lassen sich direkt zurücksetzen und werden beim Abmelden geleert.

Beim Upload bleiben Dateien, Kostenart und Budget sichtbar; Jahr und abweichende Gruppierung liegen in einem aufklappbaren Bereich. Kontostandberechnung, Importstatus sowie Zuschussverwaltung klappen ebenfalls bei Bedarf auf. Die lokalen Testhinweise wurden verkürzt. Finanzberechnung, Berechtigungen und Bankimport bleiben unverändert.

Auf schmalen Bildschirmen zeigt eine am oberen Rand haftende Navigation alle vier bzw. fünf Bereiche mit kurzen Beschriftungen. Berührungsflächen und aufklappbare Zeilen sind mindestens 44 Pixel hoch. Formulare verwenden mindestens 16 Pixel Schriftgröße, damit mobile Browser beim Eingeben nicht wegen kleiner Schrift vergrößern. Karten und Suchfelder passen sich 320 bzw. 390 Pixel Breite an. Dies ist eine Prüfung im Browser mit mobilen Bildschirmgrößen, kein Test auf einem physischen Telefon.

Prüfprotokoll: Portal-Build und Actual-Typprüfung erfolgreich. Der Browserablauf prüft alle Admin-Reiter vollständig sichtbar bei 320/390 Pixel Breite, mindestens 44 Pixel hohe Navigationstasten, 16 Pixel Schrift in mobilen Eingaben und eine beim Scrollen oben verbleibende Navigation. Er prüft außerdem kompakte Belegkarten unter 500 Pixel Höhe, Suche ohne Treffer mit Rücksetzen, Dateinamensuche bei Sammelzahlungen, Eingangsfilter sowie das Aufklappen für Zuordnung und bestätigte Korrekturen. Bestehende Upload-, Matching-, Gebühren-, Berichts- und Wiederherstellungsabläufe bleiben Bestandteil der Browserprüfung. Keine Änderung der Finanzberechnung und keine Produktivbereitstellung.

## Sicherheitsprüfung und freigegebener öffentlicher Betrieb – 12.12.2026

Sechs getrennte Konten mit erzwungenem Erstwechsel, eigener Passwortänderung, scrypt, persistenten Anmeldegrenzen und sicherer optionaler Mailwiederherstellung implementiert. E-Mail-Adressen bleiben privat. SMTP ist noch nicht eingerichtet und deshalb abgeschaltet. OCR läuft separat ohne Finanzdaten, Secrets oder Internet, mit zusätzlichen nativen Prozessgrenzen, da der Pi-Kernel keine Docker-RAM-Limits unterstützt. Keine Bankautorisierung und keine produktiven Bank-/Actual-API-Schreibvorgänge.

Die ausdrückliche Freigabe umfasste zwei eingeschränkte SSH-Systemzugänge für Tunnel und verschlüsselte Sicherungen sowie die Domainumschaltung. Portal und OCR auf ARM64 gestartet und gesund; budget.rpiblog.de auf das Portal umgeschaltet. Vorhandenes Actual samt Daten und ursprünglichem Tunnel erhalten, Rückkehr zur bisherigen Route dokumentiert. Buchungen, Zuordnungen, bestätigter Eröffnungssaldo und Originaldateien vor/nach der Kontenumstellung per SHA256 verglichen: unverändert. Persönliche Startzugänge werden nur vertraulich außerhalb von Git bereitgestellt.

Tägliche verschlüsselte Sicherung mit externer eingeschränkter Annahme aktiv; erste Ausführung erfolgreich. Eine Kopie in einem getrennten Verzeichnis entschlüsselt und gegen den Finanzdaten-Prüfstand verglichen. Keine Wiederherstellung über aktive Daten. Dokumentation in DEPLOYMENT.md und SECURITY.md, SMTP-Beispiel ohne echte Zugangsdaten.

Prüfungen: 69 Tests lokal und im ARM64-Abbild erfolgreich, Portal-Build, native OCR und Actual-Typprüfung erfolgreich. Browserprüfung ergänzt um Passwortabläufe und neueste Buchungen oben unabhängig von Importreihenfolge. npm audit --omit=dev am 12.12.2026: 0 bekannte Schwachstellen. Öffentliche HTTPS-Prüfung nach Umschaltung: private APIs ohne Sitzung gesperrt, CSRF, sichere Cookies, Erstwechsel-Sperre, Abmeldung und deaktivierter Mailreset bestätigt. Offene Punkte: SMTP-Anbieter lokal einrichten und Zustellung autorisiert testen; echte Smartphoneprüfung; laufende Updates und Überwachung der Sicherungen. Dies ist kein unabhängiger Penetrationstest.

## Bürokalender und Chrome-Übergang – 13.12.2026

Gemeinsamer Bürokalender als eigener Reiter: Wochenübersicht, freie Zeitfenster, Tag und Uhrzeit, Anlass, Besitzer und bestätigte Stornierung. Alle Mitglieder lesen und reservieren; nur Besitzer oder Admins stornieren. Bestehende Konten und Passwörter werden nicht geändert. Reservierungen werden getrennt von Finanzdaten in derselben gesicherten SQLite-Datenbank gespeichert. Keine externe Kalenderverbindung. Uhrzeiten sind ausdrücklich deutsche Ortszeit; die Ansicht ist auch bei 320/390 Pixel Breite bedienbar.

Überlappungen werden im selben `BEGIN IMMEDIATE` wie die Speicherung geprüft. Direkt aneinander anschließende Termine sind erlaubt, wiederholte Übertragung derselben Anfrage ist idempotent. Stornierungen verwenden Versionsnummern und bleiben auditierbar. Der neue Test mit zwei tatsächlich gleichzeitig arbeitenden SQLite-Verbindungen lässt genau eine von zwei überlappenden Reservierungen zu.

Ursache der alten Chrome-Anzeige: Actual lieferte einen Offline-Worker, während das neue Portal bisher dessen Skript mit 404 beantwortete. Ein alter Worker kann dabei aktiv bleiben. Unter den beiden bekannten Worker-URLs wird nun gezielt die Registrierung abgelöst; kein Browserdatenspeicher wird gelöscht. Ein Chrome-Test mit absichtlich registriertem alten Worker belegt den Wechsel auf das Portal bei unveränderter Test-IndexedDB und unverändertem CacheStorage. JavaScript und CSS verwenden zusätzlich inhaltsabhängige Versionsparameter.

Prüfungen: 73 automatisierte Tests lokal bestanden; Portal-Build und Actual-Typprüfung bestanden. Chrome-Browserablauf prüft Offline-Übergang, Freizeiten, gemeinsame Reservierungen, gesperrte Überlappung, direkt anschließende Termine, Rechte, Stornierung und mobile Darstellung; Screenshots visuell geprüft. Der bisherige vollständige Edge-Ablauf für Belege, Zuordnungen, Konten, Berichte und Passwörter ist ebenfalls bestanden. Auch im endgültigen ARM64-Abbild sind alle 73 Tests bestanden. Das Kalenderupdate ist öffentlich aktiv; Finanzdaten, Zuordnungen und Originale vor/nach der Umstellung unverändert, Konten und Passwörter erhalten. Öffentliche Dateien, Versionshashes, Chrome-Aktualisierungspfad und gesperrte Kalender-API geprüft. Native OCR und verschlüsselte Sicherung nach dem Update erfolgreich; vorhandenes Actual bleibt gesund. Details und Rückkehr in DEPLOYMENT.md.

## Uhrzeitsortierung, kompakter Kalender und Ausstellererkennung – 13.12.2026

Umsätze verwenden innerhalb des Buchungstags die eindeutige Sparkassen-Zahlungszeit aus dem Verwendungszweck. Keine Änderung gespeicherter Umsätze, Beträge oder Importidentitäten; auch bestehende Importe erhalten sofort die neue Anzeige. Gültige Punkt-/Doppelpunkt-Uhrzeiten mit optionalen Sekunden werden erkannt; fehlende, widersprüchliche, ungültige oder nach dem Buchungsdatum liegende Angaben werden nicht als Zeit ausgegeben. Tests prüfen Zahlungs- und Buchungstag getrennt, umgekehrte IDs, fehlende Uhrzeiten und unveränderte Eingangsdaten.

Der Kalender zeigt eine kompakte Leiste mit sieben Tagen, jeweils belegten Zeitfenstern und Auswahlzustand. Die lange Wochenliste wurde durch den ausgewählten Tag mit expliziten freien Zeitfenstern ersetzt. Reservierungsformular daneben bzw. auf schmalen Geräten darunter. Screenshots bei Desktop- und Handybreite visuell geprüft; gemeinsame Buchungen, Stornierungen und Überschneidungssperre funktionieren weiterhin.

Bei einem gemeldeten Ausstellerproblem war die Rechnung bereits vollständig mit der Bankzahlung und einem Budget verknüpft. Es fehlte der erkannte Name eines selbstständigen Ausstellers ohne GmbH-Suffix. Wiederholte Namens-/Markenbriefköpfe werden nun vorsichtig erkannt. Der bestehende Fall wurde lesend mit dem verbesserten Parser geprüft; nur der fehlende Aussteller wurde nach Sicherung über die reguläre versionsgesicherte Bearbeitung ergänzt. Eine Transaktion bestätigte unveränderte Beträge, Originaldatei, Budgetzuordnung, Bankumsätze und Verknüpfungen. Die Änderung ist im Auditlog protokolliert. Die Oberfläche zeigt den gespeicherten Linkbetrag und das Buchungsdatum direkt am Beleg. Persönliche Rechnungstexte und IDs bleiben außerhalb von Git.

Prüfungen: 76 lokale Tests, Portal-Build und Actual-Typprüfung erfolgreich. Chrome prüft die tatsächliche Reihenfolge der Umsatzliste, den überarbeiteten Kalender, Rollen und mobile Überlauffreiheit. Der bisherige vollständige Rechnungs- und Berichtsablauf ist ebenfalls in Chrome bestanden; Edge hat seinen isolierten Testprozess bereits beim Start beendet. Der Testbrowser kann deshalb über PORTAL_BROWSER_CHANNEL gewählt werden. Auch im ARM64-Abbild sind alle 76 Tests bestanden. Update öffentlich aktiv; Finanzdaten vor/nach der Versionsumstellung unverändert verglichen. Die eng begrenzte Ausstellerkorrektur wurde anschließend separat geprüft und gesichert. Native OCR, öffentliche Versionsprüfung, Kalender-Zugriffsschutz und verschlüsselte Sicherungen sind erfolgreich; Actual bleibt gesund.

## Mehrere Rechnungen in derselben PDF – 13.12.2026

Die bisherige Verarbeitung wertete eine PDF als eine Rechnung aus und konnte dabei den höchsten Betrag mit der Nummer einer anderen enthaltenen Rechnung kombinieren. Die Extraktion gruppiert jetzt anhand von Seiten und Rechnungskennungen, hält Fortsetzungsseiten zusammen und speichert Einzelpositionen mit eigener Nummer, Aussteller, Datum, Betrag und Seitenbezug. Nur vollständige Einzelbeträge ergeben eine Gesamtsumme. Gleich hohe unterschiedliche Rechnungen bleiben getrennt; wiederholte Fortsetzungsseiten erhöhen die Summe nicht. OCR-Seitengrenzen bleiben erhalten. Ein mehrdeutig erkannter Seitenaufbau erzeugt einen sichtbaren Prüfhinweis statt stiller Zusammenfassung.

Validierung prüft Einzelbeträge, Gesamtsumme, eindeutige Seitenzuordnung und begrenzte Anzahl. Die vorhandene Dokumentbearbeitung verhindert versehentliches Entfernen der strukturierten Rechnungen. Kategorie und Budget gelten weiterhin für den gesamten Beleg. Für getrennte Abbuchungen sind die Einzelbeträge in der bestehenden Teilzahlungsmaske vorbereitet; keine Verknüpfung wird automatisch angelegt. Matching berücksichtigt die Kennungen und Aussteller beider Rechnungen. Berichte enthalten Einzelrechnungen und das unveränderte vollständige Original.

Die gemeldete Originaldatei wurde anhand ihrer Prüfsumme identifiziert und rein lesend mit dem neuen Parser abgeglichen: zwei Rechnungen erkannt, eine zusätzliche Fortsetzungsseite nicht doppelt gezählt. Der bestehende Beleg wurde nach Sicherung über die reguläre versionsgesicherte Bearbeitung korrigiert: zwei Einzelrechnungen, richtige Gesamtsumme und passende offene Reservierung. Original, Kategorie/Gruppierung, Bankumsätze, bestehende Zahlungen und bereits gebuchte Ausgaben wurden innerhalb derselben Transaktion als unverändert bestätigt. Änderung im Auditlog protokolliert. Persönliche PDF-Inhalte, Nummern und Hashwerte bleiben außerhalb von Git.

Prüfungen: 79 lokale Tests bestanden, einschließlich Fortsetzungsseiten, gleicher Beträge bei verschiedenen Rechnungen, gleicher Nummer bei verschiedenen Ausstellern, fehlender Beträge, widersprüchlicher Summen, Erhalt von Metadaten, Original und Duplikatschutz, korrekter Reservierung, Zuordnung zweier getrennter Zahlungen und vollständigem Jahresbericht. Browserprüfung deckt beide Rechnungen, centgenaue Summenänderung und Rückänderung, ausdrücklich bestätigte Bankverknüpfung und Darstellung bei 320/390/1280 Pixeln ab. Build und Actual-Typprüfung erfolgreich. Auch im endgültigen ARM64-Abbild sind alle 79 Tests bestanden. Update öffentlich aktiv und betroffener Beleg ohne erneuten Upload korrigiert. Native OCR, öffentliche Versionsprüfung, Zugriffsschutz sowie verschlüsselte Sicherungen vor/nach der Korrektur erfolgreich. Actual bleibt gesund.

## Sicherheitsbefunde und Behebung – 14.12.2026

Öffentliche Berechnungen laden keine Original-BLOBs oder OCR-Rohtexte mehr; Einzelbeleg-, Listen- und Bankdateivorschau verwenden Metadatenprojektionen. Finanzjahre werden vor Datenbankzugriffen geprüft. Ein auf acht Jahre begrenzter 60-Sekunden-Cache invalidiert bei lokalen und fremden SQLite-Schreibvorgängen. Die öffentliche Route ist am HTTPS-Proxy nach Adresse, Gesamtanfragerate und Verbindungen begrenzt.

Node auf gepinntes Sicherheitsrelease 24.24.0 aktualisiert. Der OCR-Auftrag hat ein gemeinsames Zeitbudget von 105 Sekunden, reagiert auf Verbindungsende und beendet Unterprozesse ausdrücklich mit SIGKILL samt Einsammeln des Prozesses. Die Linux-Prüfung deckte auf, dass ein reiner AbortSignal-Abbruch nicht zuverlässig das konfigurierte harte Signal verwendet; der endgültige Code prüft deshalb auch das tatsächliche Prozessende. Der Renderpfad verwendet Cairo statt des von CVE-2026-93653 betroffenen Splash-Pfads. Ein korrigiertes Poppler-Paket ist weiterhin ausstehend; die Gegenmaßnahme ersetzt keine laufenden Parserupdates.

85 Tests lokal und auf ARM64 sowie Build, Lint, Root-Typprüfung und native synthetische Belegverarbeitung bestanden. Nach verschlüsselter Sicherung auf `20261214-security-1` umgestellt; Finanzdaten, Zuordnungen, Originale und Eröffnungssaldo per Prüfsumme unverändert. Tatsächliche Kernel-Speichergrenzen nach gesichertem Pi-Neustart geprüft: Portal 768 MiB, OCR 512 MiB, kein zusätzlicher Swap. HTTPS-Server mit bereits installiertem Sicherheitskernel neu gestartet, Tunnel wieder aktiv. Öffentliche Zugriffssperren, Cache und 429-Begrenzung geprüft. Actual bleibt gesund. Betriebs- und Rückkehrhinweise in DEPLOYMENT.md; keine privaten IDs oder Secrets veröffentlicht.

## Personal und Zahlungen ohne neue Rechnung – 15.12.2026

Unter Kontoumsätze können Mitglieder tatsächliche freie Auszahlungen ihrer Gruppierung ohne neue Rechnung zuordnen. Wiederverwendbare Vertrags-/Beschlussreferenz, Leistungsmonat, zulässige Kostenart und Abrechnungs-/Tätigkeitsvermerk erforderlich. Keine Ersatzrechnung, kein weiterer Bankumsatz. Originale bleiben extern, Nachweis- und Förderprüfung ausdrücklich offen. Keine automatische Förderfreigabe für pauschale Aufwandsentschädigungen; der Empfänger darf im entsprechenden Weg nicht als Ratsmitglied angegeben sein. Der vorhandene ältere Nürnberger Regelungsstand wird nicht als heutige pauschale Erlaubnis ausgegeben; Quellen und Grenzen in NON_INVOICE.md.

Gruppenkonten zeigen die tatsächlichen Abbuchungen, der Jahresbericht die externen Referenzen und offenen Prüfungen. Doppelzuordnung gegen Rechnungen, Gebühren und Rückzahlungen gesperrt; Aufheben mit Bestätigung und Auditlog erhält den Umsatz. Admins wählen ein Budget ausdrücklich, wenn ihr Standardkonto keine Gruppierung ist. Eine neue Zuordnung setzt die Löschbestätigung zurück. Importänderungen und konkurrierende Datenbankverbindungen können bestätigte Direktzuordnungen nicht still überschreiben.

92 Tests lokal/ARM64 bestanden, finale UI auf Desktop und Mobilgeräten mit Mitglieds- und Adminrechten geprüft; abschließend bytegleicher Server-Bundle und 13 weitere gezielte Tests im endgültigen Image bestätigt. Nach Sicherung auf `20261215-non-invoice-1` umgestellt, Finanzdaten und Originale vor/nach unverändert. Öffentliche Zugriffssperren, neue UI, private OCR und Sicherung nach Update erfolgreich. Actual bleibt gesund. Code und Dokumentation im separaten Entwicklungsbranch.

## Mitarbeiterzugänge ausschließlich für den Bürokalender · 15.12.2026

Implementiert und unter budget.rpiblog.de aktiviert: persönliche Kalenderrolle ohne Gruppierungszuordnung oder private Finanzrechte, eigene Reservierungen und Stornierungen sowie eigener Passwortwechsel. Admins können Konten anlegen, deaktivieren und reaktivieren. Zufällige Startpasswörter werden einmal angezeigt; Erstwechsel ist verpflichtend. Keine echten Mitarbeiterkonten vorab angelegt, keine Mails versendet. SMTP bleibt separat einzurichten.

Die Berechtigungsprüfung sperrt alle nicht ausdrücklich erlaubten API-Wege vor Finanzabfragen; Kalenderkonten erhalten keinen Finanzdaten-Snapshot. Unbekannte Rollen werden nicht als Finanzmitglieder behandelt. Ein Rückfall auf alte Software deaktiviert zuerst Kalenderkonten und entzieht deren Tokens. 96 Tests lokal und auf ARM64, drei Rückfallsperren-Tests, Browserablauf einschließlich mobiler Ansichten sowie Build und Typprüfung bestanden. Datenvergleich bestätigt unveränderte Finanzen, Belegverknüpfungen und Originaldateien; bestehende Finanzzugänge und Actual bleiben erhalten. Bedienung und sichere Rückkehr sind in CALENDAR_ACCESS.md und DEPLOYMENT.md dokumentiert. Source-Commit: `4265d997` auf `puh/ag-finance-automation`.

## Eigene Mitarbeiterzugänge für Stadtratskonten · 15.12.2026

Implementiert und live: Jedes persönliche Stadtrats-/Finanzkonto kann unter Bürokalender eigene Mitarbeiterzugänge für ausschließlich den Kalender anlegen und verwalten. Fremde Zugänge bleiben auch innerhalb derselben Gruppierung verborgen und unveränderbar; Admins behalten die Gesamtverwaltung. Eigentümerzuordnung ist serverseitig und atomar, Startpasswort zufällig und Erstwechsel verpflichtend. Keine echten Mitarbeiterkonten vorab angelegt, keine Mails versendet.

97 Tests lokal und im isolierten Pi-Abbild, drei Rückfallsperren-Tests, Browserablauf mit normalem Finanzkonto sowie Build und Typprüfung bestanden. Vor und nach Update erfolgreiche Sicherungen, unveränderter privater Finanzdaten-Prüfstand, unveränderte Originalbelege und Verknüpfungen. Öffentlich exakt der getestete Frontend-Build und weiterhin Schutz privater Schnittstellen bestätigt. Source-Commit `42526f08`; aktives Image `ag-finance-portal:20261215-calendar-delegation-1`. Actual und direkte Bankanbindung bleiben unverändert.

## Gemeinsamer politbande-Mitarbeiterzugang · 15.12.2026

Hannah und Ernesto können jetzt jeweils die vom anderen angelegten Mitarbeiterzugänge gemeinsam sehen, deaktivieren und reaktivieren. Dafür ist exakt dieses Kontenpaar privat freigegeben; gleiche Gruppierung allein reicht anderen Konten nicht. Kalenderzugänge behalten ihre eingeschränkte Rolle, Änderungen bleiben persönlich auditiert. Source-Commit `87fe7ccf`, aktives Image `ag-finance-portal:20261215-calendar-shared-1`.

99 Tests lokal und auf dem Pi, drei Rückfallsperren-Tests, Browserablauf einschließlich Partnerverwaltung und mobilem Kalender sowie Build und Typprüfung bestanden. Aktive private Paarfreigabe lesend geprüft, exakt getesteter Frontend-Build per HTTPS bestätigt. Sicherungen vor und nach Update erfolgreich; unveränderte Finanzdaten, Originalbelege und Verknüpfungen. Keine neuen Mitarbeiterkonten oder Testbuchungen in der produktiven Datenbank.

## Gruppen-Terminbearbeitung für Mitarbeiter · 15.12.2026

Implementiert und live: Mitarbeiter können Tag, Zeit und Anlass eigener sowie freigegebener Gruppentermine bearbeiten und sie stornieren. Der politbande-Verbund umfasst Hannah, Ernesto und deren zugeordnete Kalender-Mitarbeiter; andere Gruppen bleiben getrennt. Bestehende Besitzer bleiben erhalten, tatsächliche Bearbeiter werden auditiert. Keine neuen Konten- oder Finanzrechte. Bei widerrufener Mitarbeiterzuordnung oder fehlendem aktiven zugehörigen Finanzmitglied entfällt der zusätzliche Zugriff sofort.

102 Tests lokal und im endgültigen Pi-Abbild, drei Rückfallsperren-Tests, Browserablauf mit Gruppenbearbeitung und mobilen Ansichten sowie Build und Typprüfung bestanden. Konkurrenztest mit zwei SQLite-Verbindungen bestätigt einen erfolgreichen Schreibzugriff und einen Konflikt statt Überschreiben. Sicherungen vor und nach Update erfolgreich; Finanzdaten, Originalbelege und Verknüpfungen unverändert. Kein Testkonto oder Testtermin in der Produktivdatenbank. Source-Commit `c504d720`, aktives Image `ag-finance-portal:20261215-calendar-group-edit-1`. Actual und direkte Bankanbindung bleiben unverändert.

## WordPress: öffentliche API und Kostenkategorien

Auf der ausdrücklich genannten internen Testinstanz `http://192.168.178.93:8765/transparenz/` ist die öffentliche Gruppenkonto-API eingebunden. Neue eigenständige Erweiterung unter `integrations/wordpress`: Jahresauswahl, zugeordnete Zuschüsse, Ausgaben, Reservierungen, verfügbare Mittel, Budgetgrafik und aufklappbare Kostenkategorien im vorhandenen orange-schwarzen Erscheinungsbild. Jahresauswahl und anklickbare Budgetbereiche der Semsrott-Seite dienten als Anregung; keine fremden Grafiken oder Texte übernommen.

Die Budget-Shortcodeausgabe verwendet aktuelle öffentliche API-Werte statt der alten 0-Euro-/1.050-Euro-Platzhalter. Persönliche Aufwandsentschädigung bleibt getrennt als vorhandene redaktionelle Angabe erhalten. WordPress-Seiteninhalt und ursprüngliche Budgetoption sind unverändert; die neue Erweiterung lässt sich durch Deaktivierung zurücknehmen. Vorherige Pluginliste und Daten wurden geschützt gesichert. Nur die LAN-Testinstanz wurde aktiviert; am öffentlichen Finanzportal und an der bestehenden GitHub-Website wurde nichts bereitgestellt.

Elf isolierte PHP-Prüfungen, PHP-Syntaxprüfung, Code-/Typprüfung sowie realer WordPress-Browserablauf bestanden. Der Browser vergleicht Summen mit der API, öffnet Kategorien auch per Tastatur, prüft Jahresformular und ungültige Jahre, 320/390/768/1440 Pixel sowie Ausgabe ohne JavaScript. Keine Besucheranfragen an das Finanzportal, ausschließlich serverseitiger öffentlicher Abruf. Fünf-Minuten-Cache, begrenzter älterer Stand mit Warnung bei Ausfall und Fehlermeldung statt erfundener Nullbeträge. Desktop- und Handyansichten visuell geprüft. Installierbares Plugin-ZIP vorbereitet.

## WordPress: Herkunft und geregelter AG-Anteil erklärt

Version 1.0.1 ergänzt direkt über der Budgetübersicht eine sichtbare Erklärung: Das Arbeitsbudget steht Lukas als Mitglied der Bunten AG zur Verfügung. Fünf Stadtratsmitglieder erhalten je 1.000 € monatlichen Budgetanteil, zusätzlich stehen 368 € für AG Allgemein bereit; insgesamt 5.368 €. Die Übersicht wird als geregelter Anteil von PIRATEN & Humanisten e.V. bezeichnet. Persönliche Aufwandsentschädigung bleibt getrennt. Nur redaktionelle Darstellung und Styles geändert; API-Abruf und Budgetberechnung bleiben erhalten.

## Freigegebene Sicherheitskorrekturen live · 27.12.2026

Source `598d7396` als Release `20261227-finance-security-1` auf dem Pi aktiviert. Metadaten statt Beleg-BLOBs bei Listen/Summen, Ressourcenlimits und Sicherheitswarnungen, Nodemailer-/E-Mail-Prüfung, Login-Passwortanzeige und Bruttoerkennung sind live. 121 Tests lokal und auf ARM64 bestanden; die zwei Jahresbericht-Kompatibilitätstests benötigten im isolierten Container zusätzlich die schreibgeschützten Nachbardateien und bestanden danach unverändert. Endgültiger Build und synthetische native OCR-Prüfung erfolgreich. HTTPS liefert den exakten Build; private Bereiche erfordern Anmeldung. Details und Rückfall in DEPLOYMENT.md.

Verschlüsselte Sicherungen vor/nach Umschaltung erfolgreich. Finanzdaten, Originalbelege, Verknüpfungen, Konten und Kalenderdaten per privatem Vorher-Nachher-Vergleich unverändert. Gemeinsame AG-Leseeinsicht erhalten. Kein Bankimport, kein neues Produktiv-Testmaterial, kein SMTP aktiviert; WordPress und Actual unverändert.

Zusätzlicher SSH-Schlüsselzugang auf dem HTTPS-Server eingerichtet und in zwei getrennten Verbindungen geprüft, bisheriger Zugang weiterhin funktionsfähig und unverändert. Die globale SSH-Authentifizierung wurde ausdrücklich nicht umgestellt; dieser offene Härtungsschritt ist nicht erledigt.

## SSH-Authentifizierung gehärtet · 27.12.2026

Nach zusätzlicher ausdrücklicher Freigabe Passwort-/Keyboard-Interactive-Anmeldung auf dem HTTPS-Server deaktiviert, Schlüsselzugang und bisheriger Root-Schlüsselzugang erhalten. Vorher/nachher unabhängige Admin-/Root-Verbindungen und sudo geprüft, native Syntax-/24 Match-Prüfungen erfolgreich, unveränderte Tunnel-/Sicherungskonten und Schlüsseldateien bestätigt. Zeitgesteuerter Rückfall vor Aktivierung eingerichtet und erst nach vollständiger Prüfung bestätigt und beendet. Manueller Rückfall geschützt vorbereitet. Kein Pi-/Portal-/nginx-/Finanzdatenupdate. Betriebsnachweis und Grenzen in DEPLOYMENT.md; genaue Wiederherstellungsanleitung und Prüfstände privat außerhalb von Git.

## Sortierung von Bankumsätzen – lokal vorbereitet

Die bisherige Anzeige sortierte innerhalb eines Buchungstags Umsätze ohne erkannte Uhrzeit anhand technischer Hash-IDs. Eindeutige Kartenzahlungszeiten wurden dabei auch dann vorgezogen, wenn ihr Zahlungstag älter war als eine Echtzeitüberweisung ohne Uhrzeit. Wertstellung und Reihenfolge des Bankexports blieben unberücksichtigt.

Die lokale Korrektur lässt das Buchungsdatum vorrangig und berücksichtigt innerhalb desselben Buchungstags den expliziten Zahlungstag oder ein gültiges, nicht späteres Wertstellungsdatum. Sind die Uhrzeiten einer solchen Gruppe vollständig bekannt, werden sie absteigend verglichen. Andernfalls gilt die Reihenfolge des jüngsten bestätigten Bankexports; aufsteigende Exporte werden anhand unterschiedlicher Buchungstage normalisiert. Vorschauen ändern die Reihenfolge nicht. Bei fehlender Quelle bleibt die ausdrücklich stabile ursprüngliche Einfügereihenfolge erhalten, statt zufällige IDs als Uhrzeitersatz zu verwenden. Ohne Bank-Uhrzeit wird keine genaue Ausführungszeit behauptet.

Nur der private Zustand für die Anzeige erhält einen vorübergehenden Positionswert. Es wird maximal die Metadatenstruktur des neuesten bestätigten Exports gelesen, kein Datei-BLOB; Positionen werden je Import-ID/Version zwischengespeichert. Gespeicherte Transaktionen, Buchungs-/Wertstellungsdaten, Beträge, Import-Identitäten, Finanzzuordnungen und Berichte bleiben unverändert. Die Sortierung erfolgt vor dem Suchfilter, damit eine Suche keine andere Ersatzreihenfolge erzeugt.

128 lokale Anwendungstests bestanden, darunter 42 gezielte Import-/Finanzierungs-/Metadaten-/Sortiertests. Neue Fälle prüfen Echtzeitumsätze ohne Uhrzeit, ältere Wertstellungen, ungültige/future Datumsangaben, Mischgruppen ohne zyklische Vergleiche, Export-Richtung und überlappende Importe. Ein Snapshot darf keine Daten schreiben oder Original-BLOBs laden. Ergänzende private Prüfung lesend kopierter Beispiele bestätigte unveränderte IDs, Beträge und Originaldaten. Noch keine Sortierkorrektur auf dem Live-Portal aktiviert.

## Abschließende lokale Paket-/OCR-/Sortierprüfung

129/129 Anwendungstests bestanden; zusätzlich 46 gezielte Tests im endgültigen AMD64-Image und 17 unter lokal emuliertem ARM64. Beide fertigen Images bestehen die sieben Debian-Mindeststände, native PDF-/OCR-Verarbeitung samt Bruttosumme und Doppelrechnung sowie synthetischen Serverstart. Nach einem einmaligen lokalen Tesseract-Zeitlimit wurde die Threadzahl auf einen OCR-Thread begrenzt, ohne Schutzgrenzen zu lockern; drei abschließende AMD64-OCR-Läufe und der ARM64-Lauf bestehen. Anwendungscode nicht live bereitgestellt. Reproduzierbare Prüfung und Grenzen: CONTAINER_SECURITY_UPDATE.md.

## Nathalie: Fotoerkennung, Pfand und Überzahlungen · 29.12.2026

Foto-OCR korrigiert EXIF-Drehungen, normalisiert große JPEGs lokal und nutzt bei unklarem Betrag einen zweiten begrenzten Erkennungslauf. Originaldateien bleiben erhalten. Unvollständige Pfandzeilen und Wechselgeld werden nicht als Rechnungsbetrag übernommen. Ausdrücklicher Endpreis nach Rabatt hat Vorrang vor Artikel- und Zwischensummen; unsichere Rabattspalten lösen eine weitere Erkennung aus. Bereits manuell korrigierte Belege werden nicht mit alten OCR-Vorschlägen überschrieben.

Pfandrückzahlungen verwenden tatsächlich importierte Zahlungseingänge und reduzieren den belegbezogenen Aufwand im ursprünglichen Budgetjahr. Vier eindeutig nachgewiesene Rückzahlungen über zusammen 43,75 € wurden nach Sicherung zugeordnet; Rechnungsbeträge, Originalbelege und Bankumsätze blieben erhalten. Weitere 2,50 € mit abweichendem Einkaufsdatum bleiben bis zum passenden Beleg offen.

Getrennter Admin-Fehlerausgleich ordnet eine tatsächliche Überzahlungsrückzahlung der ursprünglichen Auszahlung zu. Beispiel: 232,62 € Auszahlung, 232,60 € vollständig verknüpfte Rechnung und 0,02 € Rückzahlung. Der Ausgleich schließt die unbelegte Differenz, ohne den Rechnungsaufwand erneut zu verringern. Status, Jahresbericht und Zuordnung sind nachvollziehbar und reversibel; Doppelverwendung, veraltete Bearbeitungsstände und widersprechende spätere Änderungen werden abgewiesen. Gemeinsame Leseeinsicht bleibt erhalten.

Everdrop-Nachprüfung: Die Lieferantenrechnung verwendet „Nettogesamtbetrag“ für den Nettowert und lediglich „Brutto“ für den zahlbaren Endbetrag. Beide Schreibweisen sind nun eindeutig berücksichtigt. Ein synthetischer Regressionstest und die private Prüfung des Originaltexts erkennen 232,60 €; die manuelle Korrektur im Portal bleibt unverändert. Abschlussprüfung erweitert auf 146 Anwendungstests.

## Abschlussprüfung und Live-Aktivierung · 30.12.2026

Nach ausdrücklicher Freigabe des Nutzers ist Source `2ffff4ac` als Release `20261229-refund-reconciliation-1` auf dem Pi aktiviert. Verwendetes geprüftes Image: `sha256:dc2de14d35de492674693c5db4ab1a175f6072b6291d17ffd28ae5e016412c15`; Image-Archiv SHA-256: `5a599d294e4bf114804a2c066041371093c70e81433522e22b5508192a59b8ea`. Sicherungen vor/nach Umschaltung und vor/nach der anschließenden Zuordnung erfolgreich. Finanzdaten, Originalbelege, Verknüpfungen, Konten und Kalender blieben bei der Umschaltung unverändert.

146/146 Anwendungstests auf Windows und im endgültigen AMD64-Linux-Container bestanden; Build/Typprüfung, Paketprüfung, native PDF-/OCR-Verarbeitung und Browserablauf für den Überzahlungsausgleich (320/390/1280 Pixel) erfolgreich. Derselbe übertragene ARM64-Container bestand auf dem Pi isoliert ohne Produktivdaten zusätzlich Paket-/OCR-Prüfung sowie 41/41 Regressionstests. HTTPS liefert den exakten geprüften Build; private Bereiche erfordern Anmeldung. Sicherheits- und Ressourcenbegrenzungen sowie gemeinsame AG-Leseeinsicht bleiben erhalten.

Der tatsächliche 0,02-€-Fehlerausgleich ist der um zwei Cent überhöhten Auszahlung zugeordnet: 232,62 € Auszahlung, 232,60 € korrekter Rechnungsaufwand, 0,02 € eingegangene Rückzahlung. Die Rechnung und ihre Budgetbelastung bleiben 232,60 €. Vorher-/Nachher-Vergleich bestätigt unveränderte Rechnungsfelder aller Belege, Originaldateien, Bankumsätze, Verknüpfungen und bestehende Pfandrückzahlungen. Nur der neue Überzahlungsausgleich und sein Auditnachweis wurden ergänzt. Keine alten OCR-Vorschläge oder automatische Neubearbeitung auf manuell korrigierte Belege angewendet.

Vier zuvor eindeutig belegte Pfandrückzahlungen über 43,75 € bleiben verbucht. Weitere 2,50 € bleiben bis zum passenden Beleg unzugeordnet. Kein Bankimport und keine Änderungen an Actual, WordPress, SSH oder SMTP. Private Betriebsprotokolle, Belege und Konfiguration bleiben außerhalb von Git. Lokale Testcontainer und eigener Testdienst sind beendet.

Der zehnminütige automatische Rückfall war vor Umschaltung aktiv und wurde erst nach erfolgreicher Prüfung bestätigt und beendet. Vorheriger Release, Image und geschützter Konfigurationsprüfstand bleiben erhalten. Nach Anlage der Überzahlungszuordnung sperrt der vorbereitete Rückfall ältere, damit inkompatible Software. Im Fehlerfall geprüftes kompatibles Image verwenden; vor einem ausdrücklich notwendigen Rückgang auf die ältere Software muss ausschließlich diese abgeleitete Ausgleichszuordnung kontrolliert und auditierbar aufgehoben werden. Die Banktransaktionen, manuell korrigierten Rechnungen und alle übrigen Daten bleiben dabei erhalten; niemals die Finanzdatenbank für einen Software-Rückfall auf einen älteren Stand zurücksetzen.

## Neewer: Erkennungsfix live und Vormerkung korrigiert · 01.01.2027

Nach ausdrücklicher Freigabe des Nutzers ist Source `9a384b0e` als Release `20261230-neewer-discount-1` auf dem Pi aktiviert. `Invoice Total`, zusammenhängende Währungsangaben wie `EUR208.80` und die Spalte `Sub Total` werden korrekt unterschieden. Der belegte Zahlbetrag beträgt 208,80 € (260,99 € Warenwert + 18,00 € Versand − 70,19 € Rabatt). Ein fehlender Endbetrag wird bei Rabatt nicht aus Artikelpreisen geschätzt.

149/149 Anwendungstests auf Windows und im endgültigen AMD64-Linux-Container sowie Build/Typprüfung bestanden. Beide Containerarchitekturen sind gebaut. Paketprüfung und native PDF-/OCR-Verarbeitung bestanden lokal und auf dem Pi; dort zusätzlich 44/44 isolierte Regressionstests ohne Produktivdaten. Das konkrete geschützte Korrekturskript ist zusätzlich mit einer rein synthetischen Datenbank geprüft. Live-Image: `sha256:26946cbfd149021ad110d9b7237ae659442da84d1ad62d829d9b2b30785fbb32`; Archiv-SHA-256: `b2cb783bbbefd0cb7a32e2892019e5c338bbddfc92c1b92984b635aff872e846`. HTTPS liefert den exakten geprüften Build; private Bereiche erfordern Anmeldung.

Sicherungen vor und nach Umschaltung sowie vor und nach der freigegebenen Datenkorrektur erfolgreich. Die Umschaltung ließ Finanzdaten, Originalbelege, Verknüpfungen, Konten und Kalender unverändert. Anschließend wurde ausschließlich die betroffene Neewer-Rechnung von 260,99 € auf 208,80 € und ihre bisherige Vormerkung 2027 auf Budgetjahr 2026 korrigiert. Es bleibt eine ungebuchte Reservierung; keine Bankzahlung wurde erzeugt oder verknüpft. Versionsprüfung, atomare Änderung, Auditnachweis und Vorher-/Nachher-Vergleich bestätigen unveränderte übrige Rechnungen und manuelle Korrekturen. Originaldatei, übrige Belegfelder, Verantwortlicher, Kostenart und Kostenträger bleiben erhalten.

Bestehende Pfand- und Überzahlungszuordnungen sowie Bankumsätze und Verknüpfungen blieben erhalten. Keine alten OCR-Vorschläge oder Neubearbeitung anderer Belege ausgeführt. Der zehnminütige automatische Rückfall war vor Umschaltung aktiv und wurde nach erfolgreicher Prüfung bestätigt und beendet. Voriger Release, Image und geschützter Konfigurationsprüfstand bleiben als kompatibler Rückfall vorhanden; ein Software-Rückfall setzt die Finanzdatenbank niemals auf einen älteren Stand zurück und erhält auch die korrigierte Neewer-Vormerkung. Lokale Testcontainer und eigener Testdienst bleiben beendet.

Buchungsdatum, Wertstellung, Rechnungsdatum und Budgetvormerkung bleiben getrennt. Bestehende Regeln zur Zahlung im Folgejahr wurden nicht geändert. Die beiden angekündigten Januarzahlungen sind weiterhin ausschließlich privat als offene Prüffälle festgehalten; keine Bankumsätze, Vorschüsse oder Jahresumbuchungen erzeugt. Eine konkrete Fraktionsregel zur Abgrenzung muss bei Bedarf durch den einschlägigen Bescheid bzw. eine Bestätigung der Stadt belegt werden; allgemeine Förderregeln werden nicht ersatzweise als spezielle Freigabe verwendet. Private Originale, konkrete Januar-Prüfhinweise, IDs und Betriebsdateien bleiben außerhalb von Git. Keine Änderungen an Actual, WordPress, SSH oder SMTP.
