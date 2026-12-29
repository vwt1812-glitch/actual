# Handyfotos und Pfandrückzahlungen

## Fotos auslesen

JPEG-Fotos werden für die lokale Texterkennung anhand der EXIF-Ausrichtung gedreht beziehungsweise gespiegelt und auf eine begrenzte Arbeitsgröße gerendert. Das geschieht mit dem bereits vorhandenen Cairo-PDF-Werkzeug; es gibt keinen externen OCR-Dienst und keine neue Bildbibliothek. Die Originaldatei bleibt unverändert. Beschädigte JPEG-Köpfe und übergroße Bilddimensionen werden vor dem Decoder abgewiesen. Ein zweiter, begrenzter Tesseract-Lauf mit anderer Seiteneinteilung und adaptiver Schwellwertbildung hilft bei Schatten und ausgelassenen Betragsspalten. Bestehende Prozess-, Speicher-, Ausgabe- und Zeitgrenzen bleiben aktiv.

Die Auswertung berücksichtigt Kassenbon-Summen, belegbare Bruttosummen aus einer Steuerübersicht und ausgeschriebenes Rückgeld. Ein gegebenes Bargeld wird nicht als Rechnungsbetrag übernommen, wenn die eigentliche Summe fehlt. Deutsche Datumsangaben mit Schrägstrichen sowie beschriftete kurze Kassendaten werden erkannt. IBAN-Vorschläge benötigen ein bekanntes Länderformat und passende Prüfziffern. Fehlerhafte oder abgeschnittene Fotos können weiterhin eine manuelle Prüfung benötigen. Erkennungsergebnisse sind Vorschläge; Bankumsätze werden dadurch nicht automatisch verknüpft oder verändert.

## Pfand erfassen und zurückzahlen

1. Bei den Rechnungsdaten **Enthaltenes Pfand in Cent** prüfen und speichern. Es ist ein Teil des unveränderten Gesamtbetrags. Unvollständige oder widersprüchliche Pfandzeilen erzeugen keinen automatisch geschätzten Teilbetrag.
2. Die Rechnung vollständig mit der tatsächlichen Auszahlung verknüpfen. Erst dann ist die Pfandrückzahlung zuordenbar; offene Ansprüche sind unter **Konten → Pfand und Rückzahlungen** sichtbar.
3. Nach einer tatsächlichen Überweisung auf das AG-Konto den Bankumsatz importieren. Für die eigenen Belege die zurückgezahlten Teilbeträge und den Zahlungseingang auswählen. Mehrere Belege dürfen gemeinsam zurückgezahlt werden. Ihre Summe muss exakt dem gesamten ausgewählten Zahlungseingang entsprechen.
4. Die Buchung bestätigt die Rückzahlung, vermindert die Ausgabe im ursprünglichen Budget und lässt Originalrechnung und ursprüngliche Auszahlung erhalten. Vorherige Teilrückzahlungen begrenzen den verbleibenden Anspruch. Es entstehen keine neuen Bankumsätze und kein zusätzlicher Stadtzuschuss.

Mitglieder können nur Rückzahlungen für eigene Belege erfassen; Admins können alle verwalten. Gemeinsame Leseeinsicht bleibt erhalten, Kalenderkonten haben keinen Zugriff. Zugeordnete Zuschüsse, bereits verwendete Zahlungseingänge und Überzahlungen sind gesperrt. Änderungen an Pfand, Betrag, Budgetzuordnung oder zugrunde liegender Auszahlung sowie Löschen eines Belegs verlangen zunächst das ausdrückliche Aufheben zugehöriger Rückzahlungen. Falsche Pfandzuordnungen lassen sich mit Versionsprüfung aufheben; der echte Bankumsatz bleibt bestehen und wird wieder unzugeordnet angezeigt.

## Jahreswechsel und Bericht

Die Gutschrift folgt dem ursprünglichen Ausgabenjahr, Budget und gegebenenfalls den Gemeinschaftsanteilen. Geld für eine Ausgabe von 2026, das erst 2027 zurückkommt, erhöht deshalb nicht das frei verfügbare Jahresbudget 2027. Die Bankbuchung behält ihr tatsächliches Datum. Der Jahresbericht führt Pfandansprüche, offene Beträge und tatsächliche Rückzahlungen mit ursprünglichen Budgetjahren separat auf und enthält zugehörige Originalbelege, auch bei einer Rückzahlung im Folgejahr. Die Rückzahlung verändert keine Förderfreigabe; Kategorie und Prüfstatus folgen der ursprünglichen Ausgabe.

Gespeicherte Rückzahlungen liegen als finanzielle Metadaten unter `deposit-refund:` in SQLite und werden vom Finanzdaten-Prüfmanifest und den bestehenden Sicherungen erfasst. Eine ältere Portalversion darf nach Erfassung solcher Rückzahlungen nicht regulär weiterverwendet werden, da sie die Gutschriften nicht kennt. Keine alte Datenbank zur Rückkehr auf eine Softwareversion zurückspielen.
