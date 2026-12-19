# AG-Finanzportal – Entwicklungsstand

Eigenständiges Finanzportal für fünf Mitglieder der Bunten AG mit CSV-Kontobuchhaltung, Originalbelegen und fünf virtuellen Jahreskonten. Actual ist eine optionale Anbindung; für Uploads, Kontostände und Jahresberichte wird keine Actual-Instanz benötigt. Die öffentliche Installation wurde nach ausdrücklicher Freigabe bereitgestellt; sechs getrennte Zugänge umfassen fünf Mitglieder und einen Admin. Betriebsstand und verbleibende Punkte stehen in [DEPLOYMENT.md](DEPLOYMENT.md) und [SECURITY.md](SECURITY.md).

## Virtuelle Jahreskonten, Pflichtzuordnung und Berichte

Die ständig sichtbare Kontenübersicht trennt bestätigte Zuschüsse, bezahlte Ausgaben, offene Belegreservierungen und verfügbares Budget. Jedes Jahr startet ohne Guthabenübertrag. Bestätigte Januar-Vorauszahlungen aus Dezember erhöhen das Januar-Jahresbudget, ohne das Bankbuchungsdatum zu verändern. Ausgaben zählen im tatsächlichen Bankbuchungsjahr; eine erst im Januar bezahlte Vorjahresrechnung mindert nicht nachträglich den Rückzahlungsvorschlag des Vorjahrs. Ungeklärte Bankumsätze werden weiterhin vollständig angezeigt und kennzeichnen Kontostände als vorläufig. Der Saldo der importierten Umsätze enthält keinen erfundenen historischen Anfangsbestand und ist kein automatisch bankbestätigter Kontostand.

Vor jedem neuen Upload müssen Positivlisten-Kategorie, Kostenträger und Budgetjahr gewählt werden. Eigene Gruppierung, AG Allgemein und gemeinsame Aufteilung 2:1:1:1 bleiben getrennt. AG Allgemein wird serverseitig innerhalb der SQLite-Transaktion gegen bestätigtes Guthaben abzüglich Ausgaben und Reservierungen geprüft. Auch eine als Gruppierung getarnte AG-Zuordnung umgeht diese Sperre nicht. Erkennt OCR später einen zu hohen Betrag, bleibt die gewählte Kategorie gespeichert, die Budgetzuordnung wird gesperrt und muss geändert werden. Gruppenbudgets dürfen mit sichtbarem negativem Stand geführt werden; die harte Sperre betrifft wie gewünscht AG Allgemein.

Die Auswahl **Belegprüfung** unter einem Bankumsatz verknüpft mehrere eigene bzw. als Admin zugängliche Rechnungen gemeinsam. Die Rechnungssumme muss centgenau zum Buchungsbetrag passen. Summen- und Versionskonflikte rollen den gesamten Stapel zurück. Einzelbelege, Teilzuordnungen und Sammelzahlungen bleiben möglich. Matching vergleicht exakte Centbeträge, normalisierte Empfängerwörter, ein ungefähres Datum, Rechnungsnummer und IBAN; Vorschläge benötigen Bestätigung.

Die Rechnungserkennung bevorzugt Zahlbetrag/Bruttogesamtbetrag vor Netto- und Steuerzeilen und versteht ausgeschriebene deutsche/englische Datumsangaben. Der Belegeingang aktualisiert ausstehende Erkennungen automatisch. **Rechnung erneut automatisch auslesen** protokolliert alte Felder und startet einen neuen Job; bereits verknüpfte Belege müssen wegen ihrer Geldzuordnung manuell geprüft werden.

Unter Jahresprüfung steht ein ZIP mit druckbarem HTML-Bericht, maschinenlesbarem JSON und sämtlichen zugehörigen Originalbelegen bereit. Enthalten sind Bankumsätze, Rechnungssummen, hochladende und verantwortliche Personen, Budgets, Kostenarten, Abgleiche, Jahresendstände und Rückzahlungsvorschläge. Die Vorschläge berücksichtigen nicht freigegebene Förderanteile und bleiben bis zur Bescheidprüfung vorläufig. Tatsächlich erfolgte Vorjahresrückzahlungen können Admins einem importierten Bankumsatz und den betroffenen virtuellen Konten zuordnen; dadurch wird das neue Jahresbudget nicht belastet und keine Überweisung ausgelöst.

`costGuide: "city-2014"` ergänzt die 28 Kostenarten aus der vorhandenen Projektreferenz `TAG-GUIDE.md`. Ihre Orientierung stammt vom 01.05.2014; aktuelle Bescheide und Einschränkungen müssen vor Einreichung geprüft werden. `positivliste.example.json` dokumentiert diese Herkunft. Vorhandene private Kostenarten haben Vorrang. Die bisherige Receipt-API, ihr Dateispeicher und `contrib/ag-budget-reporting` bleiben erhalten.

## Öffentliche Summen-API

Standardmäßig ist nichts öffentlich freigegeben. Für die ausdrücklich gewünschte Transparenzansicht kann die private Konfiguration z. B. `publicSummary: { "fund": "groupD", "origin": "https://vwt1812-glitch.github.io" }` enthalten. `GET /api/public/budget?year=2026` liefert dann ausschließlich das konfigurierte Konto mit Jahres-/Monatsbeträgen und Kategoriesummen. Es enthält keine Belegnamen, Nutzer, Bankdaten, Empfänger, internen Konten-IDs oder anderen Gruppenkonten. CORS erlaubt nur den konfigurierten Website-Ursprung; es werden keine Anmeldecookies benötigt. Der Adapter `integrations/stadtrat-budget.mjs` übersetzt das Ergebnis in das vorhandene Schema der Transparenzseite. Die Website-Anbindung liegt separat auf `puh/ag-finance-api` im Repository `stadtrat-transparenz` und bleibt bis zur freigegebenen HTTPS-Bereitstellung deaktiviert. Lokales Loopback ist für Besucher der veröffentlichten Website nicht erreichbar.

