# Testy

| Polecenie | Co sprawdza | Dane |
|---|---|---|
| `npm test` | reguły, API, uprawnienia, transakcje | w pamięci |
| `npm run typecheck` | typy interfejsu | — |
| `npm run build` | kompilacja produkcyjna | — |
| `npm run test:emulator` | szyfrowanie, kopia i odtworzenie danych, izolacja podglądów, odmowa w nieznanym środowisku Vercela | emulator |
| `npm run test:e2e` | logowanie, uprawnienia i dołączanie do sesji w przeglądarce | emulator |

Testy emulatora i E2E wymagają Javy 21. Emulator pobiera się przy pierwszym uruchomieniu.

Do E2E zainstaluj raz przeglądarkę: `npx playwright install chromium`. Na Windows możesz zamiast tego użyć zainstalowanego Edge:

```powershell
$env:PLAYWRIGHT_CHANNEL = 'msedge'; npm run test:e2e
```

## CI

`.github/workflows/ci.yml` działa dla Pull Requestów i `master`. Nie ma sekretów, nie łączy się z prawdziwą bazą i niczego nie wdraża. Dwa zadania powinny blokować scalanie: „Testy, typy i budowanie” oraz „Emulator Firestore i E2E”. Zadanie „Zależności” jest na razie informacyjne.

Vercel wdraża niezależnie od CI. Aby CI naprawdę chroniło produkcję, administrator repozytorium musi włączyć ochronę gałęzi `master`.

## Zasady

- Poprawka błędu zaczyna się od testu, który ten błąd pokazuje.
- Mechanika D&D ma test zgodny z kryteriami akceptacji i odnośnik do źródła w rejestrze.
- Zmiany sesji, walki i usuwania sprawdzaj razem, nie tylko w jednym module.
- E2E obejmuje kilka najważniejszych przebiegów. Warianty reguł testuj na poziomie serwera.
- Testy używają wyłącznie danych syntetycznych.

## Znane luki

- Główny zestaw testów walki włącza reakcje, które w aplikacji są wyłączone.
- Nowe pliki `server/*.test.mjs` trzeba dopisać do skryptu `test` w `package.json`.
- Brak testów E2E walki, awansu i pracy przy utracie połączenia. Powstaną w Etapie 1.

## Znane ostrzeżenia

| Ostrzeżenie | Wpływ |
|---|---|
| `ExperimentalWarning: SQLite` | API Node może się zmienić; przed zmianą głównej wersji Node uruchom pełne testy |
| Paczki JS powyżej 500 kB | wolniejsze pierwsze wczytanie na telefonie; Etap 6 |
| Komunikaty `npm audit` | uruchom `npm audit` i `npm audit --omit=dev` po zmianach zależności. Raporty przechowuj tylko w `.private/` |
