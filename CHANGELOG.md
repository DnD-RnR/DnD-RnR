# Historia zmian

Najnowsze zmiany są na górze. Wpis dodaje się w tym samym Pull Requeście co zmianę.

## Nieopublikowane

- `HANDOFF.md`: stan projektu, ustalenia, procedury i propozycja planu etapu 5B.2 dla nowej sesji Claude Code.
- Test wycofania wdrożenia porównuje się z etapem 5B.1. Dalsze klasy i źródło tymczasowych PW sprawdza nadal na etapie 5, który ich nie zna.
- `npm run test:engine` porównuje silnik walki z etapem 5B.1. Lista dopuszczonych różnic jest pusta.

## 2 stycznia 2027 – Etap 5B.1: fundament, przyciski i wspólne mechanizmy

Wdrożony na produkcję, commit `36a6255`.

Nowe w grze:

- Panel „Zdolności postaci” pokazuje tylko to, czego można użyć w tej chwili, z kosztem i pozostałymi użyciami. Działa w walce, w scenie bez tur i na karcie poza walką.
- Przyciski mają wszystkie zdolności, które wcześniej znał tylko serwer, między innymi Lay on Hands, Divine Sense, Turn Undead, Divine Spark, Preserve Life, Wild Shape, Land's Aid, Moonlight Step, Tactical Mind i Divine Intervention.
- Dodatek do trafienia wybiera się przy obrażeniach: Divine Strike, Primal Strike, Eldritch Smite, Stunning Strike. Radiant Strikes i Lunar Radiance doliczają się według zasad same.
- Aury paladyna i Evasion działają bez pytań. MG wskazuje, kto stoi w aurze, a po zmianie miejsca potwierdza to tylko dla tych, których dotyczy ruch.
- Tak samo działają Wilk i Lew barbarzyńcy oraz Nature’s Sanctuary: MG wskazuje istoty raz i potwierdza ponownie dopiero po ruchu. Sanktuarium stoi w miejscu, a jego przesunięcie potwierdza MG.
- Ukrycie i Szukanie są ogólnymi akcjami z rzutem. Czy jest gdzie się ukryć, rozstrzyga MG, a jego odmowa nic nie kosztuje. Łotrzyk ma Cunning Action.
- Guidance, Enhance Ability, Pass without Trace, Faerie Fire i Blur same zmieniają rzuty. Bless i Bane liczą się także w rzucie przeciw śmierci, a inicjatywa uwzględnia ułatwienia i utrudnienia.
- Polymorph: cel dostaje kartę bestii SRD, jej ataki, ruch i tymczasowe PW, a po czarze wraca do siebie. Zdolności klas, gatunku, atuty i ekwipunek są wtedy zawieszone, ale czas Szału i Wild Shape płynie dalej. Wcześniej rzucone czary działają, jeśli nie wymagają mowy ani czynności niemożliwych dla bestii.
- Przy tymczasowych PW widać, skąd pochodzą. Większa pula zostaje, a z końcem czaru znika tylko jego własna.
- MG może zgłosić, że ktoś zmienił miejsce, bez pytania o reakcje.
- Summon Beast: duch z własną turą, po turze właściciela.
- Przy każdym czarze widać, czy aplikacja rozlicza go automatycznie, częściowo, czy jest opisowy.

Poprawki:

- Karta homunkulusa i istoty z Summon Construct nie wywraca już ekranu walki.
- Pact of the Blade, Thirsting Blade i Devouring Blade działają dla Czarnoksiężnika utworzonego w aplikacji.
- Czar działający na jeden typ istoty, na przykład Dominate Beast, nie kończy się błędem, gdy typ celu jest nieznany. Pyta MG.
- Ataki potworów opisane tylko tekstem, na przykład ugryzienie wilka, są na liście ataków. Ataki silniejsze pod warunkiem mają osobną pozycję.
- Ukrycie kończy się po rzucie na atak, a nie przed nim. Niziołek z Naturally Stealthy pojawia się na karcie poprawnie.
- Divine Intervention pomija komponenty materialne.
- Po końcu Polymorph nie wraca Wild Shape ani Szał, które w tym czasie się skończyły.
- Polymorph zakończony poza walką od razu zabiera swoją pulę tymczasowych PW, także u innej postaci. Pule z innych źródeł zostają.
- MG dostaje powiadomienie, gdy w powietrzu kończy się Wild Shape albo inne źródło lotu, także gdy skrzydła Dragonborna albo Aasimara wygasną między działaniami. Nie dostaje go, jeśli postać nadal ma czym latać.
- Moonlight Step liczy się jako zmiana miejsca. Repelling Blast i Thorn Whip przesuwają cel tylko wtedy, gdy gracz to wybierze.