Für eine isolierte Prüfung kann mit `PORTAL_BUILD_DIR=test-results/next-build` gebaut und mit `scripts/preview-next.ts` eine ausschließlich synthetische Vorschau auf Port 5011 gestartet werden. Ein solcher Build verändert die laufende Testoberfläche nicht. Bei einer Freigabe den normalen Build erstellen, die echte Testdatenbank vorher mit der SQLite-Backup-API sichern und den geprüften Teststarter neu starten.

## Kompatibilität und offene Erweiterungen

Implementiert sind persönliche Konten mit Admin-/Mitgliedsrolle und Standardgruppierung, gemeinsame Leseeinsicht, persistenter Belegeingang, Mehrfachupload, Stapelzuordnung, Auditlog, lokale PDF-/Bildverarbeitung, Matching-Vorschläge, Teilzahlungen, Sammelerstattungen, CSV-Rückfallimport, regelmäßiges Lesen vorhandener Actual-Umsätze, Receipt-API-Adapter und eine Jahresprüfliste. Geldbeträge sind ganze Centbeträge. Die fünf Monatsanteile betragen 200000, 100000, 100000, 100000 und 36800 Cent; Gemeinschaftsausgaben werden mit demselben Rundungsverfahren wie der bisherige Berichtsdienst 2:1:1:1 verteilt.

Die bisherige Receipt-API, ihr Dateispeicher sowie **alle Dateien unter `contrib/ag-budget-reporting` bleiben unverändert**. Ein bestätigter Beleg kann nach ausdrücklicher lokaler Aktivierung an die bisherige Receipt-API übertragen werden. Das Portal schreibt nie direkt in deren Dateispeicher. Ende-zu-Ende-verschlüsselte Budgets werden von der bestehenden Receipt-API weiterhin abgewiesen.

**Zuordnungen werden zunächst im Portal gespeichert.** Die bestehenden Jahresberichte lesen weiterhin die Kategorien und Positivlisten-Tags aus Actual. Ein Admin kann über `GET /api/actual-plan?transactionId=...` einen geprüften Zuordnungsentwurf abrufen (private Kategorie-IDs erforderlich). Änderungen an Actual-Kategorien und Splits werden noch nicht automatisch geschrieben: Die öffentliche API bietet keinen atomaren Vergleich mit einer erwarteten Transaktionsversion. Ein paralleler Eingriff in Actual könnte sonst überschrieben werden. Entwürfe müssen vorerst in Actual geprüft und übernommen werden. Bestehende Splits und widersprechende Tags stoppen den Entwurf. Die Portal-Prüfliste ersetzt keinen bisherigen Mittelverwendungsnachweis.

Die Jahresprüfung zeigt die tatsächlichen Kontoausgaben getrennt von nach aktueller Positivliste förderfähig bzw. nicht förderfähig zugeordneten Beträgen. Nicht belegte, nicht zugeordnete und eingeschränkt zu prüfende Anteile bleiben unter „Noch zu prüfen“. Diese Summen sind ein Prüfstand, keine abschließende Förderfreigabe. Der unveränderte Altdienst berechnet `agSpentCents` und Restmittel aus allen tatsächlichen Ausgaben; sein Rückzahlungsbetrag darf bei nicht förderfähigen oder ungeklärten Buchungen deshalb nicht ungeprüft als endgültige Förderabrechnung übernommen werden. Diese fachliche Abgrenzung ist ein offener Freigabepunkt.

Offen sind eine gemeinsame OpenID-Anmeldung, strukturierte XRechnungs-/ZUGFeRD-Verarbeitung, Nextcloud-WebDAV, direkte CAMT-Verarbeitung im Portal, dauerhaft gespeicherte Empfänger-Aliase, die sichere automatische Übernahme von Kategorien/Splits und die förderfähige Endabrechnung mit einem realen Testbudget. FinTS bleibt eine spätere Option. Es wurden weder Bankautorisierung noch Produktivimport oder Deployment ausgeführt.

## Architektur und Authentifizierung

Node 24.14+, strikt geprüftes TypeScript, React und SQLite (`node:sqlite`) ohne weiteren Datenbankserver. Der Dienst bleibt außerhalb der Actual-Yarn-Workspaces, damit seine Installation Actuals Abhängigkeiten und Build nicht verändert. Originaldateien liegen als BLOBs zusammen mit Jobs, Sitzungen, Versionsständen und Auditlog in derselben SQLite-Datenbank. Das erleichtert konsistente Sicherungen und verhindert verwaiste Upload-Dateien. Der bestehende Actual-Belegspeicher bleibt für zugeordnete, veröffentlichte Belege erhalten.

Codeprüfung: Actuals `app-account.js` meldet Mehrbenutzerbetrieb bei OpenID; `validate-user.ts` validiert Sitzungen, `app-receipts.ts` prüft Budgetzugriff. Die bisherige gemeinsame Passwortanmeldung liefert keine fünf unterscheidbaren Identitäten. Das Portal benutzt deshalb zunächst eigene, mit scrypt geschützte Passwörter; Actual-Tokens werden nie an den Browser weitergegeben. Eine spätere OpenID-Anbindung soll denselben Identity Provider mit stabilen Subject-IDs nutzen, keine gemeinsam verwendete Actual-Sitzung als persönliche Identität ausgeben.

## Lokal testen

Vom Repository-Hauptverzeichnis:

```powershell
npm --prefix contrib/ag-finance-portal ci
npm --prefix contrib/ag-finance-portal test
npm --prefix contrib/ag-finance-portal run build
```

Für eine ausschließlich simulierte Vorschau im Portal-Verzeichnis:

```powershell
$env:PORTAL_DEMO_DB = 'data/demo.sqlite'
node scripts/demo.ts
$env:PORTAL_DB = 'data/demo.sqlite'
$env:PORTAL_CONFIG = 'config.example.json'
node dist/server.js
```

Öffnen: `http://127.0.0.1:5010`. Die fünf Demo-Konten heißen `Demo 1` bis `Demo 5`, mit `demo-only-password-1` bis `demo-only-password-5`. Diese Zugangsdaten gelten ausschließlich für die explizit erzeugte Testdatenbank; es gibt keine Standardkonten im normalen Betrieb. Das Demo-Skript verweigert vorhandene Datenbanken. Keine bestehende Datenbank für die Demo verwenden.

