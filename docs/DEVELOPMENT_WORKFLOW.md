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

### Zanim wdrożysz

1. Zrób kopię z argumentem `--przed-zmiana` i uruchom `npm run db:backup:verify`.
2. Zapisz adres obecnego wdrożenia produkcyjnego w Vercelu. Do niego będziesz wracać.
3. Wybierz czas bez trwającej sesji.

### Jak wycofać

1. Ustalcie, że nikt nie gra. W Vercelu wybierz poprzednie wdrożenie i **Instant Rollback**.
2. Sprawdź `/api/health`, logowanie i jedną kartę postaci.
3. Przygotuj Pull Request z `git revert -m 1 <commit scalenia>`. Po cofnięciu Vercel może nie publikować kolejnych wdrożeń automatycznie, dopóki nie wybierzesz nowego wdrożenia jako produkcyjnego.
4. Danych nie przywracaj z kopii, jeśli nie są uszkodzone. Straciłbyś zmiany od jej wykonania.

### Dlaczego dane to przetrwają

Aplikacja przepisuje rekordy pole po polu i gubi pola, których nie zna. Poprzednia wersja usunęłaby więc nowe pole przy pierwszym zapisie. Dlatego:

- Nowe dane zapisuj w **nowej tabeli**, a nie w nowym polu istniejącej. Dopisz ją do `tables` i `tablesAddedLater` w `server/firestore.mjs`.
- Nowa tabela nie może mieć klucza obcego do starej. Poprzednia wersja usunie rekord nadrzędny i nie posprząta po nim.
- `tests/emulator/rollback.test.mjs` uruchamia kod ostatniego wdrożenia na danych nowej wersji, a potem wraca. Po każdym wdrożeniu produkcyjnym zmień w nim `previousRelease`.

Poprzednia wersja przy starcie usuwa z rekordów pola, których nie zna. Nowe dane trafiają więc do nowych tabel albo do pól JSON, a nie do nowych kolumn.

Produkcja działa na etapie 5 (`9b17083`), wdrożonym bez migracji danych. Przed cofnięciem najlepiej zakończyć walki i zamknąć sceny.

Etap 5B.1 czeka na wdrożenie i też nie wymaga migracji. Skutki jego cofnięcia do etapu 5:

| Dane | W poprzedniej wersji | Po ponownym wdrożeniu |
|---|---|---|
| Konta, karty, kampanie, trwające walki | bez zmian | bez zmian |
| Dalsze klasy postaci (gracz wybierze je dopiero w etapie 5B.4) | nie widać ich; postać działa z samą pierwszą klasą | wracają |
| Trwający Polymorph i duch z Summon Beast | karty i walka otwierają się, MG może ją prowadzić i zakończyć | działają dalej albo kończą się jak zwykle |
| Tymczasowe PW z zapisanym źródłem | liczba się zmienia, źródła nie widać | pula czaru kończy się razem z nim. Gdy nie wiadomo, skąd pula pochodzi, zostaje jako „źródło nieustalone” |

Skutki cofnięcia etapu 5 do etapu 4 (`701251d`):

| Dane | W poprzedniej wersji | Po ponownym wdrożeniu |
|---|---|---|
| Konta, karty, kampanie, trwające walki | bez zmian, ale reakcje są wyłączone | bez zmian |
| Walka czekająca na decyzję o reakcji | pytania nie widać; MG rozlicza trafienie ręcznie albo przechodzi do następnej tury | MG zamyka nieaktualne pytanie; to, co zrobiono w międzyczasie, zostaje |
| Otwarta scena poza walką | wygląda jak zwykła walka, MG może ją zakończyć | bez zmian |
| Manewry Battle Mastera | wybór zostaje, ale nie działa. Zapis Statystyk takiej postaci kończy się błędem | wybór działa, karta znów się zapisuje |
| Atuty Sentinel, War Caster, Defensive Duelist, Polearm Master | nazwa zostaje na karcie, bez działania | działają |
| Chowańce i inne istoty postaci | nie widać ich na karcie | wracają |

Skutki cofnięcia etapu 4 do etapu 3 (`f739a0c`):

| Dane | W poprzedniej wersji | Po ponownym wdrożeniu |
|---|---|---|
| Konta, karty, kampanie, trwające walki | bez zmian | bez zmian |
| Walka czekająca na zamianę lub remis inicjatywy | zaczyna się od najwyższej inicjatywy, remis według kolejności dodania | toczy się dalej; jeśli pierwsza tura się nie skończyła, znów czeka na kolejność |
| Automatyczne kopie | zostają, nowe nie powstają | nadal czytelne, znów powstają |

Skutki cofnięcia z etapu 3 do etapu 2 (`cfd7e4b`):