Pod spodem:

- Poziom w klasie jest oddzielony od poziomu postaci. Dalsze klasy mają osobną tabelę, więc istniejące postacie się nie zmieniają, a starsza wersja aplikacji nie nadpisze poziomów klas.
- Liczniki zdolności klas mają jeden rejestr zużycia i odnawiania.
- Test wycofania wdrożenia porównuje się z wersją z 1 stycznia 2027 (etap 5). Obejmuje postacie z kilkoma klasami, trwający Polymorph, przywołanego ducha i źródło tymczasowych PW.
- `npm run test:engine` porównuje silnik walki z etapem 5, porównuje każde żądanie i dopuszcza tylko wymienione, dokładnie opisane różnice.

## 1 stycznia 2027 – Etap 5: reakcje, ruch i przywołane istoty

Wdrożony na produkcję, commit `9b17083`.

- Reakcje znów działają. Aplikacja sama rozpoznaje moment, pyta właściwą osobę, liczy szanse i wskazuje najtańszą skuteczną możliwość. Pozostali widzą, na kogo czeka walka. Pełna lista: [docs/REACTIONS.md](docs/REACTIONS.md).
- MG potwierdza tylko to, czego aplikacja nie wie, na przykład odległość. Koszt znika dopiero po potwierdzeniu. Za gracza, który odszedł, MG może zrezygnować z reakcji.
- Gdy ktoś może zareagować przed rzutem, atak, rzut obronny, test i czar najpierw się deklaruje. Kości padają po decyzjach, także przy atakach będących reakcją.
- Reakcja, która nic nie zmieni, nie pojawia się sama. Przy każdej reakcji gracz wybiera: pytaj, gdy pomoże, zawsze albo nigdy.
- Interception nie przepada, gdy obrażenia spadły do zera dzięki komuś innemu.
- Dominate: rozkazy wydaje gracz, który kontroluje istotę, a MG potwierdza to, czego gracz nie wie. Obie reakcje znikają razem albo wcale.
- Ready sam rozpoznaje wejście w zasięg, atak na sojusznika, początek i koniec rzucania czaru oraz pojawienie się wroga. Pozostałe wyzwalacze ogłasza MG. Reakcja pada zaraz po wyzwalaczu: po jednym ataku z obrażeniami, po odcinku ruchu, a przy początku czaru zanim ten zadziała.
- Gracz nie zobaczy ukrytych ST, KP, kości ani premii potworów, także pośrednio przez szansę albo listę możliwości. ST bez pewnego źródła po stronie drużyny widzi tylko MG.
- Powtórzone albo spóźnione odpowiedzi niczego nie zapisują drugi raz, także przez dwa serwery. Po rzucie nie można wycofać działania. Gdy sytuacja zmieni się przed odpowiedzią, pytanie pada ponownie, a rzucone kości zostają.
- W scenie poza walką działają czary i zdolności z karty, a inni mogą na nie zareagować. Ile czasu mija, mówi MG.
- MG może podać odległości i widoczność całej sceny zamiast potwierdzać każdy zasięg. Informacja przestaje dotyczyć istoty, która się przemieściła, i można ją powtórzyć jednym przyciskiem.
- Magic Missile wywołuje jeden rzut na koncentrację od sumy obrażeń. Tortoise Shell słabnie po własnej teleportacji.
- Misty Escape: efekt wybiera się w tym samym oknie. Reweave Fate działa też na własny nieudany test, a Fount of Moonlight może przedłużyć krótkie oślepienie.
- Ruch ma licznik z długościami +5, +10 i +15, osobne szybkości lotu, wspinaczki i pływania, trudny teren oraz ataki okazyjne. Ruch z reakcji nie zużywa zwykłego ruchu.
- Akcja Ready: atak, ruch, czar z koncentracją albo inna akcja na wybrany moment.
- MG zgłasza zdarzenia spoza aplikacji, na przykład pułapkę albo rzut przy stole. „Scena poza walką” daje te same reakcje bez inicjatywy i tur.
- Battle Master wybiera manewry na karcie, a w walce używa wszystkich. Doszły atuty Sentinel, War Caster, Defensive Duelist i Polearm Master.
- Chowańce i przywołane istoty zostają z postacią, mają własną turę i słuchają gracza. MG może przekazać graczowi dowolną istotę.
- 13 kolejnych czarów ma automatyczny efekt, między innymi Magic Missile, Confusion i Dominate.
- Potwory z bestiariusza SRD używają reakcji ze swoich kart.
- Paladyn składa Vow of Enmity przy ataku i przenosi przysięgę po śmierci celu. Wcześniej interfejs nie miał tej zdolności.
- Osoby pytane jednocześnie odpowiadają niezależnie, bez komunikatu o konflikcie.
- Atak będący reakcją wręcz nie pyta już o „wręcz czy dystans”, także przy potworze wpisanym ręcznie.