`node scripts/browser-test.ts` prüft mit installiertem Microsoft Edge einen eigenen temporären Testdienst auf Port 5011: Anmeldung, Upload, Stapelzuordnung, manuelle Rechnungsfelder, Kontoverknüpfung und Jahresprüfung bei 390 und 1280 Pixeln. Screenshots stehen im ignorierten Verzeichnis `test-results`. Der Testdienst verwendet ausschließlich neu erzeugte Beispieldaten.

## Private Einrichtung nach Freigabe

### Getrennte lokale Testinstanz

`node scripts/setup-test-instance.ts` erzeugt unter `data/test-instance` eine **leere** Datenbank, eine eigene Konfiguration und fünf zufällig geschützte Testkonten. Vorhandene Testdaten werden nicht überschrieben. Die privaten Passwörter stehen in `data/test-instance/ZUGANGSDATEN.txt`; der ganze Datenordner ist von Git ausgeschlossen. Die Demo-Passwörter gelten hier nicht.

Nach dem Build startet `./Start-TestInstance.ps1` den Dienst unter `http://127.0.0.1:5010`. Poppler und Tesseract mit `deu`/`eng` müssen verfügbar sein; unter Windows erkennt der Starter auch portable Werkzeuge in `data/test-instance/tools/poppler` und `data/test-instance/tools/tesseract`. Nur das Prozessumfeld wird angepasst. Nach einem Computerneustart den Starter erneut ausführen; Uploads bleiben erhalten. Es wird kein Systemdienst installiert. Der Test ist nur auf diesem Computer erreichbar; Handy-Zugriff benötigt eine gesondert abgesicherte Testbereitstellung.

Die Testkonfiguration enthält `testMode: true` und keine Actual-Verbindung. Diese Kombination wird geprüft. Der Starter deaktiviert Bank-Sync, Actual-Dateibuchung und Receipt-Veröffentlichung. Eigene CSV-Exporte unter **Verwaltung → Sparkassen-Umsätze hochladen** bestätigen, danach Rechnungen im **Belegeingang** hochladen. Erkennung und Zuordnungsvorschläge laufen lokal und müssen geprüft werden. Die Positivliste ist eine Beispielkonfiguration. Fehlende historische Anfangsbestände werden nicht aus Umsatzdateien erfunden.

### Sammelzuschuss und Bankgebühren

Die Förderung läuft **ab Dezember 2026 monatlich weiter**. `grantRecurringFrom: "2026-12"` hält den aktuellen und bereits den folgenden Fördermonat mit jeweils 5.368 EUR und unveränderter Aufteilung bereit. So kann eine Ende November gebuchte Zahlung dem Dezember und eine Ende Dezember gebuchte Zahlung dem Januar zugeordnet werden. Der Folgemonat wird als kommender Fördermonat gekennzeichnet. Maßgeblich ist der Kalendermonat in Europe/Berlin; ein UTC-Container benötigt dafür weder Konfigurationsänderung noch Neustart. Neue Monate erscheinen beim nächsten Aktualisieren der Ansicht. Ein vorhandener expliziter Dezember-Schlüssel bleibt erhalten, damit bestätigte Zuordnungen bestehen bleiben. Bankbuchungsdatum und Fördermonat bleiben getrennt, auch im Jahresbericht: Eine Januar-Vorauszahlung aus Dezember bleibt im tatsächlichen Dezember-Umsatz. Es werden weder Einnahmen erfunden noch Zahlungen allein aufgrund eines Monatsenddatums automatisch zugeordnet. Die rückwirkende Sammelzahlung für Mai bis November 2026 bleibt die einmalige Ausnahme.

**Dezember 2026** ist ein separater Fördermonat mit **5.368 EUR**: Politbande 2.000 EUR, Linke Liste 1.000 EUR, Tierschutzpartei 1.000 EUR, PIRATEN & Humanisten e.V. 1.000 EUR und AG Allgemein 368 EUR. Seine Zahlung wird unabhängig von der Sammelzahlung für Mai bis November ausgewählt und bestätigt. Das Ergänzen eines Förderzeitraums erzeugt weder einen Zahlungseingang noch eine zusätzliche Kontobuchung.

Für Mai bis November 2026 sind sieben Monatszuschüsse à 5.368 EUR vorgesehen: zusammen **37.576 EUR**, davon Politbande 14.000 EUR, Linke Liste 7.000 EUR, Tierschutzpartei 7.000 EUR, PIRATEN & Humanisten e.V. 7.000 EUR und AG Allgemein 2.576 EUR. Unter **Verwaltung → Stadtzuschüsse und Bankgebühren** ordnet ein Admin die tatsächlich importierte Sammelzahlung dem Förderzeitraum zu. Das erzeugt keine weiteren Kontoumsätze; Fördermonate und Buchungsdatum bleiben getrennt. Teilzahlungen sind bis zur erwarteten Gesamtsumme möglich. Ohne Bestätigung wird kein Zuschuss als eingegangen angezeigt. Überschneidende Förderzeiträume, Überzuordnungen und veraltete Bearbeitungsstände werden abgefangen; Änderungen werden protokolliert.

Explizit bezeichnete Kontoführungsgebühren, Kontoentgelte und Entgeltabrechnungen belasten automatisch **AG Allgemein**, auch bei vorhandenen Umsätzen. Admins können weitere Gebühren zuordnen und Fehlerkennungen korrigieren. Es zählen nur tatsächlich gebuchte Beträge; fehlende Monate werden nicht geschätzt. Die Budgetaufteilung zählt Gebühren mit Beleg nur einmal und belastet keine Mitgliedsgruppe. Vor einem Actual-Zuordnungsentwurf müssen Gebührenbeleg und Gebührenregel übereinstimmen. Fehlende Nachweise bleiben sichtbar. Die Förderfähigkeit richtet sich separat nach der privaten Positivliste; die mitgelieferte Gebührenkategorie steht auf **Noch zu prüfen**.

### Produktivkonfiguration

