# Container-Sicherheitsupdate

**Betriebsstand 28.12.2026:** Nach ausdrücklicher Freigabe ist der geprüfte ARM64-Kandidat zusammen mit der Sortierkorrektur als `20261228-package-sort-1` im Finanzportal aktiv, Source `b0e5ad42`. Das übertragene Image wurde über seine Archivprüfsumme verifiziert; Quellen und gebündelte Oberfläche stimmen mit dem geprüften Stand überein. Paketprüfung, native PDF-/OCR-Verarbeitung und 17 Regressionstests bestanden vor der Umschaltung auf dem Pi ohne Produktionsdaten oder Netzwerk. Sicherungen vor und nach dem Wechsel erfolgreich; Finanzdaten, Originaldateien, Verknüpfungen, Konten und Kalender unverändert bestätigt. HTTPS liefert den exakten Build, beide Dienste sind gesund. Wirksame Kernelgrenzen: 768/512 MiB RAM, jeweils ohne Swap. Einzelheiten und vorbereiteter Rückfall: [DEPLOYMENT.md](DEPLOYMENT.md).

Die folgenden Abschnitte dokumentieren die zuvor getrennt abgeschlossene lokale Vorbereitung und ihre damaligen Grenzen. Node bleibt auf der bereits geprüften Linie 24.24.0 mit gepinntem Basis-Digest; die Debian-Pakete werden im eigenen Basisstadium aktualisiert. Der getrennte Poppler-Herstellerfund bleibt mit Cairo-Gegenmaßnahme offen; das Update ist keine pauschale Sicherheitsfreigabe.

## Änderung

`Dockerfile` verwendet ein gemeinsames `patched-base` für Build und Laufzeit. Dieser Schritt aktualisiert Paketlisten und **bereits installierte** Pakete, installiert die PDF-/OCR-Werkzeuge und prüft anschließend verbindlich die Mindeststände. Ein bloßes Installieren der OCR-Pakete hatte zuvor ältere Basisbibliotheken nicht zuverlässig ersetzt. Compiler und Entwicklungsabhängigkeiten bleiben in getrennten Buildstadien; das Laufzeitimage erhält nur Produktionsabhängigkeiten. Die nicht privilegierte Ausführung und die bestehenden Compose-Schutzregeln bleiben erhalten.

`deploy/container-package-minimums.json` hält die sieben geprüften Bookworm-Quellpaketgruppen fest. `scripts/check-container-packages.ts` liest die tatsächlichen Debian-Quellversionen aller installierten Binärpakete und verwendet `dpkg --compare-versions`, einschließlich Epoch-/Backport-Semantik. Fehlende Gruppen, veraltete einzelne Binärpakete, unvollständige Metadaten oder eine andere Distribution lassen den Build scheitern. Die Liste ist ein überprüfbarer Mindeststand, kein Ersatz für zukünftige Sicherheitsabgleiche.

| Gruppe     | Verbindlicher Mindeststand |
| ---------- | -------------------------- |
| util-linux | 2.38.1-5+deb12u4           |
| glibc      | 2.36-9+deb12u15            |
| expat      | 2.5.0-1+deb12u6            |
| pam        | 1.5.2-6+deb12u3            |
| libzstd    | 1.5.4+dfsg2-5+deb12u1      |
| shadow     | 1:4.13.1+dfsg1-0+deb12u1   |
| zlib       | 1:1.2.13.dfsg-1+deb12u1    |

Der bekannte ungepatchte Poppler-Splash-Fund bleibt getrennt davon bestehen. Der Anwendungspfad verwendet weiterhin Cairo. Auch der synthetische PDF-/Bildtest erzeugt seine Bilder jetzt mit `pdftocairo`, prüft zusätzlich PNG, Brutto statt Netto und zwei Rechnungen in einer gemeinsamen PDF. Originalbelege werden für diese Prüfungen nicht benötigt.

## Lokale Builds reproduzieren

Eine lokale Linux-Docker-Engine verwenden; vorab Docker-Kontext/`DOCKER_HOST` prüfen und keinen Produktionsdaemon auswählen. Vom Portalverzeichnis aus, für die gewünschte Architektur (hier ARM64):

```sh
docker build --pull --no-cache --platform linux/arm64 \
  --build-arg DEBIAN_SECURITY_REFRESH="$(date -u +%F)" \
  --target build -t ag-finance-portal:security-tests-arm64 .
docker build --platform linux/arm64 --target runtime \
  -t ag-finance-portal:security-candidate-arm64 .
```