## 31 grudnia 2026 – Etap 4: modernizacja silnika walki

Wdrożony na produkcję, commit `701251d`.

- Automatyczna kopia nigdy nie zatrzymuje walki. Przy kilku serwerach naraz powstaje jedna kopia, a nie kilka, także gdy trwa długo. Serwer uśpiony w trakcie kopii po obudzeniu niczego nie nadpisze.
- Automatyczne kopie działają też na podglądach Vercela. Wcześniej kopia podglądu zawsze wychodziła niekompletna, bo obok leży przestrzeń produkcyjna. Kopii produkcji to nie dotyczyło.
- Atut Alert pozwala zamienić się inicjatywą z jednym sojusznikiem zaraz po rzutach. Gracz sojusznika musi się zgodzić, a obezwładnione postacie nie mogą się zamieniać. Remisy rozstrzyga się po zamianach.
- Remis inicjatywy rozstrzyga się według zasad 2024 przed pierwszą turą: kolejność postaci zapisują gracze, a potworów MG. Wcześniej decydowała kolejność dodania. MG może zapisać kolejność za graczy.
- Kod walki jest podzielony na mniejsze pliki w `server/battle`. Zasady i wygląd się nie zmieniły.
- `npm run test:engine` porównuje silnik walki z wersją działającą na produkcji, żądanie po żądaniu. Doszły testy najstarszych zapisów walki.
- Kopia danych powstaje sama na początku i końcu sesji, przed uruchomieniem nowej wersji aplikacji i po zmianach kart między sesjami. Zostaje pięć ostatnich sprawdzonych kopii. MG widzi komunikat, gdy kopia po sesji się nie uda.
- Usunięto nieużywany codzienny harmonogram Windows. Kopie na komputerze też są ograniczane do pięciu ostatnich sprawdzonych.
- Usunięto nieużywane adresy API, 12 jednorazowych skryptów i dwie nieużywane funkcje. Tabele i dane pozostają bez zmian.
- Dwa zapisy w tej samej chwili nie kończą się już błędem serwera, gdy Firestore przerwie jeden z nich. Przerwany zapis jest powtarzany.
- Zmiana w walce dociera do MG i sześciu graczy w pomiarach po 0,7 s zamiast 4,1 s. Serwer zachowuje bazę w pamięci między żądaniami i przed każdą odpowiedzią sprawdza jej wersję w Firestore. Format danych się nie zmienia.
- Plan etapu 4 z pomiarami wydajności i `npm run perf:emulator`, które je powtarza na danych syntetycznych.
- Test wycofania wdrożenia porównuje się z wersją z 30 grudnia 2026 (etap 3).
- Test bezczynności konta nie zależy już od odświeżenia wysłanego tuż przed kliknięciem.

## 30 grudnia 2026 – Etap 3: podstawowe mechaniki D&D 2024

Wdrożony na produkcję, commit `f739a0c`.