1. `config.example.json` lokal nach `config.json` kopieren. Gruppenschlüssel, IDs, Positivlisten-Tags und Status aus der privaten `ag-budget-reporting/config.cjs` übernehmen. Die Beispiel-Tags sind keine bestätigte Förderliste. Exakt dieselben Schlüssel und dieselbe Reihenfolge der Gruppen verwenden; keine produktive Konfiguration committen.
2. Fünf persönliche Konten mit starken unterschiedlichen Passwörtern anlegen. Das CLI liest das Passwort über stdin, damit es nicht als Prozessargument erscheint: `node src/users.ts add NAME admin|member GRUPPENSCHLÜSSEL`. Mindestens ein Admin ist nötig. Eine sichere lokale Passwortzuführung nutzen und keine Kennwörter in der Shell-Historie speichern. `node src/users.ts list` zeigt die Konten. Rollen und Standardgruppierungen können Admins später im Portal ändern; betroffene Sitzungen werden widerrufen.
3. Optional `actual` in der privaten Konfiguration ergänzen:

```json
{
  "serverURL": "https://actual.example.invalid",
  "budgetId": "PRIVATE_SYNC_ID",
  "accountId": "PRIVATE_ACCOUNT_ID",
  "passwordFile": "/run/secrets/actual_password",
  "tokenFile": "/run/secrets/actual_receipt_token",
  "startDate": "2026-01-01",
  "bankSync": false
}
```

Das Objekt ist der Wert des Felds `actual`. Zusätzlich brauchen die fünf `funds` ihre privaten `categoryId`-Werte für Zuordnungsentwürfe. Geheimnisse ausschließlich als lesbare Secret-Dateien in den Container mounten. Diese Dateien sind nicht Teil des Beispiels und werden nicht angefordert. Für den Receipt-Token ist eine berechtigte Actual-Sitzung nötig; die unveränderte Receipt-API unterstützt hier nicht automatisch die neuen Budget-API-Keys. Ablauf und Widerruf führen zu einem sichtbaren Fehler.

## Sparkassen-Export hochladen und buchen

Unter **Verwaltung → Sparkassen-Umsätze hochladen** kann ein Admin einen CSV- oder PDF-Umsatzexport auswählen. Der Upload allein bucht noch nichts: Die Vorschau trennt neue, bereits vorhandene und zu prüfende Umsätze. **Geprüfte Umsätze buchen** übernimmt die bestätigten Zeilen dauerhaft. Gespeicherte Importe können später wieder geöffnet werden; Originaldatei, Prüfsumme, Entscheidungen und Importschlüssel liegen in derselben gesicherten SQLite-Datenbank wie die Belege.

CSV-CAMT und klassische Sparkassen-CSV-Varianten werden anhand der Spaltennamen erkannt, unabhängig von deren Reihenfolge. Unterstützt sind Semikolon, Tab oder korrekt zitierte Komma-Dateien, UTF-8, Windows-1252 und UTF-16LE. Ein zusätzliches leeres Abschlussfeld in den Umsatzzeilen wird akzeptiert, auch wenn die Kopfzeile keinen abschließenden Trenner enthält; zusätzliche Felder mit Inhalt und fehlende Spalten bleiben Fehler. Deutsche Komma-/Tausenderbeträge werden ohne Fließkomma-Rundung in Cent umgewandelt. Eigene Kontonummer/IBAN, Buchungsdatum, Betrag, Empfänger und Verwendungszweck müssen erkennbar sein. Gemischte Konten, Fremdwährungen und beschädigte Zeilen führen zum Abbruch, bevor etwas gebucht wird. Vorgemerkte Umsätze werden nach der Zeilenprüfung ausgelassen und in der Vorschau mit Anzahl angezeigt. Nach endgültiger Buchung können sie mit einem späteren Export übernommen werden. Eine Datei mit ausschließlich vorgemerkten Umsätzen wird nicht importiert. Die Oberfläche benötigt keine manuelle Auswahl des CSV-Unterformats.

PDFs werden ausschließlich lokal mit Poppler/Tesseract gelesen. Unterstützt werden Umsatzübersichten mit vollständigem Buchungsdatum, eindeutigem Betrag und erkennbarem eigenen Konto. **Jede neue PDF-Zeile muss ausdrücklich geprüft werden.** Nicht eindeutig lesbare oder nicht unterstützte Layouts werden abgewiesen; dann den CSV-Export verwenden. Aus einem unvollständig erkannten PDF wird keine teilweise automatische Buchung erzeugt. Salden und Überträge sind keine Umsatzzeilen. Bank-PDFs gehören in diesen Umsatzupload, Rechnungs-PDFs weiterhin in den Belegeingang.

### Überschneidungen und Wiederholungen

Der Abgleich hängt nicht von Dateiname, Uploadzeitpunkt, Exportreihenfolge oder Zeitraum ab. Verwendet werden das eigene Konto, Buchungsdatum, vorzeichenbehafteter Centbetrag, normalisierte Empfänger-/Verwendungszweckdaten und Gegenkonto; echte eindeutige Bankreferenzen werden berücksichtigt. Ohne Bank-ID werden mehrere identische Zeilen als getrennte Vorkommen gezählt. Zwei tatsächlich gleichlautende Zahlungen am selben Tag bleiben deshalb zwei Zahlungen. Wiederholte vollständige Tages-/Zeitraumexporte erkennen diese Anzahl wieder.

Getestetes Beispiel: Ein erster Export enthält 90 Tage. Der zweite Export eine Woche später enthält 28 Tage, davon 21 schon bekannte und sieben neue. Ergebnis: **21 Duplikate übersprungen, sieben neue Buchungen**, insgesamt 97 statt 118 Umsätze. Derselbe Upload mit anderem Dateinamen bucht ebenfalls nichts erneut. Bei Ausschnitten einzelner identischer Zahlungen ohne Bank-ID lässt sich aus den Daten allein nicht unterscheiden, welche gemeint ist; vollständige Zeitraumexporte verwenden.

Bereits vorhandene manuelle oder direkt synchronisierte Actual-Umsätze werden vor dem Hinzufügen verglichen. Eindeutige Übereinstimmungen werden übernommen. Derselbe Tag/Betrag mit abweichenden Beschreibungen, umbenannten Empfängern oder Unterschieden zwischen PDF und CSV wird zum **Prüffall**: vorhandene Buchung auswählen, ausdrücklich eine weitere eigenständige Zahlung bestätigen oder Zeile überspringen. Unterschiedliche Zahlungen werden nicht allein wegen desselben Betrags zusammengelegt. Vorhandene Kategorien, Splits und Positivlisten-Tags werden durch die Dateibuchung nicht überschrieben.