Das zweite Kommando darf die **soeben frisch gebauten** Stufen wiederverwenden. Bei späteren Sicherheitsprüfungen erneut ohne Cache bauen; eine unveränderte Dockerfile-Zeile oder ein unveränderter gepinnter Basis-Digest löst nicht automatisch einen neuen Paketabruf aus. `DEBIAN_SECURITY_REFRESH` ermöglicht außerdem einen gezielten neuen Paket-Layer; Datum allein aktualisiert keine bereits laufenden Container.

Die Paketprüfung lässt sich am fertigen Image wiederholen:

```sh
docker run --rm --platform linux/arm64 --network none --read-only \
  --entrypoint node ag-finance-portal:security-candidate-arm64 \
  /usr/local/share/ag-finance-portal/check-container-packages.ts \
  /usr/local/share/ag-finance-portal/container-package-minimums.json
```

Die Anwendungstests werden im `build`-Image mit `node --test --test-concurrency=1 tests/*.test.ts` ausgeführt. Nur für die beiden bestehenden Jahresbericht-Kompatibilitätstests müssen die Quellcodedateien `contrib/ag-budget-reporting/funding-model.cjs` und `report.cjs` schreibgeschützt als `/ag-budget-reporting/` verfügbar sein. Keine private Konfiguration oder vollständigen Datenverzeichnisse mounten. Temporäre schreibbare Bereiche `/tmp` und `/app/test-results` reichen für die synthetischen Testdaten.

Native Verarbeitung im fertigen Laufzeitimage:

```sh
docker run --rm --platform linux/arm64 --network none --read-only \
  --cap-drop ALL --security-opt no-new-privileges:true \
  --memory 512m --memory-swap 512m --cpus 1 --pids-limit 32 \
  --tmpfs /tmp:size=256m,mode=1777 \
  -e PORTAL_ISOLATED_OCR=1 --entrypoint node \
  ag-finance-portal:security-candidate-arm64 scripts/ocr-smoke.ts
```

ARM-Emulation benötigt einen geeigneten lokalen Interpreter. Sie ersetzt keine Leistungsbewertung des echten Pi. Die bestehende OCR-Zeit-/Adressraumbegrenzung darf nicht für den Produktivbetrieb abgeschaltet werden.

## Spätere Freigabe und Rückfall

Vor einem Produktivwechsel: aktuellen Paketabgleich am endgültigen Image wiederholen, konsistente verschlüsselte Sicherung prüfen, genaue Image-ID und bisherigen Release sichern, anschließend erst den gesondert freigegebenen Wechsel durchführen. Dieses Update benötigt keine Finanzdatenmigration. Für einen Rückfall bleibt das vorherige freigegebene Image mit unveränderter Datenbank nutzbar; niemals alte Finanzdaten über aktuelle Buchungen zurückspielen. In dieser Aufgabe wurden weder Images zum Pi übertragen noch Compose-Dienste geändert oder GitHub-Deployments ausgelöst.

## Grenzen der lokalen Umgebung

Für diese Prüfung wurde eine zusätzliche lokale WSL-2-Distribution `AGFinanceLocal20261228` angelegt; vorhandene WSL-1-Distributionen wurden nicht umgestellt und die Standarddistribution blieb erhalten. Docker verwendet dort ausschließlich einen geschützten lokalen Unix-Socket, keine TCP-Freigabe. Buildkontexte enthalten nur freigegebene Quellen, keine privaten Konfigurationen, Belege oder Datenbanken. Laufzeittests verwenden `--network none` und synthetische Daten.

Die Testumgebung meldet fehlende Swap-Limit-Unterstützung. RAM-Limits lassen sich setzen; daraus wird keine neue Bestätigung der produktiven Swap-Begrenzung abgeleitet. ARM64 wird lokal emuliert und ersetzt keine native Pi-Leistungsprüfung. Für den lokalen Emulator wurde `QEMU_RESERVED_VA=0` gesetzt, damit dessen virtuelle Adressreservierung nicht die OCR-Adressraumgrenze verfälscht. An den tatsächlichen OCR-Prozessgrenzen im Anwendungscode wurde nichts geändert.

## Lokale Prüfung des Paket-Kandidaten

