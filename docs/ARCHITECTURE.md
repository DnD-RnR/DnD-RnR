# Architektura

## Przepływ żądania

1. Przeglądarka (`src/`) wywołuje `/api/…`.
2. Na Vercelu żądanie trafia do `api/index.mjs`, lokalnie do `server/index.mjs`. Oba używają tego samego `createApp`.
3. `server/firestore.mjs` otwiera transakcję Firestore, odtwarza stan w SQLite w pamięci i uruchamia obsługę żądania.
4. Różnice między stanem przed i po są zapisywane w tej samej transakcji. Odpowiedź wychodzi po zatwierdzeniu.
5. Zmiana rewizji uruchamia powiadomienie SSE, a przeglądarki pobierają swój widok ponownie.

Wszystkie kampanie dzielą jedną rewizję i jeden widok danych. To rozwiązanie dla małej drużyny. Koszt żądania rośnie z rozmiarem bazy, a jedno żądanie może zapisać około 8 MB zmian. Liczba rekordów nie ma znaczenia; zmiana zapisuje się w całości albo wcale. Zmiana tego modelu należy do Etapu 4.

## Moduły

| Obszar | Serwer | Interfejs |
|---|---|---|
| Logowanie, konta, postacie, ekwipunek | `server/index.mjs`, `accounts.mjs`, `login-limits.mjs`, `inventory-equipment.mjs`, `items.mjs` | `src/features/auth`, `admin`, `characters` |
| Kampanie i sesje | `games.mjs`, `game-sessions.mjs` | `src/features/games` |
| Walka | `battles.mjs`, `spell-combat.mjs`, moduły klas, stanów i czarów | `BattlePage.tsx`, `LiveBattle.tsx` |
| Karta, wybory, awans | `statistics.mjs`, `advancement.mjs` | `src/features/game` |
| Zasoby i odpoczynek | `spell-resources.mjs`, `rest-*.mjs` | `SpellResources.tsx`, `SpellRestControls.tsx` |
| Dane i transakcje | `db.mjs`, `firestore.mjs`, `firestore-target.mjs` | — |
| Synchronizacja | `/api/sync/events` | `src/lib/live-sync.ts`, `ConnectionBanner.tsx` |
| Reguły i katalogi wspólne | `shared/` | `shared/` |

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

- `battles.mjs` i `LiveBattle.tsx` skupiają zbyt wiele odpowiedzialności.
- Serwer jest w JavaScripcie bez sprawdzania typów i nie ma lintera.
- Model danych odtwarza całą bazę w pamięci.

Szczegóły synchronizacji i kosztów: [live-sync.md](live-sync.md), [statistics-concurrency.md](statistics-concurrency.md), [firestore-performance-audit.md](firestore-performance-audit.md).