### Übertragung in Actual ohne direkte Bankanbindung

Eine Enable-Banking-Verbindung ist für diesen Weg nicht nötig. Für die Übertragung in das bereits eingerichtete Actual-Konto werden dessen bestehende API-Verbindung und lokales Secret verwendet. In der privaten `actual`-Konfiguration zusätzlich `statementAccount` auf die im Export angegebene **eigene** IBAN/Kontonummer setzen; dieser Wert wird nicht ins Repository übernommen. Nach Freigabe `PORTAL_ENABLE_FILE_BOOKING=1` aktivieren. Compose liefert den Wert weiterhin mit `0` aus. Ohne aktivierte Verbindung werden die Buchungen im Portal erfasst und als noch nicht nach Actual übertragen angezeigt.

Die Übertragung nutzt Actuals additive `addTransactions`-API nach dem eigenen strikten Abgleich, mit einem stabilen `imported_id` je tatsächlichem Vorkommen. Es wird kein unkontrollierter unscharfer Import auf die Datei angewendet. Vor jedem Hinzufügen werden die aktuellen Actual-Umsätze erneut gelesen; ein inzwischen aufgetauchter unklarer Treffer hält die Übertragung zur Prüfung an. Ein Neustart oder Fehler nach Annahme durch Actual wird anhand des gespeicherten Importschlüssels abgeglichen, bevor eine Buchung erneut angelegt werden könnte. **Ausstehende Übertragung erneut versuchen** setzt den Vorgang fort. Bereits verknüpfte Belege ziehen beim Wechsel von der lokalen Import-ID zur Actual-ID mit um. Auch ein planmäßiger Actual-Leseimport löst solche lokalen Zwischenstände anhand des Importschlüssels auf, damit sie nicht doppelt in den Portal-Summen auftauchen.

Genau eine Portal-Replik verwenden. Der Schutz deckt wiederholte und konkurrierende Uploads in diesem Portal sowie erneut versuchte Übertragungen ab. Unabhängige externe Programme können gleichzeitig eigene Buchungen in Actual erzeugen; da Actual keine serverweite Eindeutigkeitsgarantie für externe Importschlüssel bietet, darf keine zweite unabhängige Datei-Buchungsautomatik parallel laufen. Unklare bestehende Treffer werden nicht durch Änderungen oder Löschungen bereinigt, sondern manuell zugeordnet.

## Direkte Bank-Synchronisation und ältere Rückfalloption

Ohne `actual` findet kein Netzwerkzugriff statt. Mit eingerichteter Konfiguration werden alle sechs Stunden vorhandene Actual-Umsätze gelesen; ein Admin kann diesen Leseimport auch anstoßen. Stabile Actual-Transaktions-IDs dienen als Import-Schlüssel. Wiederholung aktualisiert denselben Datensatz. Änderungen, die bestätigte Belegbeträge unterschreiten, brechen die Importtransaktion ab. Vorhandene Umsätze bleiben bei Fehlern erhalten. Status enthält letzten Erfolg, letzten Versuch und einen Reautorisierungshinweis, wenn die Fehlermeldung darauf deutet; keine feste Bank-Frist wird erfunden.

Der zusätzliche Aufruf von Actuals `runBankSync({accountId})` ist nur aktiv, wenn sowohl `actual.bankSync=true` als auch `PORTAL_ENABLE_BANK_SYNC=1` gesetzt sind. Er verwendet die vorhandene Enable-Banking-Verbindung; das Portal bietet keine Zahlungsfunktion. Die Einrichtung für das Geschäftskonto der Sparkasse Nürnberg und deren Bedingungen müssen separat bestätigt werden. Noch keine tatsächliche Bankverbindung getestet. Die gepinnte API-Version 26.10.0 muss vor Freigabe gegen die tatsächlich eingesetzte Actual-Version getestet werden; es gibt keinen automatischen Produktiv-Versionswechsel.

Die ältere technische CSV-Schnittstelle `/api/import/csv` bleibt für bestehende Integrationen erhalten. Sie wird nicht mehr als Upload in der Oberfläche angeboten und ersetzt den neuen Sparkassen-Import nicht. Ihr altes technisches Schema ist:

```csv
id;date;amountCents;payee;notes;iban
sim-001;2026-12-01;-8490;Beispiel GmbH;Rechnung SIM-12;
```

IDs müssen innerhalb derselben Importquelle stabil sein. Portal-CSV-IDs erhalten `csv:` als Präfix. Sie werden nicht automatisch mit späteren Actual-IDs zusammengeführt und können nicht an die Actual-Receipt-API veröffentlicht werden. Deshalb vor einem Quellenwechsel abgleichen; dieselbe Buchhaltung nicht parallel über beide Wege einlesen. Für produktive CAMT-/CSV-Rückfallimporte bevorzugt Actuals vorhandenen Import verwenden und anschließend dessen IDs ins Portal lesen. Keine automatische Löschung nicht förderfähiger tatsächlicher Umsätze.

## Belege, Matching und Zuordnungen

PDF, PNG und JPEG werden anhand des Dateianfangs geprüft; Dateinamen mit Pfadzeichen, übergroße Dateien und nicht erlaubte Typen werden abgewiesen. SHA-256 verhindert identische Uploads auch bei anderem Dateinamen. Originale bleiben unverändert erhalten. Eine anders gescannte Rechnung hat eine andere Prüfsumme und wird nicht automatisch als identisch gelöscht.