- Test wycofania wdrożenia porównuje się z wersją z 29 grudnia 2026 (etap 2).
- Paladyn, Łowca i Łotrzyk wybierają dwa rodzaje broni do Weapon Mastery. Istniejące postacie uzupełnią wybór w zakładce „Wybory”; do tego czasu ich karta się nie zmienia. Przy najbliższym awansie wybór jest wymagany.
- Lista broni pokazuje tylko te, z którymi klasa ma biegłość.
- Adrenaline Rush nie zmniejsza już większej puli tymczasowych PW. Wszystkie źródła tymczasowych PW liczą je tak samo.
- Unik daje ułatwienie w rzutach obronnych na Zręczność. Utrudnia tylko ataki przeciwników, których postać widzi, i nie działa przy obezwładnieniu ani szybkości 0.
- Zdolności gatunku i czarnoksiężnika używane poza walką znów działają. Przyciski wysyłały niepoprawne żądanie, a serwer je odrzucał.
- Długi odpoczynek przywraca PW i Kości Wytrzymałości oraz kończy tymczasowe PW.
- Po krótkim odpoczynku gracz wydaje Kości Wytrzymałości na swojej karcie, po jednej. Możliwość znika z początkiem walki, po przesunięciu czasu i po długim odpoczynku.
- Odpoczynek nie uzupełnia pustych PW ani Kości Wytrzymałości. MG widzi, czego brakuje na kartach.
- Awans dodaje jedną Kość Wytrzymałości, jeśli pole na karcie jest wypełnione.
- Tireless Łowcy od 10. poziomu: krótki odpoczynek zmniejsza wyczerpanie, a akcja daje tymczasowe PW, w walce i poza nią.
- Przypomnienie o długim odpoczynku podaje 16 godzin przerwy według zasad 2024, a nie 24 godziny z edycji 2014.
- Fast Crafting: jeden przedmiot po długim odpoczynku, tylko z narzędzi, które postać ma i zna. Przedmiot rozpada się po następnym długim odpoczynku. Wcześniej wytworzone przedmioty zostają.
- MG może przydzielić osiem zestawów narzędzi rzemieślniczych z tabeli Fast Crafting.
- Barbarzyńca, jak Wojownik, wymienia jedną broń Weapon Mastery po długim odpoczynku. Wcześniej mógł zmieniać wszystkie w dowolnej chwili.
- MG decyduje w „Edytuj grę”, czy długi odpoczynek wymaga racji. W nowych kampaniach wymóg jest wyłączony, w istniejących zostaje.
- Przed długim odpoczynkiem MG potwierdza, że od poprzedniego minęło co najmniej 16 godzin.
- MG może zapisać obniżone maksimum PW lub cechę postaci. Długi odpoczynek przywraca je do normy.
- Atakiem wręcz (bronią, bez broni lub czarem) można ogłuszyć cel zamiast go zabić. Budzi go krótki odpoczynek, odzyskanie PW albo pierwsza pomoc.
- Większa pula tymczasowych PW zostaje automatycznie. Gracz wybiera tylko wtedy, gdy większa pula wygaśnie wcześniej, np. dar Path of the World Tree.
- Przedmiot z Fast Crafting ma własny trwały identyfikator. Odpoczynek nie usunie przez pomyłkę innego przedmiotu.
- Ustawienia kampanii i wytworzony przedmiot są powiązane z konkretną kampanią i postacią, a nie z numerem. Nowy rekord z tym samym numerem niczego nie przejmie, także po wycofaniu i ponownym wdrożeniu.
- MG rozpoczyna i kończy odpoczynek, a w razie potrzeby go przerywa, wznawia lub porzuca. Podaje, ile minut trwał.
- Przerwany krótki odpoczynek nic nie daje. Długi po co najmniej godzinie daje korzyści krótkiego i można go od razu wznowić; trwa wtedy o godzinę dłużej za każde przerwanie.
- Racje znikają raz, przy zakończeniu, i tylko tym, którzy skończyli odpoczynek. Powtórzone kliknięcie ani druga karta niczego nie odnowią ponownie.
- Podczas odpoczynku walka i czar inny niż sztuczka wymagają najpierw oznaczenia przerwania.
- Elf kończy długi odpoczynek po 4 godzinach, a reszta drużyny może odpoczywać dalej.
- Postać z atutem Musician po ukończonym odpoczynku wybiera na karcie, komu z drużyny da heroiczną inspirację: najwyżej tylu osobom, ile wynosi premia z biegłości, raz po każdym odpoczynku. MG widzi inspirację na kartach postaci.
- MG może przydzielić dziesięć instrumentów muzycznych.
- Heroiczna inspiracja przerzuca dowolną kość, a nie tylko k20. Można jej użyć także przy 0 PW i przed rozstrzygnięciem koncentracji.
- MG przyznaje lub cofa heroiczną inspirację na karcie postaci, także w walce.
- Kto dostaje heroiczną inspirację, a już ją ma, może oddać nową postaci z sesji, która jej nie ma. Dotyczy to każdego źródła: MG, pieśni, długiego odpoczynku Człowieka i atutów. Oddać można raz; inspiracji nie da się gromadzić.
- Nadmiarową inspirację rozstrzyga gracz na karcie lub w walce albo MG za nieobecnego gracza. W walce następna tura czeka na tę decyzję. Poza walką możliwość mija z początkiem walki, po przesunięciu czasu, z następnym odpoczynkiem i z końcem sesji.
- Atut Arcane Artist: po rzuceniu czaru Iluzji gracz wybiera sojusznika, który dostaje heroiczną inspirację, raz na długi odpoczynek.
- Atut Arcane Undertaker: pierwsza pomoc udzielona umierającemu daje heroiczną inspirację, raz na długi odpoczynek. W walce do testu Medycyny lub Historii można dodać 1k4.
- Pierwsza pomoc w walce stabilizuje też postać, która ma 0 PW i wykonuje rzuty przeciw śmierci.
- Ze Statystyk zniknęło ręczne pole „Heroiczna inspiracja (0 / 1)”, które nie wpływało na grę. Eksport PDF pokazuje prawdziwy stan.
- Strona otwarta przed aktualizacją nie zapisze odpoczynku. Trzeba ją odświeżyć.
- Gracz stosuje w walce wszystkie osiem właściwości Weapon Mastery. Doszły Graze po pudle, Push z potwierdzeniem rozmiaru celu i Topple z rzutem obronnym.
- Formularz ataku i czaru prosi o drugą k20, gdy wymaga jej Vex, Sap albo inny wcześniejszy efekt. Wcześniej serwer odrzucał taki atak bez podpowiedzi.
- Wojownik od 9. poziomu zmienia właściwość ataku na Push, Sap lub Slow (Tactical Master).
- Karty w walce pokazują działające Sap, Slow i Vex. Topple nie powala potwora odpornego na Prone.
- Gracz widzi stany potwora, np. Prone, na jego karcie w walce.
- Po nieudanym rzucie przeciw Topple gracz nie czeka już na zatwierdzanie odporności przez MG.
- Heroiczną inspirację w walce może wydać każda postać, która ją ma, a nie tylko Człowiek.

