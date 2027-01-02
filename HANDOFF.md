# Przekazanie projektu DnD RnR

Stan na 2 stycznia 2027. Dokument jest dla nowej sesji Claude Code, która nie zna wcześniejszych rozmów.

**Najważniejsze:** produkcja działa na etapie 5B.1. Etap 5B.2 (klasy i podklasy) nie jest rozpoczęty. Jego [plan](#9-plan-etapu-5b2-propozycja) jest propozycją i czeka na akceptację Michała. Do tego czasu nie pisz kodu 5B.2.

## 1. Od czego zacząć

1. Przeczytaj [AGENTS.md](AGENTS.md). To obowiązujące zasady, w tym granice tego, co wolno bez zgody.
2. Sprawdź stan, bo ten dokument mógł się zestarzeć:

   ```sh
   git fetch
   git status
   git log --oneline -5 origin/master
   gh pr list
   gh issue list --state open
   ```

3. Przeczytaj [PROJECT_MASTER.md](PROJECT_MASTER.md) i [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Przed mechaniką także [docs/RULES_COMPLIANCE.md](docs/RULES_COMPLIANCE.md) i [docs/HOMEBREW.md](docs/HOMEBREW.md).
4. Zapytaj Michała o decyzje z [punktu 9](#decyzje-potrzebne-przed-startem), jeśli jeszcze ich nie podjął.

Gdy dokumenty się różnią, pierwszeństwo mają `AGENTS.md`, `PROJECT_MASTER.md` i dokumenty w `docs/`. Ten plik jest ich streszczeniem, z wyjątkiem planu 5B.2, który na razie jest tylko tutaj.

## 2. Stan projektu i produkcji

DnD RnR to aplikacja do prowadzenia sesji D&D 2024: karty postaci, kampanie, sesje i wspólna walka. Używa jej jedna mała drużyna, mniej więcej raz w miesiącu. Projekt jest niezależny od EverdiceAI.

| | |
|---|---|
| Produkcja | https://dnd-rnr.vercel.app/ |
| Kod na produkcji | `36a6255`, etap 5B.1, wdrożony 2 stycznia 2027 z [#129](https://github.com/DnD-RnR/DnD-RnR/pull/129) |
| Wdrażanie | Vercel, automatycznie po każdej zmianie na `master` |
| Dane | Cloud Firestore, przestrzeń `main`; 346 rekordów, 15 postaci |
| Technologia | React 19, TypeScript, Vite; serwer Node.js 24 bez frameworka; SQLite w pamięci serwera |
| Repozytorium | publiczne i takie ma pozostać |
| Zadania | [Issues](https://github.com/DnD-RnR/DnD-RnR/issues) i [tablica projektu](https://github.com/orgs/DnD-RnR/projects/1) |

Po wdrożeniu sprawdzono: `/api/health` odpowiada poprawnie, niezalogowana osoba nie dostaje danych, strona logowania działa na komputerze i telefonie, a dane są identyczne z kopią sprzed wdrożenia. **Nie sprawdzono** gry po zalogowaniu na produkcji, bo wymagałaby konta i zapisów.

Otwarty jest Pull Request [#130](https://github.com/DnD-RnR/DnD-RnR/pull/130): dokumentacja wdrożenia 5B.1, przesunięty punkt odniesienia testów i ten dokument. Nie zmienia aplikacji, ale jego scalenie ponownie ją wdroży, więc wymaga zgody Michała.

## 3. Zakończone etapy i audyty

| Etap | Wynik | Wdrożenie | Commit |
|---|---|---|---|
| Audyt początkowy | 64/100, 53 zgłoszenia | 26.12.2026 | `57af8a4` |
| 0. Organizacja | współpraca, oddzielenie pracy lokalnej od prawdziwych danych | 28.12.2026 | — |
| 1. Stabilizacja walki i sesji | spójne zakończenie walki, zastępowanie nieobecnych, ponawianie połączenia, pierwsze E2E | 29.12.2026 | — |
| 2. Bezpieczeństwo | logowanie, błędy, zależności, szyfrowane kopie | 29.12.2026 | `cfd7e4b` |
| 3. Podstawowe mechaniki | odpoczynki, Weapon Mastery, Unik, Inspiracja, rzemiosło | 30.12.2026 | `f739a0c` |
| 4. Silnik walki | podział na moduły, 0,7 s zamiast 4,1 s na synchronizację, automatyczne kopie, remisy inicjatywy | 31.12.2026 | `701251d` |
| 5. Reakcje | R01–R71, ruch, Ready, przywołane istoty | 1.01.2027 | `9b17083` |
| 5B.1. Fundament | poziomy klas, panel zdolności, wspólne mechanizmy, Polymorph | 2.01.2027 | `36a6255` |

**Audyty zewnętrzne** robi ChatGPT na podstawie raportu i kodu:

- Etap 5: trzy audyty. Trzeci nie znalazł problemów blokujących.
- Etap 5B.1: cztery audyty, na commitach `2a6a16e`, `89cf0a5`, `f1a3f31` i `15a2de9`. Wszystkie uwagi poprawiono, a etap Michał zaakceptował.

**Wyniki ostatniego wydania:** 1127 testów jednostkowych, 62 na emulatorze, 53 E2E, 36 360 porównanych żądań silnika, 0 podatności w `npm audit`. Typowe działanie w walce trwa 273 ms, a wszyscy widzą zmianę po 970 ms (pomiar na emulatorze, opóźnienie bazy 100 ms). Jedno działanie to 19 odczytów, 3 zapisy i 1 transakcja.

Pełne raporty i opisy podatności nie są publiczne. Miejsce na nie to ignorowany przez git katalog `.private/` na komputerze Michała.

## 4. Kto decyduje i jak współpracujemy

| Kto | Rola |
|---|---|
| Michał | decyduje o rozwoju, mechanikach, zasadach domowych, wdrożeniach i danych; odpowiada za kopie |
| Radek | współtwórca; udzielił stałej zgody na decyzje rozwojowe Michała. Nie czekaj na jego osobną akceptację, ale nie nadpisuj jego zmian |
| Claude | analizuje, koduje, testuje, pisze dokumentację i raporty, przygotowuje Pull Requesty. Wykonuje polecenia w terminalu, bo Michał sam ich nie uruchamia |
| ChatGPT | niezależny audyt przed wdrożeniem. Jego uwagi przekazuje Michał |

### Co wymaga osobnej zgody Michała

Każda zgoda dotyczy jednej czynności i wygasa po jej wykonaniu. **W tej chwili żadna nie jest aktywna.**

- scalenie czegokolwiek do `master`, czyli wdrożenie;
- każdy odczyt prawdziwej bazy, także kopia i porównanie danych;
- zmiana danych, migracja, usunięcie starych kopii;
- konfiguracja Firebase i Vercela, wymiana klucza, płatne usługi;
- nowa zasada domowa albo interpretacja niejasnej zasady.

Zielone CI, komunikat automatu ani zgoda z poprzedniego etapu nie zastępują tej zgody.

### Jak pracować

- **Nie pytaj ponownie o rzeczy już zaakceptowane.** Są w [punkcie 5](#5-obowiązujące-ustalenia-mechanik) i w [docs/HOMEBREW.md](docs/HOMEBREW.md).
- **Nie rozstrzygaj sam niejasnych zasad.** Przedstaw konkretny problem, przykład z gry i rekomendację. Zbierz wątpliwości i pokaż je razem.
- **Rozpoczętą mechanikę doprowadź do końca:** serwer, interfejs gracza i MG, telefon, testy. Znany brak wymaga uzasadnienia technicznego albo zgody.
- **Nie komplikuj aplikacji bez potrzeby.** Cechy bierne działają bez pytań, a gracz widzi tylko to, czego może teraz użyć.
- Jedna powiązana grupa zmian to jedna gałąź i jeden Pull Request. Bez force push i bez wypychania na `master`.
- Zadanie zamykaj dopiero, gdy spełnia wszystkie kryteria. Nikogo nie przypisuj bez uzgodnienia. Aktualizuj statusy na tablicy.
- Podawaj rzeczywiste wyniki testów. To, czego nie sprawdzono, napisz wprost.
- Odpowiadaj Michałowi po polsku.

## 5. Obowiązujące ustalenia mechanik

Pełna treść z uzasadnieniem: [docs/HOMEBREW.md](docs/HOMEBREW.md). Gdy skrót poniżej się różni, obowiązuje tamten dokument.

### Zasady ogólne

- Obowiązuje D&D 2024. Nie mieszaj go z edycją 2014. Źródła: [dnd2024.wikidot.com](https://dnd2024.wikidot.com/) i SRD 5.2.1.
- Homebrew i Unearthed Arcana tylko za zgodą Michała.
- VERIFIED wymaga porównania ze stroną, daty i testu. Sama obecność w kodzie nie wystarcza.
- Serwer rozstrzyga reguły i uprawnienia. Gracz nie dostaje ukrytych ST, KP, kości ani premii potworów, także pośrednio.
- Aplikacja nie ma mapy. Odległości, osłonę, światło i trasy potwierdza MG.

### Decyzje i interpretacje

| ID | Ustalenie |
|---|---|
| DEC-01 | Racja przy długim odpoczynku to ustawienie kampanii; w nowych wyłączone. 16 godzin przerwy między długimi odpoczynkami potwierdza MG |
| DEC-02 | Atakiem wręcz można ogłuszyć zamiast zabić: cel ma 1 PW i jest nieprzytomny, zgodnie z SRD |
| DEC-03 | Rozszerzony zakres krytyczny Championa trafia niezależnie od KP |
| DEC-04 | Wieloklasowość i atuty ogólne wchodzą do aplikacji (5B.3 i 5B.4) |
| INT-01 | Po kolejnym przerwaniu długiego odpoczynku godzina liczy się od poprzedniego przerwania |
| INT-02 | Pieśń Musician po ukończonym odpoczynku, z instrumentem w ekwipunku |
| INIT-01 | Remisy inicjatywy: postacie rozstrzygają gracze, potwory MG |
| FORM-01 | Pod Polymorph nie działają zdolności klasy i gatunku, atuty ani ekwipunek |
| FORM-02 | Premie Szału są zawieszone, ale czas płynie. Podtrzymuje go atak bestii albo wymuszony rzut obronny wroga. Tak samo płynie czas innych zdolności |
| FORM-03 | Po Polymorph wraca trwający Wild Shape, zakończony nie |
| FORM-04 | Zostaje większa pula tymczasowych PW. Z końcem efektu znika tylko jego własna pula. Pula o nieznanym źródle zostaje |
| FORM-05 | Wcześniej rzucony czar działa, jeśli nie wymaga mowy ani czynności niemożliwych dla bestii. Wątpliwości MG potwierdza raz |

### Reakcje

| ID | Ustalenie |
|---|---|
| REA-01 | Deflect Attacks przekierowuje główny typ obrażeń ataku |
| REA-02 | Parry działa także na obrażenia Graze |
| REA-03 | Superior Hunter's Defense: odporność na wszystkie typy danego zdarzenia, do końca tury |
| REA-04 | Reactive Strike działa też po teleportacji i przemieszczeniu wbrew woli |
| REA-05 | Spell Thief liczy krąg użytego miejsca |
| REA-06 | Time Dilation: późniejsza utrata PW nie jest obrażeniami |
| REA-07 | Odporność z ostatniej kuli Effulgent Spheres trwa do początku następnej tury |
| REA-08 | Holy Star of Mystra odbija cały czar, a odbijający nie dostaje obrażeń |
| REA-09 | Revivification działa też na siebie |
| REA-10 | Agile Strikes przy Inspiring Movement: cios przed ruchem, w trakcie albo po nim |
| REA-11 | Magic Missile w jedną istotę to jedno zdarzenie obrażeń i jeden rzut na koncentrację |
| REA-12 | Tortoise Shell słabnie po własnej teleportacji, nie po przemieszczeniu wbrew woli |
| REA-13 | Survivor sam przerzuca kość 9 lub niższą |
| REA-14 | Najtańsza skuteczna reakcja jest zaznaczona, nieskuteczne nie są proponowane |
| REA-15 | Losowy cel przy Confusion wskazuje MG |
| REA-16 | W scenie poza walką ile minęło czasu, mówi MG |
| REA-17 | Redukcje dzielą się tak, żeby cel stracił najmniej PW |
| REA-18 | Ready odpowiada zaraz po wyzwalaczu; początek i koniec rzucania czaru to dwa wyzwalacze |
| REA-19 | MG może opisać całą scenę naraz. Opis przestaje dotyczyć istoty, która się przemieściła |
| REA-20 | Gdy Ready przerwie rzucanie czaru, miejsce na czar zostaje |

Poza zakresem jest Absorb Elements (R13). Rejestr wszystkich reakcji: [docs/REACTIONS.md](docs/REACTIONS.md).

### Położenie i ukrycie

- Kto stoi w aurze albo obszarze, wskazuje MG. Potwierdza ponownie dopiero po zmianie położenia i tylko dla istot, których dotyczy.
- O warunkach ukrycia zawsze decyduje MG, także na serwerze. Odmowa nic nie kosztuje.

### Zasady etapu 5B, przyjęte 1 stycznia 2027

1. Czary opisowe: aplikacja rozlicza każdy element mechaniczny, fabułę MG.
2. Wchodzą wszystkie atuty ogólne z podręcznika, 48 z dodatków i Pack Fighting.
3. Klasy i podklasy są równorzędne. O kolejności decydują tylko zależności techniczne.
4. Model danych można rozszerzyć o wieloklasowość. Istniejące postacie działają bez zmian, a wycofanie wersji nie może zniszczyć poziomów klas.
5. Cztery osobne wdrożenia: 5B.1, 5B.2, 5B.3, 5B.4.

## 6. Testowanie

Szczegóły: [docs/TESTING.md](docs/TESTING.md).

| Kiedy | Polecenia |
|---|---|
| Zawsze przed oddaniem | `npm test`, `npm run typecheck`, `npm run build` |
| Zmiana zapisu, sesji lub interfejsu | także `npm run test:emulator` i `npm run test:e2e` |
| Zmiana silnika walki | także `npm run test:engine` |
| Przed wdrożeniem etapu | wszystko, `npm run perf:emulator` i `npm audit` |

- Poprawka zaczyna się od testu, który pokazuje błąd.
- Świadomą zmianę mechaniki wpisz do `intended` w `tests/engine/both.mjs`. Punkt odniesienia to dziś `36a6255`.
- Po wdrożeniu przesuń punkt odniesienia w `tests/engine/run.mjs` i `previousRelease` w `tests/emulator/rollback.test.mjs`. Stałej `beforeClassLevels` nie ruszaj: to ostatnia wersja, która nie zna poziomów klas.

Wskazówki dla Windows:

- E2E działa z zainstalowanym Edge: `PLAYWRIGHT_CHANNEL=msedge`.
- Nie uruchamiaj testów jednostkowych, emulatora i E2E jednocześnie. Zajmują te same porty i obciążają komputer.
- Przy równoległych E2E system może wyczerpać porty lokalne (`EADDRINUSE` przy łączeniu). To nie błąd aplikacji. Podziel testy na dwie tury i odczekaj chwilę między nimi.
- Test E2E, który działa jako MG po zmianie zrobionej przez gracza, musi poczekać na odświeżenie widoku. Inaczej dostanie poprawne 409. Wzór: `caughtUp` w `tests/e2e/positions.spec.mjs`.

## 7. Bezpieczeństwo, kopie i wdrażanie

### Bezpieczeństwo

- Pracuj na emulatorze i danych syntetycznych: `npm run local` i testy. Plik `.env` nie jest do tego potrzebny. Nie wyświetlaj jego zawartości ani kluczy.
- Argument `--production=…` tylko po zgodzie na konkretne polecenie. Nie dodawaj go do skryptów.
- Nie osłabiaj `server/firestore-target.mjs` ani oddzielenia `preview-…` w `api/index.mjs`.
- Nie omijaj zabezpieczeń i nie zmieniaj uprawnień plików.
- Do repozytorium, Issues i Pull Requestów nie trafiają sekrety, adresy e-mail, dane graczy, kopie, raporty audytów ani opisy podatności.
- CI nie ma sekretów, nie łączy się z prawdziwą bazą i niczego nie wdraża. Tak ma zostać.
- Nie aktualizuj zależności przy okazji. Nie używaj `npm audit fix --force`.

### Kopie

Pełne zasady: [docs/BACKUP_POLICY.md](docs/BACKUP_POLICY.md).

- **W chmurze:** aplikacja sama zapisuje kopię na początku i końcu sesji, po zmianach kart i przed otwarciem bazy przez nową wersję.
- **Na komputerze:** zaszyfrowany plik przed każdą aktualizacją produkcji, z próbą odtworzenia na emulatorze.
- W każdej warstwie zostaje pięć ostatnich sprawdzonych kopii.
- Ostatnia zaszyfrowana kopia powstała 2 stycznia 2027 przed wdrożeniem 5B.1: 346 rekordów, 0 różnic po odtworzeniu. Przed następnym wdrożeniem trzeba zrobić nową.

### Wdrożenie etapu, krok po kroku

1. Gałąź integracyjna, pełne testy, zielone CI, audyt ChatGPT i poprawki.
2. Raport gotowości dla Michała: zakres, wyniki, znane ograniczenia, skutki wycofania.
3. Za zgodą: kopia `npm run db:backup -- --production=<FIREBASE_PROJECT_ID> --przed-zmiana` i `npm run db:backup:verify`. Zapisz adres obecnego wdrożenia w Vercelu, do którego można wrócić.
4. Za zgodą: sprawdzenie, że nikt nie gra, i scalenie Pull Requestu przez „Create a merge commit”.
5. Poczekaj na Vercel. Sprawdź `/api/health`, logowanie na komputerze i telefonie oraz brak błędów.
6. Za zgodą: jednorazowe porównanie danych z kopią.
7. Zaktualizuj Issues, tablicę, `CHANGELOG.md`, `ROADMAP.md`, `PROJECT_MASTER.md`, tabelę prób odtworzenia i punkty odniesienia testów.
8. Raport końcowy.

Wycofanie: **Instant Rollback** w Vercelu, potem `git revert -m 1`. Danych nie przywracaj z kopii, jeśli nie są uszkodzone. Skutki cofnięcia opisuje [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md#wycofanie). Starsza wersja usuwa z rekordów nieznane pola, więc nowe dane trafiają do nowych tabel albo do pól JSON.

## 8. Otwarte zadania i znane ograniczenia

### Zadania

| Zakres | Issues | Co zostało |
|---|---|---|
| Etap 2 | #13, #14, #15, #16 | pozostałe kryteria z prywatnego rejestru, miejsce drugiego egzemplarza kopii, wymagana kontrola zależności w CI |
| Etap 5B.2 | #115–#126, zbiorcze #30 | wszystkie klasy i podklasy, plan niżej |
| Etap 5B.3 | #31, #127 | czary oraz atuty, style walki i dary epickie |
| Etap 5B.4 | #128 | wybór drugiej i kolejnej klasy |
| Etap 6 | #33–#41, #102 | wygoda, telefon, szybsze równoczesne logowanie |
| Etap 7 | #42–#46 | funkcje wymagające decyzji Michała |
| Etap 8 | #47 | ponowny audyt |

### Sprawy czekające na decyzję lub działanie Michała

- zgoda na scalenie [#130](https://github.com/DnD-RnR/DnD-RnR/pull/130);
- akceptacja planu 5B.2;
- darmowy monitoring: kto zakłada konto i dostaje powiadomienia ([docs/ALERTS.md](docs/ALERTS.md));
- miejsce drugiego egzemplarza zaszyfrowanych kopii;
- wymiana klucza Firebase: przygotowany jest tylko prywatny plan;
- region Vercela: zaakceptowany kierunek to `fra1`, konfiguracji nie zmieniono.

### Ograniczenia aplikacji

- Brak mapy. Położenie potwierdza MG.
- Gracz nie może jeszcze wybrać drugiej klasy. Serwer już bezpiecznie przechowuje jej poziomy.
- Polymorph zna 90 bestii z SRD i nie pokazuje prywatnych potworów MG.
- O końcu lotu MG dowiaduje się przy pierwszym działaniu po wygaśnięciu efektu.
- Z 525 czarów 108 rozlicza aplikacja, 14 częściowo, resztę MG ([shared/spell-automation.json](shared/spell-automation.json)).
- Część istot nie ma karty w SRD. MG wpisuje ją do swojego bestiariusza.
- Płatne kopie Google i cofanie do dowolnej minuty są wyłączone.
- Brak testu E2E awansu.
- Dług techniczny: `LiveBattle.tsx` skupia zbyt wiele, serwer nie ma sprawdzania typów ani lintera, a wszystkie kampanie są w jednym widoku danych.

## 9. Plan etapu 5B.2 (propozycja)

**Status: czeka na akceptację Michała.** Zakres wynika z zaakceptowanego planu 5B i zadań #115–#126. Podział na części, kolejność i rekomendacje KLS są propozycją.

Plan powstał 2 stycznia 2027 z porównania kodu `36a6255` ze stronami źródłowymi 12 klas i 48 podklas. Kod sprawdzono przez przegląd, bez uruchamiania każdej cechy.

### Zakres

Do zrobienia jest 36 cech klas, 130 cech podklas, 10 inwokacji i cztery cechy działające częściowo. W 5B.1 powstały już Evasion, Cunning Action, Stunning Strike, Aura of Protection, Aura of Courage, Aura Expansion, Radiant Strikes i Eldritch Smite, choć zadania nadal je wymieniają. Przy nich zostaje porównanie ze źródłem i odznaczenie.

Zakres obejmuje 48 podklas z podręcznika, czyli te dostępne w aplikacji. Podklasy z dodatków i „Variant Features” widoczne na wiki do niego nie należą.

Przy tym planie znaleziono pięć luk, których nie ma w zadaniach. Po akceptacji planu trzeba je tam dopisać:

| Cecha | Czego brakuje | Zadanie |
|---|---|---|
| The Third Eye (Diviner, 10. poziom) | całej cechy, także w katalogu. Do poprawy jest też `scripts/build-trait-data.mjs` | #118 |
| Improved Illusions (Illusionist) | czarów iluzji bez komponentu V, większego zasięgu i Minor Illusion akcją dodatkową. Działa sama znajomość sztuczki | #118 |
| Phantasmal Creatures (Illusionist) | rzucenia bez miejsca, z połową PW ducha. Działa samo przygotowanie czarów | #118 |
| Star Map (Circle of the Stars) | darmowych użyć Guiding Bolt. Działa samo przygotowanie czarów | #119 |
| Beguiling Magic (College of Glamour) | rzutu obronnego po czarze Enchantment lub Illusion. Działa samo przygotowanie czarów | #116 |

Nagłówki cech porównano ze wszystkimi 60 stronami i poza The Third Eye niczego w katalogu nie brakuje. Działanie pozostałych cech trzeba dopiero porównać, więc mogą wyjść następne częściowe.

### Decyzje potrzebne przed startem

Do akceptacji jest podział, kolejność, pięć luk z tabeli wyżej i nowe zadanie na wspólne mechanizmy M1–M5 (proponowane oznaczenie MEC-02).

Poniższe interpretacje **nie obowiązują**, dopóki Michał ich nie przyjmie. Przyjęte trafią do [docs/HOMEBREW.md](docs/HOMEBREW.md).

| ID | Pytanie | Przykład | Rekomendacja |
|---|---|---|---|
| KLS-01 | Szał trwa najwyżej 10 minut. Aplikacja celowo nie ma tego limitu w walce (`1769ad1`), ale decyzja nie jest zapisana. Zostawić? | Walka trwałaby ponad 100 rund | zostawić i wpisać jako zasadę domową |
| KLS-02 | Czy 20 ze Stroke of Luck albo Portent w ataku to trafienie krytyczne? | Łotrzyk pudłuje i zamienia rzut na 20 | tak: wynik kości to 20. Tak samo 1 z Portent to pudło |
| KLS-03 | Czy koszt Cunning Strike odejmuje się przed podwojeniem kości przy trafieniu krytycznym? | 5. poziom, 3k6, Poison, trafienie krytyczne | tak: zostaje 2k6, po podwojeniu 4k6 |
| KLS-04 | Co podwaja Death Strike? | Sztylet 6, Sneak Attack 30, Hunter’s Mark 4 | wszystkie obrażenia tego ataku (80), dopiero potem odporności |
| KLS-05 | Czy druga tura z Thief’s Reflexes jest pełną turą? | Efekt „do początku twojej następnej tury” | tak: kończy takie efekty, odnawia reakcję i limity „raz na turę” |
| KLS-06 | Czy darmowe Step of the Wind po innej akcji dodatkowej (Fleet Step) kosztuje punkt? | Mnich robi Flurry of Blows, potem Step of the Wind | sam Zryw za darmo, Zryw z Wycofaniem za 1 punkt |
| KLS-07 | Czy trafienie krytyczne podwaja kości Divine Smite? | Smite 2k8 przy naturalnej 20 | tak: to dodatkowe obrażenia tego ataku |
| KLS-08 | Skąd gracz wie o dodatkowej kości Divine Smite przeciw Fiend i Undead? | Przebrany diabeł | kość dolicza aplikacja po potwierdzeniu MG. Gracz widzi ją dopiero przy rzucie |
| KLS-09 | Ile PW daje Undying Sentinel? | Paladyn 15. poziomu spada do 0 | 1 + 45 = 46 PW |
| KLS-10 | „Pierwsze trafienie w turze” przy Unbreakable Majesty: każdego atakującego czy czyjekolwiek? | W tej samej turze trafia ogr, a reakcją goblin | każdego atakującego osobno |
| KLS-11 | Czy Starry Form i Wild Shape mogą trwać razem? | Druid świeci jak Smok, potem zmienia się w wilka | tak: żadna zasada nie kończy Starry Form, a każda forma kosztuje osobne użycie |
| KLS-12 | Czyja akcja dodatkowa używa Wrath of the Sea przekazanego przez Oceanic Gift? | Druid otacza falą wojownika | tego, kogo otacza fala, ze ST i Mądrością druida |
| KLS-13 | Czy Healing Illusion leczy, gdy iluzja znika, bo kleryk spadł do 0 PW? | Kleryk 17. poziomu pada | tak: zasada nie ogranicza powodu końca, więc kleryk odzyskuje 17 PW |
| KLS-14 | Empowered Evocation i Magic Missile: premia do jednego pocisku czy do każdego? | 3 pociski, Inteligencja +4 | do jednego rzutu, czyli łącznie +4 |
| KLS-15 | Tabela Wild Magic zawiera czary, które dziś są opisowe: Fog Cloud, Grease, Levitate, Mirror Image, See Invisibility. Robić je teraz? | Wynik 57–60 | tak, razem z tabelą. Inaczej cecha byłaby niepełna do 5B.3 |

Lista nie jest zamknięta. Przy szczegółowym porównaniu mogą dojść następne pytania. Zbieraj je dla całej klasy i przedstawiaj razem.

### Kolejność

Najpierw powstają mechanizmy, których potrzebuje kilka klas. Każdy wchodzi od razu z jedną prawdziwą cechą, żeby nie powstał nieużywany kod.

| Część | Mechanizm | Czego dotyczy | Gdzie dopisać |
|---|---|---|---|
| M1 | Rzuty k20 i inicjatywa: najniższy wynik 10, zamiana rzutu, przerzut po porażce, brak ułatwienia, wybory przy inicjatywie | Reliable Talent, Portent, Stroke of Luck, Disciplined Survivor, Elusive, Trance of Order, Tandem Footwork, Uncanny Metabolism, Superior Inspiration | `server/reactions/d20.mjs`, `rolls.mjs`, `server/battle/initiative.mjs` |
| M2 | Stany czasowe z klasy, obszary wokół postaci, odnowienie użycia innym zasobem | Starry Form, Innate Sorcery, Elder Champion, Avenging Angel, Elemental Attunement, Superior Defense, Wrath of the Sea, Corona of Light | `shared/timed-effects.mjs`, `server/class-abilities.mjs`, `server/standing.mjs`, `shared/class-pools.mjs` |
| M3 | Trafienie: kilka dodatków naraz, koszt w kościach, rzut obronny i skutek, znak na celu, czar rzucany po trafieniu, dodatkowy atak | Cunning Strike, Open Hand Technique, Hunter’s Mark, Divine Smite, Dreadful Strike, War Priest, Horde Breaker | `server/riders.mjs`, `server/battle/attack.mjs`, `server/reactions/marks.mjs` |
| M4 | Zmiana czaru w chwili rzucania: koszt, czas, komponenty, ST, cele, kości, wynik rzutu obronnego, rzucenie bez miejsca lub bez koncentracji | Metamagic, Sculpt Spells, Overchannel, Potent Cantrip, Magical Ambush, Swift Spells, Fey Reinforcements | `server/spell-combat.mjs`, `freeCasts` w `server/class-abilities.mjs` |
| M5 | Istoty: kolejne duchy, wierzchowiec i zwierzę Beast Mastera | Find Steed, Summon Fey, Summon Dragon, Summon Aberration, Primal Companion | `server/companions.mjs`, `server/battle/companions.mjs` |

Potem klasy. Każda ma osobną gałąź i Pull Request do gałęzi integracyjnej. Kolejność wynika tylko z zależności.

| Krok | Klasa | Wymaga | Czary, które powstają razem z nią |
|---|---|---|---|
| 1 | Barbarzyńca #115 | — | — |
| 2 | Mnich #123 | M1, M2, M3 | Darkness |
| 3 | Łotrzyk #121 | M1, M3, M4 (Magical Ambush) | Mage Hand: część mechaniczna |
| 4 | Wojownik #125 | M2, M3 | Telekinesis |
| 5 | Paladyn #124 | M2, M3, M4 (Swift Spells), M5 | Divine Smite, Find Steed |
| 6 | Łowca #122 | M1, M2, M3, M5 | Hunter’s Mark, Summon Fey |
| 7 | Czarodziej #118 | M1, M4, Summon Fey z kroku 6 | See Invisibility |
| 8 | Zaklinacz #126 | M1, M2, M4, M5 | Summon Dragon i czary z KLS-15 |
| 9 | Czarnoksiężnik #117 | M2, M3, M4, M5, Hex z 5B.1 | Summon Aberration, Planar Binding dla inwokacji |
| 10 | Kleryk #120 | M2, M3, M4 | — |
| 11 | Druid #119 | M1, M2 | — |
| 12 | Bard #116 | M1, M2, M3 | Command |

Po ukończeniu mechanizmów kroki, które nie zależą od siebie, można zamieniać miejscami. Pozostałe czary z list podklas należą do 5B.3 (#31).

### Zakres klas

Liczby i kości pochodzą ze źródeł wskazanych w nagłówkach. Przed implementacją otwórz stronę ponownie i porównaj **każdą** cechę klasy i czterech podklas, także te, które już działają.

#### Barbarzyńca: [klasa](https://dnd2024.wikidot.com/barbarian:main)

Nie znaleziono brakującej cechy. Zadanie to porównanie klasy i podklas [Berserker](https://dnd2024.wikidot.com/barbarian:path-of-the-berserker), [Wild Heart](https://dnd2024.wikidot.com/barbarian:path-of-the-wild-heart), [World Tree](https://dnd2024.wikidot.com/barbarian:path-of-the-world-tree) i [Zealot](https://dnd2024.wikidot.com/barbarian:path-of-the-zealot) z kodem i [docs/barbarian.md](docs/barbarian.md). Sprawdź szczególnie limit czasu Szału (KLS-01).

#### Mnich: [klasa](https://dnd2024.wikidot.com/monk:main)

| Cecha | Co zrobić |
|---|---|
| Patient Defense, Step of the Wind | wersja darmowa i za 1 punkt: Wycofanie z Unikiem albo ze Zrywem |
| Heightened Focus | tymczasowe PW przy Patient Defense, zabranie chętnej istoty przy Step of the Wind |
| Unarmored Movement, Acrobatic Movement | szybkość według poziomu bez pancerza i tarczy; ruch po ścianach i wodzie jako informacja dla MG |
| Uncanny Metabolism, Perfect Focus | wybór przy inicjatywie; druga działa tylko, gdy nie użyto pierwszej |
| Empowered Strikes | wybór typu Force |
| Self-Restoration | koniec jednego z trzech stanów na końcu tury; pytanie tylko, gdy jest więcej niż jeden |
| Disciplined Survivor | biegłości już działają; brakuje przerzutu za 1 punkt |
| Superior Defense | 3 punkty na początku tury, minuta odporności poza Force |
| [Mercy](https://dnd2024.wikidot.com/monk:warrior-of-mercy) | Hand of Harm, Hand of Healing, Implements of Mercy, Physician’s Touch, Flurry of Healing and Harm, Hand of Ultimate Mercy (powrót do życia) |
| [Shadow](https://dnd2024.wikidot.com/monk:warrior-of-shadow) | Shadow Arts, Shadow Step, Improved Shadow Step, Cloak of Shadows; światło potwierdza MG |
| [Elements](https://dnd2024.wikidot.com/monk:warrior-of-the-elements) | Elemental Attunement, Elemental Burst, Stride of the Elements, Elemental Epitome |
| [Open Hand](https://dnd2024.wikidot.com/monk:warrior-of-the-open-hand) | Open Hand Technique, Wholeness of Body, Fleet Step, Quivering Palm (trwa dni, więc musi przetrwać koniec walki) |

#### Łotrzyk: [klasa](https://dnd2024.wikidot.com/rogue:main)

| Cecha | Co zrobić |
|---|---|
| Steady Aim | ułatwienie następnego ataku, szybkość 0, tylko bez wcześniejszego ruchu |
| Cunning Strike, Improved, Devious Strikes | wymiana kości Sneak Attack na skutki; do dwóch od 11. poziomu; Poison wymaga Poisoner’s Kit |
| Reliable Talent | najniższy wynik 10 przy biegłości w umiejętności lub narzędziu |
| Elusive, Stroke of Luck | brak ułatwień przeciw postaci; zamiana porażki na 20 raz na odpoczynek |
| [Arcane Trickster](https://dnd2024.wikidot.com/rogue:arcane-trickster) | Mage Hand Legerdemain, Magical Ambush, Versatile Trickster |
| [Assassin](https://dnd2024.wikidot.com/rogue:assassin) | Assassinate, Infiltration Expertise, Envenom Weapons (pomija odporność), Death Strike; sprawdź też narzędzia z Assassin’s Tools |
| [Soulknife](https://dnd2024.wikidot.com/rogue:soulknife) | osobna pula kości psi, Psychic Blades jako broń z Vex, Soul Blades, Psychic Veil, Rend Mind |
| [Thief](https://dnd2024.wikidot.com/rogue:thief) | Second Story Work, Supreme Sneak, Use Magic Device, Thief’s Reflexes |

Ryzyko: Thief’s Reflexes zmienia kolejność tur. Sprawdź czas trwania efektów, reakcje, remisy i Alert.

#### Wojownik: [klasa](https://dnd2024.wikidot.com/fighter:main)

| Podklasa | Co zrobić |
|---|---|
| [Battle Master](https://dnd2024.wikidot.com/fighter:battle-master) | Student of War (narzędzia i umiejętność), Know Your Enemy |
| [Eldritch Knight](https://dnd2024.wikidot.com/fighter:eldritch-knight) | War Bond (do dwóch broni), Eldritch Strike, Arcane Charge. War Magic już działa |
| [Psi Warrior](https://dnd2024.wikidot.com/fighter:psi-warrior) | Telekinetic Adept, Guarded Mind, Bulwark of Force, atak akcją dodatkową z Telekinetic Master |
| [Champion](https://dnd2024.wikidot.com/fighter:champion) | porównanie ze źródłem |

Know Your Enemy i Hunter’s Lore Łowcy celowo ujawniają graczowi odporności potwora. To zamierzony wyjątek od ukrywania danych MG: odpowiedź może zawierać tylko odporności, niewrażliwości i podatności wskazanego celu. Dodaj przypadki do `server/reactions-secrets.test.mjs`.

#### Paladyn: [klasa](https://dnd2024.wikidot.com/paladin:main)

| Cecha | Co zrobić |
|---|---|
| Divine Smite (Paladin’s Smite) | akcja dodatkowa zaraz po trafieniu, miejsce na czar albo darmowe użycie |
| Faithful Steed | Find Steed, raz na długi odpoczynek bez miejsca |
| Abjure Foes | Frightened i ograniczenie do jednej czynności w turze, do otrzymania obrażeń |
| Restoring Touch | usuwanie stanów z puli Lay on Hands, po 5 PW |
| [Devotion](https://dnd2024.wikidot.com/paladin:oath-of-devotion) | Sacred Weapon, Aura of Devotion, Smite of Protection, Holy Nimbus |
| [Glory](https://dnd2024.wikidot.com/paladin:oath-of-glory) | Inspiring Smite, Peerless Athlete, Aura of Alacrity |
| [Ancients](https://dnd2024.wikidot.com/paladin:oath-of-the-ancients) | Nature’s Wrath, Aura of Warding, Undying Sentinel, Elder Champion |
| [Vengeance](https://dnd2024.wikidot.com/paladin:oath-of-vengeance) | Avenging Angel |

Aury korzystają z tej samej odpowiedzi MG co Aura of Protection, bez dodatkowych pytań.

#### Łowca: [klasa](https://dnd2024.wikidot.com/ranger:main)

| Cecha | Co zrobić |
|---|---|
| Fighting Style | wybór dowolnego stylu albo Druidic Warrior |
| Favored Enemy | Hunter’s Mark z darmowymi użyciami według poziomu i przenoszeniem znaku |
| Relentless Hunter, Precise Hunter, Foe Slayer | obrażenia nie przerywają koncentracji na znaku, ułatwienie ataku, k10 |
| Roving, Nature’s Veil | szybkości; niewidzialność do końca następnej tury |
| [Beast Master](https://dnd2024.wikidot.com/ranger:beast-master) | Primal Companion z kartami lądu, morza i nieba (są na stronie podklasy), Exceptional Training, Bestial Fury, Share Spells |
| [Fey Wanderer](https://dnd2024.wikidot.com/ranger:fey-wanderer) | Dreadful Strikes, Fey Reinforcements, Misty Wanderer |
| [Gloom Stalker](https://dnd2024.wikidot.com/ranger:gloom-stalker) | Dread Ambusher, Umbral Sight, Iron Mind, Stalker’s Flurry |
| [Hunter](https://dnd2024.wikidot.com/ranger:hunter) | Hunter’s Lore, Hunter’s Prey i Defensive Tactics ze zmianą po odpoczynku, Superior Hunter’s Prey |

#### Czarodziej: [klasa](https://dnd2024.wikidot.com/wizard:main)

| Cecha | Co zrobić |
|---|---|
| Memorize Spell | wymiana jednego czaru po krótkim odpoczynku |
| Cztery cechy Savant | dwa darmowe czary szkoły i kolejny z każdym nowym kręgiem; potrzebny wybór na karcie i przy awansie |
| [Abjurer](https://dnd2024.wikidot.com/wizard:abjurer) | Spell Breaker (Dispel Magic akcją dodatkową, miejsce wraca po niepowodzeniu), Spell Resistance |
| [Diviner](https://dnd2024.wikidot.com/wizard:diviner) | Portent, Greater Portent, Expert Divination, **The Third Eye** |
| [Evoker](https://dnd2024.wikidot.com/wizard:evoker) | Potent Cantrip, Sculpt Spells, Empowered Evocation, Overchannel z rosnącym kosztem |
| [Illusionist](https://dnd2024.wikidot.com/wizard:illusionist) | Illusory Reality jako efekt opisowy z kosztem i czasem; reszta Improved Illusions i Phantasmal Creatures (wymaga Summon Fey) |

Portent trzeba wybrać przed rzutem i najwyżej raz na turę. Pytanie przed każdym rzutem wszystkich istot zatrzymywałoby grę. Propozycja: gracz uzbraja kość z panelu dla wskazanej istoty i jej następnego rzutu. Serwer użyje jej, zanim padnie k20.

#### Zaklinacz: [klasa](https://dnd2024.wikidot.com/sorcerer:main), [Metamagic](https://dnd2024.wikidot.com/sorcerer:metamagic)

| Cecha | Co zrobić |
|---|---|
| Innate Sorcery, Sorcery Incarnate, Arcane Apotheosis | +1 do ST i ułatwienie ataków czarami; aktywacja za 2 punkty; dwie opcje na czar; jedna darmowa na turę |
| Font of Magic, Sorcerous Restoration | zamiana w obie strony; utworzone miejsca znikają po długim odpoczynku |
| Metamagic | wybór opcji na karcie i przy awansie, wszystkie 10: Careful, Distant, Empowered, Extended, Heightened, Quickened, Seeking, Subtle, Transmuted, Twinned |
| [Aberrant](https://dnd2024.wikidot.com/sorcerer:aberrant-sorcery) | Telepathic Speech, Psionic Sorcery, Psychic Defenses, Revelation in Flesh, Warping Implosion |
| [Clockwork](https://dnd2024.wikidot.com/sorcerer:clockwork-sorcery) | Bastion of Law, Trance of Order, Clockwork Cavalcade |
| [Draconic](https://dnd2024.wikidot.com/sorcerer:draconic-sorcery) | Draconic Resilience (PW i KP), Elemental Affinity, Dragon Wings, Dragon Companion |
| [Wild Magic](https://dnd2024.wikidot.com/sorcerer:wild-magic-sorcery) | Wild Magic Surge z całą tabelą, Tides of Chaos, Controlled Chaos, Tamed Surge |

Subtle Spell musi współpracować z Counterspellem, a Quickened z zasadą jednego miejsca na czar w turze. Istoty z tabeli, których nie ma w SRD, dodaje MG.

#### Czarnoksiężnik: [klasa](https://dnd2024.wikidot.com/warlock:main)

| Cecha | Co zrobić |
|---|---|
| Inwokacje tylko z opisem | Eldritch Mind (sprawdź, czy liczy się w walce), Lifedrinker, Gift of the Protectors, Gaze of Two Minds, pełny wynik Fiendish Vigor, Curse of Corruption, Expendable Minions, Health Funnel, Master Demonologist, Legion Summoning |
| [Archfey](https://dnd2024.wikidot.com/warlock:archfey-patron) | Bewitching Magic |
| [Celestial](https://dnd2024.wikidot.com/warlock:celestial-patron) | Healing Light, Radiant Soul, Celestial Resilience, Searing Vengeance (przed rzutem przeciw śmierci) |
| [Fiend](https://dnd2024.wikidot.com/warlock:fiend-patron) | Hurl Through Hell |
| [Great Old One](https://dnd2024.wikidot.com/warlock:great-old-one-patron) | Create Thrall |

#### Kleryk: [klasa](https://dnd2024.wikidot.com/cleric:main)

| Podklasa | Co zrobić |
|---|---|
| [Light](https://dnd2024.wikidot.com/cleric:light-domain) | Radiance of the Dawn, Corona of Light |
| [Trickery](https://dnd2024.wikidot.com/cleric:trickery-domain) | Blessing of the Trickster, Invoke Duplicity z miejscem iluzji, Trickster’s Transposition, Improved Duplicity |
| [War](https://dnd2024.wikidot.com/cleric:war-domain) | War Priest, Avatar of Battle |
| [Life](https://dnd2024.wikidot.com/cleric:life-domain) | porównanie ze źródłem |

#### Druid: [klasa](https://dnd2024.wikidot.com/druid:main)

| Cecha | Co zrobić |
|---|---|
| Beast Spells | czary w Wild Shape od 18. poziomu, bez drogich i zużywanych komponentów. Nie dotyczy Polymorph (FORM-01) |
| [Sea](https://dnd2024.wikidot.com/druid:circle-of-the-sea) | Wrath of the Sea, Aquatic Affinity, Stormborn, Oceanic Gift |
| [Stars](https://dnd2024.wikidot.com/druid:circle-of-the-stars) | Starry Form z trzema konstelacjami, Twinkling Constellations, Full of Stars, darmowe Guiding Bolt ze Star Map |
| [Land](https://dnd2024.wikidot.com/druid:circle-of-the-land), [Moon](https://dnd2024.wikidot.com/druid:circle-of-the-moon) | porównanie ze źródłem |

#### Bard: [klasa](https://dnd2024.wikidot.com/bard:main)

| Cecha | Co zrobić |
|---|---|
| Superior Inspiration | co najmniej dwa użycia przy inicjatywie |
| [Dance](https://dnd2024.wikidot.com/bard:college-of-dance) | Dazzling Footwork (KP, ciosy, Agile Strikes zgodnie z REA-10), Tandem Footwork, Leading Evasion |
| [Glamour](https://dnd2024.wikidot.com/bard:college-of-glamour) | Mantle of Majesty z Command, Unbreakable Majesty, druga część Beguiling Magic |
| [Valor](https://dnd2024.wikidot.com/bard:college-of-valor) | Martial Training, Battle Magic |
| [Lore](https://dnd2024.wikidot.com/bard:college-of-lore) | porównanie ze źródłem |

### Jak zrobić jedną cechę

1. Otwórz stronę źródłową i sprawdź [docs/HOMEBREW.md](docs/HOMEBREW.md). Niejasność zapisz jako pytanie KLS.
2. Znajdź gotowy mechanizm w [tabeli architektury](docs/ARCHITECTURE.md#wspólne-mechanizmy-zdolności-i-czarów). Nowy osobny kod to ostateczność.
3. Poziom czytaj przez `classLevel` lub `subclassLevel`, nigdy jako poziom postaci. Od tego zależy 5B.4.
4. Napisz regułę na serwerze, także odmowę: zła tura, brak zasobu, Polymorph, obezwładnienie, cudza postać.
5. Dodaj wpis do panelu zdolności albo działanie bierne. Jeśli cecha ma sens poza walką, także w `server/outside-abilities.mjs`.
6. Dodaj test na progu poziomu i poniżej niego, test kosztu i odnowienia oraz test skutku.
7. Zmień status w [docs/RULES_COMPLIANCE.md](docs/RULES_COMPLIANCE.md) i odznacz kryterium w Issue.

### Na co uważać

| Ryzyko | Zabezpieczenie |
|---|---|
| Wycofanie do 5B.1: starsza wersja może nie rozpoznać nowego rodzaju ducha, efektu albo wyboru na karcie | przypadki w `tests/emulator/rollback.test.mjs` dla każdego nowego rodzaju danych; w razie potrzeby osobna lista, jak dziś `spirits` |
| Zmiana działania obecnych postaci | `npm run test:engine`; każda zamierzona różnica opisana w `intended` |
| Wyciek danych potwora przez nowe ST, typ istoty lub odporności | `server/reactions-secrets.test.mjs` |
| Za dużo pytań w walce | cechy bierne bez pytań; `node scripts/perf/reaction-questions.mjs` przed i po etapie |
| Wolniejsza walka | `npm run perf:emulator` z porównaniem do `36a6255`; nadal 19 odczytów, 3 zapisy, 1 transakcja na działanie |
| Zbyt długi panel na telefonie | E2E w szerokości telefonu dla postaci z wieloma zdolnościami, np. Mnich i Zaklinacz wysokiego poziomu |
| Walka zapisana w starszej wersji | brakujące pola uzupełnia `server/battle/load.mjs`, z testem |

### Kryteria ukończenia etapu

- Wszystkie kryteria #115–#126 spełnione, bez odłożonych braków.
- Każda cecha 12 klas i 48 podklas porównana ze źródłem i opisana w rejestrze zgodności.
- Przyjęte odpowiedzi KLS zapisane w `docs/HOMEBREW.md`.
- Pełne testy, CI, porównanie silnika, wycofanie i wydajność bez regresji.
- E2E co najmniej jednego przebiegu każdego nowego mechanizmu M1–M5, na komputerze i telefonie.
- Jeden integracyjny Pull Request z gałęzi `integracja/etap-5b-2`, audyt ChatGPT i osobna zgoda Michała na kopię oraz wdrożenie.

Etapy 5B.3 i 5B.4 zaczynają się dopiero po osobnej akceptacji.

## 10. Dokumentacja źródłowa

| Temat | Dokument |
|---|---|
| Zasady pracy | [AGENTS.md](AGENTS.md), [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md) |
| Cel, stan, etapy, historia | [PROJECT_MASTER.md](PROJECT_MASTER.md), [ROADMAP.md](ROADMAP.md), [CHANGELOG.md](CHANGELOG.md) |
| Funkcje i uruchomienie | [README.md](README.md) |
| Budowa aplikacji | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/live-sync.md](docs/live-sync.md), [docs/ETAP_4_PLAN.md](docs/ETAP_4_PLAN.md) |
| Zasady D&D w aplikacji | [docs/RULES_COMPLIANCE.md](docs/RULES_COMPLIANCE.md), [docs/HOMEBREW.md](docs/HOMEBREW.md), [docs/REACTIONS.md](docs/REACTIONS.md) |
| Poszczególne mechaniki | [docs/](docs/) i `server/*.md`, np. [docs/barbarian.md](docs/barbarian.md), [docs/species.md](docs/species.md), [docs/conditions.md](docs/conditions.md), [docs/timed-effects.md](docs/timed-effects.md) |
| Testy | [docs/TESTING.md](docs/TESTING.md) |
| Kopie i powiadomienia | [docs/BACKUP_POLICY.md](docs/BACKUP_POLICY.md), [docs/ALERTS.md](docs/ALERTS.md) |
| Zasady D&D 2024 | [klasy, czary i atuty](https://dnd2024.wikidot.com/), [SRD 5.2.1](https://www.dndbeyond.com/srd), [słownik zasad](https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary) |

Opisów ze źródeł nie kopiuj. Pisz własne i dodawaj odnośnik.
