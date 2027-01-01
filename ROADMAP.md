# Roadmapa DnD RnR 2027

Punkt wyjścia: audyt z 26 grudnia 2026, commit `57af8a4`, ocena 64/100, 53 zgłoszenia. Tabela pokazuje publiczne zadania; szczegóły spraw bezpieczeństwa i danych są w prywatnym rejestrze.

Kolejność wynika z zależności, a nie z terminów. Zadania z dopiskiem **decyzja** nie są zaakceptowane do realizacji.

## Etap 0: organizacja i zabezpieczenie

Uporządkować współpracę i oddzielić pracę lokalną od prawdziwych danych.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| ORG-00 | Organizacja projektu i bezpieczne środowisko pracy | P1 | — | [#5](https://github.com/DnD-RnR/DnD-RnR/issues/5) |

## Etap 1: stabilizacja walki i sesji

Sesja i walka mają działać do końca także wtedy, gdy ktoś traci połączenie lub wychodzi. Wdrożony 29 grudnia 2026.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| ORG-07 | Pierwsza sprawdzona kopia danych (**decyzja**) | P1 | ORG-00, decyzja współtwórców | [#6](https://github.com/DnD-RnR/DnD-RnR/issues/6) |
| ORG-01 | Spójne domykanie walki przy zmianach sesji i składu drużyny | P0 | ORG-07 (przed ewentualną korektą danych) | [#7](https://github.com/DnD-RnR/DnD-RnR/issues/7) |
| BAT-02 | MG może rozstrzygnąć zaległy rzut nieobecnego gracza | P1 | — | [#8](https://github.com/DnD-RnR/DnD-RnR/issues/8) |
| SYN-01 | Ponawianie nieudanej synchronizacji i czytelny stan połączenia | P1 | — | [#9](https://github.com/DnD-RnR/DnD-RnR/issues/9) |
| UX-01 | Pierwsze kliknięcie po wyborze przeciwnika musi działać | P2 | — | [#10](https://github.com/DnD-RnR/DnD-RnR/issues/10) |
| TXT-01 | Naprawa uszkodzonych polskich znaków | P3 | — | [#11](https://github.com/DnD-RnR/DnD-RnR/issues/11) |
| TST-01 | Testy E2E głównego przebiegu sesji | P2 | ORG-00 | [#12](https://github.com/DnD-RnR/DnD-RnR/issues/12) |

## Etap 2: bezpieczeństwo i niezawodność

Utrzymanie kont, danych i zależności. Wdrożony 29 grudnia 2026, commit `cfd7e4b`. Otwarte pozostają: miejsce drugiego egzemplarza kopii, włączenie powiadomień i pozostałe sprawy z prywatnego rejestru.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| ORG-02 | Utrzymanie kont i logowania | P1 | — | [#13](https://github.com/DnD-RnR/DnD-RnR/issues/13) |
| ORG-03 | Przegląd warstwy API i konfiguracji WWW (**decyzja**) | P2 | — | [#14](https://github.com/DnD-RnR/DnD-RnR/issues/14) |
| ORG-04 | Regularne kopie danych i ćwiczenie odtwarzania (**decyzja**) | P1 | ORG-07 | [#15](https://github.com/DnD-RnR/DnD-RnR/issues/15) |
| ORG-05 | Kontrolowana aktualizacja zależności | P2 | ORG-00 | [#16](https://github.com/DnD-RnR/DnD-RnR/issues/16) |
| ORG-06 | Czytelna obsługa błędów i diagnostyka | P2 | — | [#17](https://github.com/DnD-RnR/DnD-RnR/issues/17) |

## Etap 3: podstawowe mechaniki D&D 2024

Poprawić potwierdzone rozbieżności w podstawowych zasadach. Wdrożony 30 grudnia 2026, commit `f739a0c`. Decyzje DEC-01, DEC-02 i DEC-03 oraz interpretacje INT-01 i INT-02 zatwierdzili Michał i Radek 30 grudnia 2026; opisuje je [HOMEBREW.md](docs/HOMEBREW.md). We wszystkich etapach obowiązuje zasada kompletności mechanik z [AGENTS.md](AGENTS.md).

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| RUL-01 | Weapon Mastery dla Paladyna, Łowcy i Łotrzyka | P1 | — | [#18](https://github.com/DnD-RnR/DnD-RnR/issues/18) |
| DEC-01 | Racje jako ustawienie kampanii, 16 godzin przerwy potwierdza MG | P1 | — | [#19](https://github.com/DnD-RnR/DnD-RnR/issues/19) |
| RUL-02 | Pełne działanie krótkiego i długiego odpoczynku | P1 | DEC-01 | [#20](https://github.com/DnD-RnR/DnD-RnR/issues/20) |
| RUL-04 | Unik: ułatwienie w rzutach obronnych na Zręczność | P2 | — | [#21](https://github.com/DnD-RnR/DnD-RnR/issues/21) |
| RUL-05 | Adrenaline Rush nie zmniejsza tymczasowych PW | P2 | — | [#22](https://github.com/DnD-RnR/DnD-RnR/issues/22) |
| RUL-06 | Fast Crafting zgodne z atutem Crafter | P2 | RUL-02 | [#23](https://github.com/DnD-RnR/DnD-RnR/issues/23) |
| DEC-02 | Ogłuszanie atakiem wręcz zamiast zabicia | P4 | — | [#24](https://github.com/DnD-RnR/DnD-RnR/issues/24) |
| DEC-03 | Automatyczne trafienie Championa w zakresie krytycznym: przyjęta interpretacja | P4 | — | [#25](https://github.com/DnD-RnR/DnD-RnR/issues/25) |
| RUL-09 | Musician i pełna heroiczna inspiracja | P2 | RUL-02 | [#81](https://github.com/DnD-RnR/DnD-RnR/issues/81) |

## Etap 4: modernizacja silnika walki

Umożliwić dalszy rozwój bez ryzyka regresji. Pomiary, plan i wyniki opisuje [docs/ETAP_4_PLAN.md](docs/ETAP_4_PLAN.md). Wdrożony 31 grudnia 2026. Obejmuje też automatyczne kopie z ORG-04.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| ARC-01 | Podział silnika walki na mniejsze moduły | P2 | TST-01 | [#26](https://github.com/DnD-RnR/DnD-RnR/issues/26) |
| PERF-01 | Model danych, który nie odtwarza całej bazy (**decyzja**) | P2 | ORG-04 | [#27](https://github.com/DnD-RnR/DnD-RnR/issues/27) |
| CLN-01 | Usunięcie starszych tabel, endpointów i skryptów jednorazowych | P3 | ORG-04 | [#28](https://github.com/DnD-RnR/DnD-RnR/issues/28) |
| INIT-01 | Remisy inicjatywy według zasad 2024 | P2 | ARC-01 | [#98](https://github.com/DnD-RnR/DnD-RnR/issues/98) |
| RUL-10 | Alert: zamiana inicjatywy z sojusznikiem | P2 | INIT-01 | [#99](https://github.com/DnD-RnR/DnD-RnR/issues/99) |

## Etap 5: reakcje, klasy, zasoby i czary

Uzupełnić reakcje, brakujące klasy i czary. Reakcje R01–R71 są gotowe do wdrożenia: trzeci niezależny audyt nie znalazł problemów blokujących. Wdrożenie wymaga osobnej zgody Michała. Zakres i luki opisuje [docs/REACTIONS.md](docs/REACTIONS.md). Zdolności własnej tury mnicha, łotrzyka, zaklinacza i łowcy oraz wieloklasowość pozostają do zrobienia.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| RUL-03 | Przywrócenie reakcji w walce | P1 | BAT-02, ARC-01 | [#29](https://github.com/DnD-RnR/DnD-RnR/issues/29) |
| RUL-07 | Zasoby i kluczowe zdolności brakujących klas | P2 | ARC-01, RUL-02 | [#30](https://github.com/DnD-RnR/DnD-RnR/issues/30) |
| RUL-08 | Kolejne automatyczne czary i oznaczenie rozliczanych ręcznie | P2 | ARC-01 | [#31](https://github.com/DnD-RnR/DnD-RnR/issues/31) |
| DEC-04 | Decyzja: wieloklasowość i atuty ogólne (**decyzja**) | P4 | — | [#32](https://github.com/DnD-RnR/DnD-RnR/issues/32) |

## Etap 6: UX/UI i obsługa mobilna

Skrócić drogę do najczęstszych działań, także na telefonie.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| UX-02 | Stały pasek PW oraz szybkie obrażenia i leczenie | P2 | RUL-02 | [#33](https://github.com/DnD-RnR/DnD-RnR/issues/33) |
| UX-03 | PW, KP i stany drużyny w panelu MG | P2 | — | [#34](https://github.com/DnD-RnR/DnD-RnR/issues/34) |
| UX-04 | Adresy stron oraz działający przycisk Wstecz | P2 | — | [#35](https://github.com/DnD-RnR/DnD-RnR/issues/35) |
| UX-05 | Zaproszenia pojawiają się na żywo | P2 | SYN-01 | [#36](https://github.com/DnD-RnR/DnD-RnR/issues/36) |
| UX-08 | Drobne poprawki ekranu walki | P3 | — | [#37](https://github.com/DnD-RnR/DnD-RnR/issues/37) |
| UX-09 | Wygodna walka na telefonie | P3 | UX-02 | [#38](https://github.com/DnD-RnR/DnD-RnR/issues/38) |
| UX-11 | Podział panelu administratora | P3 | UX-04 | [#39](https://github.com/DnD-RnR/DnD-RnR/issues/39) |
| TXT-02 | Spójne nazewnictwo i język | P3 | — | [#40](https://github.com/DnD-RnR/DnD-RnR/issues/40) |
| PERF-03 | Mniejszy pierwszy pakiet aplikacji | P3 | UX-04 | [#41](https://github.com/DnD-RnR/DnD-RnR/issues/41) |
| PERF-04 | Szybsze równoczesne logowanie drużyny, zaakceptowane 31 grudnia 2026 | P3 | — | [#102](https://github.com/DnD-RnR/DnD-RnR/issues/102) |

## Etap 7: nowe funkcjonalności

Dodać funkcje zaakceptowane przez Michała.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| UX-07 | Cofanie ostatniego działania przez MG (**decyzja**) | P2 | ARC-01 | [#42](https://github.com/DnD-RnR/DnD-RnR/issues/42) |
| FEA-01 | Rzut kośćmi w aplikacji (**decyzja**) | P4 | — | [#43](https://github.com/DnD-RnR/DnD-RnR/issues/43) |
| FEA-02 | Notatki, BN-i i materiały dla graczy (**decyzja**) | P4 | PERF-01 | [#44](https://github.com/DnD-RnR/DnD-RnR/issues/44) |
| FEA-03 | Szablony starć (**decyzja**) | P4 | — | [#45](https://github.com/DnD-RnR/DnD-RnR/issues/45) |
| DEC-05 | Decyzja: zasady edycji karty i historia zmian (**decyzja**) | P4 | — | [#46](https://github.com/DnD-RnR/DnD-RnR/issues/46) |

## Etap 8: ponowny audyt

Sprawdzić wynik i porównać go z audytem bazowym.

| ID | Zadanie | Priorytet | Zależności | Issue |
|---|---|---|---|---|
| AUD-02 | Ponowny kompleksowy audyt | P2 | etapy 1–7 | [#47](https://github.com/DnD-RnR/DnD-RnR/issues/47) |

## Zasady kolejności

- Kopia danych (ORG-07) poprzedza każdą korektę istniejących rekordów.
- Testy przebiegu sesji (TST-01) poprzedzają podział silnika walki (ARC-01).
- Decyzja o odpoczynku (DEC-01) poprzedza jego dokończenie (RUL-02), a RUL-02 poprzedza Fast Crafting i szybkie leczenie.
- Reakcje i zdolności kolejnych klas powstają po podziale silnika walki. RUL-01 nie musi na niego czekać.
- Etap 2 może częściowo biec równolegle z Etapem 1, jeśli zmiany nie dotyczą tych samych plików.
- Etap kończy się przejściem testów, aktualizacją dokumentów i akceptacją Michała ([stałe ustalenie](AGENTS.md#kto-decyduje)).
