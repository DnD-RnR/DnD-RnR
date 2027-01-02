# Zgodność z D&D 2024

Źródło referencyjne: https://dnd2024.wikidot.com/. Rejestr opisuje, co naprawdę sprawdzono, a nie co istnieje w kodzie.

**Luka źródła:** 27 grudnia 2026 nie znaleziono tam osobnych stron słownika zasad: stanów, odpoczynku, akcji (np. Uniku), koncentracji i rzutów przeciw śmierci. Dla nich potrzebne jest porównanie z oficjalnym [SRD 5.2.1](https://www.dndbeyond.com/srd).

## Statusy

| Status | Znaczenie |
|---|---|
| VERIFIED | porównano ze wskazanym źródłem i sprawdzono działanie lub dane aplikacji |
| PARTIAL | działa część mechaniki |
| INCORRECT | potwierdzona niezgodność |
| NOT IMPLEMENTED | brak implementacji |
| NOT VERIFIED | brak wystarczającej weryfikacji, nawet jeśli mechanika działa |
| HOMEBREW | zatwierdzona zasada domowa, opisana w [HOMEBREW.md](HOMEBREW.md) |

## Procedura dla każdej mechaniki

1. Znajdź konkretną podstronę opisującą mechanikę.
2. Sprawdź wersję zasad i oznaczenie źródła. Odrzuć Homebrew i Unearthed Arcana bez zatwierdzenia.
3. Porównaj zasadę z obecnym zachowaniem aplikacji.
4. Sprawdź [zasady domowe](HOMEBREW.md).
5. Zapisz kryteria akceptacji w Issue.
6. Zaimplementuj, używając własnych opisów.
7. Dodaj testy regresji.
8. Zaktualizuj wpis: status, podstawa, data.
9. Sprawdź kompletność: serwer, interfejs gracza i MG, telefon, testy. Znany brak wymaga uzasadnienia technicznego albo zgody Michała, zob. [AGENTS.md](../AGENTS.md).

Gdy zasada jest niejasna, porównaj ją z oficjalnymi źródłami D&D 2024 i przedstaw rozbieżność w Issue. Status VERIFIED wymaga odnośnika, daty i wskazania testu lub porównania.

## Klasy

„Dane” to cechy przypisane do poziomów, zasoby, sztuczki, przygotowane czary i miejsca czarów. Dla wszystkich klas porównano je automatycznie z tabelami źródła dla poziomów 1–20 (27.12.2026) i nie znaleziono różnic. „Działanie” dotyczy użycia cech w grze.

| Klasa | Dane | Działanie | Znane braki i uwagi | Źródło |
|---|---|---|---|---|
| Barbarzyńca | VERIFIED | PARTIAL | obsługa Szału i reakcje działają, wrogów w zasięgu Wilka i Lwa wskazuje MG w panelu zdolności (`server/standing.test.mjs`); pozostałe cechy: #115 | [strona](https://dnd2024.wikidot.com/barbarian:main) |
| Bard | VERIFIED | PARTIAL | Bardic Inspiration, Font of Bardic Inspiration i reakcje działają; pozostałe cechy: #116 | [strona](https://dnd2024.wikidot.com/bard:main) |
| Kleryk | VERIFIED | PARTIAL | Divine Spark, Turn Undead, Preserve Life, Divine Strike, Potent Spellcasting i Divine Intervention działają; część czarów rozlicza MG; pozostałe cechy: #120 | [strona](https://dnd2024.wikidot.com/cleric:main) |
| Druid | VERIFIED | PARTIAL | Wild Shape, Wild Resurgence, Nature Magician, Primal Strike, Land’s Aid, Nature’s Sanctuary, Lunar Radiance i Moonlight Step działają; część czarów rozlicza MG; pozostałe cechy: #119 | [strona](https://dnd2024.wikidot.com/druid:main) |
| Wojownik | VERIFIED | PARTIAL | Second Wind, Action Surge, Tactical Mind, reakcje i wszystkie manewry Battle Mastera działają; pozostałe cechy: #125 | [strona](https://dnd2024.wikidot.com/fighter:main) |
| Mnich | VERIFIED | PARTIAL | Focus Points, Grad ciosów, Stunning Strike, Evasion, Deflect Attacks i Slow Fall działają; brak Patient Defense i Step of the Wind; pozostałe cechy: #123 | [strona](https://dnd2024.wikidot.com/monk:main) |
| Paladyn | VERIFIED | PARTIAL | Lay on Hands, Divine Sense, Aura of Protection, Aura of Courage, Radiant Strikes i Vow of Enmity działają; brak efektu Divine Smite; pozostałe cechy: #124 | [strona](https://dnd2024.wikidot.com/paladin:main) |
| Łowca | VERIFIED | PARTIAL | Tireless i reakcje działają; brak efektu Hunter’s Mark; pozostałe cechy: #122 | [strona](https://dnd2024.wikidot.com/ranger:main) |
| Łotrzyk | VERIFIED | PARTIAL | Sneak Attack, Cunning Action, Evasion i Uncanny Dodge działają; brak Steady Aim i Cunning Strike; pozostałe cechy: #121 | [strona](https://dnd2024.wikidot.com/rogue:main) |
| Zaklinacz | VERIFIED | PARTIAL | pula Sorcery Points służy reakcjom i można ją poprawić ręcznie; brak Font of Magic i Metamagic; pozostałe cechy: #126 | [strona](https://dnd2024.wikidot.com/sorcerer:main) |
| Czarnoksiężnik | VERIFIED | PARTIAL | Pact of the Blade, Eldritch Smite, reakcje i chowaniec z inwokacji działają; pozostałe cechy: #117 | [strona](https://dnd2024.wikidot.com/warlock:main) |
| Czarodziej | VERIFIED | PARTIAL | Arcane Recovery działa po krótkim odpoczynku; pozostałe cechy: #118 | [strona](https://dnd2024.wikidot.com/wizard:main) |

### Podklasy

| Zakres | Status | Uwagi |
|---|---|---|
| Podklasy dostępne w formularzu postaci | NOT VERIFIED | część cech działa (np. Champion, Battle Master, Psi Warrior, Life Domain, Circle of the Moon, Oath of Vengeance); każda podklasa potrzebuje osobnego porównania, #115–#126 |
| Champion: trafienie krytyczne 19–20, od 15. poziomu 18–20 | VERIFIED | 30.12.2026, `server/champion.test.mjs`: zakres zgodny ze [źródłem](https://dnd2024.wikidot.com/fighter:champion). Automatyczne trafienie w tym zakresie to przyjęta interpretacja DEC-03, zob. [HOMEBREW.md](HOMEBREW.md) |

## Tworzenie i rozwój postaci

| Mechanika | Status | Ustalenia | Źródło | Zadanie |
|---|---|---|---|---|
| Gatunki | NOT VERIFIED | cechy zaimplementowane w różnym stopniu | [gatunki](https://dnd2024.wikidot.com/species:all) | — |
| Tymczasowe PW: jedna pula i jej źródło | VERIFIED | 1.01.2027, `server/temp-hp-source.test.mjs`, `server/temp-hp.test.mjs`: pule się nie sumują, większa zostaje (FORM-04), a z końcem efektu znika tylko pula, którą ten efekt dał. Źródło przechodzi między walką i kartą. `server/temp-hp-ends.test.mjs`: każdy sposób zakończenia czaru poza walką. `server/temp-hp-seal.test.mjs`, `tests/emulator/rollback.test.mjs`: po wycofaniu wersji pula o nieustalonym źródle zostaje | SRD 5.2.1, „Temporary Hit Points” | #114 |
| Ork: Adrenaline Rush | VERIFIED | 30.12.2026, `server/temp-hp.test.mjs`: Zryw jako akcja bonusowa, tymczasowe PW równe premii z biegłości, większa pula zostaje, użycia wracają po obu odpoczynkach | [Ork](https://dnd2024.wikidot.com/species:orc) | RUL-05 |
| Backgrounds | NOT VERIFIED | premie i atut pochodzenia są w danych | [backgrounds](https://dnd2024.wikidot.com/background:all) | — |
| Atuty pochodzenia | PARTIAL | wybór i część efektów | [atuty](https://dnd2024.wikidot.com/feat:all) | — |
| Crafter: Fast Crafting | VERIFIED | 30.12.2026, `server/crafting.test.mjs`: jeden przedmiot po długim odpoczynku, wymagana biegłość i narzędzia w ekwipunku, przedmiot znika po następnym długim odpoczynku twórcy, także przekazany innej postaci. Każdy ma własny trwały identyfikator. Rabat 20% rozlicza MG, bo aplikacja nie ma zakupów | [Crafter](https://dnd2024.wikidot.com/feat:crafter) | RUL-06 |
| Alert | VERIFIED | 31.12.2026, `server/alert.test.mjs`, `server/battles.test.mjs` i `tests/e2e/initiative.spec.mjs`: premia z biegłości do inicjatywy oraz zamiana z jednym chętnym sojusznikiem zaraz po rzucie. Zamiana wymaga zgody gracza sojusznika i jest niemożliwa, gdy ktoś z tej dwójki jest obezwładniony. Remisy ustala się po zamianach. MG może zapisać odpowiedzi za nieobecnych. Sojusznikiem może być tylko postać gracza: walka nie zapisuje strony potworów i BN-ów, więc zamianę z takim sojusznikiem MG uwzględnia we wpisywanych wynikach | [Alert](https://dnd2024.wikidot.com/feat:alert), SRD 5.2 „Alert” | [#99](https://github.com/DnD-RnR/DnD-RnR/issues/99) |
| Atuty ogólne | PARTIAL | brak pełnej listy; zakres zaakceptowany 1.01.2027 | [atuty](https://dnd2024.wikidot.com/feat:all) | [#127](https://github.com/DnD-RnR/DnD-RnR/issues/127) |
| Awans postaci | PARTIAL | poziomy 1–20 w jednej klasie; kreator nieobjęty testem w przeglądarce | strony klas | — |
| Wieloklasowość | NOT IMPLEMENTED | 1.01.2027: serwer czyta poziom każdej klasy osobno i bezpiecznie przechowuje dalsze klasy (`server/class-levels.test.mjs`); gracz nie może jeszcze wybrać drugiej klasy | [multiclassing](https://dnd2024.wikidot.com/class:multiclassing) | [#128](https://github.com/DnD-RnR/DnD-RnR/issues/128) |

## Czary i magia

| Mechanika | Status | Ustalenia | Źródło | Zadanie |
|---|---|---|---|---|
| Sztuczki, przygotowane czary, miejsca czarów | VERIFIED | dane klas czarujących porównane dla poziomów 1–20, w tym magia paktu | strony klas | — |
| Efekty czarów | PARTIAL | Katalog ma 525 czarów: 108 jest automatycznych, 14 częściowych, a resztę rozlicza MG. Listę trzyma `shared/spell-automation.json`, test porównuje ją z kodem, a oznaczenie widać przy wyborze i rzucaniu. W podręczniku gracza jest 391 z tych czarów | [czary](https://dnd2024.wikidot.com/spell:all) | RUL-08 |
| Fireball | NOT VERIFIED | zgodne: 8k6, rzut na Zręczność, zużycie miejsca; niesprawdzone względem źródła: połowa obrażeń i wyższy krąg | [Fireball](https://dnd2024.wikidot.com/spell:fireball) | — |
| Jedno miejsce czarów na turę | NOT VERIFIED | obecne w kodzie | SRD 5.2.1 | — |
| Guidance, Enhance Ability, Pass without Trace, Faerie Fire, Blur | VERIFIED | 1.01.2027, `server/roll-effects.test.mjs`, Guidance także `tests/e2e/transformations.spec.mjs`: kość, premia albo ułatwienie pojawia się tylko przy rzucie, którego dotyczy. Zasięg i położenie potwierdza MG | [czary](https://dnd2024.wikidot.com/spell:all) | #114 |
| Polymorph | PARTIAL | 1.01.2027, `server/transformations.test.mjs`, `tests/e2e/transformations.spec.mjs`: rzut albo zgoda celu, limit Skali Wyzwania, karta bestii, tymczasowe PW, zakaz czarów i koniec czaru. `server/suspended.test.mjs`: czas Szału i Wild Shape płynie pod postacią bestii, a zakończony efekt nie wraca. `server/form-refusals.test.mjs`: serwer odmawia zdolności niedostępnych dla bestii także poza walką. Interpretacje FORM-01–FORM-05 przyjął Michał, zob. [HOMEBREW.md](HOMEBREW.md#przemiany-polymorph). PARTIAL, bo lista obejmuje 90 bestii SRD, bez prywatnych potworów MG, żeby gracz nie poznał ich przez formularz | [Polymorph](https://dnd2024.wikidot.com/spell:polymorph) | #114 |
| Koncentracja | NOT VERIFIED | ST 10 dla 5 obrażeń zadziałała; reszta z przeglądu kodu. MG może wykonać rzut za gracza według tych samych reguł; wyniku bez rzutu nie da się ustalić | SRD 5.2.1 | BAT-02 |

## Walka

| Mechanika | Status | Ustalenia | Źródło | Zadanie |
|---|---|---|---|---|
| Weapon Mastery: liczba, dozwolone bronie i zmiana wyboru | VERIFIED | 30.12.2026, wszystkie 12 klas, `server/weapon-mastery.test.mjs`. Paladyn, Łowca i Łotrzyk znają dwa rodzaje broni i po długim odpoczynku mogą zmienić oba. Barbarzyńca (tylko broń do walki wręcz) i Wojownik wymieniają jeden. Łotrzyk wybiera spośród broni, z którymi ma biegłość. Pozostałe klasy nie mają tej cechy. Atutu Weapon Master nie ma w aplikacji (DEC-04) | [Barbarzyńca](https://dnd2024.wikidot.com/barbarian:main), [Wojownik](https://dnd2024.wikidot.com/fighter:main), [Paladyn](https://dnd2024.wikidot.com/paladin:main), [Łowca](https://dnd2024.wikidot.com/ranger:main), [Łotrzyk](https://dnd2024.wikidot.com/rogue:main), SRD 5.2.1 | RUL-01 |
| Weapon Mastery: efekty ośmiu właściwości | VERIFIED | 30.12.2026, SRD 5.2.1 i wiki, `server/weapon-mastery.test.mjs` i `tests/e2e/mastery.spec.mjs`. Odległość, rozmiar celu przy Push i położenie drugiego celu przy Cleave potwierdza MG. | [broń](https://dnd2024.wikidot.com/equipment:weapon) | — |
| Ekwipunek, broń i pancerze | NOT VERIFIED | dane przejrzano w audycie bez porównania ze stroną | [ekwipunek](https://dnd2024.wikidot.com/equipment:all) | — |
| Inicjatywa: rzut | NOT VERIFIED | postać: k20, modyfikator z karty i wyczerpanie; wynik potwora wpisuje MG, identycznym potworom jeden wspólny. Utrudnienie zaskoczonych MG uwzględnia, wpisując wynik wybranej kości | SRD 5.2, „Initiative” | — |
| Inicjatywa: remisy | VERIFIED | 31.12.2026, `server/initiative.test.mjs` i `tests/e2e/initiative.spec.mjs`: remis postaci rozstrzygają gracze, a remis potworów oraz potwora z postacią MG. Pierwsza tura czeka na ustalenie kolejności. Zapisuje ją jeden z graczy albo MG w ich imieniu. Grupa identycznych potworów nie wymaga decyzji, bo każda kolejność daje to samo | SRD 5.2, s. 13, „Ties”; wiki nie ma tej strony | [#98](https://github.com/DnD-RnR/DnD-RnR/issues/98) |
| Atak, trafienie krytyczne, obrażenia, Extra Attack | NOT VERIFIED | działają w testach; brak zapisanego porównania ze źródłem | SRD 5.2.1 | — |
| Ukrycie i Szukanie | VERIFIED | 1.01.2027, `server/stealth.test.mjs`, `tests/e2e/abilities.spec.mjs`: Skradanie ST 15, stan Invisible, koniec po ataku, czarze z komponentem V, wykryciu albo decyzji. O warunki ukrycia serwer za każdym razem pyta MG, a odmowa nic nie kosztuje. Gracz nie widzi ST potwora | [słownik zasad](https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary) | #114 |
| Aura of Protection, Aura of Courage, Evasion | VERIFIED | 1.01.2027, `server/passives.test.mjs`: działają bez pytań. Kto stoi w aurze, wskazuje MG. Po ruchu, teleportacji albo przesunięciu potwierdza to ponownie, ale tylko dla tych, których położenie się zmieniło. Aury kilku paladynów się nie sumują, a aura gaśnie, gdy paladyn jest Incapacitated | strony klas | #114 |
| Rage of the Wilds (Wolf), Power of the Wilds (Lion), Nature’s Sanctuary: kto jest w zasięgu | VERIFIED | 2.01.2027, `server/standing.test.mjs`, `tests/e2e/positions.spec.mjs`: MG wskazuje istoty, a wybór obowiązuje, dopóki położenie się nie zmieni. Wilk i Lew idą za barbarzyńcą, więc liczy się ruch jego i wroga. Sanktuarium stoi w miejscu, więc liczy się ruch istoty albo przesunięcie sanktuarium, które potwierdza MG | [Path of the Wild Heart](https://dnd2024.wikidot.com/barbarian:path-of-the-wild-heart), [Circle of the Land](https://dnd2024.wikidot.com/druid:circle-of-the-land) | #114 |
| Dodatki po trafieniu: Divine Strike, Primal Strike, Lunar Radiance, Radiant Strikes, Eldritch Smite, Stunning Strike | VERIFIED | 1.01.2027, `server/riders.test.mjs`, `tests/e2e/abilities.spec.mjs`: limit użyć, podwojenie kości przy trafieniu krytycznym, rzut obronny i stan | strony klas | #114 |
| Akcje: Zryw, Wycofanie, Pomoc | NOT VERIFIED | zaimplementowane | SRD 5.2.1 | — |
| Unik | VERIFIED | 30.12.2026, `server/dodge.test.mjs`: utrudnienie ataków, gdy broniący się widzi atakującego; ułatwienie rzutów na Zręczność; brak korzyści przy obezwładnieniu lub szybkości 0; jedno utrudnienie znosi dowolnie wiele ułatwień | SRD 5.2.1 | RUL-04 |
| Reakcje, w tym ataki okazyjne i Ready | PARTIAL | 1.01.2027, przegląd wszystkich R01–R71 w [REACTIONS.md](REACTIONS.md): kod, interfejs, test i ograniczenia każdej pozycji. Porównano ze źródłami. Status PARTIAL, bo odległości i trasy potwierdza MG, a część istot nie ma karty w SRD. Przyjęte interpretacje: [HOMEBREW.md](HOMEBREW.md) (REA-01–REA-20, wszystkie zaakceptowane) | [REACTIONS.md](REACTIONS.md#źródła) | RUL-03 |
| Ruch: licznik, tryby, trudny teren, Zryw | PARTIAL | 31.12.2026, `server/reactions-movement.test.mjs`, `tests/e2e/reactions.spec.mjs`: chód, lot, wspinaczka i pływanie mają osobne szybkości; czołganie, przeciąganie i trudny teren dodają koszt; ruch z reakcji ma własny licznik. Trasę i teren ustala MG | SRD 5.2.1, „Movement” | RUL-03 |
| Chowańce i istoty przywołane | PARTIAL | 31.12.2026, `server/companions.test.mjs`: Find Familiar, inwokacje, Wild Companion, Summon Construct, a od 1.01.2027 Summon Beast (`server/transformations.test.mjs`). Ekran karty każdej istoty sprawdza `server/companion-card.test.mjs`. Istoty bez karty w SRD wymagają karty MG | [czary](https://dnd2024.wikidot.com/spell:all) | RUL-08 |
| Rzuty obronne | NOT VERIFIED | premie i biegłości działają w testach | SRD 5.2.1 | — |
| Stany i wyczerpanie | NOT VERIFIED | zaimplementowane, zob. [conditions.md](conditions.md) | SRD 5.2.1 | — |
| Rzuty przeciw śmierci i masywne obrażenia | NOT VERIFIED | zaimplementowane | SRD 5.2.1 | — |
| Potwór przy 0 PW | VERIFIED | 30.12.2026, `server/knockout.test.mjs`: ginie, chyba że atakujący wręcz wybrał ogłuszenie | SRD 5.2.1 (Instant Death) | DEC-02 |
| Ogłuszenie atakiem wręcz | VERIFIED | 30.12.2026, `server/knockout.test.mjs`: broń, cios bez broni i czar z atakiem wręcz; cel zostaje z 1 PW i jest nieprzytomny. Stan mija po krótkim odpoczynku, po odzyskaniu PW albo po pierwszej pomocy (akcja, Medycyna ST 10). Atak dystansowy i rzut obronny są odrzucane. Skrócony opis w słowniku SRD pomija koniec odpoczynku; przyjęto pełny opis z rozdziału o walce. Zasięg potwierdza MG | SRD 5.2.1 (Knocking Out a Creature) | DEC-02 |
| Tymczasowe PW: brak sumowania | VERIFIED | 30.12.2026, `server/temp-hp.test.mjs`, wspólna funkcja `shared/temp-hp.mjs` dla wszystkich źródeł. Większa pula zostaje automatycznie. Wybór pojawia się tylko wtedy, gdy większa pula wygasa wcześniej, dziś dotyczy to daru Path of the World Tree. SRD pozwala wybrać zawsze; mniejsza pula o tych samych warunkach nigdy nie jest lepsza | SRD 5.2.1 (Temporary Hit Points) | RUL-05 |
| Pozycje, dystans i osłona | PARTIAL | potwierdza je MG, brak mapy | — | — |

## Zasoby i odpoczynek

| Mechanika | Status | Ustalenia | Źródło | Zadanie |
|---|---|---|---|---|
| Zasoby klas: liczba na poziom | VERIFIED | tabele zgodne dla wszystkich klas, które je mają | strony klas | — |
| Zasoby klas: użycie i odnawianie | PARTIAL | brak u części klas, zob. tabela klas | strony klas | RUL-07 |
| Długi odpoczynek: PW, Kości Wytrzymałości, tymczasowe PW, wyczerpanie | VERIFIED | 30.12.2026, `server/rests.test.mjs`: wymaga 1 PW, przywraca wszystkie PW i Kości Wytrzymałości, kończy tymczasowe PW, zmniejsza wyczerpanie o 1. Puste pola karty zostają puste | SRD 5.2.1 (Long Rest) | RUL-02 |
| Długi odpoczynek: przywrócenie obniżonego maksimum PW i cech | VERIFIED | 30.12.2026, `server/gm-vitals.test.mjs`: obniżenie zapisuje MG, wartości wracają po długim odpoczynku | SRD 5.2.1 (Long Rest) | RUL-02 |
| Długi odpoczynek: 16 godzin przerwy | VERIFIED | 30.12.2026, `server/game-settings.test.mjs`: bez potwierdzenia MG serwer odrzuca odpoczynek. Aplikacja nie liczy czasu świata gry | SRD 5.2.1 (Long Rest) | DEC-01 |
| Długi odpoczynek: racje | HOMEBREW | 30.12.2026, `server/game-settings.test.mjs`: ustawienie kampanii, domyślnie wyłączone w nowych i włączone w istniejących. Zatwierdzili Michał i Radek. Zob. [HOMEBREW.md](HOMEBREW.md) | SRD 5.2.1 (Long Rest, Malnutrition) | DEC-01 |
| Przerwany odpoczynek | VERIFIED | 30.12.2026, `server/rest-flow.test.mjs`, `tests/e2e/rests.spec.mjs`: przerywają go inicjatywa, czar inny niż sztuczka, obrażenia, a długi także godzina wysiłku. Przerwany krótki nic nie daje. Długi po co najmniej godzinie daje korzyści krótkiego i można go od razu wznowić; każde przerwanie dodaje godzinę. Czas podaje MG. Liczenie godziny od ostatniego przerwania to interpretacja INT-01, zob. [HOMEBREW.md](HOMEBREW.md) | SRD 5.2.1 (Short Rest, Long Rest) | RUL-02 |
| Krótki odpoczynek: Kości Wytrzymałości | VERIFIED | 30.12.2026, `server/rests.test.mjs`: gracz wydaje kości pojedynczo, rzut + Kondycja, co najmniej 1 PW, nie powyżej maksimum | SRD 5.2.1 (Short Rest) | RUL-02 |
| Elf: Trance, długi odpoczynek w 4 godziny | VERIFIED | 30.12.2026, `server/rest-flow.test.mjs`: elf może skończyć wcześniej niż reszta drużyny | [Elf](https://dnd2024.wikidot.com/species:elf) | RUL-02 |
| Dodatkowa Kość Wytrzymałości przy awansie | VERIFIED | 30.12.2026, `server/advancement.test.mjs`; puste pole zostaje puste | SRD 5.2.1 (Level Advancement) | RUL-02 |
| Łowca: Tireless | VERIFIED | 30.12.2026, `server/rests.test.mjs`, `server/ranger.test.mjs`: krótki odpoczynek zmniejsza wyczerpanie o 1; akcja daje 1k8 + Mądrość tymczasowych PW (co najmniej 1) tyle razy na długi odpoczynek, ile wynosi modyfikator Mądrości (co najmniej raz) | [Łowca](https://dnd2024.wikidot.com/ranger:main) | RUL-02 |
| Musician: inspiracja po odpoczynku | VERIFIED | 30.12.2026, `server/musician.test.mjs`, `tests/emulator/song.test.mjs`, `tests/e2e/rests.spec.mjs`: po ukończonym krótkim lub długim odpoczynku, na instrumencie z biegłością, najwyżej tylu sojuszników, ile wynosi premia z biegłości, raz na odpoczynek. Odległość i słyszalność pieśni ocenia stół; serwer odrzuca postacie nieprzytomne i ogłuchłe. Sojusznik, który ma już inspirację, może oddać nową dalej. Przerwany odpoczynek i instrument w ekwipunku: INT-02 w [HOMEBREW.md](HOMEBREW.md) | [Musician](https://dnd2024.wikidot.com/feat:musician) | RUL-09 |
| Heroiczna inspiracja | VERIFIED | 30.12.2026, `server/inspiration.test.mjs`, `server/musician.test.mjs`, `tests/emulator/inspiration.test.mjs`, `tests/e2e/inspiration.spec.mjs`: przerzut dowolnej kości, także przy 0 PW i przed rzutem na koncentrację; najwyżej jedna naraz. Nadmiarową, z każdego źródła, można raz oddać postaci z sesji, która w chwili jej otrzymania nie miała inspiracji i nadal jej nie ma; inaczej przepada. Źródła: MG, Musician, długi odpoczynek Człowieka, Heroic Warrior Championa (tylko gdy jej brak), Arcane Artist, Arcane Undertaker. Nowy wynik gracz wpisuje sam | SRD 5.2.1 (Heroic Inspiration), [Human](https://dnd2024.wikidot.com/species:human), [Champion](https://dnd2024.wikidot.com/fighter:champion) | RUL-09 |
| Arcane Artist: Inspiring Magic | VERIFIED | 30.12.2026, `server/inspiration.test.mjs`, `tests/e2e/inspiration.spec.mjs`: po rzuceniu czaru Iluzji jeden sojusznik dostaje inspirację, raz na długi odpoczynek. Zasięg 30 stóp i widoczność potwierdza gracz | [Arcane Artist](https://dnd2024.wikidot.com/feat:arcane-artist) | RUL-09 |
| Arcane Undertaker: Understanding of Death i Knowledge from the Dead | VERIFIED | 30.12.2026, `server/inspiration.test.mjs`, `tests/e2e/inspiration.spec.mjs`: inspiracja po akcji stabilizowania umierającego, raz na długi odpoczynek, a do testu Historii lub Medycyny w walce, także przy pierwszej pomocy, opcjonalne 1k4. Testy poza walką rozlicza stół, więc kość dolicza gracz | [Arcane Undertaker](https://dnd2024.wikidot.com/feat:arcane-undertaker) | RUL-09 |
| Stabilizowanie umierającego w walce | VERIFIED | 30.12.2026, `server/inspiration.test.mjs`, `tests/e2e/inspiration.spec.mjs`: akcja, Medycyna ST 10; postać zostaje z 0 PW i nie wykonuje rzutów przeciw śmierci | SRD 5.2.1 (Stabilizing a Character) | RUL-09 |

## Pozostałe

| Mechanika | Status | Ustalenia |
|---|---|---|
| Potwory SRD 5.2.1, multiatak, akcje legendarne | NOT VERIFIED | katalog powstał ze SRD; działania nie porównano w całości |
| Spadanie, latanie, zmiana rozmiaru | NOT VERIFIED | `server/flight-end.test.mjs`: MG dostaje powiadomienie, gdy w powietrzu kończy się ostatnie źródło lotu, także między działaniami (skrzydła Dragonborna i Aasimara); zob. [falling.md](falling.md), [flight-and-size-spells.md](flight-and-size-spells.md) |
| Efekty czasowe i strefy czarów | NOT VERIFIED | zob. [timed-effects.md](timed-effects.md), [spell-zones.md](spell-zones.md) |

Identyfikatory w kolumnie „Zadanie” prowadzą do [Issues](https://github.com/DnD-RnR/DnD-RnR/issues) o tym samym oznaczeniu.
