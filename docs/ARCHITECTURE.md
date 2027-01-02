# Architektura

## Przepływ żądania

1. Przeglądarka (`src/`) wywołuje `/api/…`.
2. Na Vercelu żądanie trafia do `api/index.mjs`, lokalnie do `server/index.mjs`. Oba używają tego samego `createApp`.
3. `server/firestore.mjs` porównuje wersję bazy w Firestore z wersją, którą serwer ma w pamięci (SQLite), i wczytuje tylko zmienione tabele.
4. Odczyt (`db.read`) działa na stanie z pamięci i niczego nie zapisuje. Odczyty, które przyszły przed sprawdzeniem wersji, korzystają z jednego sprawdzenia.
5. Zapis (`db.run`) działa w transakcji Firestore. Trafiają do niej różnice między stanem przed i po, a odpowiedź wychodzi po zatwierdzeniu.
6. Zmiana rewizji uruchamia powiadomienie SSE, a przeglądarki pobierają swój widok ponownie.

Wszystkie kampanie dzielą jedną rewizję i jeden widok danych. To rozwiązanie dla małej drużyny. Koszt zapisu i uruchomienia serwera rośnie z rozmiarem bazy, a jedno żądanie może zapisać około 8 MB zmian. Liczba rekordów nie ma znaczenia; zmiana zapisuje się w całości albo wcale. Kiedy wrócić do podziału na kampanie, określa [ETAP_4_PLAN.md](ETAP_4_PLAN.md).

### Baza w pamięci serwera

Firestore jest jedynym źródłem prawdy, a pamięć tylko przyspiesza. Zasady, których pilnują testy:

- Serwer nigdy nie odpowiada z samej pamięci. Gdy Firestore nie odpowiada, żądanie kończy się błędem 503.
- Stan w pamięci zmienia się dopiero po zatwierdzeniu w Firestore. Odmowa, błąd i konflikt cofają go w całości.
- Zapis, po którym nie przyszło potwierdzenie, wykryje następne żądanie, bo wersja w Firestore będzie nowsza.
- Wersja to numer i losowy znacznik. Serwer zauważy więc także przywrócenie innych danych z tym samym numerem.
- Odczyt, który musi coś zapisać, np. przedłużyć logowanie, jest powtarzany jako zapis.
- Restart serwera niczego nie gubi: nowy wczytuje całą bazę raz.

Kod obsługi żądania może zostać powtórzony, więc nie wolno w nim wysyłać odpowiedzi ani zmieniać niczego poza bazą. Do częściowego cofania służy `SAVEPOINT`, bo zwykłe `BEGIN` jest już zajęte.

## Moduły

| Obszar | Serwer | Interfejs |
|---|---|---|
| Logowanie, konta, postacie, ekwipunek | `server/index.mjs`, `accounts.mjs`, `login-limits.mjs`, `inventory-equipment.mjs`, `items.mjs` | `src/features/auth`, `admin`, `characters` |
| Kampanie i sesje | `games.mjs`, `game-sessions.mjs` | `src/features/games` |
| Walka | `battles.mjs`, katalog `battle/`, `spell-combat.mjs`, moduły klas, stanów i czarów | `BattlePage.tsx`, `LiveBattle.tsx` |
| Karta, wybory, awans | `statistics.mjs`, `advancement.mjs` | `src/features/game` |
| Zasoby i odpoczynek | `spell-resources.mjs`, `rest-*.mjs` | `SpellResources.tsx`, `SpellRestControls.tsx` |
| Dane i transakcje | `db.mjs`, `firestore.mjs`, `firestore-target.mjs` | — |
| Synchronizacja | `/api/sync/events` | `src/lib/live-sync.ts`, `ConnectionBanner.tsx` |
| Reguły i katalogi wspólne | `shared/` | `shared/` |

### Silnik walki

`battles.mjs` sprawdza dostęp, prowadzi transakcję i zapisuje walkę. Resztę robią pliki w `server/battle`:

| Plik | Zadanie |
|---|---|
| `load.mjs` | wczytuje walkę i uzupełnia starsze zapisy |
| `view.mjs` | widok MG i widok gracza |
| `settle.mjs` | stała kolejność kroków przed działaniem i po nim |
| `turns.mjs` | początek, następna tura, koniec |
| `initiative.mjs` | zamiana inicjatywy z atutu Alert, potem remisy; do ich rozstrzygnięcia walka czeka, a pierwszą turę otwiera `openBattle` |
| `waiting.mjs` | co czeka na rzut lub decyzję, co wtedy wolno i co to wstrzymuje |
| `actions.mjs` | kto wykonuje działanie: decyzje MG, moduły klas i czarów, własna tura |
| `attack.mjs`, `basic.mjs`, `ruling.mjs` | ataki, pozostałe działania, decyzje MG |
| `fighters.mjs`, `damage.mjs` | uczestnik walki z karty postaci, obrażenia |
| `abilities.mjs` | lista zdolności dostępnych w tej chwili |
| `companions.mjs` | przywołane istoty w walce |

Nowe działanie dopisz w `actions.mjs`. Jeśli coś ma czekać na rozstrzygnięcie, dodaj wpis w `waiting.mjs`. Zmianę bez wpływu na zasady sprawdź przez `npm run test:engine`.

### Wspólne mechanizmy zdolności i czarów