Ein persistenter Job nutzt zuerst `pdftotext`, bei textlosen PDFs `pdftoppm` und Tesseract mit Deutsch/Englisch; Bilder werden direkt lokal erkannt. Kein Beleg wird an externe KI-Dienste übertragen. Maximal 20 PDF-Seiten, begrenzte Prozesslaufzeit und Ausgabemenge; Fehler bleiben sichtbar, nach drei Versuchen ist manuelle Bearbeitung nötig. Die Werkzeuge sind im Dockerfile vorgesehen. Der Worker wurde auf Windows mit einem simulierten Extraktor und in GitHub CI im Linux-Container mit echter Poppler-/Tesseract-Verarbeitung synthetischer Text-PDF-, Scan-PDF- und JPEG-Belege erfolgreich geprüft. Reale Handyfotos und schwierige Scans müssen vor Freigabe zusätzlich getestet werden. Erkennung ist ein Vorschlag, Rechnungsdaten müssen geprüft werden; der Empfänger kann manuell ergänzt werden.

Matching verlangt den exakten negativen Umsatzbetrag gegen den positiven Rechnungsbetrag. Normalisierter Empfänger, Datum, Rechnungsnummer und IBAN erhöhen die Bewertung. Ein hoher eindeutiger Wert wird als Vorschlag gekennzeichnet; die Verknüpfung wird erst durch Bestätigung gespeichert. Mehrdeutige Treffer bleiben offen. Private Auslagen können zunächst ohne Kontoumsatz bleiben. Bei Sammelerstattungen lassen sich mehrere Belege anteilig derselben Zahlung zuweisen; bei Teilzahlungen ein Beleg mehreren Umsätzen. Die Summen dürfen weder Beleg noch Umsatz übersteigen. Förderstatus wird serverseitig aus der Positivlisten-Konfiguration abgeleitet und kann nicht per Browser als förderfähig erzwungen werden.

Uploader bleibt unveränderlich. Ausgabeverantwortung, Art (`personal`, `group`, `general`, `shared`), Kostenträger und Positivlisten-Kategorie sind unabhängig. Allgemeine AG-Ausgaben nutzen den allgemeinen Topf; Gemeinschaftsausgaben werden auf vier Gruppierungen verteilt. Persönliche Auslagen sind noch keine tatsächliche AG-Kontozahlung, solange keine Verknüpfung vorliegt.

Receipt-Veröffentlichung benötigt Adminrechte und zusätzlich `PORTAL_ENABLE_RECEIPT_PUBLISH=1`. Sie ist in Compose aus. Jeder externe Schreibversuch friert den Beleg für weitere Bearbeitung ein. Nach Fehlern kann ein Admin erneut versuchen; bestehende Remote-Dateien werden vor einem weiteren Upload anhand ihrer Prüfsumme verglichen, sodass auch ein Absturz nach dem Upload kein zweites Exemplar erzeugen soll. Diese Logik ist gegen eine simulierte Receipt-API getestet, noch nicht gegen ein verbundenes Testbudget.

## Deployment, Sicherung und Betrieb

Das Portal wurde nach ausdrücklicher Freigabe auf dem Pi bereitgestellt. Anleitung, Kontenverwaltung, SMTP, Sicherung und Rückkehr zur vorherigen Route: [DEPLOYMENT.md](DEPLOYMENT.md). Schutzmaßnahmen, geprüfte Abläufe und verbleibende Grenzen: [SECURITY.md](SECURITY.md). Für andere Installationen zuerst getrennte Testdaten und private Konfiguration verwenden; genau eine Portal-Replik betreiben.

## Prüfprotokoll

Siehe `PROGRESS.md` für Branch-Basis, ausgeführte Prüfungen und noch offene Freigabepunkte. `npm test` arbeitet ausschließlich mit temporären Datenbanken, simulierten Umsätzen und Belegen. Der Test für bestehende Berichte lädt deren unveränderte Berechnungsfunktionen mit einer fiktiven Konfiguration.

## Kontenübersicht und Rechnungszuordnung

Unter „Konten“ stehen das tatsächliche Gesamtkonto und die fünf virtuellen Jahresbudgets. Ein Admin bestätigt dort einmalig den Kontostand vor dem frühesten importierten Umsatz. Bei einem vollständig seit Kontoeröffnung importierten Konto ist dies der Eröffnungssaldo. Ohne diese Bestätigung wird kein vollständiger Bankkontostand behauptet. Der angezeigte Buchungsstand entspricht dem letzten importierten gebuchten Umsatz und ist kein Liveabruf der Bank. Vorgemerkte Umsätze bleiben ausgeschlossen.

Bei jeder Rechnung Kostenart und Budget auswählen und „Kategorie und Budget speichern“ drücken. Die eigene Gruppierung richtet sich nach dem Konto der hochladenden Person. Bis zur Verknüpfung mit einer Zahlung wird der Rechnungsbetrag reserviert; nach der Verknüpfung als bezahlt ausgewiesen. Die verfügbare Summe berücksichtigt beides. Gemeinsame Ausgaben werden 2:1:1:1 verteilt; AG Allgemein bleibt auf das verfügbare Budget begrenzt. Daten und Zuordnung vor Bestätigung des vorgeschlagenen Bankumsatzes prüfen.

Beim Hochladen werden Dateien zunächst nur ausgewählt. Kostenart und Budget festlegen, anschließend „Belege hochladen“ drücken. Bei Fehlern bleiben die betroffenen Dateien ausgewählt; erfolgreich gespeicherte Dateien und erkannte Duplikate werden aus der Auswahl entfernt.

Bei gemeinsam ausgewählten Belegen erscheint die addierte Belegsumme mit passenden freien Bankbuchungen. Die Reihenfolge berücksichtigt Empfänger, Datum, Rechnungsnummer und IBAN aller ausgewählten Rechnungen. Kategorien zuerst speichern, dann unter „Sammelzahlung auswählen“ die tatsächliche Buchung wählen, Differenz prüfen und „Ausgewählte Belege mit Sammelzahlung verknüpfen“ bestätigen. Es gibt keine automatische Verknüpfung. Fehlende Beträge und bereits verknüpfte Belege müssen vorher geklärt werden. Die Sammelzahlung lässt sich auch bestätigen, wenn die einzelnen Belege unterschiedliche Kategorien oder Budgets haben; deren bestehende Zuordnungen bleiben dabei erhalten.

## Fehlerhafte Belegzuordnung korrigieren

