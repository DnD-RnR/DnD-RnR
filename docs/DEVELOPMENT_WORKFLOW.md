# Praca nad projektem

## Uruchomienie lokalne

Wymagania: Node.js 24, npm i Java 21.

```sh
npm ci
npm run local
```

Aplikacja działa pod http://127.0.0.1:5173 na emulatorze Firestore. Konta `test-admin`, `test-gm`, `test-gracz1` i `test-gracz2` mają hasło `lokalne-haslo-123`. Dane są syntetyczne i znikają po zatrzymaniu. Plik `.env` nie jest potrzebny ani odczytywany.

Zmiany interfejsu widać od razu. Po zmianie kodu serwera uruchom polecenie ponownie.

## Blokada prawdziwej bazy

Każdy proces poza wdrożonym API może użyć emulatora albo musi dostać w wierszu poleceń nazwę projektu:

```sh
npm run db:check -- --production=<FIREBASE_PROJECT_ID>
```

Bez tego argumentu serwer i skrypty kończą się błędem, nawet gdy `.env` zawiera prawdziwą konfigurację. Argumentu nie da się zapisać w `.env`, dzięki czemu zgoda dotyczy jednego polecenia. Nie dodawaj go do skryptów w `package.json`.

Skrypty w `scripts/` nazwane od konkretnych postaci lub kampanii to jednorazowe naprawy z przeszłości. Nie uruchamiaj ich ponownie.

## Przebieg zmiany

1. `git fetch`, przegląd nowych commitów i otwartych Pull Requestów.
2. Issue z opisem, priorytetem, etapem i kryteriami akceptacji.
3. Gałąź od aktualnego `master`, np. `fix/SYN-01-ponawianie`. Jedno zadanie lub jedna powiązana grupa zmian.
4. Commity z numerem Issue, np. `fix: ponawiaj pobieranie walki (#12)`.
5. Testy i aktualizacja dokumentacji wraz z kodem.
6. Pull Request z `Closes #…`. Przegląda go drugi współtwórca, jeśli jest dostępny.
7. Scalenie po zielonym CI. Vercel wdraża `master` automatycznie.

Nie wypychaj zmian funkcjonalnych bezpośrednio na `master` i nie używaj force push. Zadań nie przypisuj bez uzgodnienia.

Statusy na tablicy: Backlog → Do zrobienia → W trakcie → Do akceptacji → Gotowe do wdrożenia → Wdrożone. Zadanie zablokowane ma status Wstrzymane.

## Wdrożenia podglądowe

Vercel tworzy podgląd dla wypchniętej gałęzi. API podglądu używa wyłącznie przestrzeni `preview-…`; gdy nie jest skonfigurowana, zwraca 503. Tak samo odmawia, gdy `VERCEL_ENV` ma inną wartość niż `production` lub `preview` albo jej brakuje. Produkcja wymaga więc włączonego w Vercelu udostępniania zmiennych systemowych. Pilnuje tego test w `tests/emulator/deployment.test.mjs`.

## Wycofanie

- **Kod:** przywróć poprzednie wdrożenie w Vercelu, a potem dodaj commit `git revert`.
- **Dane:** zmiana danych wymaga wcześniejszej, sprawdzonej kopii i opisu wycofania w Pull Requeście.

## Kopie danych

Kopia tylko odczytuje bazę i zapisuje plik w ignorowanym katalogu `backups/`:

```sh
npm run db:backup -- --production=<FIREBASE_PROJECT_ID>
```

Plik zawiera prywatne dane i skróty haseł. Przechowuj go w zaszyfrowanym miejscu, nie w repozytorium ani w Issue. Kopia nie zawiera aktywnych logowań.

Wykonuj ją przed każdą zmianą danych i regularnie według ustaleń współtwórców.

### Próba odtworzenia na emulatorze

Uruchom emulator w pierwszym terminalu:

```sh
npx firebase-tools@14.26.0 emulators:start --only firestore --project demo-dnd-rnr
```

W drugim terminalu (PowerShell):

```powershell
$env:FIREBASE_PROJECT_ID = 'demo-dnd-rnr'
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085'
node scripts/ops/restore-firestore.mjs backups/<plik>.json main
```

Skrypt sprawdza sumę kontrolną i odtwarza dane tylko do pustego miejsca. Nigdy nie zapisuje kopii w przestrzeni `preview-…`, bo podglądy mogłyby pokazać prawdziwe dane. Na koniec zamknij oba terminale.

### Awaria produkcji

1. Zatrzymaj zapisy: ustalcie, że nikt nie korzysta z aplikacji.
2. Zrób kopię obecnego stanu, nawet uszkodzonego.
3. Sprawdź wybraną kopię na emulatorze.
4. Jeśli potrzebne jest porównanie w chmurze, odtwórz ją do pustej przestrzeni `restore-…`. Aplikacja i podglądy nie potrafią jej otworzyć. Po porównaniu usuńcie ją, bo zawiera prywatne dane.
5. Przywrócenie do `main` wymaga zgody obu współtwórców. Skrypt celowo tego nie robi.

Uruchomienie automatycznych kopii i odtwarzania do punktu w czasie w Google Cloud czeka na decyzję, ponieważ zmienia konfigurację i koszty.
