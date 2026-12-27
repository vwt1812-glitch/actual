# Sicherheitsnachprüfung: Ergebnisse und fehlende Nachweise

Stand: 20.12.2026, weitere Prüfung nach dem lokalen Commit `6fafd813`.
Keine Serververbindung, keine Live-Tests, keine E-Mail, keine Bereitstellung. Veröffentlichte Herstellerhinweise wurden ausschließlich gelesen; alle funktionalen Prüfungen liefen lokal mit synthetischen Daten. Der folgende Befund beschreibt den damaligen Prüfstand. Nach anschließender ausdrücklicher Freigabe wurde er lokal behoben; siehe [EMAIL_SECURITY.md](EMAIL_SECURITY.md). Live-Systeme bleiben unverändert.

## Neuer Fund: Mailabhängigkeit und Empfängerprüfung

**Ursprünglicher Fund (mittel): inzwischen lokal behoben, nicht bereitgestellt. Tatsächlicher Mailbetrieb weiterhin unklar.**

Im ursprünglichen Prüfstand verwendeten `package.json:16`, `package-lock.json:872` und die lokale Installation Nodemailer 10.6.3. Die folgenden Herstellerhinweise betreffen diesen Vorzustand; jetzt ist 10.6.8 lokal installiert:

- [GHSA-2rr7-3r8j-j22f](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-2rr7-3r8j-j22f), veröffentlicht 13.12.2026: abweichende Empfängerinterpretation, Herstellerbewertung hoch, behoben in 10.6.7. Die dort beschriebene Form mit Leerraum und zweitem `@` wird von unserer strengeren Prüfung zurückgewiesen; die dort nötige Domain-Suffix-Freigabe verwendet das Portal nicht. Deshalb kein Nachweis einer entsprechenden Kontoübernahme im Portal.
- [GHSA-f2c2-38w6-2hm2](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-f2c2-38w6-2hm2), veröffentlicht 19.12.2026: fehlerhafte Umwandlung bestimmter Unicode-Domains, behoben in 10.6.8. **Lokal nachvollzogen:** Eine ausschließlich synthetische, ungewöhnliche Adresse passiert denselben regulären Ausdruck wie in `src/server.ts:537`; Nodemailer erzeugt daraus eine abweichende Empfängeradresse. Eine normale synthetische Adresse bleibt unverändert. Zusätzlich über die tatsächlichen API-Wege auf Loopback bestätigt: Mitarbeiteranlage akzeptiert die Adresse, speichert sie und gibt sie beim Reset an den abgefangenen Mailversand weiter. Kein DNS-Aufruf, SMTP-Verbindungsaufbau oder Versand: ausschließlich `streamTransport` im Arbeitsspeicher beziehungsweise ein Versand-Stub.
- [GHSA-wwx8-gmvg-m95h](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-wwx8-gmvg-m95h), veröffentlicht 19.12.2026: weiterer Adressparserfehler, ebenfalls behoben in 10.6.8. Versionsbetroffenheit bestätigt, keine zusätzliche Ausnutzung behauptet.

Im ursprünglichen Prüfstand reichte die Resetmail die hinterlegte Adresse unverändert weiter (`src/mail.ts:50` des Vorzustands). Es gibt keine öffentliche freie Registrierung; Finanzmitglieder können Mitarbeiterkonten anlegen, bestehende Finanzkonten lassen sich darüber nicht übernehmen. Ob SMTP aktuell überhaupt aktiv ist und welche Adressen tatsächlich hinterlegt sind, wurde nicht am laufenden System geprüft. Keine echten Adressen oder Zugangsdaten für die lokale Reproduktion verwendet.

**Lösung vor SMTP-Aktivierung beziehungsweise nächstem freigegebenen Update:** Nodemailer auf eine für die betreffenden Hinweise gepatchte Version aktualisieren, mindestens 10.6.8 für diese drei Hinweise. Adressen eindeutig validieren und normalisieren, mehrdeutige oder unzulässige Domainzeichen zurückweisen und die tatsächlich verwendete Empfängeradresse lokal prüfen. Ein pauschaler erfolgreicher Build ersetzt diesen Test nicht. Diese Korrektur ist inzwischen lokal implementiert und gezielt getestet; Einzelheiten in [EMAIL_SECURITY.md](EMAIL_SECURITY.md). Der ursprüngliche Befund bleibt zur Nachvollziehbarkeit dokumentiert.

## Weitere lokal geklärte Teilfragen

