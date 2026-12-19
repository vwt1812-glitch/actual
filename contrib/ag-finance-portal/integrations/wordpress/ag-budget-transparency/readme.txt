=== AG-Budget · öffentliche Transparenz ===
Requires at least: 6.4
Requires PHP: 7.4
Stable tag: 1.0.1
License: MIT

Jahresbudget, verfügbare Mittel und Ausgaben nach Kostenkategorien aus der öffentlichen AG-Finanzportal-API.

== Installation ==
1. ZIP über Plugins > Installieren > Plugin hochladen installieren und aktivieren.
2. Shortcode [ag_budget] verwenden. Optional: [ag_budget year="2026"].
3. Ein vorhandener Shortcode [stadtrat_budget] der Erweiterung Stadtrat-Transparenz verwendet automatisch die neue Darstellung.

== Datenquelle ==
Der WordPress-Server fragt ausschließlich https://budget.rpiblog.de/api/public/budget per HTTPS ab.
Es werden keine Zugangsdaten verwendet und keine Belege oder Zahlungsempfänger veröffentlicht.
Die Antwort wird fünf Minuten zwischengespeichert. Bei Ausfall wird ein gültiger gespeicherter Stand mit Warnung höchstens 24 Stunden gezeigt.
Besucher stellen keine direkten Anfragen an den Finanzportal-Server. Es werden keine zusätzlichen externen Skripte oder Schriftarten geladen.

== Rückkehr ==
Deaktivieren stellt die vorherige Shortcodeausgabe wieder her. WordPress-Seiten, Budgetdaten und Portalbuchungen bleiben erhalten.

== Changelog ==
= 1.0.1 =
Sichtbare Erklärung der Bunten AG und ihres geregelten Budgets: 1.000 Euro monatlich je Stadtratsmitglied und 368 Euro für AG Allgemein.
= 1.0.0 =
Erste Version: Jahresauswahl, Budgetgrafik, Kategoriesummen und Fehlerbehandlung.