## 29 grudnia 2026

### Etap 2: bezpieczeństwo i niezawodność

- Odmowa wynikająca z reguł gry jest oddzielona od awarii. Wcześniej ukryty błąd programu wyglądał w walce jak odmowa reguły.
- Awaria pokazuje polski komunikat z kodem zgłoszenia. Ten sam kod jest w logach serwera, które nie zawierają treści żądań, danych graczy ani sekretów.
- Pozostałe angielskie komunikaty zasad druida, wojownika i czarów są po polsku.
- Usunięcie dużej kampanii lub konta nie kończy się już błędem po przekroczeniu 450 rekordów. Zmiana zapisuje się w całości albo wcale.
- Gdy widoku nie da się wyświetlić, zamiast pustej strony pojawia się wyjaśnienie i przycisk ponownego wczytania.

- Wolne lub przerwane połączenie jednej osoby nie wpływa na pozostałych graczy.
- Strona wysyła nagłówki bezpieczeństwa zapisane w `vercel.json`. Testy E2E sprawdzają z nimi zbudowaną aplikację.
- Nowe testy pilnują, które konto może użyć każdego adresu API i co dostaje w odpowiedzi.
- Przedmioty i złoto można przekazać tylko w obrębie jednej gry. Postać poza grą może je przekazać innej postaci tego samego gracza, która też nie należy do żadnej gry.
- W „Moje konto” można zmienić hasło i wylogować inne urządzenia.
- Nowe hasła mają co najmniej 10 znaków. Dotychczasowe hasła i konta działają bez zmian.
- Hasło nadane przez administratora trzeba zmienić przy pierwszym logowaniu.
- Aktywna osoba nie jest już wylogowywana po 8 godzinach. Sesja wygasa po 8 godzinach bez aktywności, najpóźniej po 24 godzinach. Otwarta, ale nieużywana karta przeglądarki nie przedłuża sesji.
- Cofnięcie wdrożenia nie usuwa kont, sesji ani wymogu zmiany hasła. Sprawdza to test z poprzednią wersją aplikacji.
- Limit prób logowania jest wspólny dla wszystkich serwerów i nie blokuje innych osób korzystających z aplikacji.
- Dodano propozycję polityki kopii danych i `npm run db:backup:retention`. Polecenie domyślnie tylko pokazuje, które kopie można usunąć. Nie usunie niczego, gdy najnowsza kopia jest stara, niekompletna lub uszkodzona.
- Kopie zrobione przed etapem 2 nadal można sprawdzić i odtworzyć.
- Przygotowano codzienną kopię w Harmonogramie zadań Windows. Zadanie nie jest zarejestrowane ani włączone.
- `/api/health` wykrywa utratę bazy także po uruchomieniu serwera. Dodano propozycję powiadomień o awariach.
- Zaktualizowano `firebase-admin` i typy React. Po pobraniu zmian uruchom `npm ci`. Podatna zależność zatrzymuje teraz CI.

