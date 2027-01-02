# Polityka kopii danych

Decyzja Michała z 31 grudnia 2026: gramy najwyżej raz w miesiącu, więc zamiast codziennego harmonogramu kopie powstają przy ważnych zdarzeniach. Za kopie i próby odtworzenia odpowiada Michał, a wykonuje je agent. Zadanie: [#15](https://github.com/DnD-RnR/DnD-RnR/issues/15).

**Status:** działa na produkcji od 31 grudnia 2026. Przy wdrożeniu etapu 5B.1 aplikacja zapisała i sprawdziła nową kopię w chmurze.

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

**Kopia w chmurze nie zastępuje zaszyfrowanej kopii na komputerze.** Leży w tej samej bazie co dane, więc znika razem z nią: przy usunięciu bazy lub projektu Google, utracie konta albo błędzie, który skasuje całą bazę.

Żadna kopia nie zawiera aktywnych logowań. Obie zawierają skróty haseł i dane graczy.

## Pięć ostatnich sprawdzonych kopii

- Po zapisaniu serwer odczytuje kopię ponownie, sprawdza sumę kontrolną i kompletność oraz otwiera dane tak jak aplikacja. Dopiero wtedy kopia się liczy.
- Zostaje pięć najnowszych sprawdzonych kopii w każdej warstwie.
- Kopie zmian między sesjami zajmują jedno miejsce: nowa zastępuje poprzednią. Dzięki temu tydzień poprawiania kart nie wypycha kopii po sesji.
- Gdy od poprzedniej kopii nic się nie zmieniło, nowa nie powstaje.
- Nieudana kopia nie usuwa żadnej dobrej i nie blokuje gry. MG widzi komunikat po rozpoczęciu lub zakończeniu sesji, a błąd trafia do logów.

## Co można stracić

Zawsze zmiany zrobione po ostatniej kopii:

| Kiedy | Co przepada przy odtwarzaniu |
|---|---|
| W trakcie sesji | w najgorszym razie cała bieżąca sesja |
| Zmiana karty w ciągu doby od poprzedniej kopii, np. awans tuż po sesji | ta zmiana, dopóki nie obejmie jej następna kopia. Powstanie ona przy pierwszej zmianie po upływie doby, a gdy nikt już nic nie zmieni, dopiero na początku następnej sesji, czyli nawet po miesiącu |
| Kilka dni poprawiania kart | zmiany z ostatniej doby |
| Błędna zmiana zauważona późno | kopia zmian między sesjami ma jedno miejsce, więc mogła już zostać zastąpiona. Wcześniejszy stan jest w kopii z końca sesji |
| Utrata całej bazy lub projektu Google | wszystko od ostatniej zaszyfrowanej kopii na komputerze |

Michał zaakceptował to ryzyko 31 grudnia 2026, bez codziennego harmonogramu. Po większych zmianach kart, np. awansie całej drużyny, można je zmniejszyć zaszyfrowaną kopią na komputer. Wymaga ona zgody jak każde polecenie na prawdziwej bazie.

## Kopie a szybkość gry

- **W trakcie walki aplikacja nie robi kopii zmian między sesjami.** Działania w walce nigdy na kopię nie czekają, a pozostałe zmiany nie czekają, dopóki trwa walka rozpoczęta w ciągu ostatnich 12 godzin.
- Na kopię czekają: MG przy rozpoczęciu i zakończeniu sesji, jedna zmiana na dobę między sesjami i pierwsze otwarcie nowej wersji aplikacji. W pomiarach trwało to do 2 s, a z serwerem blisko bazy około 0,5 s.
- Vercel może uruchomić kilka serwerów naraz. Blokada w bazie dopuszcza jedną kopię w danej chwili, a serwer nowej wersji czeka na kopię z otwarciem bazy.
- Trwająca kopia odnawia blokadę co 5 s, więc nawet wolna jej nie traci. Gdy serwer został zatrzymany lub uśpiony, blokada wygasa po 15 s i kopię robi inny.
- Serwer, który stracił blokadę, po obudzeniu niczego nie zapisze i nie usunie cudzych kopii. Kasuje tylko swoją niedokończoną. Blokada i zapis są sprawdzane razem, w jednej transakcji.
- Kopia, która trwa ponad 2 minuty, przestaje odnawiać blokadę. Inaczej zawieszony serwer zablokowałby wszystkie następne kopie.
- Po 20 s oczekiwania gra toczy się dalej, a MG dostaje komunikat, że kopii nie potwierdzono.

Wyniki: [ETAP_4_PLAN.md](ETAP_4_PLAN.md#wydajność-całego-etapu-z-kopiami).

## Koszty

0 zł. Kopia to około 350 odczytów i kilka zapisów, a darmowe limity to 50 000 odczytów i 20 000 zapisów dziennie. Pięć kopii zajmie najwyżej kilka MB z darmowego 1 GB.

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

## Próby odtworzenia

Próba należy do każdej aktualizacji produkcji: `db:backup:verify` odtwarza kopię w jednorazowym emulatorze i porównuje każdy rekord. Dopisz wynik poniżej.

| Data | Kopia | Wynik |
|---|---|---|
| 31 grudnia 2026 | zaszyfrowana, z 30 grudnia 2026 | komplet 328 rekordów, 0 różnic, kod etapu 4 |
| 31 grudnia 2026 | zaszyfrowana, sprzed wdrożenia etapu 4 | komplet 346 rekordów, 0 różnic |
| 1 stycznia 2027 | zaszyfrowana, sprzed wdrożenia etapu 5 | komplet 346 rekordów, 0 różnic, kod etapu 5; po wdrożeniu dane bez zmian |
| 2 stycznia 2027 | zaszyfrowana, sprzed wdrożenia etapu 5B.1 | komplet 346 rekordów, 0 różnic, kod etapu 5B.1; po wdrożeniu dane bez zmian |

## Decyzje

- [x] Pięć ostatnich sprawdzonych kopii, bez codziennego harmonogramu Windows: Michał, 31 grudnia 2026
- [x] Osoba odpowiedzialna za kopie i próby odtworzenia: Michał, wykonuje agent. Zgoda na każde polecenie na prawdziwej bazie nadal jest osobna
- [ ] Miejsce drugiego egzemplarza plików. Bez niego awaria komputera i utrata bazy naraz oznaczają utratę danych
