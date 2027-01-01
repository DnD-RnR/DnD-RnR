# Reakcje: rejestr pokrycia

Zakres etapu 5 w zadaniu [#29](https://github.com/DnD-RnR/DnD-RnR/issues/29). Ustalenia R01–R71 zatwierdził Michał 31 grudnia 2026. Powiązania: zasoby klas [#30](https://github.com/DnD-RnR/DnD-RnR/issues/30), czary [#31](https://github.com/DnD-RnR/DnD-RnR/issues/31), atuty ogólne [#32](https://github.com/DnD-RnR/DnD-RnR/issues/32).

Rejestr odróżnia trzy zakresy:

- **automat**: serwer sam rozpoznaje wyzwalacz, liczy koszt i skutek,
- **MG**: serwer pilnuje kosztu i warunków, a skutek w świecie gry (miejsce, trasa, kształt) potwierdza MG,
- **ręcznie**: aplikacja przyjmuje zgłoszenie i pilnuje reakcji, a skutek opisuje MG.

## Pokrycie R01–R71

Wszystkie reakcje działają na serwerze i w interfejsie gracza oraz MG. Wyzwalacz, koszt, rzuty i skutek liczy serwer. Aplikacja nie ma mapy, więc po decyzji gracza MG potwierdza to, czego serwer nie wie (kolumna „Kto rozstrzyga”); odmowa nie zużywa niczego. Stan sprzed etapu opisuje historia tego pliku.

Kolumna „Testy” podaje pliki `server/reactions-….test.mjs` (bez wspólnego początku), a także `server/companions.test.mjs`, `server/battle-scene.test.mjs` i `tests/e2e/reactions.spec.mjs` (e2e). Źródła wymienia ostatnia sekcja.

| ID | Zdolność | Moment | Koszt | Kto rozstrzyga | Testy | Zadanie |
|---|---|---|---|---|---|---|
| R01 | Counterspell | rzucanie czaru | reakcja, miejsce 3+ | automat; MG: zasięg 60 stóp, widoczność | attack, ready | #29 |
| R02 | Shield | trafienie, Magic Missile | reakcja, miejsce 1+ | automat | attack, battle-scene, damage, flow, lasting, ready, e2e | #29 |
| R03 | Opportunity Attack | ruch z zasięgu | reakcja | automat; MG: zasięg, gdy ruch zgłasza gracz | companions, flow, movement, e2e | #29 |
| R04 | Sentinel | trafienie innego celu, Disengage | reakcja | automat; MG: odległość 5 stóp, widoczność | movement | #29, #32 |
| R05 | War Caster | ruch z zasięgu | reakcja, czar | automat; MG: zasięg, gdy ruch zgłasza gracz | movement | #29, #32 |
| R06 | Uncanny Dodge | trafienie | reakcja | automat; MG: widoczność atakującego | attack | #29, #30 |
| R07 | Deflect Attacks, Deflect Energy | trafienie | reakcja, opcjonalnie 1 Focus | automat; MG: cel odbicia w zasięgu | attack | #29, #30 |
| R08 | Slow Fall | spadanie | reakcja | automat | damage | #29, #30 |
| R09 | Feather Fall | spadanie | reakcja, miejsce 1+ | automat; MG: zasięg 60 stóp | battle-scene, damage, e2e | #29 |
| R10 | Protection | przed rzutem ataku | reakcja | automat; MG: odległość 5 stóp, widoczność | flow, monsters, rolls | #29 |
| R11 | Interception | trafienie | reakcja | automat; MG: odległość 5 stóp, widoczność | attack | #29 |
| R12 | Hellish Rebuke | po obrażeniach | reakcja, miejsce 1+ | automat; MG: zasięg 60 stóp, widoczność | damage, flow | #29 |
| R13 | Absorb Elements | — | — | **wyłączony z zakresu**: czaru nie ma w katalogu i nie zostanie dodany | — | — |
| R14 | Backlash | znane obrażenia | reakcja, miejsce 4+ | automat; MG: zasięg 60 stóp przy kontrataku | damage | #29, #31 |
| R15 | Cutting Words | trafienie, test, obrażenia | reakcja, Bardic Inspiration | automat; MG: zasięg 60 stóp, widoczność i słyszenie | attack, battle-scene, damage, ready, rolls | #29 |
| R16 | Countercharm | nieudany rzut obronny | reakcja | automat; MG: zasięg 30 stóp | rolls | #29 |
| R17 | Riposte | pudło | reakcja, kość przewagi | automat; MG: odległość 5 stóp | maneuvers | #29, #30 |
| R18 | Parry | znane obrażenia wręcz | reakcja, kość przewagi | automat | lasting, maneuvers | #29, #30 |
| R19 | Maneuvering Attack | własne trafienie | kość przewagi; reakcja sojusznika | automat; MG: sojusznik widzi albo słyszy | maneuvers | #29, #30 |
| R20 | Commander's Strike | własna akcja Atak | kość przewagi; reakcja sojusznika | automat; MG: sojusznik widzi albo słyszy | maneuvers | #29, #30 |
| R21 | Ready | akcja we własnej turze | akcja, potem reakcja | automat; MG: że wyzwalacz nastąpił; skutek „innej akcji” | ready, e2e | #29 |
| R22 | Warding Flare, Improved Warding Flare | przed rzutem ataku | reakcja, użycie | automat; MG: zasięg 30 stóp, widoczność | flow, ready, rolls | #29, #30 |
| R23 | Guided Strike, War God's Blessing | pudło | Channel Divinity; reakcja przy cudzym ataku | automat; MG: zasięg 30 stóp przy cudzym ataku | lasting, rolls | #29, #30 |
| R24 | Retaliation | po obrażeniach | reakcja | automat; MG: odległość 5 stóp | damage, flow | #29 |
| R25 | Branches of the Tree | początek tury | reakcja | automat; MG: zasięg 30 stóp, widoczność, miejsce | rolls | #29 |
| R26 | Defensive Duelist | trafienie wręcz | reakcja | automat | attack, movement | #29, #32 |
| R27 | Reactive Strike (Polearm Master) | wejście w zasięg | reakcja | automat; MG: zasięg, gdy ruch zgłasza gracz | movement | #29, #32 |
| R28 | Stone's Endurance | znane obrażenia | reakcja, użycie | automat | damage | #29 |
| R29 | Storm's Thunder | po obrażeniach | reakcja, użycie | automat; MG: zasięg 60 stóp | damage | #29 |
| R30 | Protective Field | znane obrażenia | reakcja, kość psi | automat; MG: zasięg 30 stóp, widoczność | damage | #29 |
| R31 | Spell Thief | czar obejmujący postać | reakcja | automat | lasting | #29, #30 |
| R32 | Superior Hunter's Defense | znane obrażenia | reakcja | automat | damage, lasting, maneuvers | #29, #30 |
| R33 | Beguiling Twist | udany rzut obronny | reakcja | automat; MG: zasięg 120 stóp, widoczność | rolls | #29, #30 |
| R34 | Mantle of Inspiration | akcja dodatkowa barda | Bardic Inspiration; reakcje sojuszników | automat; MG: zasięg 60 stóp | movement | #29, #30 |
| R35 | Projected Ward | znane obrażenia | reakcja, Arcane Ward | automat; MG: zasięg 30 stóp, widoczność | damage | #29, #30 |
| R36 | Illusory Self | trafienie | reakcja, użycie | automat | attack | #29, #30 |
| R37 | Bend Luck | wynik k20 | reakcja, 1 Sorcery Point | automat; MG: widoczność | rolls | #29, #30 |
| R38 | Restore Balance | przed rzutem k20 | reakcja, użycie | automat; MG: zasięg 60 stóp, widoczność | rolls | #29, #30 |
| R39 | Misty Escape | po obrażeniach | reakcja, użycie albo miejsce | automat; MG: miejsce teleportacji | damage | #29, #30 |
| R40 | Beguiling Defenses | trafienie | reakcja, użycie | automat; MG: widoczność atakującego | attack | #29, #30 |
| R41 | Glorious Defense | trafienie | reakcja, użycie | automat; MG: zasięg 10 stóp, widoczność | attack | #29, #30 |
| R42 | Living Legend | nieudany rzut obronny | reakcja | automat | flow, lasting | #29, #30 |
| R43 | Soul of Vengeance | atak istoty pod przysięgą (Vow of Enmity składa się przy ataku, a po śmierci celu przenosi bez akcji) | reakcja | automat; MG: odległość 5 stóp | lasting, e2e | #29, #30 |
| R44 | Relentless Avenger | trafiony atak okazyjny | — | automat | movement | #29, #30 |
| R45 | Cosmic Omen | przed rzutem k20 | reakcja, użycie | automat; MG: zasięg 30 stóp, widoczność | flow, rolls | #29, #30 |
| R46 | Entropic Embrace | dwie jednakowe kości | reakcja, miejsce 1+ | automat; MG: cel dodatkowych obrażeń albo leczenia | lasting, rolls | #29, #31 |
| R47 | Guided Prayer | Bloodied po obrażeniach | reakcja, miejsce 3+ | automat; MG: zasięg aury | damage | #29, #31 |
| R48 | Divine Shield | znane obrażenia | reakcja, miejsce 4+ | automat | damage | #29, #31 |
| R49 | Time Dilation | znane obrażenia | reakcja, miejsce 4+ | automat; MG: zasięg 60 stóp, widoczność | damage | #29, #31 |
| R50 | Reweave Fate | nieudany test k20 | reakcja, miejsce 7+ | automat; MG: zasięg 60 stóp, widoczność | rolls | #29, #31 |
| R51 | Moment of Prescience | nieudany własny test, trafienie | reakcja, miejsce 8+ | automat | rolls | #29, #31 |
| R52 | Dissonant Whispers | nieudany rzut obronny | reakcja celu | automat; MG: trasa ucieczki | movement | #29 |
| R53 | Find Familiar | czar Touch | reakcja chowańca | automat; MG: zasięg 100 stóp, dotyk | companions, e2e | #29, #31 |
| R54 | Pact of the Chain, Investment, Pact of the Legion | akcja Atak, obrażenia chowańca | reakcja chowańca albo właściciela | automat | companions | #29, #31 |
| R55 | Dominate Beast, Person, Monster | reakcje kontrolowanego | dwie reakcje | automat | companions | #29, #31 |
| R56 | Fount of Moonlight | po obrażeniach | reakcja | automat; MG: zasięg 60 stóp, widoczność | lasting | #29, #31 |
| R57 | Alustriel's Mooncloak | nieudany rzut obronny | reakcja, koniec czaru | automat | lasting | #29, #31 |
| R58 | Wall of Stone | udany rzut DEX | reakcja celu | automat; MG: czy istota wyszła poza ścianę | movement | #29, #31 |
| R59 | Elminster's Effulgent Spheres | znane obrażenia | reakcja, kula | automat | lasting | #29, #31 |
| R60 | Holy Star of Mystra | udany rzut obronny na czar | reakcja | automat; MG: zasięg nowego celu | lasting | #29, #31 |
| R61 | Power Word Heal | leczenie leżącego | reakcja celu | automat | movement | #29 |
| R62 | Homunculus Servant, Summon Construct | dostarczenie czaru, Berserk Lashing | reakcja istoty | automat; MG: zasięg i dotyk; odległość od ducha | companions | #29, #31 |
| R63 | Arcane Omens | nieudany rzut obronny | reakcja, użycie | automat; MG: zasięg 30 stóp, widoczność | rolls | #29 |
| R64 | Transmuted Anatomy | nieudany CON | reakcja, użycie | automat | rolls | #29 |
| R65 | Survivor (atut) | inicjatywa, nieudany rzut obronny | reakcja, użycie | automat | rolls | #29 |
| R66 | Call of the Void | obrażenia Voidwalkera | reakcja właściciela | automat | companions | #29, #31 |
| R67 | Falling into Water | spadanie do cieczy | reakcja | automat; MG: że poniżej jest ciecz | damage | #29 |
| R68 | Revivification | spadek do 0 PW | reakcja, użycie Szału | automat; MG: zasięg 30 stóp | damage | #29 |
| R69 | Inspiring Movement, Agile Strikes | koniec tury wroga | reakcja, Bardic Inspiration | automat; MG: odległość 5 stóp, widoczność, trasa | movement | #29, #30 |
| R70 | Combat Inspiration | trafienie | kość barda; reakcja przy obronie | automat | attack, rolls | #29, #30 |
| R71 | Shadowy Dodge | przed rzutem ataku | reakcja | automat | rolls | #29, #30 |

## Dodatkowo znalezione

Przejrzano 525 czarów, 12 klas, 48 podklas, 24 atuty Origin, 12 atutów epickich, inwokacje, 10 gatunków i 330 kart potworów.

| Zdolność | Znalezisko | Obsługa |
|---|---|---|
| Karty potworów: Parry, Riposte kapitana piratów, Protective Magic, Protection strażnika, Burst of Ingenuity, Deflect Missile, Unnerving Gaze | Reakcje opisane na kartach SRD | automat: wartości z karty, decyzja MG |
| Karty potworów: Split, Ink Cloud, Shriek, Pursuit, Reflexive Antennae, Redirect Attack, dodatkowe reakcje Hydry | Skutek zależy od miejsca albo tworzy nowe istoty | ręcznie: MG rozlicza zdolność z karty i może zwrócić reakcję |
| Peerless Skill (Lore 14+) | Reakcja przy własnym nieudanym teście lub ataku. Kość wraca, gdy test nadal nieudany | automat |
| Bardic Inspiration, Guided Strike przy własnym ataku, Improve Fate, Peerless Aim, Unerring Strike, Precision Attack | Zmieniają to samo zdarzenie, ale nie kosztują reakcji | automat, w tym samym oknie |
| Wszystkie manewry Battle Mastera, także pięć z dodatku World of Warcraft | Wybór manewrów przy awansie i kości przewagi | automat; MG: położenie |
| Psychic Blades (Soulknife) | Źródło 2024 pozwala użyć ostrza w ataku okazyjnym | broń do wyboru w R03 |
| Inne wyzwalacze poza aplikacją | Ruch na mapie, rzut przy stole, pułapka, atak z innej zasady | MG zgłasza zdarzenie z menu „Zgłoś zdarzenie”, a dalej działa automat. Gracz zgłasza swoją reakcję, którą MG potwierdza |

## Jak działa okno reakcji

1. Zdarzenie zatrzymuje walkę. Serwer pyta wszystkich, którzy mogą i mają po co zareagować. Pozostali widzą tylko, na kogo czeka walka.
2. Każdy odpowiada raz. Jednoczesne reakcje porządkuje osoba, której tura trwa.
3. MG potwierdza brakujące fakty. Dopiero wtedy znika koszt.
4. Reakcja może wywołać następne okno. Rzuty już wykonane i zapłacone koszty nie powtarzają się.
5. Za gracza, który odszedł, MG może zrezygnować z reakcji albo wpisać wynik kości. Nie wydaje jego zasobów.

Nie ma limitu czasu na odpowiedź. Gracz może wyciszyć wybrane reakcje albo prosić o pytanie także wtedy, gdy reakcja teraz nic nie zmieni.

**Scena poza walką** otwiera te same okna bez inicjatywy i tur, na przykład dla upadku albo pułapki. Na czas sceny czary i zdolności z karty postaci są zablokowane, żeby dwa miejsca nie zmieniały tych samych PW.

Kod: `server/reactions`. Krok walki jest przeliczany od początku po każdej odpowiedzi, a zapisana zostaje walka sprzed kroku i lista odpowiedzi (`battle.flow`).

## Pull Requesty

| Część | Pull Request | Ustalenia |
|---|---|---|
| Rejestr | [#103](https://github.com/DnD-RnR/DnD-RnR/pull/103) | lista R01–R71 |
| Silnik, ruch, Ready | [#104](https://github.com/DnD-RnR/DnD-RnR/pull/104) | podstawa wszystkich pozycji |
| Manewry i atuty ogólne | [#105](https://github.com/DnD-RnR/DnD-RnR/pull/105) | manewry, Sentinel, War Caster, Defensive Duelist, Polearm Master |
| Czary i zdolności | [#106](https://github.com/DnD-RnR/DnD-RnR/pull/106) | reakcje na czary, rzuty i obrażenia |
| Przywołane istoty | [#107](https://github.com/DnD-RnR/DnD-RnR/pull/107) | chowańce, Summon Construct, Dominate |
| Potwory i scena | [#108](https://github.com/DnD-RnR/DnD-RnR/pull/108) | reakcje z kart potworów, zdarzenia spoza aplikacji |
| Interfejs | [#109](https://github.com/DnD-RnR/DnD-RnR/pull/109) | widoki gracza i MG |

Całość łączy gałąź `integracja/etap-5`.

## Wydajność

Pomiar z 1 stycznia 2027, 6 graczy, 3 serwery, opóźnienie bazy 100 ms, mediana. Dane syntetyczne na emulatorze.

| Pomiar | Etap 4 | Etap 5 |
|---|---|---|
| Działanie w walce | 267 ms | 271 ms |
| Wszyscy widzą zmianę | 1009 ms | 1011 ms |
| Odczyty / zapisy na działanie | 19 / 3 | 19 / 3 |
| Obliczenie ataku, 12 uczestników | 3,1 ms | 5,4 ms |
| Obliczenie odpowiedzi na pytanie o reakcję | – | 3,4 ms |

Trzy pierwsze wiersze porównują zapis i odczyt danych przy tym samym silniku walki, dwa ostatnie sam silnik w pamięci serwera. Odpowiedź na pytanie jest osobnym działaniem. Aplikacja nie odpytuje serwera w pętli, a pytanie dociera tym samym kanałem co inne zmiany walki.

## Znane luki

| Luka | Powód |
|---|---|
| Statystyki Fel Impa, Voidwalkera i Slaad Tadpole | Nie ma ich w SRD 5.2.1 ani na Wikidot. MG wpisuje kartę o tej nazwie do swojego bestiariusza, a przywołanie jej użyje |
| Homunculus Servant i Primal Companion | Klasy Artificer nie ma w aplikacji, a Primal Companion nie ma karty w SRD. Istotę dodaje i przekazuje graczowi MG |
| Odległości, trasy, kształty | Aplikacja nie ma mapy; potwierdza je MG |

## Źródła

Strony https://dnd2024.wikidot.com/ sprawdzone 31 grudnia 2026: Battle Master, Psi Warrior, Arcane Trickster, Soulknife, Hunter, Fey Wanderer, Gloom Stalker, Oath of Glory, Oath of Vengeance, World Tree, Zealot, Berserker, College of Lore, Valor, Glamour i Dance, Light Domain, War Domain, Circle of the Stars, Abjurer, Illusionist, Clockwork, Wild Magic, Archfey, Monk, atuty Sentinel, War Caster, Defensive Duelist, Polearm Master, Arcane Omens, Transmuted Anatomy, Survivor, Familiar Friend, Interception, Protection oraz lista inwokacji. Czary: `shared/spell-catalog.json`. Akcja Ready, ataki okazyjne i kolejność jednoczesnych efektów: SRD 5.2.1.
