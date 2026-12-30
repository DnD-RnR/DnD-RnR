# DnD-RnR

Zacznij od [PROJECT_MASTER.md](PROJECT_MASTER.md). Lokalnie uruchom `npm ci`, a potem `npm run local`;
aplikacja użyje emulatora i danych testowych.

## Rozwój postaci — kamienie milowe

W panelu gry GM sekcja **Przyznaj poziom** pozwala wybrać całą dostępną drużynę
lub pojedyncze postacie i podać powód nagrody. Każda postać otrzymuje jeden
oczekujący awans. Nie można przyznać kolejnego przed rozpatrzeniem poprzedniego
ani przekroczyć poziomu 20.

Właściciel otwiera kartę postaci → **Rozwój**. Kreator obejmuje PW (stała wartość
lub własny rzut), podklasę od poziomu 3, wymagane wybory, czary i podsumowanie.
Na poziomach przyznających atut można wybrać zwiększenie cech (+2 lub +1/+1,
maksymalnie 20) albo obsługiwany atut pochodzenia bez wyboru magii. Atuty ogólne,
epickie i wieloklasowość nie są jeszcze obsługiwane. Niedokończone wybory można
zapisać przyciskiem **Zapisz i dokończ później**; sam zapis nie zmienia karty.

Zatwierdzenie poza aktywną walką atomowo zapisuje poziom, statystyki, wybory i
historię. Przyrost maksymalnych PW uwzględnia Kondycję (także zmianę za wcześniejsze
poziomy), gatunek i Tough. Ten sam przyrost zwiększa bieżące PW. W kreatorze
uzupełniasz wolne miejsca Weapon Mastery, a wymianę zapisanych broni wykonujesz
w zakładce Wybory po długim odpoczynku. Premia z biegłości, zdolności i maksymalne limity
wynikają z nowego poziomu. Przed awansem trzeba zapisać Kondycję. Na 1. poziomie
kreator korzysta z wyliczonych maksymalnych PW, jeśli pole na karcie jest puste.
Na wyższych poziomach potrzebna jest zapisana wartość maksymalnych PW.

GM może anulować oczekujący awans lub cofnąć ostatni ukończony, jeżeli karta i
zasoby nie zmieniły się od zatwierdzenia i nie trwa walka. Chroni to późniejsze
zmiany przed nadpisaniem. Historia, wersja robocza oraz migawki do cofnięcia są
przechowywane w kolekcji Firestore `dnd_rnr/main/character_advancements/{id}`.
Kolekcja powstaje przy pierwszym przyznaniu awansu; nie wymaga ponownej migracji.