Der Paket-Kandidat wurde ausschließlich auf dem PC gebaut und geprüft: 123 Anwendungstests unter Windows und nochmals 123 im AMD64-Testimage bestanden. ARM64 wurde lokal emuliert: elf ausgewählte Paket-/Parser-/Berichts-/Zeitstempeltests bestanden. Beide fertigen Laufzeitimages bestanden die echte Debian-Mindestversionsprüfung, den nativen PDF-/OCR-Test und einen Start des gebündelten Servers mit synthetischer Konfiguration. Geprüft wurden Healthcheck, statische Oberfläche, Anmeldungsschutz privater Routen und öffentliche Summenausgabe. Keine Produktivkonten, Bankverbindungen oder Originalbelege verwendet.

Die Paketprüfung lehnt außerdem das alte, unveränderte Basisimage tatsächlich ab. Neue Regressionstests erzwingen die Ablehnung jeder der sieben alten Paketversionen, fehlender Gruppen, unvollständiger Metadaten und gemischter alter/neuer Binärpakete derselben Quelle. Der native PDF-/OCR-Test prüft Text-PDF, JPEG, PNG, Scan-PDF, Netto-/Bruttosumme, Doppelrechnung und Sparkassen-PDF; zusätzlich lädt er die native SQLite-Abhängigkeit mit einer In-Memory-Datenbank. Alle sieben geforderten Mindeststände wurden in beiden Architekturen bestätigt. Der getrennte Poppler-Herstellerfund bleibt mit Cairo-Gegenmaßnahme offen.

Anschließend wurde eine gesonderte Anzeige-Sortierkorrektur ergänzt; ihre kombinierten Tests und aktuellen Kandidaten sind im Fortschritts-/Deployment-Nachtrag dokumentiert. Die hier beschriebene ursprüngliche Paketprüfung wird dadurch nicht zu einer Live-Freigabe. Private Image-IDs und Logs liegen unter `test-results/local-container-update/`; keine Container wurden auf den Pi übertragen.

## Ergänzung: OCR-Threadzahl

Ein abschließender synthetischer Test im auf einen CPU-Kern begrenzten Container erreichte einmal das unveränderte 45-Sekunden-Zeitlimit von Tesseract. Derselbe Test bestand mit begrenzten OpenMP-Threads bei unveränderten Speicher-/Zeitgrenzen in vier Sekunden. `ocr-process.ts` setzt für OCR-Unterprozesse deshalb `OMP_THREAD_LIMIT=1`, `OMP_NUM_THREADS=1` und `OMP_WAIT_POLICY=PASSIVE`. Die Umgebung des Portalprozesses bleibt unverändert. Ein eigener Regressionstest prüft die tatsächliche Umgebung eines gestarteten Kindes, auch bei einer höheren Threadvorgabe des Elternprozesses. Abbruch-, Zeit-, Adressraum- und Ausgabelimits wurden nicht gelockert. Die endgültigen Kandidaten werden mit dieser Korrektur erneut geprüft; ältere erfolgreiche und fehlgeschlagene Läufe bleiben als getrennte Testnachweise erhalten.

## Zusammengeführter lokaler Abschlussstand

Nach Ergänzung der Anzeige-Sortierkorrektur und des OCR-Threadlimits: 129/129 Tests unter Windows bestanden. Im endgültigen AMD64-Kandidaten bestanden zusätzlich 46 gezielte Sortier-/Import-/Sicherheits-/OCR-Threadtests; im lokal emulierten ARM64-Kandidaten 17 ausgewählte Regressionstests. Beide Laufzeitimages bestanden Paket-Mindeststände, den nativen PDF-/OCR-Test und den gebündelten Serverstart mit synthetischen Daten. Der finale AMD64-OCR-Lauf bestand dreimal hintereinander mit unveränderten Zeit-, CPU- und Speichergrenzen. ARM64 bestand ebenfalls mit der Threadbegrenzung. Build, Portal-Typprüfung und Linter erfolgreich; Hauptprojekt-Typprüfung mit zehn unveränderten Cache-Ergebnissen. Keine native Pi-Leistungsprüfung behauptet.

Die lokal geprüfte ARM64-Fassung wurde als Image-Kandidat gesichert. Logs, genaue Image-IDs und Artefaktprüfsumme liegen im ausgeschlossenen Ordner `test-results/local-container-update/`; keine Veröffentlichung oder Bereitstellung. Das Produktivportal enthält diese Paket-/Sortier-/OCR-Änderungen noch nicht.
