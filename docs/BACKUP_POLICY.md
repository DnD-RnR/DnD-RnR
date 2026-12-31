# Polityka kopii danych

Decyzja Michała z 31 grudnia 2026: gramy najwyżej raz w miesiącu, więc zamiast codziennego harmonogramu kopie powstają przy ważnych zdarzeniach. Zgoda Radka: otwarta, [#15](https://github.com/DnD-RnR/DnD-RnR/issues/15).

**Status:** rozwiązanie jest gotowe w kodzie. Kopie automatyczne zaczną powstawać po wdrożeniu tej wersji.

## Kiedy powstaje kopia

| Zdarzenie | Kopia | Kto ją robi |
|---|---|---|
| Koniec sesji | w chmurze | aplikacja, automatycznie |
| Początek sesji | w chmurze; obejmuje wszystkie zmiany kart od poprzedniej sesji | aplikacja, automatycznie |
| Zmiany kart między sesjami | w chmurze, przy pierwszej zmianie po upływie doby od poprzedniej kopii | aplikacja, automatycznie |
| Nowa wersja aplikacji | w chmurze, zanim nowa wersja otworzy bazę | aplikacja, automatycznie |
| Przed aktualizacją produkcji i przed migracją | zaszyfrowany plik na komputerze, z próbą odtworzenia | osoba lub agent, po zgodzie właściciela danych |

## Dwie warstwy

| | W chmurze (automatyczna) | Na komputerze (przed zmianami) |
|---|---|---|
| Miejsce | ta sama baza Firestore, osobne kolekcje | katalog `DnD-RnR-kopie`, poza repozytorium |
| Chroni przed | błędną zmianą, usunięciem postaci, nieudaną aktualizacją lub migracją | tym samym oraz utratą bazy, projektu lub konta Google |
| Nie chroni przed | utratą całej bazy lub projektu Google | utratą komputera, jeśli nie ma drugiego egzemplarza |
| Dostęp | tylko serwer aplikacji, jak do reszty bazy | tylko osoba z kluczem (AES-256-GCM) |
| Komputer musi działać | nie | tak, przez kilka sekund |

Żadna kopia nie zawiera aktywnych logowań. Obie zawierają skróty haseł i dane graczy.

## Pięć ostatnich sprawdzonych kopii

- Po zapisaniu serwer odczytuje kopię ponownie, sprawdza sumę kontrolną i kompletność oraz otwiera dane tak jak aplikacja. Dopiero wtedy kopia się liczy.
- Zostaje pięć najnowszych sprawdzonych kopii w każdej warstwie.
- Kopie zmian między sesjami zajmują jedno miejsce: nowa zastępuje poprzednią. Dzięki temu tydzień poprawiania kart nie wypycha kopii po sesji.
- Gdy od poprzedniej kopii nic się nie zmieniło, nowa nie powstaje.
- Nieudana kopia nie usuwa żadnej dobrej i nie blokuje gry. MG widzi komunikat po rozpoczęciu lub zakończeniu sesji, a błąd trafia do logów.

**Co można stracić:** zmiany zrobione po ostatniej kopii. W trakcie sesji to w najgorszym razie cała bieżąca sesja. Między sesjami to zmiany z jednego dnia pracy nad kartami, a przy rzadszych zmianach te od ostatniej kopii.

## Koszty

0 zł. Kopia to około 350 odczytów i kilka zapisów, a darmowe limity to 50 000 odczytów i 20 000 zapisów dziennie. Pięć kopii zajmie najwyżej kilka MB z darmowego 1 GB. Rozpoczęcie i zakończenie sesji trwa o czas kopii dłużej, najwyżej o 20 sekund.

Płatne kopie Google i cofanie do dowolnej minuty (PITR) pozostają wyłączone.

## Polecenia

```sh
npm run db:backup -- --production=<FIREBASE_PROJECT_ID> --przed-zmiana
npm run db:backup:verify
npm run db:backup:retention
npm run db:backup:retention -- --usun
npm run db:backup:cloud -- --production=<FIREBASE_PROJECT_ID>
npm run db:backup:cloud -- --production=<FIREBASE_PROJECT_ID> --pobierz=<nazwa kopii>
```

- `db:backup:retention` sprawdza wszystkie pliki i pokazuje, które są starsze niż pięć najnowszych dobrych. Usuwa je tylko z `--usun`. Uszkodzonych i niekompletnych nie liczy ani nie usuwa.
- `db:backup:cloud` pokazuje kopie w chmurze. Z `--pobierz` zapisuje wybraną jako zwykły zaszyfrowany plik, który potem sprawdza `db:backup:verify`.
- Każde polecenie na prawdziwej bazie wymaga osobnej zgody.

Przywrócenie danych do produkcji opisuje [DEVELOPMENT_WORKFLOW.md](DEVELOPMENT_WORKFLOW.md#awaria-produkcji). Celowo nie dzieje się automatycznie.

## Przed aktualizacją produkcji

1. Kopia na komputer z `--przed-zmiana`, potem `db:backup:verify`.
2. Wdrożenie. Nowa wersja sama zrobi drugą kopię, zanim otworzy bazę.
3. `db:backup:cloud`: na liście ma być kopia „nowa wersja aplikacji” albo starsza kopia z tymi samymi danymi.
4. Podgląd `db:backup:retention` i, jeśli trzeba, `--usun`.

Migracja danych wymaga kroku 1 także wtedy, gdy kod się nie zmienia.

## Do decyzji

- [ ] Zgoda Radka na ten sposób
- [ ] Miejsce drugiego egzemplarza plików
- [ ] Kto wykonuje próbę odtworzenia i jak często. Propozycja: przy każdej aktualizacji produkcji