| Dane | W poprzedniej wersji | Po ponownym wdrożeniu |
|---|---|---|
| Konta, hasła, sesje, wymóg zmiany hasła | bez zmian | bez zmian |
| PW i Kości Wytrzymałości po odpoczynku | zwykłe wartości na karcie | bez zmian |
| Mistrzostwo broni Paladyna, Łowcy i Łotrzyka | wybór zostaje, ale nie działa. Zapis Statystyk i Wyborów takiej postaci kończy się błędem | wybór działa, karta znów się zapisuje |
| Prawo do wydania Kości Wytrzymałości, wytworzenia przedmiotu i zagrania pieśni (Musician) | nieużywane | wraca, jeśli nie minęło |
| Heroiczna inspiracja i nadmiarowa inspiracja do oddania | inspiracja zostaje; nadmiarowej nie widać i nie można jej oddać | nadmiarowa wraca, jeśli nie minęła |
| Wytworzony przedmiot | zwykły przedmiot, nie znika po odpoczynku | znika po następnym długim odpoczynku twórcy. Inny przedmiot ani nowa postać z tym samym numerem nie przejmują powiązania |
| Ustawienie racji | nieużywane: każda kampania znów wymaga racji | wraca. Nowa kampania z numerem usuniętej nie przejmuje jej ustawień |
| Trwający odpoczynek | niewidoczny; MG zatwierdza odpoczynek w całości jak dawniej | trwa dalej, chyba że w międzyczasie zapisano odpoczynek lub walkę albo skończyła się sesja |
| Obniżone maksimum PW i cechy | niższe wartości na karcie; długi odpoczynek ich nie przywraca | wracają po następnym długim odpoczynku |
| Ogłuszona postać | przytomna, ma 1 PW | znów nieprzytomna, jeśli nadal ma 1 PW i nie skończyła odpoczynku |
| Ogłuszony potwór w trwającej walce | przytomny, ma 1 PW | jak wyżej; bezpieczniej zakończyć walki przed cofnięciem |
| Narzędzia rzemieślnicze w katalogu | zostają | zostają |

Tabela poniżej dotyczy starszego cofnięcia, z etapu 2 do etapu 1:

| Dane | W poprzedniej wersji | Po ponownym wdrożeniu |
|---|---|---|
| Konta, hasła, postacie | bez zmian | bez zmian |
| Trwające sesje | działają do zapisanej godziny, bez przedłużania | znów się przedłużają; limit 24 godzin liczy się od zalogowania |
| Sesje rozpoczęte w tym czasie | 8 godzin | kończą się po 8 godzinach |
| Hasło nadane przez administratora | działa bez wymogu zmiany | wymóg wraca, dopóki hasło się nie zmieni |
| Hasło nadane w poprzedniej wersji | działa | bez wymogu zmiany; w razie potrzeby nadaj je ponownie |
| Liczniki prób logowania | nieużywane; limit działa osobno na każdym serwerze | działają od nowa |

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

Przed zmianą danych i aktualizacją produkcji dodaj argument `--przed-zmiana`. Aplikacja sama zapisuje też kopie w bazie, m.in. po sesji. Oba rodzaje i liczbę przechowywanych kopii opisuje [BACKUP_POLICY.md](BACKUP_POLICY.md).

### Próba odtworzenia

```sh
npm run db:backup:verify
```

Polecenie odtwarza najnowszą kopię w jednorazowym emulatorze, porównuje każdy rekord i otwiera dane tak jak aplikacja. Wypisuje tylko liczby rekordów. Inny plik wskaż zmienną `BACKUP_FILE`.

Kopie z etapu 1 nadal się odtwarzają. Tabele dodane później są w nich puste, a suma kontrolna dotyczy danych w pierwotnej postaci. Pilnuje tego `tests/emulator/old-backup.test.mjs`, który tworzy kopię kodem etapu 1. Tego commita nie zmieniaj po wdrożeniu.

Do ręcznego odtwarzania służy `scripts/ops/restore-firestore.mjs`. Zapisuje tylko do pustego miejsca i nigdy do przestrzeni `preview-…`, bo podglądy mogłyby pokazać prawdziwe dane.

### Awaria produkcji

1. Zatrzymaj zapisy: ustalcie, że nikt nie korzysta z aplikacji.
2. Zrób kopię obecnego stanu, nawet uszkodzonego. Kopię z chwili przed awarią pobierz poleceniem `db:backup:cloud`.
3. Sprawdź wybraną kopię na emulatorze.
4. Jeśli potrzebne jest porównanie w chmurze, odtwórz ją do pustej przestrzeni `restore-…`. Aplikacja i podglądy nie potrafią jej otworzyć. Po porównaniu usuńcie ją, bo zawiera prywatne dane.
5. Przywrócenie do `main` wymaga zgody obu współtwórców. Skrypt celowo tego nie robi.

Płatne kopie Google Cloud i odtwarzanie do punktu w czasie są wyłączone.
