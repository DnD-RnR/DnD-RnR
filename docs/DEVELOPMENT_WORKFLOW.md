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

## Błędy i diagnostyka

| Rodzaj | Odpowiedź API | Co widzi użytkownik | Log |
|---|---|---|---|
| Niepoprawne dane | 400 | co poprawić | nie |
| Odmowa reguły gry lub konflikt wersji | 409 | powód odmowy | nie |
| Błąd programu | 500 | ogólny komunikat i kod zgłoszenia | tak |
| Niedostępna baza | 503 | ogólny komunikat i kod zgłoszenia | tak |

- W kodzie serwera odmowę zgłasza się przez `RuleError` albo `check` z `shared/errors.mjs`. Każdy inny wyjątek jest awarią i jego treść nigdy nie trafia do użytkownika.
- Awarie zapisuje `server/log.mjs` jako jeden wiersz JSON: kod zgłoszenia, metoda, trasa bez identyfikatorów, typ błędu i miejsce w kodzie. Treść wyjątku jest pomijana, bo może cytować dane.
- Aby znaleźć awarię, wyszukaj kod zgłoszenia w logach funkcji w Vercelu.

## Wycofanie

- **Kod:** przywróć poprzednie wdrożenie w Vercelu, a potem dodaj commit `git revert`.
- **Dane:** zmiana danych wymaga wcześniejszej, sprawdzonej kopii i opisu wycofania w Pull Requeście.

## Dostęp do danych produkcyjnych na komputerze

- Plik `.env` i plik konta usługi Firebase może czytać i zmieniać tylko właściciel komputera.
- Agenci AI w piaskownicy nie mają do nich dostępu. Pracują przez `npm run local`, `npm run test:emulator` i `npm run test:e2e`, na emulatorze i danych testowych.
- Kompilacja, testy i lokalna aplikacja nie potrzebują `.env`.

## Kopie danych

Kopia tylko odczytuje bazę. Na dysk trafia wyłącznie zaszyfrowany plik (AES-256-GCM):

```sh
npm run db:backup -- --production=<FIREBASE_PROJECT_ID>
```

| Co | Domyślne miejsce | Zmiana |
|---|---|---|
| Zaszyfrowana kopia | `~/DnD-RnR-kopie/firestore-<data>.dndbak` | `--dir=…` |
| Klucz, tworzony przy pierwszej kopii | `~/.dnd-rnr/backup.key` | `--key=…` |

- Skrypt odmawia zapisu kopii lub klucza w repozytorium oraz klucza obok kopii.
- Dostęp do klucza i nowych katalogów ma tylko Twoje konto (i system Windows). Skrypt sprawdza to przed połączeniem z bazą i odmawia użycia klucza dostępnego dla innych kont.
- Kopia obejmuje całą przestrzeń produkcyjną `main`. Gdy w bazie są dane, których nie objęła, albo nie dało się tego sprawdzić, plik ma w nazwie `NIEKOMPLETNA`, a polecenie kończy się błędem i wypisuje braki.
- Przestrzenie podglądów (`preview-…`) i porównań (`restore-…`) są poza zakresem. Skrypt tylko wypisuje ich nazwy.
- Klucz zapisz też w menedżerze haseł. Bez niego kopii nie da się odczytać.
- Drugi egzemplarz kopii trzymaj na innym urządzeniu. Klucza nie przesyłaj razem z nią.
- Kopia zawiera prywatne dane i skróty haseł, ale nie aktywne logowania. Nie dodawaj jej do Issue ani Pull Requesta.

Przed zmianą danych dodaj argument `--przed-zmiana`. Harmonogram i czas przechowywania opisuje [BACKUP_POLICY.md](BACKUP_POLICY.md).

### Próba odtworzenia

```sh
npm run db:backup:verify
```

Polecenie odtwarza najnowszą kopię w jednorazowym emulatorze, porównuje każdy rekord i otwiera dane tak jak aplikacja. Wypisuje tylko liczby rekordów. Inny plik wskaż zmienną `BACKUP_FILE`.

Do ręcznego odtwarzania służy `scripts/ops/restore-firestore.mjs`. Zapisuje tylko do pustego miejsca i nigdy do przestrzeni `preview-…`, bo podglądy mogłyby pokazać prawdziwe dane.

### Awaria produkcji

1. Zatrzymaj zapisy: ustalcie, że nikt nie korzysta z aplikacji.
2. Zrób kopię obecnego stanu, nawet uszkodzonego.
3. Sprawdź wybraną kopię na emulatorze.
4. Jeśli potrzebne jest porównanie w chmurze, odtwórz ją do pustej przestrzeni `restore-…`. Aplikacja i podglądy nie potrafią jej otworzyć. Po porównaniu usuńcie ją, bo zawiera prywatne dane.
5. Przywrócenie do `main` wymaga zgody obu współtwórców. Skrypt celowo tego nie robi.

Uruchomienie automatycznych kopii i odtwarzania do punktu w czasie w Google Cloud czeka na decyzję, ponieważ zmienia konfigurację i koszty.