Am Beleg oder bei mehreren ausgewählten Belegen „Zuordnung aufheben“ wählen und bestätigen. Das entfernt Kategorie, Budgetreservierung und vorhandene Zahlungsverknüpfungen. Danach neu zuordnen. „Beleg löschen“ verschiebt den Beleg nach Bestätigung in den Papierkorb; Original und Änderungsprotokoll bleiben erhalten. Wiederherstellen bringt den Beleg ohne alte Zuordnungen zurück. Bankumsätze bleiben immer bestehen. Eine bereits verknüpfte Rechnung kann erst nach Aufheben ihrer bisherigen Zuordnung erneut mit einer Zahlung verbunden werden. Eine bloße Kategorie-/Gruppenzuordnung reserviert das Budget; das spätere Verknüpfen mit der Bankzahlung wandelt diese Reservierung in eine Ausgabe um und belastet nicht ein zweites Mal.

Kontoumsätze zeigen verknüpfte Originalrechnungen direkt mit Teilbetrag, Kategorie und Budget. Unter „Konten“ pro virtuellem Konto „Abbuchungen und offene Belege“ öffnen: bezahlt, reserviert, Bankgebühr und Rückzahlung werden einzeln mit Datum und Belegen angezeigt. Gemeinschaftsausgaben erscheinen mit dem jeweiligen Anteil. Die öffentliche Zusammenfassung enthält diese privaten Einzelpositionen nicht.

Bei aktivem städtischem Leitfaden stehen nur ausdrücklich mit „Ja“ oder „Ja, eingeschränkt“ bezeichnete Kostenarten zur Auswahl. Bedingungen werden angezeigt. Gesperrte Altzuordnungen bleiben lesbar, müssen bei einer neuen Zuordnung aber durch eine zugelassene Kostenart ersetzt werden. Die leere Zuschuss-Spalte bei Haushaltsklausur wird nicht als Zustimmung gewertet.

## Kompakte Bedienung und Handyansicht

Belege zeigen zunächst Betrag, Status und Budget. Zum Ändern „Kategorie und Budget bearbeiten“, „Rechnungsdaten und Kontozuordnung“ oder „Korrigieren oder löschen“ öffnen. Neue Belege ohne Zuordnung öffnen den passenden Bereich direkt. Beleg- und Umsatzsuche sowie Statusfilter helfen bei langen Listen. Bei einem Belegfilterwechsel wird die Sammelauswahl zurückgesetzt.

Die Handyansicht verwendet kurze, oben haftende Reiter, große Berührungsflächen und lesbare Eingabefelder. Uploadjahr und abweichende Gruppierung liegen unter „Jahr und Gruppierung anpassen“; Kontostandberechnung und Zuschussverwaltung sind ebenfalls aufklappbar. Die freigegebene öffentliche Installation ist auch vom Telefon über HTTPS erreichbar. Die Browserprüfung nutzt mobile Bildschirmgrößen; ein Test auf einem physischen Telefon steht noch aus.

## Bürokalender

Der Reiter „Bürokalender“ zeigt eine gemeinsame Wochenansicht mit Reservierungen und freien Zeitfenstern. Tag, Startzeit, Endzeit und kurzen Anlass wählen; die Verfügbarkeit erscheint direkt vor dem Speichern. Zeitangaben sind lokale Uhrzeiten in Deutschland (Europe/Berlin), unabhängig von der Zeitzone des Browsers. Reservierungen gelten jeweils für einen Kalendertag; Ende muss nach Beginn liegen. Ein Termin bis 12:00 und der nächste ab 12:00 sind möglich. Bei wiederholten Uhrzeiten an der Winterzeitumstellung gilt die Reservierung für den bezeichneten lokalen Zeitbereich, ohne die doppelte Stunde separat freizugeben.

Alle angemeldeten Mitglieder dürfen lesen und reservieren. Eigene Reservierungen können nach Bestätigung storniert werden; Admins können alle stornieren. Stornierungen bleiben für das Auditlog erhalten. Buchungen und Stornierungen verändern keine Finanzdaten oder virtuellen Konten. Der Kalender ist Teil des SQLite-Snapshots und wird mit den vorhandenen Sicherungen gesichert. Er hat keine Verbindung zu externen Kalenderdiensten.

Die Verfügbarkeit aktualisiert sich alle 30 Sekunden, beim erneuten Aktivieren des Fensters und über „Kalender aktualisieren“. Entscheidend ist immer die erneute Prüfung im serverseitigen `BEGIN IMMEDIATE`: auch gleichzeitige Anfragen über unterschiedliche Datenbankverbindungen können keinen überlappenden Termin anlegen. Ein stabiler Anfrageschlüssel verhindert doppelte Reservierungen bei einem erneut versuchten Speichervorgang. Änderungen an fremden Einträgen werden serverseitig abgelehnt; Stornierungen prüfen zusätzlich die Versionsnummer.

## Chrome nach der Umstellung von Actual

Eine noch registrierte alte Actual-Offline-App kann die neue Portaloberfläche überdecken. Das Portal liefert deshalb unter den früheren Worker-Adressen `/sw.js` und `/service-worker.js` ein Ablöseskript. Es entfernt ausschließlich die Registrierung und lädt die Portaloberfläche. IndexedDB, localStorage und CacheStorage werden nicht gelöscht. Beim direkten Aufruf des Portals werden bekannte rootweite Actual-Worker ebenfalls abgemeldet. CSS und JavaScript erhalten zusätzlich einen Versionshash in ihrer URL; Serverantworten bleiben `no-store`.

Falls Chrome weiterhin die alte Oberfläche zeigt, `https://budget.rpiblog.de/account/portal-update` öffnen. Der Pfad unter `/account/` ist in der tatsächlich installierten bisherigen Actual-Version von der Offline-Navigationsantwort ausgenommen; der neuere `reload-from-server`-Parameter war dort noch nicht vorhanden. Danach gegebenenfalls einmal neu laden. Nicht pauschal „Website-Daten löschen“ verwenden, wenn noch lokale Actual-Budgets gespeichert sind.

## Reihenfolge der Kontoumsätze

