# Polityka kopii danych

**Status: propozycja.** Harmonogram nie działa i nie włączono żadnej płatnej usługi. Decyzje do podjęcia są na końcu.

## Zasady

| Kopia | Kiedy | Jak długo |
|---|---|---|
| Codzienna, zaszyfrowana | raz na dobę | 7 dni |
| Tygodniowa | najnowsza kopia z tygodnia | 4 tygodnie |
| Przed zmianą danych | przed migracją, korektą lub skryptem zmieniającym dane | do ręcznego usunięcia, gdy zmiana jest potwierdzona |
| Próba odtworzenia | raz w miesiącu, na emulatorze | wynik wpisany w Issue [#15](https://github.com/DnD-RnR/DnD-RnR/issues/15), bez danych graczy |

W najgorszym razie tracimy zmiany z ostatniej doby. Przed dużą sesją warto zrobić dodatkową kopię.

## Polecenia

```sh
npm run db:backup -- --production=<FIREBASE_PROJECT_ID>
npm run db:backup -- --production=<FIREBASE_PROJECT_ID> --przed-zmiana
npm run db:backup:retention
npm run db:backup:retention -- --usun
npm run db:backup:verify
```

`db:backup:retention` domyślnie tylko pokazuje plan. Z `--usun` najpierw odszyfrowuje i sprawdza najnowszą kopię, a potem usuwa zbędne. Nie rusza kopii `PRZED-ZMIANA` ani `NIEKOMPLETNA`. Liczy dni i tygodnie, w których powstała kopia, więc po dłuższej przerwie nie usunie starszych. Kończy się błędem, gdy najnowsza kopia ma co najmniej 2 dni.

## Sposoby automatyzacji

| | Harmonogram zadań Windows | Kopie zaplanowane Google Cloud |
|---|---|---|
| Koszt | 0 zł. Kopia to kilkaset odczytów z darmowego dziennego limitu 50 000 | wymaga włączenia płatności. Przy bazie poniżej 1 MB szacunkowo poniżej 0,01 USD miesięcznie |
| Zalety | kopia poza Google; własny klucz; próba odtworzenia już działa | działa przy wyłączonym komputerze; harmonogram dzienny i tygodniowy odpowiada tej polityce; bez klucza na komputerze |
| Ryzyka | komputer musi być włączony; nieudane zadanie łatwo przeoczyć; klucz i kopie są na jednym komputerze | kopia w tym samym projekcie Google, więc nie chroni przed utratą konta lub projektu; odtwarza do nowej bazy, a nie do istniejącej; włączone płatności oznaczają rachunek po przekroczeniu darmowych limitów |
| Szyfrowanie | AES-256-GCM, klucz ma tylko właściciel | domyślne szyfrowanie Google |

Google pozwala też cofnąć bazę do dowolnej minuty z ostatnich 7 dni (PITR). To także wymaga płatności, a przy obecnej wielkości bazy kosztuje ułamek centa miesięcznie. Ceny zależą od regionu bazy, dlatego przed włączeniem trzeba je sprawdzić w [cenniku Firestore](https://cloud.google.com/firestore/pricing). Szczegóły: [kopie zaplanowane](https://docs.cloud.google.com/firestore/native/docs/backups), [PITR](https://docs.cloud.google.com/firestore/native/docs/use-pitr).

## Rekomendacja

1. **Teraz:** codzienne zadanie Windows, bez kosztów. Raz w tygodniu skopiuj najnowszy plik na inne urządzenie. Klucz trzymaj osobno, w menedżerze haseł.
2. **Później:** kopie Google Cloud jako druga warstwa, jeśli współtwórcy zgodzą się na włączenie płatności. Najpierw ustawcie alert budżetowy. Alert tylko informuje, nie zatrzymuje naliczania.

Zadanie Windows po akceptacji: codziennie o stałej porze, tylko na koncie właściciela, z opcją uruchomienia po przegapionym terminie. Wykonuje `db:backup`, a po jego powodzeniu `db:backup:retention -- --usun`.

## Do decyzji

- [ ] Sposób automatyzacji i godzina
- [ ] Miejsce drugiego egzemplarza
- [ ] Osoba odpowiedzialna za kopie i osoba ją zastępująca
- [ ] Kto i którego dnia miesiąca wykonuje próbę odtworzenia
- [ ] Czy włączyć płatności i kopie Google Cloud
