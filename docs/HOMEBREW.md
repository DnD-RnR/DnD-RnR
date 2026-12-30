# Zasady domowe RnR

Homebrew i Unearthed Arcana nie są częścią zasad aplikacji, dopóki obaj współtwórcy ich nie zatwierdzą. Data i osoby zatwierdzające trafiają do tabeli, a mechanika dostaje status HOMEBREW w [RULES_COMPLIANCE.md](RULES_COMPLIANCE.md).

## Zatwierdzone

Brak.

## Obecne zachowania wymagające decyzji

Aplikacja działa dziś w opisany sposób, ale nikt nie potwierdził, że to celowa zasada domowa.

| ID | Zachowanie aplikacji | Pytanie |
|---|---|---|
| DEC-01 | Długi odpoczynek wymaga racji dla drużyny. Nie ma limitu jednego odpoczynku na dobę. | Czy racje są obowiązkowe, opcjonalne dla kampanii, czy usuwamy wymóg? Czy dodać limit? |
| DEC-02 | Potwór przy 0 PW zawsze ginie. | Czy atakujący wręcz może go ogłuszyć? |
| DEC-03 | Rozszerzony zakres trafienia krytycznego Championa trafia automatycznie, jak naturalna 20. | Czy przyjmujemy taką interpretację? |
| INIT-01 | Remis inicjatywy rozstrzyga kolejność dodania uczestników. | Czy MG ma ustalać kolejność przy remisie? |

## Warianty do wyboru

Żaden wariant nie jest wdrożony. Wybór zapisujemy w tabeli wyżej i w Issue.

### DEC-01: racje i częstotliwość długiego odpoczynku

Zasady D&D 2024 (SRD 5.2.1, Long Rest i Malnutrition):

- Odpoczynek nie wymaga racji. Jedzenie to osobna zasada: postać Średnia lub Mała potrzebuje funta dziennie, a zbyt mała ilość grozi Wyczerpaniem.
- Następny długi odpoczynek można zacząć najwcześniej 16 godzin po zakończeniu poprzedniego.
- Do rozpoczęcia odpoczynku potrzeba co najmniej 1 PW.

| Racje | Skutek |
|---|---|
| A. Bez wymogu | zgodnie ze SRD; MG rozlicza jedzenie osobno |
| **B. Ustawienie kampanii (zalecane)** | domyślnie bez wymogu; MG może włączyć racje jako zasadę domową swojej kampanii |
| C. Zawsze wymagane | jak dziś; wpis w „Zatwierdzone” i status HOMEBREW |

| Przerwa 16 godzin | Skutek |
|---|---|
| **A. Potwierdza MG (zalecane)** | jak dziś: komunikat przypomina o zasadzie, a MG odpowiada za jej spełnienie |
| B. Pilnuje aplikacja | MG musi zapisywać każdy upływ czasu gry; pominięty wpis zablokuje prawidłowy odpoczynek |

Wariant B racji wymaga też decyzji, czy obecna kampania zachowa wymóg racji po wdrożeniu.

### DEC-02: ogłuszenie zamiast zabicia

Zasady D&D 2024 (SRD 5.2.1, Knocking Out a Creature): atak wręcz, który sprowadziłby istotę do 0 PW, może zamiast tego zostawić jej 1 PW. Istota jest nieprzytomna i zaczyna krótki odpoczynek. Budzi się po jego zakończeniu, po odzyskaniu PW albo po udanej pierwszej pomocy (akcja, Mądrość (Medycyna) ST 10).

| Wariant | Skutek |
|---|---|
| **A. Pełna zasada (zalecane)** | atakujący wręcz zaznacza „Ogłusz” przy rzucie na obrażenia; serwer sprawdza rodzaj ataku i zostawia cel z 1 PW i stanem Nieprzytomny |
| B. Tylko decyzja MG | MG potwierdza ogłuszenie, gdy potwór ma zginąć |
| C. Bez zmian | potwór przy 0 PW ginie; ogłuszenie MG opisuje poza aplikacją |

Plan dla wariantu A:

1. Pole „Ogłusz” jest dostępne tylko przy ataku wręcz. Serwer odrzuca je przy ataku dystansowym i czarze z rzutem obronnym.
2. Ogłuszenie działa tylko wtedy, gdy obrażenia sprowadziłyby cel do 0 PW. W innym przypadku nic nie zmienia.
3. Ogłuszony potwór zostaje na polu bitwy, nie wykonuje tur i nie liczy się jako pokonany przez śmierć.
4. Leczenie i pierwsza pomoc kończą stan. Krótki odpoczynek po walce rozlicza MG.
5. Gracze widzą stan Nieprzytomny, ale nie PW potwora.
6. Testy: atak wręcz, dystansowy, zwykłe obrażenia, trafienie krytyczne, leczenie, pierwsza pomoc, koniec walki i cofnięcie akcji.

## Szablon wpisu

| ID | Zasada | Różnica względem D&D 2024 | Zakres (cała aplikacja / kampania) | Zatwierdzili i data | Issue |
|---|---|---|---|---|---|
