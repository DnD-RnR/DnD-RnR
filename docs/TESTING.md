# Testy

| Polecenie | Co sprawdza | Dane |
|---|---|---|
| `npm test` | reguły, API, uprawnienia, transakcje | w pamięci |
| `npm run typecheck` | typy interfejsu | — |
| `npm run build` | kompilacja produkcyjna | — |
| `npm run test:emulator` | szyfrowanie, kopia i odtworzenie danych, także z kopii etapu 1, izolacja podglądów, odmowa w nieznanym środowisku Vercela, wspólny limit logowania, wycofanie wdrożenia, przekazywanie złota, wytwarzanie, odpoczynek i pieśń po odpoczynku przez dwa serwery naraz, rekordy odtworzone z tym samym numerem, zgodność pamięci serwerów z bazą, automatyczne kopie danych | emulator |
| `npm run perf:emulator` | czas odpowiedzi, synchronizacja walki, odczyty i zapisy; opcje w `scripts/perf/measure.mjs`, w tym porównanie z wcześniejszym wydaniem (`--release=…`) | emulator |
| `npm run test:e2e` | logowanie, sesja, nagłówki bezpieczeństwa, walka MG i dwojga graczy, utrata połączenia, nieobecny gracz, przekazanie przedmiotu i złota; na telefonie: odpoczynki z przerwaniem i wznowieniem, osiem właściwości broni, mistrzostwo broni, zdolność gatunku poza walką, Fast Crafting, ogłuszanie z pierwszą pomocą, obniżone maksimum PW i wybór puli tymczasowych PW | emulator |

Testy emulatora i E2E wymagają Javy 21. Emulator pobiera się przy pierwszym uruchomieniu.

Do E2E zainstaluj raz przeglądarkę: `npx playwright install chromium`. Na Windows możesz zamiast tego użyć zainstalowanego Edge:

```powershell
$env:PLAYWRIGHT_CHANNEL = 'msedge'; npm run test:e2e
```

## CI

`.github/workflows/ci.yml` działa dla Pull Requestów i `master`. Nie ma sekretów, nie łączy się z prawdziwą bazą i niczego nie wdraża. Trzy zadania sprawdzają zmianę: „Testy, typy i budowanie”, „Emulator Firestore i E2E” oraz „Zależności”.

„Zależności” kończy się błędem przy podatności wysokiej lub krytycznej. Nowe ostrzeżenie może zatrzymać niezwiązany Pull Request. Wtedy najpierw zaktualizuj zależność w osobnym Pull Requeście. Nie używaj `npm audit fix --force`.

Gałąź `master` jest chroniona, także dla administratorów: zmiana wchodzi dopiero po zielonych zadaniach „Testy, typy i budowanie” oraz „Emulator Firestore i E2E”. „Zależności” nie są jeszcze wymagane. Vercel wdraża `master` niezależnie od CI.

## Zasady

- `npm test` sam znajduje pliki `server/*.test.mjs` i `scripts/ops/*.test.mjs`. Walkę do testu przygotuje `server/test-fixtures/battle.mjs`.
- Poprawka błędu zaczyna się od testu, który ten błąd pokazuje.
- Mechanika D&D ma test zgodny z kryteriami akceptacji i odnośnik do źródła w rejestrze.
- Zmiany sesji, walki i usuwania sprawdzaj razem, nie tylko w jednym module.
- E2E obejmuje kilka najważniejszych przebiegów. Warianty reguł testuj na poziomie serwera.
- Testy używają wyłącznie danych syntetycznych.
- Zniekształcone dane mają dać 400 lub 409 z polskim komunikatem, nigdy 500. Pilnuje tego `server/errors.test.mjs`.
- Nowy adres API dopisz do tabeli w `server/api-access.test.mjs`. Test sprawdza, że odmawia on pozostałym kontom.
- E2E działa na zbudowanej aplikacji z nagłówkami z `vercel.json`. Nowe zewnętrzne źródło skryptu, obrazu lub połączenia wymaga zmiany `Content-Security-Policy`.
- Testy E2E mają wspólną bazę. Zaczynaj od `freshSession` lub `endSession` z `tests/e2e/helpers.mjs` i loguj się przez `login`, bo serwer ogranicza liczbę prób logowania.

## Znane luki

- `battles.test.mjs` włącza reakcje, które w aplikacji są wyłączone. Konfigurację aplikacji sprawdzają testy E2E oraz `battle-lifecycle.test.mjs` i `on-behalf.test.mjs`.
- Brak testu E2E awansu.

## Znane ostrzeżenia

| Ostrzeżenie | Wpływ |
|---|---|
| `ExperimentalWarning: SQLite` | API Node może się zmienić; przed zmianą głównej wersji Node uruchom pełne testy |
| Paczki JS powyżej 500 kB | wolniejsze pierwsze wczytanie na telefonie; Etap 6 |
| Komunikaty `npm audit` | uruchom `npm audit` i `npm audit --omit=dev` po zmianach zależności. Raporty przechowuj tylko w `.private/` |
