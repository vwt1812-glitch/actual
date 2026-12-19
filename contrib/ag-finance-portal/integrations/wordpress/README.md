# WordPress: Ausgaben nach Kostenkategorien

Die Erweiterung zeigt das bereits öffentlich freigegebene virtuelle Gruppenkonto von PIRATEN & Humanisten e.V. als Jahresübersicht: zugeordnete Zuschüsse, Ausgaben, Reservierungen, verfügbare Mittel, Budgetgrafik und aufklappbare Kostenkategorien. Die Gestaltung nimmt Jahresauswahl und anklickbare Budgetbereiche der [Budgetseite von Nico Semsrott](https://nicosemsrott.eu/de/budget) als Anregung und passt sie an das vorhandene Stadtrat-WordPress-Layout an. Es werden keine fremden Grafiken oder Texte übernommen.

## Installation

Den Ordner `ag-budget-transparency` als ZIP verpacken und in WordPress unter **Plugins → Installieren → Plugin hochladen** installieren und aktivieren. Voraussetzung: WordPress ab 6.4 und PHP ab 7.4. Geprüft wurde PHP 8.3.

In einer Seite im Shortcode-Block `[ag_budget]` einfügen. Optional ein bestimmtes Jahr als Vorauswahl: `[ag_budget year="2026"]`. Die Jahresauswahl bietet 2026 bis zum aktuellen deutschen Kalenderjahr an. Unbekannte oder zukünftige Jahre werden nicht abgefragt. Für die vorhandene Erweiterung **Stadtrat-Transparenz** übernimmt diese Erweiterung automatisch die Ausgabe des bestehenden Shortcodes `[stadtrat_budget]`; der Seiteninhalt muss dafür nicht verändert werden.

Eine bereits in Stadtrat-Transparenz redaktionell gepflegte persönliche Aufwandsentschädigung bleibt getrennt sichtbar. Diese Zahl kommt nicht aus dem Finanzportal. Das monatliche Arbeitsbudget und sämtliche Jahres-/Kategoriesummen stammen aus der API. Der volle Jahreshöchstbetrag wird nicht als bereits eingegangener Zuschuss ausgegeben.

## API und Datenschutz

Fester Endpunkt: `https://budget.rpiblog.de/api/public/budget?year=2026`. Es werden ausschließlich öffentliche Summen gelesen, ohne Benutzerkonto, Passwort, Token oder Portal-Sitzung. Keine Portal-Schreibzugriffe und keine Übernahme interner Konten-IDs, Belege oder Zahlungsempfänger. Die Antwort wird auf das bekannte Schema reduziert und auf Gruppierung, Jahr, Integer-Centbeträge, Kontengleichungen und vollständige Kategoriesumme geprüft. Doppelte Kategorienamen werden centgenau zusammengefasst. Alle API-Texte werden bei der Ausgabe maskiert.

Der Abruf erfolgt serverseitig über die WordPress-HTTP-API: HTTPS mit Zertifikatsprüfung, keine Weiterleitungen, vier Sekunden Zeitlimit, höchstens 64 KiB Antwort. Besucher stellen keine direkten Anfragen an das Finanzportal; eine zusätzliche CORS-Freigabe der WordPress-Domain ist deshalb nicht nötig. Es werden keine neuen externen Skript-, Schrift- oder Diagrammbibliotheken geladen. Jahresauswahl und Kategorien funktionieren ohne JavaScript.

Frische Antworten werden fünf Minuten in WordPress-Transients gehalten. Bei Verbindungsfehlern wird höchstens 24 Stunden der letzte gültige Stand mit ausdrücklicher Warnung gezeigt. Ohne gültigen gespeicherten Stand erscheint eine Fehlermeldung statt erfundener Nullbeträge. Ein Abruf-Lock und eine Fehlerpause begrenzen wiederholte API-Anfragen. Bei zusätzlichem WordPress-/CDN-Ganzseiten-Cache dessen Laufzeit ebenfalls auf höchstens fünf Minuten setzen oder die Budgetseite vom Ganzseiten-Cache ausnehmen.

Die Übersicht stellt den virtuellen Anteil der Gruppierung dar, nicht den Saldo des gesamten AG-Bankkontos. Förderjahr, Zahlungsdatum, Buchungsjahr und Reservierungen bleiben unterscheidbar. Nicht verwendete Jahresmittel werden nicht als Guthaben des Folgejahres dargestellt. Förderfähigkeit wird durch die Veröffentlichung nicht bestätigt.

## Verifikation

`php -l ag-budget-transparency/ag-budget-transparency.php` und `php tests/run.php` prüfen Syntax und elf isolierte Fälle einschließlich Datenschutzprojektion, Centgleichungen, Cachefehlern, Nullbetragsvermeidung, maskierten API-Texten, ungültigen Jahren und Jahreswechsel ohne Mittelübertrag. Der Test lädt weder WordPress noch eine Datenbank und verwendet keine externe Netzwerkverbindung.

Aus dem Portalverzeichnis mit vorhandenem Playwright: `node integrations/wordpress/tests/browser-budget.mjs`. Der Browser prüft die tatsächliche, ausdrücklich freigegebene LAN-Testinstanz gegen die öffentliche API, Tastaturbedienung, Jahresformular, ungültige Jahre, 320/390/768/1440 Pixel sowie Ausgabe ohne JavaScript und ohne Besucheranfragen an das Portal. `WORDPRESS_BUDGET_TEST_URL` darf für den Test nur auf die freigegebene LAN-Adresse oder Loopback zeigen. Es werden keine Seiteninhalte geschrieben.

## Interne Testinstanz und Rückkehr

Eingerichtet auf `http://192.168.178.93:8765/transparenz/`. Dort war bereits die Erweiterung Stadtrat-Transparenz aktiv. Deren Quellen, ursprüngliche Seiteninhalte und redaktionelle Budgetoption wurden nicht überschrieben; die neue Erweiterung ersetzt ausschließlich die Budget-Shortcodeausgabe. Die Aktivierung betraf nur diese LAN-Testinstanz. Am öffentlichen Finanzportal und an der bisherigen Transparenz-Website wurde nichts bereitgestellt.

Vor Aktivierung wurden ursprüngliche Pluginliste, Seiteninhalt und redaktionelle Budgetoption auf dem Pi geschützt unter `/home/lukas/stadtrat-wordpress-test/backups/ag-budget-20261219/wordpress-before.json` abgelegt. Rückkehr: **AG-Budget · öffentliche Transparenz** deaktivieren. Der bisherige Budget-Shortcode des ursprünglichen Plugins übernimmt wieder. Deaktivierung und Entfernen der Erweiterung verändern keine Portal- oder WordPress-Budgetdaten; es werden lediglich die eigenen zeitlich begrenzten Cacheeinträge zurückgelassen.

Die sichtbare Herkunftserklärung erläutert die Mitgliedschaft in der Bunten AG und den geregelten Anteil am gemeinsamen Arbeitsbudget: fünf Stadtratsmitglieder mit monatlich je 1.000 € sowie 368 € für AG Allgemein, insgesamt 5.368 €. Dieser redaktionelle Verteilungshinweis steht direkt über den Kennzahlen. Die individuelle Monatszahl und Jahresbeträge werden weiterhin unverändert aus der API geladen.
