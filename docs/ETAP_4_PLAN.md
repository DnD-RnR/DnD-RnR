# Plan etapu 4: silnik walki, wydajność, porządki

**Status: gotowy do końcowego audytu, niewdrożony.** Kierunek i zakres zaakceptował Michał 31 grudnia 2026. Etap trafi na produkcję jednym wdrożeniem, po osobnej akceptacji. Zadania: [#26](https://github.com/DnD-RnR/DnD-RnR/issues/26), [#27](https://github.com/DnD-RnR/DnD-RnR/issues/27), [#28](https://github.com/DnD-RnR/DnD-RnR/issues/28).

## W skrócie

| Zadanie | Propozycja | Zmiana danych |
|---|---|---|
| Wydajność (#27) | Serwer zachowuje odtworzoną bazę między żądaniami i sprawdza tylko jej rewizję. W pomiarach zmiana w walce dociera do wszystkich po 0,7 s zamiast 4,4 s | brak |
| Silnik walki (#26) | `battles.mjs` podzielony na 8 plików, w 7 małych krokach. Każdy krok porównany z kodem działającym na produkcji | brak |
| Porządki (#28) | 7 nieużywanych tras API, 12 skryptów i 1 tabela. Dwie inne tabele zostają, dopóki kopia nie potwierdzi, że są puste | brak usuwania danych |

Kolejność: wydajność, silnik walki, porządki. Zasady D&D, wygląd aplikacji i format zapisu pozostają bez zmian. Reakcje zostają wyłączone; to zadanie [#29](https://github.com/DnD-RnR/DnD-RnR/issues/29) z etapu 5.

## 1. Wydajność (#27)

### Skąd bierze się opóźnienie

1. Każde żądanie, także odczyt, odtwarza całą bazę wszystkich kampanii w pamięci, a potem porównuje ją rekord po rekordzie.
2. Każde żądanie dwa razy pyta Firestore.
3. Jeden serwer obsługuje żądania po kolei. Po każdej zmianie wszystkie otwarte karty odświeżają się jednocześnie, po dwa żądania na kartę, więc ostatnia czeka na wszystkie poprzednie.
4. Funkcje Vercela działają na wschodzie USA (`iad1`). Zapytanie do bazy trwa stamtąd szacunkowo ponad 100 ms: na produkcji odpowiedź bez logowania z dwoma zapytaniami do bazy jest o 230–240 ms wolniejsza od odpowiedzi bez nich. Prawdopodobnie baza leży w Europie. Region sprawdzono 31 grudnia 2026: baza jest w `eur3` (Belgia i Holandia).

### Pomiary

Emulator Firestore, dane syntetyczne, prawdziwe żądania HTTP i powiadomienia SSE. Mediana w ms. „Opóźnienie bazy” to czas dodany do każdego zapytania, bo emulator odpowiada od razu. „Synchronizacja” to czas od działania do chwili, gdy MG i wszyscy gracze mają nowy stan. „Prototyp” to wariant B opisany niżej, poza repozytorium.

**Obecne warunki, opóźnienie bazy 100 ms:**

| Baza | Gracze | Serwery | Działanie: dziś | prototyp | Synchronizacja: dziś | prototyp | Odczyty na działanie: dziś | prototyp |
|---|---|---|---|---|---|---|---|---|
| 1 kampania, 245 rekordów | 3 | 1 | 290 | 275 | 2716 | 687 | 11 | 5 |
| 1 kampania, 302 rekordy | 6 | 1 | 303 | 273 | 4403 | 740 | 18 | 5 |
| 1 kampania, 378 rekordów | 10 | 1 | 317 | 275 | 6905 | 797 | 30 | 5 |
| 20 kampanii, 2392 rekordy | 6 | 1 | 474 | 330 | 7132 | 790 | 21 | 5 |
| 1 kampania, 302 rekordy | 6 | 3 | 307 | 281 | 2459 | 1110 | 25 | 19 |

Produkcja ma obecnie około 330 rekordów, czyli odpowiada drugiemu wierszowi.

**Serwer w regionie bazy, opóźnienie 10 ms, 6 graczy, 1 serwer:**

| Baza | Działanie: dziś | prototyp | Synchronizacja: dziś | prototyp |
|---|---|---|---|---|
| 1 kampania, 302 rekordy | 115 | 87 | 1565 | 271 |
| 20 kampanii, 2392 rekordy | 205 | 133 | 2970 | 324 |
| 60 kampanii, 6792 rekordy | 411 | 237 | 6156 | 460 |

Pozostałe wyniki:

- Jedno działanie zapisuje 3 dokumenty w każdym wariancie i przy każdej wielkości bazy.
- Najwolniejsze działanie przy opóźnieniu 100 ms i jednej kampanii trwało dziś 1,9 s (6 graczy) i 4,5 s (10 graczy), bo czekało w kolejce za odświeżeniami. W prototypie najwyżej 0,31 s.
- Uruchomienie serwera czyta całą bazę: 313 odczytów przy 302 rekordach, 2401 przy 2392, 6801 przy 6792.
- Siedem otwartych kart, na których nic się nie dzieje, to około 1100 odczytów na godzinę. Połączenie jest odnawiane co 45 s i za każdym razem sprawdzane. W prototypie 303.

Ograniczenia: 6–9 działań na wariant, szybszy komputer niż serwer Vercela, sztuczne i stałe opóźnienie. Porównania między wariantami są wiarygodne, a czasy bezwzględne na produkcji mogą być inne. Powtórzenie: `npm run perf:emulator`.

### Darmowe plany

Szacunek dla sesji 4 h, 7 kart i 300 działań:

| Zasób | Limit | Dziś, 1 kampania | Dziś, 60 kampanii | Wariant B, 1 kampania |
|---|---|---|---|---|
| Odczyty Firestore | 50 000 dziennie | ok. 10 700 (21%) | ok. 17 400 (35%) | ok. 3 000 (6%) |
| Zapisy Firestore | 20 000 dziennie | ok. 900 (5%) | ok. 900 | ok. 900 |
| Procesor Vercela | 4 h miesięcznie | ok. 3 min | ok. 27 min | poniżej 1 min |
| Pamięć Vercela | 360 GB-h miesięcznie | 8 GB-h na każdy działający serwer | tak samo | tak samo |

Czas procesora obejmuje tylko odtwarzanie i porównywanie bazy, zmierzone na szybszym komputerze. Każde dodatkowe uruchomienie serwera to kolejny odczyt całej bazy. **Dziś limity nie są zagrożone, problemem jest czas odpowiedzi.** Przy 60 kampaniach siedem uruchomień serwera zużyłoby cały dzienny limit odczytów.

Limity: [Firestore](https://docs.cloud.google.com/firestore/quotas), [Vercel Hobby](https://vercel.com/docs/plans/hobby). Plan Vercela projektu trzeba potwierdzić.

### Warianty

| | Na czym polega | Synchronizacja, 6 graczy | Koszt i praca | Migracja | Ryzyko |
|---|---|---|---|---|---|
| **A. Region** | `"regions"` w `vercel.json` wskazuje region bazy | 4,4 → ok. 1,6 s | 0 zł, jedna linia | brak | Zły region pogorszy czasy, dlatego najpierw trzeba potwierdzić, gdzie jest baza. Cofnięcie: jedna linia |
| **B. Baza w pamięci** | Serwer nie odtwarza bazy, gdy rewizja się nie zmieniła. Odświeżenia z tej samej chwili mają jedno wspólne sprawdzenie | 4,4 → 0,74 s | 0 zł, głównie `server/firestore.mjs` | brak | Błąd mógłby pokazać stary lub niezatwierdzony stan. Zabezpieczenia niżej |
| **A + B** | oba | 4,4 → 0,27 s | 0 zł | brak | jak wyżej |
| **C. Podział na kampanie** | Osobna rewizja i odczyt tylko jednej kampanii | nie mierzono | duża przebudowa; konta, postacie i katalogi są wspólne | **tak** | Wysokie: migracja produkcji, trudne wycofanie, przebudowa kopii |
| **D. Inna baza** | Hostowana baza SQL | nie mierzono | nowy dostawca, ewentualne opłaty | **tak** | Najwyższe |

### Rekomendacja

**Najpierw B, potem A po potwierdzeniu regionu.** B nie zależy od konfiguracji i usuwa główną przyczynę. C odłożyć: przy B i serwerze blisko bazy nawet 60 kampanii daje synchronizację poniżej 0,5 s. Wrócić do C, gdy baza przekroczy około 5000 rekordów albo uruchomienia serwera zużyją jedną czwartą dziennego limitu odczytów.

### Wynik wdrożenia wariantu B

Porównanie warstwy danych z produkcji (`f739a0c`) i nowej, tym samym narzędziem i na tych samych danych. Mediana w ms, 9 działań (60 kampanii przed zmianą: 6).

| Opóźnienie bazy | Baza | Gracze | Serwery | Synchronizacja przed | po | Działanie przed | po | Odczyty na działanie przed | po |
|---|---|---|---|---|---|---|---|---|---|
| 100 ms | 1 kampania | 3 | 1 | 2418 | 666 | 289 | 264 | 10 | 5 |
| 100 ms | 1 kampania | 6 | 1 | 4075 | 712 | 289 | 268 | 17 | 5 |
| 100 ms | 1 kampania | 10 | 1 | 6270 | 759 | 309 | 271 | 27 | 5 |
| 100 ms | 20 kampanii | 6 | 1 | 5302 | 777 | 384 | 320 | 18 | 5 |
| 100 ms | 1 kampania | 6 | 3 | 2064 | 985 | 291 | 272 | 22 | 19 |
| 10 ms | 1 kampania | 6 | 1 | 1306 | 275 | 106 | 88 | 17 | 5 |
| 10 ms | 20 kampanii | 6 | 1 | 2523 | 332 | 191 | 131 | 17 | 5 |
| 10 ms | 60 kampanii | 6 | 1 | 5038 | 406 | 378 | 213 | 19 | 5 |

Na podglądach w Vercelu, z prawdziwym Firestore, część bazodanowa jednego żądania skróciła się z 248 do 99 ms (30 żądań na wersję, na przemian).

Najwolniejsze działanie przy 10 graczach skróciło się z 3,7 s do 0,28 s. Siedem bezczynnych kart zużywa około 420 zamiast 1100 odczytów na godzinę.

Zabezpieczenia wariantu B:

- Każda odpowiedź jest poprzedzona sprawdzeniem rewizji w Firestore. Serwer nigdy nie odpowiada wyłącznie z pamięci.
- Wspólne sprawdzenie obejmuje tylko żądania, które przyszły przed jego rozpoczęciem.
- Zapis pozostaje transakcją Firestore z tą samą kontrolą wersji i odpowiedzią 409. Po nieudanym zapisie zmiany w pamięci są cofane.
- Odczyt działa w transakcji, którą serwer zawsze cofa. Jeżeli odczyt chciał coś zmienić, jest powtarzany jako zapis.
- Format danych, reguły Firestore, kopie i przestrzenie podglądów są bez zmian, więc wycofanie to powrót do poprzedniego wdrożenia.

Nowe testy: dwa serwery na zmianę, cofnięty zapis nie zostawia śladu, odczyt równoległy z zapisem, wylogowanie na innym serwerze, utrata połączenia w trakcie zapisu.

### Wydajność całego etapu z kopiami

Pomiar z 31 grudnia 2026: cały etap 4 z automatycznymi kopiami, 9 działań na wariant. „Kopia bez przerwy” to najgorszy przypadek: przez całą walkę ten sam serwer robi kopię za kopią. Aplikacja tak nie postępuje. Trzy wiersze z kopiami dla 100 ms i 6 graczy zmierzono ponownie po dodaniu odnawiania blokady kopii, po 6 działań. Mediana w ms, w nawiasie 95. percentyl.

| Opóźnienie bazy | Baza, gracze, serwery | Kopie | Działanie w walce | Wszyscy widzą zmianę | Koniec sesji |
|---|---|---|---|---|---|
| 100 ms | 1 kampania, 6, 1 | warstwa danych z produkcji, bez kopii | 292 (1453) | 3996 (5667) | 294 |
| 100 ms | 1 kampania, 6, 1 | wyłączone | 265 (277) | 688 (705) | 274 |
| 100 ms | 1 kampania, 6, 1 | jak na produkcji | 274 (279) | 701 (705) | 1942 |
| 100 ms | 1 kampania, 6, 1 | bez przerwy | 260 (273) | 670 (686) | 1893 |
| 100 ms | 1 kampania, 6, 3 | bez przerwy | 266 (275) | 977 (984) | 1896 |
| 100 ms | 1 kampania, 10, 1 | bez przerwy | 263 (275) | 733 (753) | 1923 |
| 10 ms | 1 kampania, 6, 1 | bez przerwy | 69 (85) | 211 (256) | 500 |
| 10 ms | 20 kampanii, 6, 1 | wyłączone | 113 (131) | 281 (306) | 111 |
| 10 ms | 20 kampanii, 6, 1 | bez przerwy | 115 (232) | 322 (419) | 671 |

- Przy obecnej wielkości bazy kopia nie zmienia czasu działań w walce. Różnice do kilkunastu ms to rozrzut pomiaru.
- Pierwszy serwer nowej wersji czeka na kopię 1,8–2,2 s (100 ms) lub 0,5 s (10 ms). Każdy następny sprawdza tylko listę kopii: 125 lub 32 ms.
- Sześć serwerów uruchomionych jednocześnie zrobiło jedną kopię, a żaden nie otworzył bazy przed jej końcem.

Powtórzenie: `PERF_ARGS="--copies=off,on,busy" npm run perf:emulator`.

### Region Vercela

Wybór: **`fra1` (Frankfurt)**, zaakceptowany przez Michała 31 grudnia 2026 pod warunkiem braku dodatkowych kosztów. Konfiguracja nie jest jeszcze zmieniona.

| Region | Do bazy `eur3` (Belgia i Holandia) | Od gracza w Polsce, 5 połączeń |
|---|---|---|
| `fra1` Frankfurt | sąsiedni kraj | 38–52 ms |
| `cdg1` Paryż | sąsiedni kraj | 41–71 ms |
| `arn1` Sztokholm | dalej | 38–59 ms |
| `dub1` Dublin | dalej | 50–66 ms |
| `iad1` Waszyngton (dziś) | inny kontynent | 131–149 ms |

- Czas do gracza zmierzono 31 grudnia 2026 do centrów danych AWS w tych samych miastach. Czas z funkcji do bazy pokaże dopiero podgląd z nowym regionem.
- **Koszt: 0 zł.** Plan Hobby pozwala wybrać [jeden region](https://vercel.com/docs/functions/configuring-functions/region), a po przekroczeniu [darmowych limitów](https://vercel.com/docs/plans/hobby) projekt jest wstrzymywany, a nie obciążany. Stawki zależne od regionu dotyczą planu Pro. Dokumentacja nie mówi wprost, że limity Hobby są takie same w każdym regionie.
- Firestore ma [10 GiB transferu miesięcznie za darmo](https://cloud.google.com/firestore/pricing) i tę samą stawkę dla Europy i USA.
- Przed zmianą trzeba potwierdzić w panelu Vercela, że projekt jest w planie Hobby.
- Zmiana to `"regions": ["fra1"]` w `vercel.json` i nowe wdrożenie. Wycofanie: usunięcie wpisu i kolejne wdrożenie.

Osobno: Vercel dopuszcza dziś funkcje do [300 s](https://vercel.com/docs/limits). Wydłużenie połączenia z 45 s do około 4,5 minuty zmniejszyłoby odczyty bezczynnych kart około sześciokrotnie. To zmiana `vercel.json`, warto ją rozważyć razem z A.

## 2. Silnik walki (#26)

### Stan obecny

- `server/battles.mjs` ma 1316 linii, z czego funkcja `handleBattles` ponad 900. Sprawdza dostęp, wczytuje i uaktualnia stare zapisy, przygotowuje widok, prowadzi tury, rozlicza ataki i wywołuje 19 modułów klas, czarów i stanów.
- Zdolności klas i czary są już w osobnych modułach o podobnym układzie. Tego nie trzeba przebudowywać.
- Oczekujące rzuty zapisane są w kilkunastu miejscach stanu walki. Reguły „co wolno teraz zrobić” powtarzają się w co najmniej siedmiu listach: dla rzucanego czaru, stref, ruchu stref, akcji legendarnych, następnej tury, zakończenia walki i zastępowania gracza przez MG. Nowa zdolność wymaga dziś poprawienia kilku z nich.
- Po każdym działaniu wykonuje się ponad 20 kroków uzgadniających stan. Ich kolejność ma znaczenie, ale nie jest nigdzie opisana.
- Testy obejmują 97,9% linii `battles.mjs` i 96,6% rozgałęzień. Jedyna większa luka to uaktualnianie najstarszych zapisów walki.

### Podział

```text
server/battles.mjs          adres, uprawnienia, transakcja, zapis
server/battle/load.mjs      wczytanie i uaktualnienie starszych zapisów
server/battle/view.mjs      widok MG i widok gracza
server/battle/turns.mjs     początek, następna tura, koniec
server/battle/waiting.mjs   oczekujące rozstrzygnięcia: kto, co blokują, co dalej
server/battle/actions.mjs   lista obsługi działań w ustalonej kolejności
server/battle/attack.mjs    atak, obrażenia, Weapon Mastery
server/battle/basic.mjs     ruch, wstawanie, unik, prośba do MG, rozstrzygnięcie MG
server/battle/settle.mjs    kroki po działaniu, w ustalonej kolejności
```

Zwykłe funkcje i tablice. Bez klas, frameworka, szyny zdarzeń i nowych zależności. Istniejące moduły klas i czarów zostają na miejscu.

Obiekt `context` przekazywany dziś modułom (`db`, `b`, `body`, `gm`, `canControl`, `log` itd.) powstaje w jednym miejscu. Interfejs (`LiveBattle.tsx`, 706 linii) pozostaje bez zmian; jego podział pasuje do [#38](https://github.com/DnD-RnR/DnD-RnR/issues/38).

### Oczekujące rzuty

`waiting.mjs` zastępuje powtarzane listy jedną tabelą. Każdy wpis mówi: skąd wiadomo, że coś czeka, kto rozstrzyga, które działania są wtedy dozwolone, czy blokuje turę i koniec walki oraz czy MG może zastąpić gracza.

| Co czeka | Gdzie jest zapisane | Kto rozstrzyga | Następny stan |
|---|---|---|---|
| Rzucany czar | `pending` typu `casting` | uprawnieni do Counterspell | czar działa albo zostaje przerwany |
| Atak czarem, rzuty obronne, skutek | `pending` typu `spell`, etapy `attack`, `save`, `effect` | rzucający, potem cele | kolejny etap albo koniec |
| Obrażenia po trafieniu | `pending` typu `damage` | atakujący | koncentracja celu, odwet, powrót do tury |
| Prośba do MG | `pending` typu `request` | MG | powrót do tury |
| Sanctuary | `pending` typu `sanctuary` | atakujący | pierwotny atak, nowy cel albo rezygnacja |
| Działanie przerwane innym | `suspendedAction` | nikt | wraca po rozliczeniu przerwania |
| Obrażenia osłon i obrażenia opóźnione | `retaliations`, `delayedSpellDamage` | właściciel efektu lub MG | działanie, które przerwały |
| Koncentracja | `concentrationDC`, `concentrationChecks` | właściciel postaci | czar trwa albo się kończy |
| Relentless Rage | `relentlessRagePending` | właściciel postaci | postać zostaje w walce albo pada |
| Strefy: początek i koniec tury, położenie | `spellZones` | MG lub gracz | tura toczy się dalej |
| Akcje legendarne | `legendaryWindow` | MG | następna tura |
| Spadanie | `falling` | MG | obrażenia albo bezpieczne lądowanie |
| Nadmiarowa inspiracja | zasoby postaci | gracz lub MG | tura toczy się dalej |

Zapis w bazie się nie zmienia: tabela czyta istniejące pola. Każde przejście ma test, a test kompletności odrzuca rodzaj oczekiwania bez wpisu w tabeli.

### Zdarzenia i reakcje

Lista zdarzeń nie powstała, choć była w planie. Dziś nic by jej nie używało, bo porównanie stanu przed działaniem i po nim wystarcza krokom końcowym, a jej kształt zależy od konkretnych reakcji. Powstanie razem z [#29](https://github.com/DnD-RnR/DnD-RnR/issues/29).

Reakcja będzie nowym wpisem w `waiting.mjs`. Działanie wstrzyma się istniejącym `suspendedAction` i wróci po decyzji.

### Synchronizacja

Bez zmian: jedna wersja walki, 409 przy konflikcie, pusty sygnał SSE i ponowne pobranie widoku. Oczekujące rzuty są częścią zapisanej walki, więc przetrwają utratę połączenia i restart serwera.

### Jak udowodnić, że nic się nie zmieniło

Nowy test odtwarza te same walki, z tymi samymi rzutami, na kodzie z produkcji (`f739a0c`) i na nowym kodzie. Porównuje zapisany stan, widok MG, widok gracza i komunikaty odmowy. Pobieranie starego wydania już działa w `tests/emulator/old-release.mjs`. Zestaw obejmie każdy rodzaj działania i każde oczekiwanie z tabeli. Wszystkie obecne testy pozostają bez zmian.

### Kroki

Każdy krok to osobny Pull Request, możliwy do samodzielnego cofnięcia.

| Krok | Zakres |
|---|---|
| 1 | Test porównawczy oraz testy najstarszych zapisów walki |
| 2 | `view.mjs` i `load.mjs` |
| 3 | `settle.mjs`: kroki końcowe jako opisana lista |
| 4 | `turns.mjs` |
| 5 | `attack.mjs` i `basic.mjs` |
| 6 | `waiting.mjs`: jedna tabela zamiast powtarzanych list |
| 7 | `actions.mjs` i lista zdarzeń |

Przy kroku 2 naprawiany jest drobny błąd diagnostyki: gdy przygotowanie odpowiedzi się nie powiedzie, dziennik pokazuje błąd cofania zamiast prawdziwej przyczyny. Dane są już dziś bezpieczne, bo cała zmiana się cofa.

### Wynik, 31 grudnia 2026

- `battles.mjs` ma 92 linie zamiast 1316. Doszły cztery pliki spoza planu: `fighters.mjs` (postać z karty), `damage.mjs`, `ruling.mjs` (decyzje MG) oraz `waiting.mjs` z jedną tabelą zamiast powtarzanych list.
- Porównanie samego podziału z produkcją: 22 566 żądań, 578 rodzajów działań, zero różnic. Późniejsze zmiany zasad (remisy i Alert) różnią się od produkcji tylko w walkach z remisem lub atutem Alert.
- Kroki 2–7 są w jednym Pull Requeście, w dwóch commitach, bo moduły zależą od siebie nawzajem. Cofnięcie to jeden `git revert`.

## 3. Porządki (#28)

### Jak sprawdzono

1. Porównanie wszystkich tras serwera z wywołaniami w `src/`.
2. Nagranie żądań prawdziwej przeglądarki podczas całego zestawu E2E: 36 różnych tras, żadna z listy poniżej.
3. Przeszukanie importów, `package.json`, CI, dokumentacji i testów.
4. Pokrycie kodu testami.

### Usunięte 31 grudnia 2026

Tabela `origin_feat_catalog` i jej rekordy zostają, zgodnie z ustaleniem o nieusuwaniu tabel produkcyjnych. Usunięto także `POST /api/games/:id/equipment`; testy korzystają z `/equipment/batch`.

| Element | Dowód | Uwagi |
|---|---|---|
| `GET /api/games/:id/snapshot` | brak w `src/` i nagraniu; używają go tylko testy | |
| `GET /api/games/:id/events` | klient łączy się wyłącznie z `/api/sync/events` | razem z obsługą odcisku zmian jednej gry w `game-events.mjs` |
| `/api/games/:id/monsters` | klient używa `/api/monsters/private` | testy przeniesione na nowy adres |
| `POST /api/monsters/private/copy` | brak w `src/` i nagraniu | |
| `GET /api/monsters/srd` i `/api/monsters/srd/:id` | bestiariusz jest wbudowany w aplikację | |
| `GET /api/weapons`, `GET /api/armors` | brak w `src/`; katalog daje `/api/equipment-catalog` | tabele zostają, używa ich ekwipunek |
| `GET /api/origin-feats`, `npm run db:seed-origin-feats` | brak w `src/` i nagraniu; atuty pochodzą z `shared/origin-feats.json`, a tabelę uzupełnia start serwera | |
| Skrypty `check-bobas-battle-spells`, `cleanup-auto-sample-monsters`, `create-pepe-test-player`, `equip-aldric`, `finish-cleared-testowa-g-battle`, `heal-bobas`, `initialize-monsters`, `initialize-spell-resources`, `inspect-test-character`, `reset-bobas-equipment`, `seed-testowa-g-monsters` | bez odwołań w kodzie, CI i dokumentach; ostatnia zmiana 31 października 2026 | jednorazowe naprawy; część zapisuje bezpośrednio do bazy. Zostaną w historii Git |
| `weaponById`, `eligibleOriginFeatNames` | brak użycia poza definicją | |

Otwarta od dawna karta przeglądarki może mieć starszą wersję aplikacji, ale żadna z tych tras nie jest potrzebna także w wersji z etapu 2.

### Jeszcze nie usuwać

| Element | Dlaczego | Co musi się stać |
|---|---|---|
| `game_monster_entries`, `game_monster_stat_blocks` | Kopia z 30 grudnia nie zawiera w nich rekordów, ale serwer nadal je czyta, a testy na nich budują walki | Przenieść testy na prywatny katalog MG, potwierdzić pustkę w następnej kopii |
| `game_monsters` | Dawny katalog potworów, ale dziś także znacznik kampanii w `game-settings.mjs` | Zostaje |
| Uaktualnianie starych zapisów walki | Potrzebne, jeśli trwa walka zapisana dawną wersją | Najpierw testy (krok 1), potem sprawdzenie kopii |
| `db:migrate` i przebudowa starych tabel w `db.mjs` | Opisany w README import z dawnego pliku SQLite; jedna przebudowa nie ma testu | Decyzja, czy ktoś ma jeszcze taki plik |
| `preview-gm-link.mjs`, `/api/preview-login`, `mobile-preview.html` | Narzędzia do podglądów i testów | Zostają |

Usuwany jest kod, a nie dane w Firestore. Każda grupa ma osobny Pull Request.

## Decyzje do podjęcia

- [x] #27: wariant B. Michał i Radek: tak
- [x] #27: przeniesienie funkcji do Europy. Michał: region `fra1`
- [ ] #27: potwierdzenie w panelu Vercela, że projekt jest w planie Hobby, czyli bez dodatkowych kosztów
- [ ] #27: termin zmiany regionu, jako osobne wdrożenie
- [x] #26: podział i kolejność kroków. Michał i Radek: tak
- [x] #28: usuwanie tylko elementów o potwierdzonym braku użycia, bez danych i tabel produkcyjnych
- [ ] #28: czy zachować import z dawnego pliku SQLite
