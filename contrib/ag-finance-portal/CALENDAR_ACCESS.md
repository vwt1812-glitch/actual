# Mitarbeiterzugänge für den Bürokalender

## Anlegen

Mit dem persönlichen Stadtrats-/Finanzkonto **Bürokalender → Mitarbeiterzugänge · nur Bürokalender** öffnen. Admins können denselben Bereich auch unter Verwaltung öffnen. Einen persönlichen Benutzernamen und optional eine Adresse für die spätere Passwortwiederherstellung eintragen. Das Portal erzeugt ein zufälliges Startpasswort und zeigt es ausschließlich in der Antwort zur Kontoanlage an. Es wird nicht im Klartext gespeichert oder auditiert. Das Startpasswort vertraulich an genau diese Person übergeben und anschließend ausblenden. Es wird keine automatische Einladungsmail versendet. SMTP muss für E-Mail-Wiederherstellung separat eingerichtet sein.

Beim ersten Anmelden muss die Person ein eigenes Passwort festlegen. Danach startet direkt der Bürokalender. Eine Gruppierung wird dem Kalenderkonto nicht zugewiesen. Es werden bei der Bereitstellung dieser Funktion keine echten Mitarbeiterkonten vorab angelegt.

## Rechte

- Gemeinsamen Kalender, freie Zeiten und Reservierungen ansehen.
- Eigenen Zeitraum reservieren; Überschneidungen bleiben gesperrt.
- Eigene und freigegebene Gruppentermine bearbeiten: Tag, Start-/Endzeit und Anlass ändern oder stornieren. Admins können alle Termine bearbeiten.
- Eigenes Passwort ändern und abmelden.

Private Kontoumsätze, virtuelle Konten, Belege und Downloads, Jahresberichte, Zuordnungen, Bankimporte, Auditlog sowie Benutzerverwaltung sind serverseitig gesperrt. Die Oberfläche lädt ausschließlich eine minimale eigene Benutzerinformation und Kalenderdaten, keinen Finanzdaten-Snapshot. Die bereits bewusst veröffentlichte Budgetzusammenfassung bleibt unabhängig von der Anmeldung öffentlich.

## Deaktivieren und Rollenänderung

Jedes Stadtrats-/Finanzkonto verwaltet die selbst angelegten Mitarbeiterzugänge. Hannah und Ernesto sind ausdrücklich als gemeinsame Verwalter freigegeben: Beide sehen und verwalten auch die vom jeweils anderen angelegten Mitarbeiterzugänge. Andere Konten erhalten diese Freigabe nicht allein durch dieselbe Gruppierung. Admins können alle Zugänge verwalten. Die persönliche Zuordnung wird serverseitig bei der Anlage festgelegt und kann nicht über Formulare oder API-Eingaben auf jemand anderen gesetzt werden. Bereits durch Admins oder lokal angelegte Kalenderkonten bleiben ausschließlich durch Admins verwaltbar. In derselben Verwaltung kann ein eigener Zugang deaktiviert und wieder aktiviert werden. Deaktivieren beendet alle Sitzungen und entfernt bestehende Passwort-Reset-Tokens. Frühere Reservierungen und deren Auditspur bleiben erhalten; nötige Stornierungen nimmt ein Admin vor. Keine Sammelkonten für mehrere Mitarbeiter verwenden.

Bestehende Finanzkonten können in der Rollenverwaltung auf **Mitarbeit · nur Bürokalender** herabgestuft werden. Dabei werden bestehende Sitzungen beendet und die Gruppenzuordnung entfernt. Mindestens ein Admin muss erhalten bleiben. Eine neue Anmeldung mit der Kalenderrolle gewährt auch bei Kenntnis alter Beleg-URLs keinen privaten Finanzzugriff.

Lokale Anlage ist über den getesteten Container ebenfalls möglich: `node src/users.ts add NAME calendar`, Passwort ausschließlich über Standardeingabe. Auch dabei wird der persönliche Passwortwechsel erzwungen. Bei deaktiviertem SMTP kann der Betreiber die bestehende lokale Passwortwiederherstellung für diese Konten verwenden.

## Rückkehr zu älterer Software: zwingende Sicherheitssperre

Ältere Portalversionen kennen die neue Rolle nicht und haben unbekannte Rollen teilweise als Finanzmitglied interpretiert. Daher niemals eine solche Version mit aktiven Kalenderkonten starten. Vorher das aktuelle Portal stoppen und auf dem Pi aus der neuen Version `python3 deploy/disable-calendar-before-rollback.py PFAD_ZUR_AKTUELLEN_SQLITE` ausführen. Das Skript deaktiviert nur Kalenderkonten und entfernt deren Sitzungen und Reset-Tokens; Finanzdaten und andere Rollen bleiben erhalten. Es öffnet ausschließlich eine vorhandene Datenbank und bricht bei Fehlern transaktional ab. Ohne erfolgreiche Sperre darf die ältere Version nicht gestartet werden.

Der vorbereitete automatische Rückfall des Updates führt diese Sperre vor dem Start der Vorgängerversion aus. Nach Wiederherstellung einer rollenbewussten Version können die Konten einzeln wieder aktiviert werden. Die aktuelle Version behandelt unbekannte Rollen ausdrücklich nicht mehr als Finanzmitglieder. Nach einer Wiederherstellung alter Sicherungen dieselbe Kompatibilitätsprüfung durchführen.

Die Freigabe wird ausschließlich in der privaten Betreiberkonfiguration `calendarCoManagers` als Liste disjunkter Gruppen interner Konto-IDs hinterlegt, nicht im Browser. Echte IDs bleiben außerhalb von GitHub. Die Erstellerzuordnung bestehender Mitarbeiterkonten bleibt erhalten; Änderungen durch einen gemeinsamen Verwalter werden mit dessen eigenem Konto auditiert.

## Gruppentermine bearbeiten

Kalendermitarbeiter können die Termine ihres zugeordneten aktiven Stadtratskontos und weiterer zugehöriger Kalender-Mitarbeiter bearbeiten und stornieren. Bei Hannah und Ernesto umfasst die private gemeinsame Freigabe beide Stadtratskonten und deren Mitarbeiter. Die Stadtratskonten können ihre Gruppentermine ebenfalls bearbeiten. Andere Gruppen bleiben geschützt; dieselbe Standardgruppierung allein erteilt keine Freigabe. Kalenderkonten ohne aktive Zuordnung zu einem Finanzmitglied behalten nur die eigenen Termine.

Beim berechtigten Termin **Bearbeiten** wählen, Datum, Uhrzeit oder Anlass ändern und **Änderungen speichern** drücken. **Bearbeitung abbrechen** verwirft den Entwurf. Vergangene Termine können nicht umgeplant werden. Überschneidungen sind gesperrt; bei einer zwischenzeitlichen Änderung Bearbeitung abbrechen und mit aktuellem Termin erneut öffnen. Die ursprüngliche Besitzerzuordnung bleibt erhalten. Der tatsächliche Bearbeiter wird im Auditlog festgehalten. Bei gelöschter Mitarbeiterzuordnung, deaktiviertem beziehungsweise nicht mehr als Finanzmitglied geführtem zugehörigen Stadtratskonto entfällt der zusätzliche Zugriff sofort; eigene Termine bleiben bearbeitbar, solange der Mitarbeiterzugang selbst aktiv ist.

Diese Freigabe erteilt keine Kontenverwaltung: Mitarbeiter dürfen weiterhin keine weiteren Mitarbeiter anlegen, deaktivieren oder aktivieren und keine privaten Finanzdaten abrufen.
