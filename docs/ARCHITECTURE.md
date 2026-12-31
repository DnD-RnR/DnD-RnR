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

Nowe działanie dopisz w `actions.mjs`. Jeśli coś ma czekać na rozstrzygnięcie, dodaj wpis w `waiting.mjs`. Zmianę bez wpływu na zasady sprawdź przez `npm run test:engine`.

## Dane

Dokument główny `dnd_rnr/<przestrzeń>` zawiera rewizję i wersję schematu, a kolekcje pod nim odpowiadają tabelom z `server/db.mjs`. Produkcja używa przestrzeni `main`, a wdrożenia podglądowe `preview-…`. Reguły Firestore odrzucają dostęp z przeglądarki.

Stan walki, karta, zasoby i awans są dokumentami JSON. Walka i pozostałe edytowane dokumenty mają wersję; zapis na podstawie starej wersji kończy się odpowiedzią 409.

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