| Bereich                           | Ergebnis                                              | Nachweis und Grenze                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mail-TLS und Dateizugriff         | ok im lokalen Code                                    | Mit abgefangenem Transportaufruf für Port 465 und 587 geprüft: verpflichtendes TLS, Zertifikatsprüfung, mindestens TLS 1.2, kein Datei-/URL-Zugriff, nur Textnachricht. `src/mail.ts:33`. Kein echter SMTP-Server kontaktiert.                                                                                                                                                                                                        |
| React-Server-Components-Meldungen | für das Portal nicht zutreffend                       | Die betroffenen `react-server-dom-*`-Pakete und entsprechenden Frameworks fehlen im Portal-Lockfile. `build.mjs:5` erstellt eine Browseranwendung; kein RSC-Plugin. Laut [React-Herstellerhinweis](https://github.com/react/react/security/advisories/GHSA-xqc2-xf4c-x3h3) ist diese Architektur von dieser konkreten Meldung nicht betroffen. Keine allgemeine Entwarnung für alle React-Versionen oder das gesamte Actual-Monorepo. |
| Fehlgeschlagene Alarmzustellung   | ok im lokalen Code                                    | Ein synthetisch fehlschlagender Alarmempfänger lässt das Ereignis gespeichert und meldet nur den festen Fehlernamen; der Inhalt der Ausnahme erscheint nicht im Protokoll. Externe Zustellung weiterhin unklar. `src/security-events.ts:84`.                                                                                                                                                                                          |
| Ältere HTTPS-Konfiguration        | Schutzregeln vorhanden, Betrieb unklar                | Lokale Kopie vom 12.12.2026: HTTPS-Weiterleitung und Zertifikatspfade in `secrets/production-setup/budget-portal.conf:15`, `:27`; vertrauenswürdige Quellheader werden in `ag-finance-proxy.conf:4` überschrieben. Eingebundene TLS-Optionsdatei fehlt; Konfiguration nicht mit lokalem nginx ausführbar geprüft.                                                                                                                     |
| SSH-Tunnel und Sicherungsannahme  | Einrichtungsskripte begrenzen Zugänge, Betrieb unklar | `secrets/production-setup/prepare-vps-tunnel.sh:6`, `:10` beschränken Tunnel und Listener, verbieten Passwortanmeldung; `prepare-backup-receiver.sh:7`, `:10` erzwingen den Sicherungsannahmebefehl. Das sind Einrichtungsvorgaben, kein Beleg der heutigen wirksamen SSH-Konfiguration. Keines dieser Skripte ausgeführt.                                                                                                            |
| Alter npm-Bericht                 | historischer Nachweis vorhanden                       | `test-results/security-audit-production-20261214.json:1` meldet damals keine Funde bei 45 Produktionspaketen. Das aktuelle Lockfile enthält ebenfalls 45 Produktionspakete; gleiche Anzahl beweist weder Versionsgleichheit noch heutige Sicherheit. Die danach veröffentlichten Hinweise zeigen, warum der alte Bericht nicht genügt.                                                                                                |

Lokale Testergebnisse ohne sensible Inhalte: `test-results/security-followup-local.json`. PHP, nginx und Docker waren in dieser Sitzung nicht als lokale ausführbare Programme verfügbar; keine Installation und keine entfernte Ersatzprüfung.

## Was konkret noch fehlt

Es genügen vertraulich lokal bereitgestellte Kopien beziehungsweise bereinigte Auszüge mit **Erstellungsdatum und Herkunft**. Nichts davon muss öffentlich oder in Git abgelegt werden. Eine ältere Kopie bestätigt nur ihren damaligen Stand. Falls ein Dienst noch nicht eingerichtet ist, reicht zunächst diese Angabe; dessen Funktionsfähigkeit bleibt dann offen.

### 1. HTTPS-Server, Pi und tatsächlich laufende Container — höchste Priorität

- Aktuelle Sitekonfiguration für `budget.rpiblog.de`, alle dafür relevanten nginx-Includes und die eingebundene TLS-Optionsdatei. Besonders `/etc/nginx/sites-enabled/...`, `/etc/nginx/snippets/ag-finance-proxy.conf`, Auth-/Public-Limit-Dateien und `/etc/letsencrypt/options-ssl-nginx.conf`. Bei anderen Include-Pfaden deren entsprechende Dateien.
- Öffentliches Zertifikat oder Angaben zu Hostnamen, Aussteller und Gültigkeitszeitraum. **Kein privater Zertifikatsschlüssel, kein ACME-Kontenschlüssel.** Keine Netzwerkprüfung oder Schlüsselprüfung anfordern.
- Tatsächlich verwendete Compose-Datei einschließlich Overrides und eine begrenzte Laufzeitübersicht: Image-ID/Digest und Quellstand; Portbindungen, Mount-Ziele, Benutzer, Read-only-Status, Speicher-/CPU-/PID-Grenzen, verworfene Capabilities, Sicherheitsoptionen und Netze. **Kein ungefiltertes `docker inspect` oder Environment-Dump**, da diese Zugangsdaten enthalten können.
- Nur folgende unkritische Laufzeitwerte: `NODE_ENV`, `PORTAL_ORIGIN`, `PORTAL_HOST`, `PORTAL_TRUSTED_PROXIES`, `PORTAL_OCR_URL`, `PORTAL_ENABLE_BANK_SYNC`, `PORTAL_ENABLE_RECEIPT_PUBLISH`; bei `PORTAL_SMTP_CONFIG` genügt „gesetzt/nicht gesetzt“ oder der Dateipfad. Keine kompletten `.env`-Dateien.
- Aktuelle Firewall-/Portfreigaben und Reverse-Proxy-/Tunnelzuordnung; SSH-Konfiguration samt relevanten Includes und Optionen der zwei eingeschränkten Systemkonten, mit Schlüsselmaterial entfernt. Keine privaten SSH-Schlüssel, keine Passwörter. Aktueller Tunnel-Service und Sicherungs-Service/Timer, bereinigt um etwaige Secrets.

Damit lassen sich Punkte 4, Teile von 12/14/15/20 und die Betriebsanteile von 26 lokal weiter bewerten. Der tatsächliche Netzwerkzustand bleibt ohne separaten Betriebsnachweis begrenzt beurteilbar.

### 2. WordPress-Konfiguration und Komponenten

- Angabe, welche WordPress-Adresse später öffentlich sein soll und ob die bisherige Instanz auf Port 8765 ausschließlich intern erreichbar bleibt.
- Versionsliste von WordPress und PHP sowie **aller** Plugins und Themes: Name, Version, aktiv/inaktiv, automatische Updates; auch MU-Plugins und Drop-ins wie `object-cache.php`/`advanced-cache.php` berücksichtigen.
- Lokale Quellen des bisher verwendeten Stadtrat-Transparenz-Plugins, des aktiven Themes/Child-Themes und sonstiger eigener Erweiterungen. Vorhanden ist nur unsere neue Erweiterung unter `integrations/wordpress/ag-budget-transparency/`. Für eine umfassende Codeprüfung fehlen auch die übrigen tatsächlich eingesetzten Komponenten beziehungsweise eindeutig zuordenbare Originalpakete.
- Nur die relevanten bereinigten WordPress-Einstellungen: `WP_DEBUG`, `WP_DEBUG_DISPLAY`, `WP_DEBUG_LOG`, `FORCE_SSL_ADMIN`, `DISALLOW_FILE_EDIT`, `DISALLOW_FILE_MODS`, `WP_HOME`, `WP_SITEURL`, HTTPS-Erkennung hinter einem Proxy und zugehörige Webserverregeln. **Keine vollständige `wp-config.php`: Datenbankpasswort, Auth-Schlüssel und Salts entfernen.**
- Angabe zu Registrierung, Administratorrollen und zusätzlichem Login-Schutz; bloße Anzahlen/Rollen genügen, keine Benutzerdatenbank oder Passwort-Hashes. Für die isolierten PHP-Tests außerdem eine lokale PHP-Laufzeit in passender Version.

Damit lassen sich Punkte 20 und 26 weiter klären. Der bestehende WordPress-Browsertest greift auf eine LAN-Seite zu und wurde ausdrücklich nicht erneut ausgeführt.

### 3. Aktuelle Schwachstellen- und Versionsnachweise

- Aktueller Audit-Bericht für die tatsächlich eingesetzten npm-Abhängigkeiten, mit Zeitpunkt und Bezug zum zugehörigen Lockfile/Release. Zusätzlich eine Softwarestückliste beziehungsweise Paket-/Versionsliste der tatsächlichen Portal- und OCR-Abbilder, nicht nur des Buildrechners.
- Versionen/Paketstände von Betriebssystem, Kernel, nginx, OpenSSL, OpenSSH, Docker, Node, PHP, Poppler und Tesseract sowie bekannte verfügbare Sicherheitsupdates. Keine Shell-Historie oder Zugangsdaten erforderlich.
- Ein aktueller Bericht zu WordPress-Kern, Plugins und Themes. Installierte Versionen und Aktualisierungszeitpunkt müssen zum untersuchten Stand passen.

Die reine Suche in ausgewählten Herstellerhinweisen ist **kein vollständiger automatischer Abgleich aller 45 Produktionspakete**, Betriebssystempakete oder WordPress-Komponenten. Der konkrete Nodemailer-Teilfund von Punkt 21 ist lokal behoben; der vollständige Abgleich bleibt unklar.

### 4. Vollständige Git-Historie

- Ein **offline bereitgestelltes vollständiges Git-Bundle** des Forks mit allen relevanten Branches und Tags aus einem vollständigen Repository, oder eine vollständige lokale Objekt-Datenbank. Ein ZIP des aktuellen Quellstands und ein Bundle aus demselben unvollständigen Teilklon reichen nicht.
- Falls verwendet: dazugehörige Git-LFS-Inhalte und relevante weitere Referenzen. Welche Referenzen und alten Branches fehlen beziehungsweise gelöscht wurden, angeben; ein `--all`-Bundle kann bereits gelöschte oder unerreichbare Objekte nicht automatisch rekonstruieren.
- Keine Git-Zugangsdaten, keine globale Git-Konfiguration, keine PATs. Das Bundle selbst kann historische Geheimnisse enthalten und muss daher privat behandelt werden.

Punkt 24 bleibt offen: 68.328 referenzierte Objekte fehlen; bisheriger Scan deckt nur vorhandene Textobjekte und ausgewählte Muster ab. Kein automatisches Nachladen gestartet.

### 5. Schlüsselverwendung und Startzugänge

- Nur eine Bestätigung, ob alle sechs ursprünglichen Startpasswörter durch persönliche Passwörter ersetzt wurden und wann. Eine Rollen-/Statusübersicht ohne Namen, Passwörter, Hashes oder Tokens genügt.
- Angabe, welche administrativen Schlüssel/SMTP-Zugänge noch aktiv sind, ob jemals eine versehentliche Veröffentlichung bekannt war und wann sie gegebenenfalls widerrufen/ersetzt wurden. Keine Schlüsselwerte übermitteln.
- Für den Sicherungsschlüssel: nur Bestätigung einer geschützten getrennten Wiederherstellungskopie und das Datum einer erfolgreichen Wiederherstellungsprüfung. **Nicht den Schlüssel schicken und ihn nicht ohne Anlass ersetzen**; sonst könnten alte Sicherungen unbrauchbar werden.

Punkt 25 bleibt unklar. Ohne bestätigten Leak besteht kein Grund, vorhandene Wiederherstellungsmittel im Rahmen dieser Prüfung zu löschen.

### 6. Alarmzustellung, Mail und Sicherungen

- Name des eingesetzten Überwachungsdienstes, bereinigte Filter-/Weiterleitungsregeln für `portal.security-alert` und Nachweis einer zugestellten synthetischen Testmeldung mit Zeitpunkt. Personen, Adressen und Tokens können geschwärzt werden. Falls keine Überwachung eingerichtet ist, ausdrücklich so angeben.
- Für SMTP zunächst nur „aktiv/nicht aktiv“, Port, TLS-Modus und verwendete Mailbibliotheksversion. Keine SMTP-Zugangsdaten. Ein echter Versandtest erfolgt in dieser Aufgabe nicht.
- Letzter erfolgreicher Sicherungs- und Wiederherstellungsnachweis mit Zeitpunkt und Integritätsstatus, keine Datenbank, Belegdateien, entschlüsselte Sicherung oder Passphrase erforderlich.

Punkt 8 bleibt hinsichtlich tatsächlicher Alarmzustellung offen. Die lokale Funktion wurde weiter geprüft; das ersetzt keinen Betriebsnachweis.

## Sinnvolle Reihenfolge für die Bereitstellung der Nachweise

Zuerst aktuelle bereinigte HTTPS-/Containerkonfigurationen und WordPress-Versions-/Einstellungsliste. Danach aktuelle Audit-/Paketberichte. Anschließend vollständige Git-Historie und die bloßen Statusbestätigungen zu Alarmen, Startpasswörtern und Sicherungen. Wenn solche Kopien noch nicht vorliegen, wird in dieser Aufgabe nichts vom Server abgeholt und keine Konfiguration verändert.

## Aktualisierter Betriebsnachweis · 27.12.2026

Nach zwischenzeitlich gesondert freigegebenem Portal-Rollout und anschließender ausdrücklicher SSH-Freigabe wurden die entsprechenden Betriebsfragen weiter geprüft. Der SSH-Passwortanmeldungsfund auf dem HTTPS-Server ist behoben: Schlüsselanmeldung einschließlich bisherigem Root-Schlüssel vor/nach Änderung bestätigt, native Syntax-/24 Benutzer-/Adressprüfungen erfolgreich, wirksame Beschränkungen und öffentliche Schlüsseldateien der Tunnel-/Sicherungskonten unverändert. Temporärer automatischer Rückfall vor Aktivierung eingerichtet und erst nach neuen erfolgreichen Verbindungen gestoppt; manueller Rückfall privat vorbereitet. Provider-Rettungskonsole nicht geprüft. Externe Alarmzustellung, SMTP, umfassender Paket-/Historienabgleich und die übrigen zuvor offenen Punkte bleiben dadurch nicht nachgewiesen. Aktuelle Details in DEPLOYMENT.md; ältere Abschnitte dokumentieren den jeweiligen damaligen Prüfstand.