Kontoumsätze stehen nach Buchungstag absteigend. Innerhalb eines Buchungstags wird bei Sparkassen-Kartenzahlungen ein eindeutig im Verwendungszweck genanntes `DATUM … UHR` berücksichtigt, einschließlich Sekunden, falls vorhanden. Das ist die Zahlungszeit; sie ersetzt nicht das Buchungsdatum. Bei zeitversetzt gebuchten Zahlungen bleibt auch das Datum dieser Zahlungszeit für die Reihenfolge innerhalb des Buchungstags erhalten. Ohne eindeutige oder gültige Zeitangabe bleibt die Reihenfolge stabil hinter den zeitlich bekannten Umsätzen desselben Tages. Es wird keine Uhrzeit erfunden. Die Anzeige nutzt vorhandene Texte auch bei bereits importierten Buchungen; erneuter Upload ist nicht erforderlich. Beträge, Kontostände und Importschlüssel werden dafür nicht geändert.

## Kompakte Kalenderansicht und klare Rechnungszuordnung

Der Bürokalender zeigt alle sieben Tage in einer kompakten Leiste mit Anzahl vorhandener Reservierungen. Ein ausgewählter Tag zeigt seine Buchungen und freien Zeitfenster; daneben, auf dem Handy darunter, steht das Reservierungsformular. Die Berechtigungen und serverseitige Überschneidungsprüfung bleiben gleich.

Bereits verknüpfte Rechnungen zeigen den gespeicherten Verknüpfungsbetrag und das Buchungsdatum direkt bei Kategorie und Budget. Wiederholt im Dokument vorkommende Briefköpfe im Format „Vorname Nachname | Marke“ werden als Aussteller erkannt, auch ohne GmbH-Zusatz oder Verkäuferbeschriftung. Ein einmaliger oder mehrdeutiger Name wird nicht ungeprüft übernommen. Bereits gespeicherte Zuordnungen werden durch diese verbesserte Erkennung nicht automatisch ersetzt.

## Mehrere Rechnungen in einer PDF

Die Auswertung berücksichtigt PDF-Seitengrenzen und Rechnungsnummern. Fortsetzungsseiten mit derselben Rechnungsnummer gehören zur vorhandenen Rechnung. Unterschiedliche Rechnungen werden als Einzelpositionen mit Nummer, Aussteller, Seiten, Datum und Betrag gespeichert; ihre Beträge ergeben die Gesamtsumme des Belegs. Derselbe Rechnungsbetrag auf zwei verschiedenen Rechnungen wird zweimal gezählt, dieselbe Rechnung auf mehreren Seiten dagegen nur einmal. Die Originaldatei bleibt unverändert erhalten.

Die Übersicht zeigt jede enthaltene Rechnung und die gemeinsame Summe. Unter „Rechnungsdaten und Kontozuordnung“ lassen sich einzelne Beträge prüfen und korrigieren; die Gesamtsumme wird daraus berechnet. Fehlt ein Einzelbetrag, wird keine unvollständige Teilsumme als Gesamtsumme verwendet. Kategorie und Budget gelten für die gesamte PDF. Für unterschiedliche Zuordnungen die Rechnungen getrennt hochladen.

Eine gemeinsame Abbuchung kann mit der Gesamtsumme verknüpft werden. Für getrennte Abbuchungen sind unter „Teilzahlungen / Sammelerstattung aufteilen“ die Einzelbeträge bereits vorbereitet; tatsächliche Umsätze auswählen und ausdrücklich bestätigen. Zahlungsbeträge dürfen zusammen weder den Beleg noch die Bankumsätze übersteigen. Upload-Duplikatschutz und versionsgesicherte Bearbeitung gelten weiterhin. Bestehende veröffentlichte oder verknüpfte Belege werden nicht automatisch neu ausgelesen.

Der Jahresbericht enthält die Einzelrechnungsnummern und Beträge mit Seitenbezug und das vollständige Original. Mehrere Rechnungen auf derselben PDF-Seite oder nicht eindeutig zuordenbare Seiten werden zur manuellen Prüfung zurückgewiesen, soweit die Mehrdeutigkeit aus den Rechnungskennungen erkennbar ist. Eine vollständig automatische Erkennung beliebiger Rechnungslayouts ist nicht gewährleistet.

## Personalzahlungen und Aufwandsentschädigungen

Unter **Kontoumsätze → Ohne neue Rechnung zuordnen** lassen sich tatsächliche Auszahlungen einer Gruppierung mit wiederverwendbarer Vertrags-/Beschlussreferenz und monatlichem Nachweisvermerk zuordnen. Es werden keine Ersatzrechnungen erstellt. Die Förderprüfung bleibt offen; Details zu Voraussetzungen, Grenzen und den geprüften Quellen stehen in [NON_INVOICE.md](NON_INVOICE.md).

## Mitarbeiterzugänge

Admins können unter **Verwaltung → Mitarbeiterzugänge · nur Bürokalender** persönliche Kalenderkonten anlegen und deaktivieren. Diese erhalten keinen privaten Finanzzugriff. Einrichtung, Passwortwechsel und die zwingende Sicherheitssperre vor einer Rückkehr zu älterer Software stehen in [CALENDAR_ACCESS.md](CALENDAR_ACCESS.md).

Stadtrats-/Finanzkonten können unter **Bürokalender → Mitarbeiterzugänge · nur Bürokalender** eigene Mitarbeiterzugänge anlegen, deaktivieren und reaktivieren. Andere Stadtratskonten erhalten keine Verwaltung über diese Zugänge; Admins behalten die Gesamtverwaltung.

Hannah und Ernesto können die Mitarbeiterzugänge der politbande gemeinsam verwalten. Diese ausdrücklich konfigurierte Ausnahme gibt anderen Konten keine zusätzlichen Verwaltungsrechte.

Die WordPress-Einbindung unter [integrations/wordpress](integrations/wordpress/README.md) stellt das öffentliche Gruppenkonto mit Jahresauswahl, Budgetgrafik und Kostenkategorien dar. Der Abruf erfolgt serverseitig ohne Zugangsdaten und verwendet einen begrenzten Zwischenspeicher. Sie ist auf der internen WordPress-Testseite eingerichtet; am öffentlichen Portal ist dafür keine neue Bereitstellung nötig.