### Etap 1: stabilizacja walki i sesji

- Kopia danych jest szyfrowana i zapisywana poza repozytorium. `npm run db:backup:verify` sprawdza jej odtworzenie na emulatorze. Klucz może odczytać tylko właściciel, a kopia z pominiętymi danymi jest oznaczana jako niekompletna. Zastępuje to niezaszyfrowany plik w `backups/`.
- Zakończenie sesji kończy też trwającą walkę. Czary i zasoby postaci nie zostają zablokowane. Dotyczy to również postaci z sesji zakończonych wcześniej.
- Gdy w walce zostały nierozliczone rzuty lub obrażenia, MG może zakończyć ją mimo to, po potwierdzeniu. Dziennik odnotowuje pominięcie.
- Nie można usunąć postaci, konta gracza ani konta MG biorących udział w trwającej walce. Administrator może wtedy zmienić tylko imię postaci.
- MG może dokończyć oczekujący rzut nieobecnego gracza: koncentrację, rzut obronny, obrażenia lub rozpoczęty czar. Zawsze potrzebny jest rzut według zasad D&D 2024. Dziennik pokazuje, że rzucił MG.
- Gdy gracz jest nadal w sesji, MG musi najpierw potwierdzić, że rzuca za niego. O użyciu zdolności o ograniczonej liczbie użyć decyduje tylko gracz.
- Rzut Relentless Rage w trakcie akcji legendarnych nie zatrzymuje już walki.
- Po utracie sieci lub chwilowej awarii serwera widoki same wracają do aktualnego stanu. Nieudane pobranie jest ponawiane po 1, 2, 4… do 30 sekund oraz od razu po powrocie sieci.
- Jeden pasek u góry informuje o braku połączenia. Ostatnie wczytane dane pozostają widoczne, a awaria sieci nie pokazuje już ekranu logowania.
- Gdy połączenie zerwie się w trakcie zapisu, aplikacja ostrzega, że nie wiadomo, czy zmiana została zapisana.
- Pierwsze kliknięcie „Dalej: postacie” po wyborze przeciwnika działa na komputerze i telefonie. Ta sama poprawka objęła bestiariusz i przydzielanie ekwipunku.
- Naprawiono komunikaty z uszkodzonymi polskimi znakami. Nowy test wykrywa takie uszkodzenia.
- Dodano testy E2E pełnej walki: start, atak, tury, powrót po odświeżeniu i ponownym logowaniu, zakończenie.
- Walka, z której wcześniej zniknęła postać, znów się otwiera i można ją dokończyć.

### Logowanie

- Udane logowania nie wyczerpują już limitu prób osób korzystających z tej samej sieci.

### Środowisko lokalne

- Kompilacja, testy i `npm run local` działają bez dostępu do `.env`.

### Zależności

- Zaktualizowano zależności w pliku blokady npm. Po pobraniu zmian uruchom `npm ci`.

### Etap 0: organizacja i zabezpieczenie projektu

- Dodano `npm run local`: pełna aplikacja na emulatorze Firestore z danymi testowymi.
- **Zmiana dla współtwórców:** `npm run server` i skrypty nie połączą się z prawdziwą bazą bez argumentu `--production=<FIREBASE_PROJECT_ID>`.
- Serwer Vite nasłuchuje tylko na lokalnym komputerze. Dostęp z telefonu w sieci domowej wymaga `npm run dev -- --host`.
- Dodano kopię danych, odtwarzanie do pustej przestrzeni i ich testy. Kopii nie da się odtworzyć do przestrzeni podglądów.
- API odmawia połączenia z bazą, gdy nie rozpoznaje środowiska Vercela.
- Dodano CI, testy na emulatorze i pierwsze testy E2E.
- Dodano dokument główny, roadmapę, rejestr zgodności z D&D 2024, rejestr zasad domowych i instrukcje dla agentów AI.

Działanie aplikacji dla graczy i MG się nie zmieniło.

## Do 29 listopada 2026

Stan bazowy z commitu `57af8a4`: karty postaci, kampanie, sesje, wspólna walka, bestiariusz SRD, awanse i synchronizacja na żywo. Wcześniejsze zmiany są w historii git.
