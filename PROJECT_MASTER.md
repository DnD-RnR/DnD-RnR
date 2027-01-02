# DnD RnR: dokument główny

## Cel

Aplikacja wspiera drużynę grającą w D&D 2024 przy stole i zdalnie. Mistrz Gry prowadzi kampanię, sesję i walkę, a gracze korzystają z własnych kart postaci. Aplikacja liczy to, co da się policzyć, i pilnuje kolejności; o sytuacji w świecie gry decyduje MG.

Projekt tworzą Michał Ronowski i Radek. Jest niezależny od EverdiceAI.

## Założenia

- Zasady D&D 2024 ze źródłem przy każdej mechanice. Zasady domowe są osobne i zatwierdzone.
- Serwer rozstrzyga reguły i uprawnienia, a gracz nie otrzymuje ukrytych danych MG.
- Interfejs po polsku, na komputer, tablet i telefon.
- Rozpoczęta mechanika powstaje w całości: serwer, interfejs i testy. Znane braki odkłada się tylko z uzasadnieniem technicznym albo za zgodą Michała. Szczegóły: [AGENTS.md](AGENTS.md).
- Mała, zaufana drużyna, nie masowa usługa.
- Publiczne repozytorium, prywatne dane i prywatny rejestr spraw bezpieczeństwa.

## Technologie i architektura

React 19, TypeScript i Vite po stronie przeglądarki. Node.js bez frameworka po stronie serwera. Cloud Firestore przechowuje dane, a SQLite w pamięci wykonuje zapytania. Szczegóły: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Wdrożenie

| Środowisko | Źródło | Dane |
|---|---|---|
| Produkcja, https://dnd-rnr.vercel.app/ | `master`, automatycznie przez Vercel | główna przestrzeń Firestore |
| Podgląd | gałęzie, automatycznie przez Vercel | wyłącznie przestrzeń `preview-…`; bez niej API odmawia startu |
| Nierozpoznane środowisko Vercela | brak lub inna wartość `VERCEL_ENV` | brak dostępu, API odpowiada 503 |
| Lokalne i CI | `npm run local`, testy | emulator, dane syntetyczne |

## Co działa

- Konta administratora, MG i graczy; kampanie, zaproszenia i sesje.
- Tworzenie postaci 12 klas, karta, wybory, awans, eksport PDF.
- Ekwipunek, łup, złoto i przekazywanie przedmiotów.
- Wspólna walka: inicjatywa, ataki, ruch, stany, reakcje, część czarów i zdolności, dziennik.
- Panel zdolności dostępnych w danej chwili, w walce i na karcie postaci.
- Bestiariusz SRD 5.2.1 i prywatny katalog potworów.
- Aktualizacje na żywo i wykrywanie konfliktów edycji.

Ograniczenia: wsparcie klas jest nierówne, a odległości i trasy w walce potwierdza MG. Stan zasad opisuje [docs/RULES_COMPLIANCE.md](docs/RULES_COMPLIANCE.md). Nie ma notatek kampanii, materiałów dla graczy, mapy ani rzutnika kości.

## Stan rozwoju

Audyt z 26 grudnia 2026 (commit `57af8a4`) ocenił projekt na 64/100 i zebrał 53 zgłoszenia. Etap 0 zakończono 28 grudnia 2026, a Etap 1 i Etap 2 wdrożono 29 grudnia 2026 (Etap 2: commit `cfd7e4b`). Etap 3 (podstawowe mechaniki D&D 2024) wdrożono 30 grudnia 2026 (commit `f739a0c`), a jego ustalenia zatwierdzili obaj współtwórcy. Etap 4 (wydajność, podział silnika walki, automatyczne kopie, inicjatywa) wdrożono 31 grudnia 2026 (commit `701251d`). Etap 5 (reakcje, ruch, przywołane istoty) wdrożono 1 stycznia 2027 (commit `9b17083`), po trzech niezależnych audytach. Pozostałe klasy, czary, atuty i wieloklasowość to Etap 5B, zaakceptowany przez Michała 1 stycznia 2027 i podzielony na cztery wdrożenia. Część 5B.1 (poziomy klas, wspólny panel zdolności i wspólne mechanizmy) wdrożono 2 stycznia 2027 (commit `36a6255`), po czterech niezależnych audytach. Część 5B.2 (klasy i podklasy) czeka na szczegółowy plan i jego akceptację. Pełne raporty nie są publiczne.

## Roadmapa

Etapy 0–8, w tym 5B, i ich kolejność opisuje [ROADMAP.md](ROADMAP.md). Bieżące zadania są w [Issues](https://github.com/DnD-RnR/DnD-RnR/issues), pogrupowane w kamienie milowe odpowiadające etapom.

## Współpraca

**Stałe ustalenie z 31 grudnia 2026:** o dalszym rozwoju decyduje Michał, a Radek udzielił na to stałej zgody. Kolejne etapy nie czekają na jego osobną akceptację. Szczegóły: [AGENTS.md](AGENTS.md#kto-decyduje).

Każda zmiana ma Issue, własną gałąź, testy i Pull Request. Nikt nie wypycha zmian funkcjonalnych bezpośrednio na `master`. Zadań nie przypisuje się bez uzgodnienia. Szczegóły: [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md).

## Dokumenty

| Dokument | Zawartość |
|---|---|
| [HANDOFF.md](HANDOFF.md) | przekazanie projektu nowej sesji i propozycja planu etapu 5B.2 |
| [README.md](README.md) | szczegółowy opis funkcji i uruchomienia |
| [ROADMAP.md](ROADMAP.md) | etapy, zależności, decyzje |
| [CHANGELOG.md](CHANGELOG.md) | historia zmian |
| [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md) | instrukcje dla agentów AI |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | budowa aplikacji |
| [docs/RULES_COMPLIANCE.md](docs/RULES_COMPLIANCE.md) | zgodność z D&D 2024 |
| [docs/HOMEBREW.md](docs/HOMEBREW.md) | zasady domowe |
| [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md) | środowiska, gałęzie, kopie danych |
| [docs/BACKUP_POLICY.md](docs/BACKUP_POLICY.md) | kiedy powstają kopie, gdzie są i ile ich zostaje |
| [docs/ALERTS.md](docs/ALERTS.md) | propozycja powiadomień o awariach |
| [docs/TESTING.md](docs/TESTING.md) | testy i CI |
| [docs/ETAP_4_PLAN.md](docs/ETAP_4_PLAN.md) | pomiary wydajności i plan etapu 4 |
| pozostałe pliki w [docs/](docs/) oraz `server/*.md` | opisy poszczególnych mechanik |

Gdy dokumenty się różnią, pierwszeństwo mają ten plik i dokumenty z tabeli. Starsze opisy popraw przy najbliższej zmianie danego obszaru.