Nowa cecha zwykle wymaga wpisu w jednym z tych miejsc, a nie osobnego kodu.

| Mechanizm | Plik | Jak dodać |
|---|---|---|
| Poziom w klasie | `shared/class-levels.mjs` | czytaj `classLevel(postać, klasa)`, nigdy poziomu postaci, gdy cecha należy do klasy |
| Liczniki użyć | `shared/class-pools.mjs` | wpis z maksimum i odnawianiem po odpoczynku |
| Panel zdolności | `server/battle/abilities.mjs`, poza walką `server/outside-abilities.mjs` | wpis z warunkiem, kosztem i polami; interfejs buduje formularz sam |
| Dodatek po trafieniu | `server/riders.mjs` | kości, koszt, rzut obronny i stan |
| Cechy bierne i aury | `server/passives.mjs` | liczone z karty przy każdym działaniu, bez pytań |
| Kto stoi w obszarze | `server/standing.mjs` | słowo MG zapisane razem z miejscem istoty i obszaru. Obszar idzie za istotą (aura paladyna, Wilk, Lew) albo ma własne miejsce (Nature’s Sanctuary). Po zmianie miejsca istota nie jest w środku, dopóki MG nie potwierdzi |
| Koniec lotu | `server/battle/settle.mjs` | `flying` porównuje źródła lotu przed działaniem i po nim, więc nowe źródło wystarczy dopisać do `timedFlySpeed` |
| Ukrycie i Szukanie | `server/stealth.mjs` | jeden stan Invisible ze źródłem i ST |
| Premie i kości do rzutów | `shared/timed-effects.mjs`, `server/reactions/roll-effects.mjs` | pola efektu czasowego |
| Przemiany | `server/transformations.mjs`, `server/shapes.mjs` | efekt z polem `form`; statystyki wracają z końcem efektu, niezależnie od powodu. Własne cechy postaci są pod `form.original`. Kod, który liczy czas albo kończy Szał, Wild Shape lub efekty gatunku, czyta je przez `own(f)`, więc pod postacią bestii nic nie zamarza. To, czego bestia nie może, odrzuca serwer: `possibleInForm` w walce i `refusedInForm` na karcie |
| Tymczasowe PW | `shared/temp-hp.mjs`, na karcie `server/temp-hp-sheet.mjs` | jedna pula z polem `tempHpSource` (nazwa, identyfikator efektu i pieczęć). Efekt zabiera z końcem tylko własną pulę; nie rozpoznawaj jej po wartości. Na karcie zapisuj przez `storeTempHp`, czytaj przez `sheetSource` |
| Duchy z czarów Summon | `server/companions.mjs` | wiersz tabeli `spirits` |
| Oznaczenie czaru | `shared/spell-automation.json` | czar spoza listy jest opisowy; test porównuje listę z kodem |

## Dane

Dokument główny `dnd_rnr/<przestrzeń>` zawiera rewizję i wersję schematu, a kolekcje pod nim odpowiadają tabelom z `server/db.mjs`. Produkcja używa przestrzeni `main`, a wdrożenia podglądowe `preview-…`. Reguły Firestore odrzucają dostęp z przeglądarki.

Stan walki, karta, zasoby i awans są dokumentami JSON. Walka i pozostałe edytowane dokumenty mają wersję; zapis na podstawie starej wersji kończy się odpowiedzią 409.

Pierwsza klasa i łączny poziom zostają w `characters`, jak dotąd. Dalsze klasy zapisuje tabela `character_classes`. Starsza wersja aplikacji jej nie zna i nie kasuje, a postać jednoklasowa nie ma w niej wpisu. Sprawdza to `tests/emulator/rollback.test.mjs`.

Starsza wersja zmienia tymczasowe PW, ale nie zna ich źródła i zostawia je bez zmian. Dlatego źródło ma pieczęć. W walce to suma puli i otrzymanych obrażeń: nie zmienia się, dopóki to ta sama pula. Na karcie to liczba punktów i liczba zapisów zasobów, których nowa wersja nie policzyła w polu `saved`. Gdy pieczęć nie pasuje, pula zostaje ze źródłem „źródło nieustalone” i żaden efekt jej nie zabiera.

O tym, czy trwa walka, decyduje tylko `server/active-battle.mjs`: liczy się walka w otwartej sesji. Zakończenie sesji kończy walkę tą samą ścieżką co „Zakończ walkę”. Rozstrzygnięcia MG za nieobecnego gracza opisuje `server/on-behalf.mjs`.

## Role

| Rola | Zakres |
|---|---|
| Gracz | własne postacie, zaproszenia, udział w sesji i walce |
| MG | własne kampanie, sesje, walka, łup, awanse, prywatne potwory |
| Administrator | konta, postacie, katalog przedmiotów |

Uprawnienia sprawdza serwer przy każdym żądaniu.

## Najważniejszy dług techniczny

- `LiveBattle.tsx` skupia zbyt wiele odpowiedzialności ([#38](https://github.com/DnD-RnR/DnD-RnR/issues/38)).
- Serwer jest w JavaScripcie bez sprawdzania typów i nie ma lintera.
- Serwer trzyma w pamięci wszystkie kampanie, a przy zapisie porównuje je w całości.

Szczegóły synchronizacji i kosztów: [live-sync.md](live-sync.md), [statistics-concurrency.md](statistics-concurrency.md), [firestore-performance-audit.md](firestore-performance-audit.md).