Zasady obliczeń: [D&D 2024 — rozwój postaci](https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character#LevelAdvancement).

Instrukcja uruchomienia: [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md).

## Bestiariusz SRD 5.2.1

W panelu GM otwórz **Potwory → Bestiariusz SRD 5.2.1**, przefiltruj 330 kart
według nazwy, CR, typu lub rozmiaru i wybierz **Dodaj do kampanii**. Karta
z CR, XP, statystykami, cechami i pełnymi opisami akcji jest dostępna również
podczas walki. Opisy zasad są po angielsku, a GM rozstrzyga działania potworów.

`npm run monsters:build` odtwarza katalog aplikacji i zapisuje oba warianty JSON
wraz z raportem w `.tmp/srd521-generated/`. Opcja `-- --input <plik>` pozwala
użyć lokalnej kopii źródłowego JSON-a. Katalog bazuje na przypiętej wersji
[parsera SRD](https://github.com/mmerkes/dnd-5e-srd/blob/f9bc4c74c5ccac72f339460575a1c46abcb78490/npm/dist/data/monsters.json)
z poprawkami na podstawie [oficjalnego PDF-a](https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf).

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”)
by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1
is licensed under the Creative Commons Attribution 4.0 International License,
available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Baza danych: Firestore

Jedynym trwałym źródłem danych aplikacji jest Cloud Firestore w projekcie
`dnd-rnr-3d8f1`, baza `(default)`. Konta, hashe haseł, postacie, statystyki,
ekwipunek, gry i sesje znajdują się w kolekcjach pod `dnd_rnr/main`.
Dotychczasowe loginy i hasła pozostają ważne; nie używamy Firebase Authentication.

Prywatny katalog GM działa we wszystkich jego grach. Każdy potwór jest osobnym
dokumentem w `dnd_rnr/main/gm_monsters/{gmId}~{monsterId}`. API
`/api/monsters/private` sprawdza konto GM, a zapis zmienia dokument potwora i rewizję.
Poprzednie katalogi kampanii przenoszą się partiami podczas wczytywania katalogu GM.
Przejściowo API pokazuje też wpisy oczekujące na przeniesienie. Identyfikatory tych
wpisów uwzględniają dawną kampanię, dzięki czemu kolidujące identyfikatory są zachowane.
Przeglądarka nadal może zaimportować lokalne katalogi z dawnych gier należących do GM.

Przy wyborze przeciwników aplikacja pokazuje prywatny katalog GM i wspólny
bestiariusz SRD 5.2.1. Wspólny katalog jest częścią aplikacji i wczytuje się
bez Firestore. Wyszukiwanie odbywa się w przeglądarce, a prywatny katalog
pozostaje w pamięci przez minutę. Zapis od razu aktualizuje tę pamięć i informuje
pozostałe karty przeglądarki. Kopię karty SRD można niezależnie edytować w katalogu GM.

Do zwykłej pracy używaj `npm run local`. Tylko do świadomej pracy administracyjnej
na prawdziwej bazie skopiuj `.env.example` do `.env` i ustaw
`GOOGLE_APPLICATION_CREDENTIALS` na pełną ścieżkę do pliku konta serwisowego
poza repozytorium. Klucz jest używany wyłącznie przez serwer Node.js.
Każde polecenie używające prawdziwej bazy, w tym `npm run server`, wymaga argumentu
`-- --production=<FIREBASE_PROJECT_ID>`; zob. [zasady pracy](docs/DEVELOPMENT_WORKFLOW.md).
`npm run db:check` sprawdza połączenie i liczby rekordów.
`npm run db:rules` wdraża reguły blokujące dostęp z przeglądarki; serwer korzysta z IAM.

API nie otwiera `data/dnd.sqlite` i nie przełącza się na lokalną bazę przy awarii
Firestore. SQLite działa wyłącznie w RAM jako silnik istniejących zapytań
i ograniczeń relacyjnych. Każde żądanie sprawdza wersję danych w transakcji
Firestore, a odpowiedź jest wysyłana po zatwierdzeniu zapisu. Konflikt lub brak
połączenia zwraca 503. Nowe dane z innego procesu są pobierane przy następnym
żądaniu; strumień GM sprawdza je także co 20 sekund. Zmiany danych należy
wykonywać przez API, które aktualizuje wspólny numer wersji.

To rozwiązanie dla niewielkiej aplikacji: każdy proces przechowuje w pamięci
widok wszystkich danych, odświeżany po zmianie wersji. Jedno żądanie może zapisać
około 8 MB zmian, w całości albo wcale. Większa skala wymaga zapytań bezpośrednio do kolekcji.

Jednorazowa migracja ze starej SQLite: zatrzymaj stare API, ustaw `DB_PATH`
(domyślnie `data/dnd.sqlite`) i wykonaj `npm run db:migrate`.
Skrypt tworzy kopię w `data/backups/`, odmawia nadpisania innej zawartości
Firestore i porównuje każdy rekord po migracji. Limit migracji wynosi 450 rekordów.
Po zweryfikowanej migracji lokalny plik można odłożyć do `data/backups/`;
kopie zapasowe nie są używane przez aplikację. Testy używają izolowanych baz
tymczasowych i nie łączą się z produkcyjnym Firestore.

## Wspólna walka GM i graczy

GM przygotowuje przeciwników, uczestników i końcowe wyniki inicjatywy przyciskiem
**Rozpocznij walkę**. Po zatwierdzeniu serwer zapisuje walkę w
`dnd_rnr/main/session_battles/{sessionId}`. Stan obejmuje kolejność tur, rundę,
wykorzystane działania, rozpoczęte rzuty, PW uczestników oraz ostatnie 100 wpisów
dziennika. Ekrany graczy i GM odczytują ten sam stan co 2 sekundy. Kolekcja
powstaje przy pierwszym rozpoczęciu walki; samo wdrożenie nie rozpoczyna bitwy.

Właściciel aktualnie działającej postaci wybiera ruch, akcję, akcję bonusową lub
reakcję. Może pomijać działania i zakończyć turę. GM obsługuje potwory oraz może
przesunąć turę lub zakończyć bitwę. Reakcje poza własną turą trafiają do GM.
Serwer sprawdza aktualne uczestnictwo i właściciela postaci, limity działań oraz
wersję walki. Nieaktualne lub powtórzone żądanie jest odrzucane.

Atak bronią korzysta z wyposażenia i statystyk odczytanych przez serwer przy
rozpoczęciu walki. Gracz podaje surowy k20; aplikacja dodaje premię i porównuje
wynik z KP. Naturalne 1 oznacza pudło, a naturalne 20 trafienie krytyczne.
Po trafieniu gracz podaje każdą kość obrażeń (podwojoną liczbę kości przy krytyku);
premia nie jest podwajana. Wynik odejmuje tymczasowe PW, a następnie PW celu.
Zmiana PW, rzutów przeciw śmierci i stanu walki trafia do jednej transakcji
Firestore. Szablony potworów w katalogu pozostają bez zmian.

Zautomatyzowano podstawowy Zryw, Unik, ruch, atak dodatkową lekką bronią oraz
podstawowe Extra Attack wojownika, barbarzyńcy, mnicha, paladyna i łowcy.
Ułatwienie i utrudnienie znoszą się; Unik, ciężka broń oraz brak wyszkolenia
w pancerzu mogą wymusić utrudnienie. Rzuty przeciw śmierci obsługują naturalne
1 i 20, stabilizację oraz porażki po otrzymaniu obrażeń przy zerowych PW.

### Szał barbarzyńcy

Panel Szału pozwala użyć akcji dodatkowej przed atakiem albo po nim. Serwer
pilnuje poziomowych limitów użyć i premii obrażeń, ciężkiej zbroi, koncentracji
i zakazu rzucania czarów. Premia obejmuje ataki oparte na Sile, również ciosy
bez broni i drugą rękę; przy broni finezyjnej można wybrać Siłę. Odporność na
obrażenia obuchowe, kłute i cięte działa dla ataków z określonym typem obrażeń,
rozstrzygnięć GM oraz czarów. Nie sumuje się z drugą odpornością na ten sam typ.
GM podaje obrażenia przed odpornością i wybiera ich typ.

Czas Szału jest liczony w rundach gry (10 minut = 100 rund), nie według zegara
użytkownika. Atak na przeciwnika przedłuża Szał również przy pudle. Wymuszenie
rzutu obronnego przez zdolność rozstrzyganą opisowo potwierdza GM w panelu Szału.
GM nakłada i usuwa Obezwładnienie oraz Nieprzytomność. Instinctive Pounce zapisuje
dodatkowy ruch przy aktywacji niezależnie od zwykłego ruchu tury.

Testy cech i rzuty obronne w panelu uwzględniają ułatwienie Szału i opcjonalne
Primal Knowledge. Relentless Rage wymaga osobnego rzutu na Kondycję po spadku
do 0 PW, blokuje dalszą turę do rozstrzygnięcia i nie chroni przed natychmiastową
śmiercią. Persistent Rage usuwa potrzebę przedłużania oraz pozwala odzyskać
użycia przy inicjatywie raz na długi odpoczynek. Użycia i ST Relentless Rage
są trwałymi zasobami postaci; odpoczynek odnawia je zgodnie z zasadami.
Karta postaci pokazuje aktualne zasoby, zasady i warunkowe premie ataków.

Od 2. poziomu Danger Sense automatycznie daje ułatwienie rzutów obronnych na
Zręczność (także przeciw czarom), o ile postać nie jest Obezwładniona ani
Nieprzytomna. Reckless Attack wybiera się przy pierwszym rzucie na atak we
własnej turze. Serwer rejestruje także chybione rzuty i ataki czarami, blokuje
spóźniony wybór i zachowuje efekt do początku następnej tury barbarzyńcy:
ułatwienie jego ataków z Siły i wszystkich ataków przeciwko niemu. Obie zdolności
działają bez Szału. Karta opisuje te zasady w zakładkach Walka i Statystyki.
Primal Knowledge zachowuje biegłość lub ekspertyzę również wtedy, gdy pierwotna
cecha umiejętności nie ma wpisanej wartości; do takiego testu potrzebna jest Siła.

### Czary w walce i zasoby magiczne

**Rzuć czar** pokazuje czary przygotowane i automatycznie przyznane przez klasę
lub podklasę, odpowiednie dla bieżącej akcji, akcji dodatkowej lub reakcji.
Sama obecność czaru w księdze czarodzieja nie pozwala go rzucić bez przygotowania.
Zasoby są zapisywane osobno dla postaci w
`dnd_rnr/main/character_spell_resources/{characterId}`: wykorzystane miejsca
każdego kręgu, Pact Magic, Mystic Arcanum i koncentracja. Zmiana walki, sesji
lub urządzenia nie odnawia miejsc. Wszystkie zużycia i stan walki są zatwierdzane
w tej samej transakcji Firestore. Nowe liczniki zaczynają od pełnych zasobów,
ponieważ poprzednia wersja nie rejestrowała ich zużycia.

Silnik stosuje limit jednego miejsca na czar na turę (D&D 2024), sztuczki bez
miejsc, rzucanie z wyższego kręgu i skalowanie sztuczek poziomem postaci.
Mechaniki automatycznych czarów są jawnie zdefiniowane w
`shared/combat-spells.mjs`: ataki czarami, osobne rzuty obronne celów, wspólny
rzut obrażeń obszarowych, połowa obrażeń za udany rzut i leczenie ograniczone
maksymalnymi PW. Krytyk podwaja kości tylko przy rzucie na atak, nigdy przy
rzutach obronnych. GM zatwierdza odporności/niewrażliwości/podatności; gracz
nie otrzymuje ich liczbowych parametrów. Dodatkowe efekty Vicious Mockery,
Dissonant Whispers i Shield są obsługiwane; położenie i trasy ruchu ustala GM.
Koncentracja wymaga osobnego rzutu CON po każdym źródle obrażeń i kończy się
po utracie przytomności lub rozpoczęciu nowej koncentracji. Reakcję można
zachować, pomijając jej krok we własnej turze, i wykorzystać później, np. Shield
przed zastosowaniem obrażeń trafienia.

Na ekranie sesji MG rozpoczyna, przerywa, wznawia i kończy odpoczynek w sekcji
**Odpoczynek i upływ czasu**. Minuty odpoczynku podaje sam; czas komputera nie jest
czasem gry. Przerwany krótki odpoczynek nic nie daje. Długi po co najmniej godzinie
daje korzyści krótkiego, można go od razu wznowić i trwa wtedy o godzinę dłużej. Walkę
i czar inny niż sztuczka aplikacja przyjmie dopiero po oznaczeniu przerwania. Elf
kończy długi odpoczynek po 4 godzinach. Koniec sesji porzuca trwający odpoczynek.
Długi odpoczynek przywraca PW, wszystkie Kości Wytrzymałości, miejsca na czary
i zasoby, kończy tymczasowe PW, zmniejsza wyczerpanie o 1 oraz przywraca obniżone
maksimum PW i cechy. Przy rozpoczęciu MG potwierdza 16 godzin przerwy od poprzedniego. Wymóg
racji włącza lub wyłącza w **Edytuj grę**; nowe kampanie go nie mają. Po krótkim gracz wydaje
Kości Wytrzymałości na swojej karcie, po jednej, i sam wpisuje wynik rzutu. Pustych
PW ani Kości Wytrzymałości aplikacja nie uzupełnia; MG widzi, czego brakuje.

Przy trafieniu wręcz atakujący może zaznaczyć **Ogłusz zamiast zabić**. Cel, który
spadłby do 0 PW, zostaje z 1 PW i jest nieprzytomny do końca krótkiego odpoczynku,
odzyskania PW albo udanej pierwszej pomocy (akcja, Medycyna ST 10). W ręcznym
rozstrzygnięciu MG sam odpowiada za to, że atak był wręcz.

Postać z atutem Crafter po długim odpoczynku wytwarza jeden przedmiot w zakładce
**Wybory**. Musi mieć biegłość i narzędzia w ekwipunku. Przedmiot znika po
następnym długim odpoczynku. Rabat na zakupy rozlicza MG.

Postać z atutem Musician po ukończonym odpoczynku widzi na karcie panel **Pieśń po
odpoczynku**. Wybiera instrument, na którym umie grać i który ma w ekwipunku, oraz
sojuszników z sesji. Możliwość mija z początkiem walki, po przesunięciu czasu
i z następnym odpoczynkiem.

Heroiczna inspiracja pozwala przerzucić dowolną kość. Gracz używa jej w sekcji
**Zdolności gatunku i inspiracja**, a nowy wynik wpisuje tam, gdzie rozlicza rzut.
MG przyznaje ją i cofa na karcie postaci. Postać ma najwyżej jedną. Jeśli dostaje
kolejną, z dowolnego źródła, w panelu **Heroiczna inspiracja** oddaje nową postaci
z sesji, która jej nie ma, albo z niej rezygnuje. MG może zdecydować za gracza.
W walce trzeba to rozstrzygnąć przed następną turą.

Zasoby gatunku Ork są przechowywane razem ze stanem zasobów postaci. **Adrenaline
Rush** jest akcją bonusową, wykonuje Zryw i daje tymczasowe PW równe premii
z biegłości; **Relentless Endurance** automatycznie pozostawia postać na 1 PW
zamiast obniżyć ją do 0 PW. Obie cechy odnawiają się podczas długiego odpoczynku,
a serwer egzekwuje ich limity. Rozmiar gatunku jest częścią wspólnego profilu
traitów i jest używany między innymi przy ciosie bez broni oraz pochwyceniu.

Smokowiec wymaga wyboru Draconic Ancestry. Wybór określa odporność na kwas,
zimno, ogień, błyskawice albo truciznę. Broń Oddechowa zużywa użycie zależne od
premii z biegłości i jest rozstrzygana przez GM względem obszaru oraz rzutów
obronnych; od 5. poziomu Lot Smoka jest akcją bonusową odnawianą po długim
odpoczynku.

Diabelstwo wymaga wyboru dziedzictwa: Abyssal, Chthonic albo Infernal, cechy
czarowania (INT, WIS lub CHA) oraz rozmiaru Medium lub Small. Dziedzictwo nadaje
odporność, Thaumaturgy i odpowiednią sztuczkę, a od 3. i 5. poziomu kolejne
czary. Każdy czar dziedzictwa może być raz rzucony bez użycia komórki i odnawia
się po długim odpoczynku; właściwe użycie oraz odporność są kontrolowane przez
serwer.

Pełny katalog ma 391 czarów. Czary bez jawnej definicji automatycznej nadal
można wybrać i opłacić właściwym zasobem, ale efekty rozstrzyga GM; interfejs
oznacza je przed rzuceniem. GM weryfikuje też zasięg, widoczność, komponenty,
wyzwalacze reakcji i wyjątki cech klasowych. Magia gatunkowa, atuty i przedmioty,
darmowe użycia Wizard Spell Mastery/Signature Spells oraz odzyskiwanie miejsc
przez Arcane Recovery nie mają jeszcze osobnych automatycznych zasobów.
Nie jest to pełny silnik wszystkich wyjątków D&D.
Założenia: D&D Basic Rules 2024, „Spells” i „Playing the Game”.

## Usuwanie ekwipunku przez GM

W panelu gry rozwiń **Postać i ekwipunek**, a przy przedmiocie wybierz
**Usuń przedmiot**. Wskaż liczbę sztuk i potwierdź operację. Usunięcie części
zmniejsza ilość, a usunięcie wszystkich sztuk usuwa pozycję z ekwipunku.
Dotyczy to również przedmiotów założonych; częściowe usunięcie zachowuje ich
założenie. API sprawdza aktualną ilość oraz zaakceptowaną przynależność postaci
do gry prowadzonej przez tego GM. Nie jest wymagany udział w aktywnej sesji.
Zmiana nie usuwa wzoru z katalogu i powiadamia otwarte panele GM przez SSE.

## Aktualizacje panelu GM

Panel GM odbiera powiadomienia SSE z `/api/games/:id/events` zamiast pobierać dane
co 15 sekund. Po udanym zapisie przez API serwer porównuje bieżący widok gry
z poprzednim i wysyła sygnał tylko wtedy, gdy zmieniły się dane tej gry lub katalog
przedmiotów. Dotyczy to m.in. udziału w sesji, statystyk, ekwipunku i członkostwa.
Sygnał nie zawiera danych postaci; aktualne dane są pobierane przez istniejące API.

Po przerwaniu połączenia przeglądarka automatycznie łączy się ponownie i pobiera
aktualny stan, zachowując rozwinięte karty. Nadal działa „Odśwież drużynę” oraz
odświeżenie po powrocie do karty. Połączenie wymaga sesji prowadzącego GM;
serwer ponownie sprawdza dostęp przy zmianach i sygnałach podtrzymania połączenia.
Reverse proxy powinno wyłączać buforowanie dla strumienia SSE.

Powiadomienia obejmują zapisy przez API. Zmiany z innego procesu API są wykrywane
także przy podtrzymaniu strumienia. Lista postaci i widok
gracza nadal sprawdzają stan co 5 sekund.

## Statystyki drużyny dla GM

Postacie w panelu gry są ułożone w zwartej siatce: na komputerze trzy kolumny
(sześć postaci w dwóch rzędach), na bardzo szerokim ekranie sześć kolumn,
a na mniejszych ekranach dwie lub jedna kolumna, bez przewijania w bok.
Szczegóły postaci i ekwipunek są rozwijane. Karty koncentrują się na podróży i eksploracji:
szybkość, pasywna Percepcja, premie do Atletyki, Akrobatyki, Skradania się,
Percepcji, Sztuki przetrwania, Śledztwa, Przyrody, Opieki nad zwierzętami oraz
poziom wyczerpania. Statystyki walki (PW, KP, inicjatywa, rzuty obronne i magia)
nie są pokazywane w tym widoku; pozostają zapisane na karcie postaci.

Wartości są wyprowadzane z zapisanej karty postaci i tego samego modułu cech,
który obsługuje widok gracza, z uwzględnieniem automatycznych biegłości i premii.
Brak danych oznacza kreskę. Nie są automatycznie naliczane efekty przedmiotów
ani warunkowe efekty stanów. Zmiany są pobierane przy odświeżeniu drużyny.
API udostępnia GM podsumowanie liczbowe tylko postaci należących do jego gry
po akceptacji zaproszenia, bez prywatnych notatek. Ekwipunek, przydzielanie
przedmiotów i wyrzucanie z sesji pozostają dostępne.

## Wyrzucanie z sesji przez GM

Przy postaci w bieżącej sesji GM ma przycisk **Wyrzuć z sesji**. Po potwierdzeniu
postać kończy udział w tej sesji, zachowując przynależność do gry, ekwipunek
i statystyki. Pozostali uczestnicy i sama sesja pozostają aktywni. Widok gracza
wykrywa usunięcie przy kolejnym odświeżeniu stanu (do 5 sekund).
Wyrzucenie nie jest blokadą: właściciel może ponownie wybrać **Wejdź do gry**.
Operacja wymaga uprawnień prowadzącego GM i dotyczy wskazanej aktywnej sesji.

## Przynależność do gry i udział w sesji

Zaakceptowane zaproszenie przypisuje postać do jednej gry. Samo przypisanie nie
oznacza udziału w sesji. GM na podstronie gry wybiera **Rozpocznij sesję** lub
**Zakończ sesję**. W jednej grze może trwać tylko jedna sesja.

Na liście postaci dostępne są dwa przyciski:

- **Podgląd** otwiera dotychczasowy ekran ekwipunku i statystyk, także bez gry
  i bez rozpoczętej sesji. Nie zgłasza udziału postaci.
- **Wejdź do gry** zgłasza udział właściciela wybraną postacią w bieżącej sesji.
  Jest dostępny dopiero po zaakceptowaniu zaproszenia i rozpoczęciu sesji przez GM.
  Dla postaci już uczestniczącej ma etykietę **Wróć do sesji**.

GM widzi osobno postacie w bieżącej sesji oraz rozwijaną listę bohaterów należących
do gry poza sesją. Wgląd w ekwipunek i przydzielanie przedmiotów działają również
dla członków poza sesją. U gracza przycisk **Opuść sesję** kończy tylko udział
w sesji. Powrót do listy postaci, zamknięcie karty lub wylogowanie nie usuwa
zgłoszonego udziału — pozostaje on do opuszczenia sesji lub zakończenia jej przez GM.
To lista uczestników sesji, nie wskaźnik połączenia online.

Zakończenie sesji wyłącza udział wszystkich postaci, zachowując przynależność,
statystyki i ekwipunek. Nowa sesja zaczyna się z pustą listą uczestników i wymaga
ponownego wejścia. Usunięcie z gry usuwa też udział w sesji; ponowne zaproszenie
nie przywraca go automatycznie. API sprawdza właściciela postaci, prowadzącego GM,
przynależność i identyfikator aktywnej sesji, aby stare żądania nie dołączały do
nowej sesji ani jej nie kończyły.

Stan jest zapisany w Firestore (`game_sessions`, `session_participants`) i przetrwa
restart API. Migracja zachowuje obecne przypisania postaci.
Lista postaci i widok gracza sprawdzają stan co 5 sekund, a panel GM odbiera powiadomienia o zmianach.

## Statystyki postaci

### Automatyczne wpisy z zasad 2024

Karta wyprowadza z klasy, poziomu, podklasy i pochodzenia biegłości w rzutach
obronnych, szkolenie w pancerzach i broni, stałe narzędzia, umiejętności
pochodzenia, atut pochodzenia, kość wytrzymałości, zasoby z tabeli klasy i listę
dostępnych zdolności (z odnośnikami do zasad). Języki obejmują Common oraz
klasowe Druidic / Thieves’ Cant. Dwa języki standardowe i dodatkowe języki
klasowe wybiera gracz; gatunek Elf nie dopisuje automatycznie języka Elvish.

W edycji dostępne są ograniczone listy umiejętności klasy, ekspertyz, narzędzi,
instrumentów i języków oraz wybory Skilled, Crafter i Musician. Obsługiwane są także dodatkowe biegłości Human, Elf, College of Lore, Fey
Wanderer i Assassin. Człowiek wybiera jedną umiejętność, atut pochodzenia oraz
rozmiar Medium albo Small. Resourceful zapewnia Heroic Inspiration po długim
odpoczynku; stan zasobu jest przechowywany przy zasobach postaci i odnawiany
przez serwer.
API sprawdza liczbę wyborów, duplikaty, uprawnienia i zależności ekspertyzy od
biegłości. Niekompletny wybór można zapisać; karta pokazuje, co zostało do uzupełnienia.

Wyniki testów uwzględniają automatyczne biegłości, wybrane ekspertyzy, Jack of
All Trades, premie Thaumaturge / Magician i Otherworldly Glamour. Monk na poziomie
14 otrzymuje wszystkie rzuty obronne, a Rogue na poziomie 15 Mądrość i Charyzmę.
Alert zwiększa inicjatywę. Na 1. poziomie maksymalne PW mogą być wyliczone
z klasy i Kondycji, z premiami Dwarf i Tough; ręcznie wpisane maksymalne PW mają
pierwszeństwo. Szybkość bazowa i podstawowe zmysły / odporności gatunku są pokazane
osobno od efektów warunkowych i wariantów gatunku.

Stałe dane są wyprowadzane na bieżąco, bez nadpisywania dotychczasowych notatek,
ręcznych wartości i dodatkowych biegłości. W `character_statistics` zapisywane są
wybory `traits`, niezależnie od `spells`. Po zmianie klasy lub pochodzenia stary
niepasujący wybór jest oznaczony i wymaga poprawienia. Atuty przy awansie,
multiclassing, warianty gatunku i warunkowe efekty wymagają osobnego uzupełnienia.

Metadane: `shared/trait-data.json`, opcje: `shared/trait-options.json`, wspólne
obliczenia i walidacja: `shared/character-traits.mjs`. Metadane można odtworzyć
przez `node scripts/build-trait-data.mjs` (wiki i pamięć podręczna jak przy czarach).
Podstawa zasad: [klasy](https://www.dndbeyond.com/sources/dnd/br-2024/character-classes)
i [języki](https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character).

Ekran postaci ma zakładki „Ekwipunek” i „Statystyki”. Statystyki obejmują sześć
cech, rzuty obronne, 18 umiejętności z biegłością lub ekspertyzą, PW, KP, inicjatywę,
szybkość, kości wytrzymałości, rzuty przeciw śmierci, wyczerpanie, inspirację,
doświadczenie i parametry magii. Ataki, zasoby, zdolności, odporności,
języki i inne biegłości zapisuje się w polach opisowych.

### Wybór czarów (PHB 2024)

W edycji statystyk sztuczki i czary wybiera się z list rozwijanych. Katalog zawiera
391 czarów z Player’s Handbook 2024: nazwy angielskie, kręgi, listy klasowe i linki
do opisów w [wiki](https://dnd2024.wikidot.com/spell:all), bez kopiowania opisów.
Ten sam moduł sprawdza w przeglądarce i API dostęp do listy, kręgu, duplikaty,
limit sztuczek i limit czarów przygotowanych na poziomach 1–20.

Obsługiwane są klasy czarujące oraz Eldritch Knight i Arcane Trickster,
czary przyznane przez podklasy, wybór krainy Circle of the Land, boski/pierwotny
porządek, Blessed Warrior i Druidic Warrior, Magical Secrets i Magical Discoveries.
Czary zawsze przygotowane są oddzielone od zwykłego limitu. Czarodziej wybiera
przygotowane czary z księgi; nie ograniczamy liczby wpisów w księdze, ponieważ
może kopiować znalezione czary. Spell Mastery i Signature Spells mają osobny wybór.
Mystic Arcanum czarnoksiężnika ma oddzielne limity dla kręgów 6–9.

Można zapisać niekompletny wybór, ale nie przekroczyć limitów. Aplikacja nie
śledzi historii wymiany czarów przy awansie, kosztów kopiowania,
zużytych komórek ani multiclassingu. Czary z gatunku, atutów, inwokacji i przedmiotów
nie są jeszcze częścią tego wyboru klasowego. Dotychczasowy tekst czarów pozostaje
dostępny jako archiwalne notatki; nie jest automatycznie interpretowany jako lista.
Cecha magii klasy jest ustalana automatycznie. Po zmianie klasy, podklasy lub
poziomu niepoprawny stary wybór jest oznaczony błędem i wymaga poprawienia przed zapisem.

Dane katalogu i progresji są przechowywane w `shared/`; można je odtworzyć
poleceniem `node scripts/build-spell-data.mjs` (wymaga internetu). Skrypt korzysta
z pamięci podręcznej w `.local-preview/spell-sources/`; aktualizacja danych źródłowych
wymaga odświeżenia odpowiednich plików tej pamięci. Zasady przygotowania i limitów:
[Character Classes 2024](https://www.dndbeyond.com/sources/dnd/br-2024/character-classes).

Właściciel uzupełnia kartę przez „Uzupełnij / edytuj”. Brakujące wartości są
oznaczone kreską. Modyfikatory cech, premia z biegłości, rzuty, podstawowa pasywna
Percepcja i parametry magii są przeliczane z zapisanych danych według
[zasad 2024](https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character).
KP, PW i pozostałe wartości wpisuje się ręcznie; aplikacja nie nalicza automatycznie
wpływu przedmiotów, stanów, wyczerpania ani warunkowych zdolności klasowych.
Zapis trafia do `character_statistics` w Firestore. Brak zapisanej karty oznacza
pusty formularz bez nadpisania innych danych postaci.

## Usuwanie postaci z gry

W panelu **Edytuj grę → Postacie w grze** prowadzący GM może wybrać
**Usuń z gry** i potwierdzić operację. Usuwany jest wyłącznie udział w tej grze:
postać i jej ekwipunek pozostają na koncie właściciela. GM traci dostęp do karty
i możliwość przydzielania przedmiotów. Postać może dołączyć do innej gry;
powrót do poprzedniej wymaga nowego zaproszenia i akceptacji właściciela.

## Podstrona gry GM

Przycisk **Gry → Otwórz grę** przechodzi do podstrony wybranej gry w tej samej karcie.
Na głównym ekranie znajdują się karty postaci, które zaakceptowały udział:
właściciel, poziom, podstawy bohatera, podgląd ekwipunku i przydzielanie przedmiotów.
Zaproszenia są dostępne w osobnym panelu **Edytuj grę**, otwieranym z listy gier
lub z podstrony gry. Panel pozwala zapraszać bohaterów i sprawdzać status wszystkich
wysłanych zaproszeń. Przycisk „Wróć” przywraca poprzedni widok.
Panel aktualizuje dane po powiadomieniu o zmianie, po powrocie do karty i po wybraniu
„Odśwież drużynę”. Uczestnictwo oznacza zaakceptowany udział, a nie obecność online.

Adres zawiera `?gmGame=ID`, więc odświeżenie strony zachowuje wybraną grę.
Przycisk „Wróć do gier” wraca do listy; działa również przycisk Wstecz przeglądarki.
Podstrona korzysta z bieżącej sesji; po jej wygaśnięciu wymaga ponownego logowania.
Dostęp do danych nadal sprawdza API: tylko GM prowadzący tę grę.

## Tworzenie postaci przez graczy i GM

Każde konto gracza i GM ma przycisk **Postacie → Utwórz postać**.
Postać zostaje przypisana do zalogowanego konta. Gracz tworzy bohatera wyłącznie
na poziomie 1; GM wybiera poziom 1–20, z podklasą wymaganą od poziomu 3.
API sprawdza poziom i właściciela niezależnie od formularza. Administrator nadal
może tworzyć i edytować postacie graczy i GM w swoim panelu.
Postacie GM mogą być zapraszane do gier i wymagają akceptacji właściciela
tak samo jak postacie graczy. Nadal obowiązuje jedna gra na postać.

## Katalog i przydzielanie przedmiotów

W panelu **Administracja → Katalog przedmiotów** administrator ręcznie dodaje
nazwę, opis i miejsce noszenia przedmiotu. „Tylko plecak” służy przedmiotom,
których nie można zakładać. Katalog zawiera wpisy podstawowe i jest zapisywany
w kolekcji `item_catalog` w tej samej bazie Firestore co konta i postacie.

GM otwiera **Ekwipunek drużyny** z listy gier lub z panelu gry. Może w jednym
przydziale wybrać postacie, dodać kilka przedmiotów, broni i pancerzy oraz ustawić
liczbę sztuk na postać. Link **Przydziel ekwipunek** przy postaci zaznacza ją jako
odbiorcę. Przedmioty trafiają do plecaków. Katalog jest zbiorem wzorów i nie ma
limitu zapasów.

Pole **Pula złota (GP)** dzieli podaną kwotę między zaznaczone postacie. Jeśli
pozostają monety, pierwsze postacie na liście dostają po jednej więcej. Podgląd
pokazuje dokładny wynik przed zapisem. Złoto trafia do plecaka jako pozycja
**Złoto (GP)** i może być dalej przekazywane między postaciami.

API pozwala przydzielać przedmioty wyłącznie GM prowadzącemu daną grę i tylko
bohaterom z zaakceptowanym udziałem. Gracze nie mogą sami dodawać przedmiotów
ani uzupełniać katalogu. Cały przydział jest zapisywany w jednej transakcji.
Otwarte widoki ekwipunku aktualizują się po zapisie.
Przydział kopiuje nazwę, opis i slot z katalogu; późniejsze zmiany lub usunięcie
wpisu katalogu bezpośrednio w bazie nie zmieniają już wydanych przedmiotów.

Katalog uzupełniaj przez panel administratora, aby zapis trafił do Firestore
i zaktualizował wersję danych dla wszystkich procesów API.

Dozwolone sloty: `backpack` oraz identyfikatory z `shared/equipment-slots.json`.
Zmiana katalogu przez panel nie wymaga restartu API i nie zmienia istniejącego ekwipunku.

## Katalog broni

Dane broni są przechowywane w tabeli `weapon_catalog`, która jest tworzona
i synchronizowana przy uruchomieniu API na podstawie pliku
`shared/weapon-catalog.json`. Katalog odpowiada tabeli ze źródła i obejmuje
nazwę, kategorię (simple/martial), typ (wręczna/dystansowa), kość obrażeń, typ obrażeń,
zasięg, wagę, koszt, właściwości oraz Mastery.
Endpoint `GET /api/weapons` udostępnia te dane każdemu zalogowanemu użytkownikowi;
właściwości są zwracane jako tablica. Przy starcie wpisy istniejące w bazie są
aktualizowane, a wpisy usunięte ze źródła są usuwane z tabeli.

## Konta GM i gry

Administrator tworzy konto GM w panelu Administracja, wybierając typ konta
„GM — Gamemaster”. Konto GM można edytować i usuwać tak jak konto gracza;
usunięcie GM usuwa również jego gry i zaproszenia.

W zakładce „Gry” GM tworzy grę z nazwą i opisem, otwiera ją i zaprasza
konkretnych bohaterów. Lista wyboru pokazuje imiona bohaterów i ich właścicieli.
Gracz w tej samej zakładce akceptuje lub odrzuca zaproszenie dla swojej postaci.
Po akceptacji gra pojawia się na jego liście, a GM uzyskuje podgląd podstawowych
danych postaci i całego ekwipunku. GM może też przydzielać nowe przedmioty z katalogu
do plecaka bohatera; zakładanie, zdejmowanie i usuwanie pozostaje po stronie gracza.
Przycisk „Odśwież drużynę” pobiera aktualne decyzje i dane bohaterów.

Zaproszenie może mieć stan oczekujący, zaakceptowany lub odrzucony. Dla danej
pary gra–bohater istnieje jedno zaproszenie. Bohater może uczestniczyć tylko w jednej
grze na raz. Może otrzymać kilka zaproszeń przed dołączeniem, ale zaakceptowanie
jednego blokuje akceptację pozostałych. Bohaterowie będący już w grze nie pojawiają
się na liście do zaproszenia. API, ograniczenia relacyjne w RAM i transakcja Firestore wymuszają ten limit.
Jeśli starsza baza zawiera kilka zaakceptowanych udziałów jednej postaci, migracja
zachowuje najwcześniejszy udział, a pozostałe przywraca do stanu oczekującego.
Zmiana właściciela postaci przez administratora usuwa jej dotychczasowe
zaproszenia i udziały w grach, aby nowy właściciel mógł sam wyrazić zgodę.
Migracja do Firestore zachowuje istniejące konta, postacie i sesje.

Katalog podstawowego wyposażenia znajduje się w `shared/item-catalog.json` i jest
synchronizowany do tabeli `item_catalog` przy uruchomieniu API. Wpisy dodane
ręcznie przez administratora pozostają w Firestore obok danych z katalogu
wersjonowanego.

Projekt DnD-RnR.
I am reading 




## Uruchomienie aplikacji

Wymagania: Node.js 24 LTS i npm.

```sh
npm ci
npm run local
```

Potrzebna jest także Java 21. Polecenie uruchamia emulator, API i interfejs z kontami
testowymi. Po zmianie kodu serwera uruchom je ponownie.

Prawdziwej bazy używaj tylko świadomie: `npm run dev` w jednym terminalu,
a w drugim `npm run server -- --production=<FIREBASE_PROJECT_ID>`. Przy starcie API
aktualizowane są katalogi w tej bazie.

Otwieraj aplikację przez `http://127.0.0.1:5173` (ten adres jest domyślnym
`APP_ORIGIN`). Opcjonalnie skopiuj `.env.example` do `.env` i ustaw adres aplikacji.
Vite przekazuje `/api` do lokalnego serwera na porcie 3001; przy zmianie portu API
zmień również proxy w `vite.config.ts`. Sam `npm run preview` nie udostępnia API.

## Pierwszy administrator

Nie ma domyślnego konta ani publicznej rejestracji. W PowerShell ustaw hasło
bez wpisywania go wprost w historii poleceń:

```powershell
$adminSecret = Read-Host 'Hasło administratora (minimum 12 znaków)' -AsSecureString
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $adminSecret).Password
npm run admin:create -- --production=<FIREBASE_PROJECT_ID>
Remove-Item Env:ADMIN_PASSWORD
```

Polecenie zapyta o login i imię. Następnie zaloguj się w aplikacji, wybierz
„Administracja”, utwórz konto gracza i przypisz mu postać. Login i hasło przekaż
graczowi prywatnie. Gracz po zalogowaniu zobaczy „Moje postacie”.

Konta, przypisania postaci i sesje są zapisywane w Firestore (konfiguracja powyżej).
Hasła są haszowane funkcją scrypt; losowe sesje są przechowywane jako skróty
i przekazywane przez cookie HttpOnly, SameSite=Strict. Sesja wygasa po 8 godzinach
bez aktywności, a najpóźniej po 24 godzinach od zalogowania. Aktywność to dotknięcie, kliknięcie,
przewinięcie lub klawisz. Samo odświeżanie otwartej karty się nie liczy.
API wymusza uprawnienia administratora i filtruje postacie według zalogowanego
użytkownika. Limity nieudanych prób logowania w ciągu 15 minut: 10 na jedno konto z jednej sieci,
50 z jednej sieci i 100 na jedno konto łącznie. Liczniki są w kolekcji `login_attempts`,
wspólnej dla wszystkich instancji; kopia danych je pomija. Próba w toku zajmuje miejsce do zakończenia
logowania. Sukces zwalnia to miejsce i zachowuje wcześniejsze błędy. Testy integracyjne: `npm test`.

Przed udostępnieniem w internecie skonfiguruj HTTPS, `NODE_ENV=production`,
`APP_ORIGIN` z właściwą domeną oraz reverse proxy przekazujące `/api` do serwera
i serwujące `dist/`. Przy `NODE_ENV=production` cookie otrzymuje atrybut Secure.
Hasło zmienia się w „Moje konto”. Zapomniane hasło resetuje administrator.

Adres lokalnego serwera pojawi się w terminalu. Weryfikacja typów i kompilacja produkcyjna:

```sh
npm run build
npm run preview
```

## Struktura

```text
public/                    # Pliki statyczne
src/
  app/                     # Główny komponent i definicja nawigacji
  components/
    layout/                # Wspólny układ, menu i nawigacja
    ui/                    # Komponenty wielokrotnego użytku
  features/
    auth/                  # Ekran logowania
    admin/                 # Tworzenie graczy i przypisywanie postaci
    characters/            # Moduł postaci
  styles/                  # Style globalne i zmienne motywu
  main.tsx                 # Punkt wejścia
server/                    # API, Firestore, silnik SQL w RAM i testy uprawnień
```

Projekt korzysta z React, TypeScript i Vite. Każdy moduł zawiera swój widok;
związane z nim komponenty, hooki i typy należy dodawać w jego katalogu w miarę rozwoju.
Elementy współdzielone trafiają do `components/`.

## Zakres szkieletu

- Responsywny układ: panel boczny na komputerze i rozwijane menu na telefonie.
- Widok postaci gracza oraz panel administratora z działającą nawigacją.
- Wspólne komponenty `AppLayout`, `Card` i `EmptyState`.
- Ciemny motyw ze zmiennymi CSS, obsługa klawiatury i odnośnik do głównej treści.

Nawigacja działa w pamięci aplikacji; odświeżenie wraca do widoku postaci.
Logowanie, konta graczy i podstawowe przypisania postaci korzystają z API i Firestore.
Kolejne moduły będą dodawane w miarę potrzeb.

## Zarządzanie kontami i postaciami

W panelu Administracja można edytować login i imię gracza oraz ustawić nowe hasło.
Puste pole hasła zachowuje dotychczasowe hasło; zmiana hasła kończy sesje gracza.
Hasło nadane przez administratora jest tymczasowe: przy pierwszym logowaniu trzeba je zmienić.
Postacie można edytować (imię, klasa, poziom 1–20 i właściciel) oraz usuwać.
Usunięcie konta gracza usuwa również wszystkie jego postacie i sesje.
Usuwanie wymaga potwierdzenia w interfejsie. Te operacje są dostępne tylko dla administratora.

## Podstawy postaci · D&D 2024

Administrator wybiera gracza, imię, gatunek (rasę), pochodzenie, klasę i poziom 1–20. Od poziomu 3 wymagana jest podklasa pasująca do klasy. Katalog obejmuje 10 gatunków, 16 pochodzeń i 12 klas z 48 podklasami z Player’s Handbook 2024, według https://dnd2024.wikidot.com/. Angielskie nazwy podklas odpowiadają wiki; polskie etykiety są pomocnicze. Dodatki i opcje homebrew nie są jeszcze uwzględnione.

Wybory są sprawdzane przez API, zapisywane w Firestore i widoczne na karcie gracza. Istniejące postacie zachowują dane, a nowe pola należy uzupełnić przy edycji.

## Ekran gry i ekwipunek

Przycisk „Podgląd” na karcie postaci otwiera ekran z zakładką „Ekwipunek”.
Sylwetka pokazuje 11 slotów; wybranie slotu wyświetla opis założonego przedmiotu.
Plecak pokazuje przedmioty przypisane do postaci. Gracz może zakładać i zdejmować
przedmioty, usuwać je z plecaka oraz przekazywać uczestnikom tej samej gry. Postać poza grą może przekazać je innej postaci
tego samego gracza, która też nie należy do żadnej gry. GM przydziela
nowe przedmioty z katalogu w panelu swojej gry.
Założenie nowego przedmiotu odkłada poprzedni z tego slotu do plecaka.
Dane są zapisywane w Firestore, a API pozwala korzystać tylko z ekwipunku własnych
postaci. Sloty służą do ewidencji: aplikacja nie wylicza statystyk postaci,
premii ani ograniczeń używania przedmiotów, takich jak broń dwuręczna czy dostrojenie.

Przycisk „Przekaż” w plecaku pozwala wybrać inną postać i liczbę sztuk.
Przedmiot trafia do plecaka odbiorcy; założone przedmioty trzeba najpierw zdjąć.
