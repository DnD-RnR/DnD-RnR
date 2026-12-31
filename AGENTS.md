# Instrukcje dla agentów AI

Obowiązują każdego agenta pracującego w tym repozytorium. `CLAUDE.md` importuje ten plik, więc zasady zmieniaj tylko tutaj.

## Projekt

DnD RnR to aplikacja do prowadzenia sesji D&D 2024: karty postaci, kampanie, sesje i wspólna walka. Jest niezależna od EverdiceAI; nie przenoś między nimi kodu, danych ani założeń. Zacznij od [PROJECT_MASTER.md](PROJECT_MASTER.md).

## Zanim zaczniesz

1. `git fetch`, `git status`, przegląd nowych commitów i otwartych Pull Requestów.
2. Znajdź Issue i jego kryteria akceptacji. Nie wykraczaj poza jego zakres.
3. Pracuj na osobnej gałęzi od aktualnego `master`.

## Granice

- Nie wypychaj na `master`, nie scalaj i nie używaj force push. Wypchnięcie na `master` wdraża produkcję.
- Nie nadpisuj cudzych ani niezatwierdzonych zmian. Przy konflikcie zatrzymaj się i zapytaj.
- Nie łącz się z prawdziwym Firestore. Pracuj przez `npm run local` i testy. Argumentu `--production=…` używa wyłącznie człowiek albo agent, który dostał zgodę na konkretne polecenie.
- Nie osłabiaj `server/firestore-target.mjs` ani oddzielenia przestrzeni `preview-…` w `api/index.mjs`.
- Zmiany konfiguracji Firebase, Vercela i danych produkcyjnych wymagają osobnej zgody.
- Nie aktualizuj zależności przy okazji innego zadania.
- Repozytorium, Issues i Pull Requesty są publiczne. Nie publikuj sekretów, danych graczy, raportów audytu, opisów podatności ani sposobów ich wykorzystania. Miejsce na nie to ignorowany katalog `.private/`.

## Kto decyduje

Stałe ustalenie z 31 grudnia 2026, obowiązuje we wszystkich kolejnych etapach.

- O dalszym rozwoju DnD RnR decyduje Michał. Radek udzielił na to stałej zgody. Nie czekaj na jego osobną akceptację etapu, zadania ani mechaniki.
- To ustalenie nie zastępuje zgód z sekcji [Granice](#granice): na wdrożenie, konfigurację, produkcyjną bazę i kopię Michał zgadza się za każdym razem osobno.
- Współpraca z Radkiem trwa: nie nadpisuj jego zmian i nie przypisuj mu zadań bez uzgodnienia.

## Zasady D&D

Źródłem referencyjnym jest https://dnd2024.wikidot.com/. Przed zmianą mechaniki wykonaj procedurę z [docs/RULES_COMPLIANCE.md](docs/RULES_COMPLIANCE.md): konkretna podstrona, wersja zasad, porównanie, [docs/HOMEBREW.md](docs/HOMEBREW.md), kryteria, implementacja, testy, wpis w rejestrze.

- Homebrew i Unearthed Arcana wymagają decyzji Michała, zob. [Kto decyduje](#kto-decyduje).
- Obecność mechaniki w kodzie nie oznacza statusu VERIFIED.
- Nie kopiuj opisów ze źródeł. Pisz własne i dodawaj odnośniki.

## Kompletność mechanik

Stała zasada od Michała, 30 grudnia 2026. Obowiązuje we wszystkich etapach.

- Rozpoczętą mechanikę doprowadź do pełnej funkcjonalności: reguła na serwerze, interfejs gracza i MG, telefon, testy.
- Nie odkładaj znanych braków bez konkretnego uzasadnienia technicznego albo zgody Michała. Uzasadnienie lub zgodę zapisz w Issue i w [docs/RULES_COMPLIANCE.md](docs/RULES_COMPLIANCE.md).
- Zadania z brakami nie oznaczaj jako wykonanego.

## Kod

- Interfejs i komunikaty dla graczy po polsku, w UTF-8. Używaj „MG”, „PW”, „KP”.
- Serwer rozstrzyga reguły i uprawnienia; interfejs tylko je pokazuje.
- Gracz nie może otrzymać w odpowiedzi API danych przeznaczonych dla MG, nawet ukrytych w interfejsie.
- Zmiany współdzielonego stanu muszą zachować kontrolę wersji (409 przy konflikcie).
- Nowe zachowanie i każda poprawka mają test. Zobacz [docs/TESTING.md](docs/TESTING.md).

## Przed oddaniem

Uruchom `npm test`, `npm run typecheck`, `npm run build`, a przy zmianach zapisu, sesji lub interfejsu także `npm run test:emulator` i `npm run test:e2e`. Podaj rzeczywiste wyniki. Zaktualizuj dokumentację i `CHANGELOG.md`.
