# Reakcje: rejestr pokrycia

Zakres etapu 5 w zadaniu [#29](https://github.com/DnD-RnR/DnD-RnR/issues/29). Ustalenia R01–R71 zatwierdził Michał 31 grudnia 2026. Powiązania: zasoby klas [#30](https://github.com/DnD-RnR/DnD-RnR/issues/30), czary [#31](https://github.com/DnD-RnR/DnD-RnR/issues/31), atuty ogólne [#32](https://github.com/DnD-RnR/DnD-RnR/issues/32).

## Pokrycie R01–R71

Ostatni pełny przegląd: 1 stycznia 2027, po niezależnym audycie. Po drugim audycie tego samego dnia poprawiono Ready, odległości, ukrywanie ST i nieaktualne odpowiedzi. Trzeci audyt, na commicie `2212184`, nie znalazł problemów blokujących. Całość wdrożono 1 stycznia 2027 (commit `9b17083`). Każda z 70 pozycji (R13 jest wyłączona) ma regułę na serwerze, obsługę u gracza i MG oraz test, który tę zdolność naprawdę wybiera i sprawdza skutek oraz koszt. `server/reactions-register.test.mjs` pilnuje, żeby każdy wiersz wskazywał istniejący kod i istniejące testy.

Jak czytać tabelę:

- **Kod**: identyfikator reakcji albo funkcji i plik w `server/reactions`.
- **Interfejs**: „okno” to wspólne okno decyzji ([ReactionPanel.tsx](../src/features/games/ReactionPanel.tsx)). Działa tak samo na komputerze i telefonie, a MG może w nim zrezygnować za nieobecnego gracza.
- **Potwierdza MG**: pytanie pada dopiero wtedy, gdy gracz chce użyć reakcji, a serwer nie zna faktu. Odmowa nic nie kosztuje. Kreska oznacza, że serwer wie wszystko sam.
- **Testy**: plik i początek nazwy testu. `attack` oznacza `server/reactions-attack.test.mjs`, a `battle-scene` i `companions` pliki o tych nazwach w `server`. `e2e` to scenariusz w przeglądarce z `tests/e2e/reactions.spec.mjs`. Pozostałe zdolności używają w przeglądarce tego samego okna, ale nie mają własnego scenariusza.

Ograniczenia wspólne dla wszystkich pozycji:

- Aplikacja nie ma mapy. Odległości, trasy i kształty potwierdza MG.
- Rzut, atak albo obrażenia rozliczone przy stole zgłasza MG. Dalej działa to samo okno.
- Oświetlenie i zasłony uwzględnia MG.

| ID | Zdolność | Moment | Koszt | Kod | Interfejs | Potwierdza MG | Testy | Własne ograniczenia |
|---|---|---|---|---|---|---|---|---|
| R01 | Counterspell | rzucanie czaru | reakcja, miejsce 3+ | `counterspell` (casting) | okno | zasięg 60 stóp, widoczność | `ready: Ready: Counterspell answers`<br>`replay: Counterspell against Counterspell`<br>`battle-scene: Scene: Counterspell answers` | Czar rzucony całkowicie poza aplikacją MG rozlicza przy stole |
| R02 | Shield | trafienie, Magic Missile | reakcja, miejsce 1+ | `shield` (defense), `shield-missiles` (reach) | okno, wynik ataku i szansa | — | `attack: Shield is offered only`<br>`attack: Shield passed changes nothing`<br>`lasting: Magic Missile: darts`<br>`e2e: Shield: pytanie na telefonie` | Gdy nie zatrzyma trafienia, pojawia się tylko po włączeniu „Zawsze” |
| R03 | Opportunity Attack | ruch z zasięgu | reakcja | `opportunity-attack` (movement) | formularz ruchu, „Zgłoś zdarzenie”, okno | że ruch opuszcza zasięg | `movement: an opportunity attack comes before`<br>`movement: without a report of leaving`<br>`movement: a player can claim`<br>`e2e: ruch na telefonie` | Bez wskazania zasięgu przy ruchu aplikacja nie pyta |
| R04 | Sentinel | trafienie innego celu, Disengage | reakcja | `sentinel-guardian` (movement), Halt w tym samym pliku | okno, „Zgłoś zdarzenie” | odległość 5 stóp, widoczność | `movement: without a report of leaving`<br>`movement: Relentless Avenger` | — |
| R05 | War Caster | ruch z zasięgu | reakcja i koszt czaru | `war-caster` (movement) | okno, potem formularz czaru | że ruch opuszcza zasięg | `movement: War Caster`<br>`maneuvers: War Caster` | Czar bez automatycznego efektu rozlicza MG |
| R06 | Uncanny Dodge | trafienie | reakcja | `uncanny-dodge` (reduce) | okno | widoczność atakującego | `attack: Uncanny Dodge and Interception` | — |
| R07 | Deflect Attacks, Deflect Energy | trafienie | reakcja; 1 Focus za przekierowanie | `deflect-attacks` (reduce) | okno, potem wybór celu | cel w zasięgu i bez całkowitej osłony | `attack: Deflect Attacks` | — |
| R08 | Slow Fall | spadanie | reakcja | `slow-fall` (falling) | MG: „Ogłoś spadanie”; okno | — | `damage: falling: Feather Fall` | Wysokość i obrażenia MG podaje przy lądowaniu |
| R09 | Feather Fall | spadanie | reakcja, miejsce 1+ | `feather-fall` (falling) | MG: „Ogłoś spadanie”; okno z listą celów | kto jest do 60 stóp | `damage: falling: Feather Fall`<br>`battle-scene: Scene: Feather Fall`<br>`e2e: scena poza walką`<br>`e2e: dwoje graczy` | — |
| R10 | Protection | przed rzutem ataku | reakcja | `protection` (before-roll) | okno przed kośćmi | odległość 5 stóp, widoczność | `rolls: before the roll: Protection` | Po ruchu którejkolwiek z dwóch istot MG potwierdza odległość ponownie |
| R11 | Interception | trafienie | reakcja | `interception` (reduce) | okno | odległość 5 stóp, widoczność | `order: Interception: whoever proves needless`<br>`order: Interception: everybody is needed` | Kość redukcji pada po obrażeniach; niepotrzebna reakcja wraca |
| R12 | Hellish Rebuke | po obrażeniach | reakcja, miejsce 1+ | `hellish-rebuke` (retaliate) | okno | zasięg 60 stóp, widoczność | `damage: Hellish Rebuke, Retaliation` | — |
| R13 | Absorb Elements | — | — | **wyłączony z zakresu** | — | — | — | Czaru nie ma w katalogu i nie zostanie dodany |
| R14 | Backlash | znane obrażenia | reakcja, miejsce 4+ | `backlash` (reduce) | okno, kontratak do odznaczenia | zasięg 60 stóp przy kontrataku | `damage: Backlash: a reduction`<br>`damage: Backlash against a trap` | — |
| R15 | Cutting Words, Peerless Skill | trafienie, test, obrażenia | reakcja, Bardic Inspiration | `cutting-words` (defense), `cutting-words-damage` (reduce), `cutting-words-check`, `peerless-skill` (rolls) | okno | zasięg 60 stóp, widoczność | `attack: Cutting Words: a real chance`<br>`damage: Cutting Words lowers one roll`<br>`order: Cutting Words: first only`<br>`battle-scene: Scene: a check outside` | — |
| R16 | Countercharm | nieudany rzut obronny | reakcja | `countercharm` (rolls) | okno z wyborem postaci | zasięg 30 stóp | `rolls: after the roll: Countercharm` | — |
| R17 | Riposte, Precision Attack | pudło | reakcja (Riposte), kość przewagi | `riposte` (retaliate), `precision-attack` (rolls) | okno, potem formularz ataku | odległość 5 stóp | `maneuvers: Riposte and Precision Attack`<br>`replay: a counterattack answered` | — |
| R18 | Parry | znane obrażenia wręcz | reakcja, kość przewagi | `parry` (reduce) | okno | — | `maneuvers: Parry and Warding Maneuver`<br>`lasting: damage written down` | — |
| R19 | Maneuvering Attack | własne trafienie | kość przewagi; reakcja sojusznika | `maneuvering-attack` (maneuvers) | okno obu graczy, licznik ruchu | sojusznik widzi albo słyszy | `maneuvers: Maneuvering Attack` | — |
| R20 | Commander's Strike | własna akcja Atak | kość przewagi; reakcja sojusznika | `handleManeuver` (maneuvers) | „Manewry” w turze, okno sojusznika | sojusznik widzi albo słyszy | `maneuvers: Commander’s Strike` | — |
| R21 | Ready | akcja we własnej turze | akcja, potem reakcja | `ready` (ready), rozpoznawane wyzwalacze (ready-triggers) | „Ready” w akcjach, lista czekających u MG, okno | wyzwalacze opisane słowami i „ktoś otwiera” | `ready: Ready: one attack after`<br>`ready: a known trigger is kept`<br>`ready: Ready recognises an attack`<br>`ready: Ready recognises a move`<br>`moments: Ready on an attack: a prepared blow`<br>`moments: Ready tells the beginning`<br>`moments: Ready during a special move`<br>`ready: Ready: a spell pays`<br>`e2e: ruch na telefonie`<br>`e2e: odległości po ruchu` | „Inną akcję” rozlicza MG. Pojawienie się wroga aplikacja rozpoznaje tylko przy istocie dodanej w trakcie walki |
| R22 | Warding Flare, Improved Warding Flare | przed rzutem ataku | reakcja, użycie | `warding-flare` (before-roll) | okno przed kośćmi, tymczasowe PW do odznaczenia | zasięg 30 stóp, widoczność | `rolls: before the roll: Warding Flare`<br>`order: dice sent with the declaration`<br>`e2e: deklaracja przed kośćmi` | — |
| R23 | Guided Strike, War God's Blessing | pudło | Channel Divinity; reakcja przy cudzym ataku | `guided-strike` (rolls) | okno; błogosławieństwo w formularzu czaru | zasięg 30 stóp przy cudzym ataku | `rolls: Guided Strike adds 10`<br>`lasting: War God’s Blessing` | — |
| R24 | Retaliation | po obrażeniach | reakcja | `retaliation` (retaliate) | okno, potem formularz ataku | odległość 5 stóp | `damage: Hellish Rebuke, Retaliation` | — |
| R25 | Branches of the Tree | początek tury | reakcja | `branches-of-the-tree` (mobility) | okno, szybkość 0 do odznaczenia | zasięg 30 stóp, widoczność, miejsce | `rolls: Branches of the Tree` | — |
| R26 | Defensive Duelist | trafienie wręcz | reakcja | `defensive-duelist` (defense) | okno, szansa i porównanie z Shield | — | `attack: Defensive Duelist` | — |
| R27 | Reactive Strike (Polearm Master) | wejście w zasięg | reakcja | `reactive-strike` (movement) | formularz ruchu, „Zgłoś zdarzenie”, okno | że ruch kończy się w zasięgu | `movement: forced movement and teleportation` | — |
| R28 | Stone's Endurance | znane obrażenia | reakcja, użycie | `stones-endurance` (reduce) | okno | — | `damage: Stone’s Endurance` | — |
| R29 | Storm's Thunder | po obrażeniach | reakcja, użycie | `storms-thunder` (retaliate) | okno | zasięg 60 stóp | `damage: Hellish Rebuke, Retaliation` | — |
| R30 | Protective Field | znane obrażenia | reakcja, kość psi | `protective-field` (reduce) | okno z listą poszkodowanych | zasięg 30 stóp, widoczność | `damage: Protective Field` | — |
| R31 | Spell Thief | czar obejmujący postać | reakcja | `spell-thief` (reach) | okno, skradziony czar na karcie | — | `lasting: Spell Thief`<br>`lasting: a spell of a monster reaches` | Przy czarze potwora cele podaje MG |
| R32 | Superior Hunter's Defense | znane obrażenia | reakcja | `superior-hunters-defense` (reduce) | okno | — | `damage: Superior Hunter’s Defense` | — |
| R33 | Beguiling Twist | udany rzut obronny | reakcja | `beguiling-twist` (rolls) | okno z wyborem celu i stanu | zasięg 120 stóp, widoczność | `rolls: after the roll: Countercharm`<br>`monsters: Protections that need no reaction` | — |
| R34 | Mantle of Inspiration | akcja dodatkowa barda | Bardic Inspiration; reakcje sojuszników | `mantle-move`, `handleMantle` (mobility) | przycisk w turze barda, okno sojuszników, licznik ruchu | zasięg 60 stóp | `movement: Mantle of Inspiration` | — |
| R35 | Projected Ward | znane obrażenia | reakcja, Arcane Ward | `projected-ward` (reduce), Arcane Ward (damage) | okno z listą poszkodowanych; osłona na karcie | zasięg 30 stóp, widoczność | `damage: Projected Ward`<br>`lasting: Arcane Ward` | — |
| R36 | Illusory Self | trafienie | reakcja, użycie albo miejsce 2+ | `illusory-self` (defense) | okno, odnowienie najniższym miejscem | — | `attack: Illusory Self` | — |
| R37 | Bend Luck | wynik k20 | reakcja, 1 Sorcery Point | `bend-luck` (rolls) | okno | widoczność | `rolls: after the roll: a die that cannot`<br>`rolls: after the roll: a hidden DC` | — |
| R38 | Restore Balance | przed rzutem k20 | reakcja, użycie | `restore-balance` (before-roll) | okno przed kośćmi | zasięg 60 stóp, widoczność | `rolls: before the roll: Warding Flare` | — |
| R39 | Misty Escape | po obrażeniach | reakcja, użycie albo miejsce | `misty-escape` (retaliate) | okno z wyborem efektu, bez domyślnego | miejsce teleportacji, kto stoi do 5 stóp | `damage: Misty Escape`<br>`lasting: Misty Step of an Archfey`<br>`e2e: Misty Escape na telefonie` | — |
| R40 | Beguiling Defenses | trafienie | reakcja, użycie albo miejsce Pact Magic | `beguiling-defenses` (reduce) | okno, odbicie do odznaczenia | widoczność atakującego | `attack: Beguiling Defenses`<br>`monsters: Protections that need no reaction` | — |
| R41 | Glorious Defense | trafienie | reakcja, użycie | `glorious-defense` (defense) | okno, potem formularz kontrataku | zasięg 10 stóp, widoczność | `attack: two defenders who can stop`<br>`effects: Glorious Defense` | — |
| R42 | Living Legend | nieudany rzut obronny; pudło bronią | reakcja; pudło bez reakcji | `living-legend-save`, `unerring-strike` (rolls) | włączenie w turze i na karcie, okno | — | `effects: Living Legend`<br>`lasting: Living Legend` | — |
| R43 | Soul of Vengeance | atak istoty pod przysięgą | reakcja | `soul-of-vengeance` (retaliate) | okno, przysięga w formularzu ataku | odległość 5 stóp | `lasting: Vow of Enmity`<br>`e2e: Vow of Enmity` | — |
| R44 | Relentless Avenger | trafiony atak okazyjny | — | `onOpportunityHit` (mobility) | osobne okno po trafieniu, licznik ruchu | — | `movement: Relentless Avenger` | — |
| R45 | Cosmic Omen | przed rzutem k20 | reakcja, użycie | `cosmic-omen` (before-roll) | omen na karcie, okno przed kośćmi | zasięg 30 stóp, widoczność | `rolls: before the roll: Warding Flare`<br>`flow: outside a battle: Arcane Ward` | — |
| R46 | Entropic Embrace | dwie jednakowe kości | reakcja, miejsce 1+ | `entropic-embrace` (rolls), `entropic-touch` (lasting) | okno, dodatkowa kość przy obrażeniach i leczeniu | — | `rolls: two equal dice`<br>`lasting: Entropic Embrace` | Lekką zasłonę uwzględnia MG |
| R47 | Guided Prayer | Bloodied po obrażeniach | reakcja, miejsce 3+ | `guided-prayer` (retaliate) | okno, zakres i średnia leczenia | — | `damage: Guided Prayer` | — |
| R48 | Divine Shield | znane obrażenia | reakcja, miejsce 4+ | `divine-shield` (reduce) | okno | — | `damage: Divine Shield` | — |
| R49 | Time Dilation | znane obrażenia | reakcja, miejsce 4+ | `time-dilation` (reduce), dług PW (effects) | okno, harmonogram w dzienniku | zasięg 60 stóp, widoczność | `damage: Time Dilation`<br>`lasting: Hit Points owed` | — |
| R50 | Reweave Fate | nieudany test k20 | reakcja, miejsce 7+ | `reweave-fate` (rolls) | okno z wyborem postaci, zgoda rzucającego | zasięg 60 stóp, widoczność | `rolls: after the roll: Countercharm` | — |
| R51 | Moment of Prescience | nieudany własny test, trafienie | reakcja, miejsce 8+ | `moment-of-prescience` (rolls), `moment-of-prescience-hit` (defense) | okno | — | `effects: Moment of Prescience` | — |
| R52 | Dissonant Whispers | nieudany rzut obronny | reakcja celu | `flee` (movement) | licznik obowiązkowego ruchu | trasa, zamknięta droga | `movement: Dissonant Whispers` | — |
| R53 | Find Familiar | czar Touch | reakcja chowańca | `courierFor` (companions), karta postaci | karta postaci, własna tura, pole w formularzu czaru | zasięg 100 stóp, dotyk | `companions: Find Familiar stays`<br>`companions: A familiar delivers`<br>`companions: Wild Companion`<br>`e2e: chowaniec` | Formę spoza SRD MG wpisuje do bestiariusza |
| R54 | Pact of the Chain, Investment of the Chain Master, Pact of the Legion | akcja Atak, obrażenia chowańca | reakcja chowańca albo właściciela | `companion-attack` (companions), `familiar-shield` (reduce) | panel chowańca, okno | — | `companions: Pact of the Chain`<br>`companions: Investment of the Chain Master` | Karty Fel Impa i Slaad Tadpole wpisuje MG, bo nie ma ich w SRD |
| R55 | Dominate Beast, Person, Monster | reakcje kontrolowanego | dwie reakcje | `masterIn`, `order` (window), `dominate-order` (companions) | okno kontrolującego, pole rozkazu, rozkaz na karcie istoty | fakty nieznane kontrolującemu | `companions: Dominate: the caster orders`<br>`order: Dominate: the order of a player`<br>`order: Dominate: two people` | Karta potwora pozostaje u MG, więc gracz widzi nazwę reakcji bez liczb |
| R56 | Fount of Moonlight | po obrażeniach | reakcja | `fount-of-moonlight` (retaliate, lasting) | okno; +2k6 dolicza się samo | zasięg 60 stóp, widoczność | `effects: Fount of Moonlight`<br>`lasting: Fount of Moonlight` | Światło uwzględnia MG |
| R57 | Alustriel's Mooncloak | nieudany rzut obronny | reakcja, koniec czaru | `mooncloak-liberation` (rolls), `respite` (lasting) | okno, „Respite” w turze | cel Respite w aurze | `lasting: Mooncloak: Liberation`<br>`lasting: Fount of Moonlight` | Objętych aurą wybiera rzucający; wyjście z aury kończy efekt MG |
| R58 | Wall of Stone | udany rzut DEX | reakcja celu | `escape-wall` (mobility) | formularz MG, okno, licznik ruchu | kogo ściana otacza i czy istota wyszła | `movement: Wall of Stone` | — |
| R59 | Elminster's Effulgent Spheres | znane obrażenia | reakcja, kula | `absorb-energy` (reduce), `energy-blast` (lasting) | okno, „Energy Blast” w turze, licznik kul | — | `effects: Absorb Energy`<br>`lasting: Holy Star: cover` | — |
| R60 | Holy Star of Mystra | udany rzut obronny na czar | reakcja | `holy-star` (reach, lasting) | okno, pocisk w turze | parametry czaru zgłoszonego ręcznie | `lasting: Holy Star of Mystra turns`<br>`lasting: Holy Star: cover` | — |
| R61 | Power Word Heal | leczenie leżącego | reakcja celu | `stand-up` (mobility) | okno celu | — | `movement: Power Word Heal` | — |
| R62 | Homunculus Servant, Summon Construct | dostarczenie czaru, Berserk Lashing | reakcja istoty | `berserk-lashing`, `stony-lethargy`, `courierFor` (companions) | karta istoty, okno, pole w formularzu czaru | zasięg i dotyk; odległość od ducha | `companions: Summon Construct`<br>`companions: Clay`<br>`companions: Metal burns`<br>`companions: Homunculus Servant` | Klasy Artificer nie ma w aplikacji, więc homunkulusa przywołuje MG |
| R63 | Arcane Omens | nieudany rzut obronny | reakcja, użycie | `arcane-omens` (rolls) | okno z wyborem postaci | zasięg 30 stóp, widoczność | `rolls: after the roll: a hidden DC` | — |
| R64 | Transmuted Anatomy | nieudany CON | reakcja, użycie | `transmuted-anatomy` (rolls) | okno | — | `rolls: after the roll: feats` | Ułatwienie przeciw wymuszonej przemianie jest opisane na karcie i zaznacza je gracz |
| R65 | Survivor (atut) | inicjatywa, nieudany rzut obronny | reakcja, użycie | `steel-yourself` (rolls), inicjatywa (battle/turns) | okno; przerzut inicjatywy sam, z wpisem obu wyników | — | `effects: Steel Yourself`<br>`lasting: initiative: Survivor` | — |
| R66 | Call of the Void | obrażenia Voidwalkera | reakcja właściciela | `familiar-shield` (reduce), `companion-attack` (companions) | panel chowańca, okno | — | `companions: Call of the Void` | Kartę Voidwalkera wpisuje MG, bo nie ma jej w SRD |
| R67 | Falling into Water | spadanie do cieczy | reakcja | `fall-water` (falling) | MG: „Ogłoś spadanie” z cieczą; okno z lepszym testem | że poniżej jest ciecz | `damage: falling: Feather Fall` | — |
| R68 | Revivification | spadek do 0 PW | reakcja, użycie Szału | `revivification` (rescue) | okno, kolejność z Relentless Endurance | zasięg 30 stóp | `damage: Revivification` | — |
| R69 | Inspiring Movement, Agile Strikes | koniec tury wroga | reakcja, Bardic Inspiration | `inspiring-movement` (mobility) | okno, licznik ruchu, wybór chwili ciosu | odległość 5 stóp, widoczność, trasa | `movement: Inspiring Movement` | — |
| R70 | Combat Inspiration | trafienie | kość barda; reakcja przy obronie | `combat-inspiration-defense`, `combat-inspiration-offense` (defense), `bardic-inspiration` (rolls) | okno odbiorcy, szansa | — | `attack: Combat Inspiration`<br>`rolls: after the roll: feats` | — |
| R71 | Shadowy Dodge | przed rzutem ataku | reakcja | `shadowy-dodge` (before-roll), teleportacja (mobility) | okno przed kośćmi, pytanie o teleportację po ataku | miejsce teleportacji | `rolls: before the roll: Warding Flare` | — |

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

Nie ma limitu czasu na odpowiedź. Przy każdej poznanej reakcji gracz wybiera: pytaj, gdy pomoże (domyślnie), zawsze albo nigdy. „Zawsze” pokazuje także legalne użycie, które teraz nic nie zmieni.

Gdy ktoś może zareagować przed rzutem, atak najpierw się deklaruje, a kości padają dopiero po decyzjach. Gracz nie zobaczy ukrytego ST, KP ani kości potwora. Przy takim rzucie okno nie podaje szansy ani nie oznacza żadnej możliwości jako skutecznej. ST jest jawne tylko wtedy, gdy na pewno pochodzi od drużyny albo wprost z zasad. Gdy źródło opuściło walkę albo nie jest znane, ST widzi wyłącznie MG. Dwa wyjątki są celowe: dokładny wynik ataku w oknie Shield i nazwa czaru przy Counterspellu.

**Scena poza walką** otwiera te same okna bez inicjatywy i tur, na przykład dla upadku albo pułapki. Czary i zdolności z karty działają w niej normalnie i przechodzą przez te same okna: można na nie odpowiedzieć Counterspellem, a czar będący reakcją zużywa reakcję. Ile czasu mija, mówi MG. Zegar komputera nie ma znaczenia.

### Kiedy odpowiada Ready

| Wyzwalacz | Chwila reakcji |
|---|---|
| Przeciwnik atakuje sojusznika | po jednym ataku razem z jego obrażeniami albo po pudle, przed następnym atakiem tej samej akcji |
| Przeciwnik zaczyna rzucać czar | zanim czar zadziała, w tym samym oknie co Counterspell. Przerwany czar też się zaczął |
| Przeciwnik kończy rzucać czar | po rozliczeniu całego czaru. Przerwany czar się nie liczy |
| Przeciwnik wchodzi w zasięg | po odcinku ruchu, w którym to zgłoszono; potem ruch może trwać dalej. Kto wchodzi w zasięg w połowie drogi, dzieli ruch na dwa odcinki. Tak samo działa ruch z reakcji |
| Pojawia się przeciwnik | zaraz po dodaniu istoty |
| Własne słowa, drzwi | gdy ogłosi to MG albo potwierdzi zgłoszenie gracza |

Przygotowany czar uwolniony w odpowiedzi na rozpoczęcie innego czaru jest rozliczany pierwszy. Jeśli powali albo obezwładni rzucającego, jego czar nie dochodzi do skutku. Czar z kilkoma promieniami to jedno rzucanie, więc wyzwalacze dotyczą całości, a nie promienia.

### Odległości i widoczność

Odpowiedź MG jest pamiętana dla pary istot, dopóki obie stoją w miejscu. Tak samo działa informacja o całej scenie. Ruch, teleportacja, pchnięcie, przeciągnięcie, lot i upadek kończą ją tylko dla przemieszczonej istoty. Widoczność wygasa także po oślepieniu, niewidzialności, ukryciu albo pojawieniu się nieprzejrzystej chmury lub ściany; odległość wtedy zostaje. MG widzi listę istot, których informacja już nie obejmuje, i jednym przyciskiem podaje ją na nowo.

### Gdy sytuacja zmieni się przed odpowiedzią

Kod: `server/reactions`. Krok walki jest przeliczany od początku po każdej odpowiedzi, a zapisana zostaje walka sprzed kroku i lista odpowiedzi (`battle.flow`). Każda odpowiedź pamięta całą treść swojego pytania: kogo dotyczy, możliwości i ich wartości, premie, ST, koszt i szanse. Gdy cokolwiek z tego się zmieni, decyzja przepada i pytanie pada od nowa z wyjaśnieniem. Kości, które już padły, zostają: formularz je pokazuje, a serwer używa ich bez względu na to, co ktoś wpisze. Od pierwszej rzuconej kości działania nie można wycofać, a karty postaci uczestnika zmienić, dopóki trwa okno.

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

Całość wdrożono w [#110](https://github.com/DnD-RnR/DnD-RnR/pull/110).

## Wydajność

Pomiar z 1 stycznia 2027: cały kod Etapu 4 (`701251d`) i Etapu 5, ten sam skrypt i te same dane syntetyczne na emulatorze. 6 graczy, 3 serwery, opóźnienie bazy 100 ms, po 22 działania, po dwa przebiegi na wersję, na kodzie po wszystkich poprawkach (`2212184`). „Typowo” to mediana, „wolniej” to 95. percentyl; zakres obejmuje oba przebiegi.

| Pomiar | Etap 4 | Etap 5 |
|---|---|---|
| Działanie w walce, typowo | 267–268 ms | 265–267 ms |
| Działanie w walce, wolniej | 273–274 ms | 281–286 ms |
| Wszyscy widzą zmianę, typowo | 948–960 ms | 963–965 ms |
| Wszyscy widzą zmianę, wolniej | 974–976 ms | 979–999 ms |
| Odczyty / zapisy / transakcje na działanie | 19 / 3 / 1 | 19 / 3 / 1 |
| Zimny start serwera | 465–468 ms | 452–453 ms |
| Obliczenie ataku w pamięci | 3,1–3,2 ms | 5,8–6,0 ms |
| Obliczenie następnej tury w pamięci | 3,0–3,1 ms | 4,2–4,3 ms |
| Obliczenie odpowiedzi na pytanie | – | 3,9 ms |

Aplikacja nie odpytuje serwera w pętli. Pytanie dociera tym samym kanałem co inne zmiany walki, a odpowiedź jest osobnym działaniem.

### Ile pytań pada w walce

`node scripts/perf/reaction-questions.mjs` rozgrywa 20 walk po 5 rund. Ośmiu uczestników, a w drużynie czarodziejka, bard, Battle Master i kapłan światła, czyli postacie o wyjątkowo wielu reakcjach. Zwykła drużyna zobaczy mniej pytań.

| Na rundę | Wszyscy ruszają się w każdej turze | Nikt się nie rusza | Nikt się nie rusza, MG podał odległości |
|---|---|---|---|
| Decyzje o reakcji | 6,8 | 5,3 | 5,3 |
| Potwierdzenia MG | 2,0 | 1,1 | 0 |
| Kości po deklaracji | 1,3 | 1,5 | 1,5 |

Pierwsza kolumna to najgorszy przypadek. Informacja o całej scenie prawie wtedy nie pomaga (1,9 potwierdzenia), bo każdy ruch ją kończy. Kto powtórzy ją po ruchach jednym przyciskiem, nie dostaje pytań o odległości do następnego przemieszczenia.

## Znane luki

| Luka | Powód |
|---|---|
| Statystyki Fel Impa, Voidwalkera i Slaad Tadpole | Nie ma ich w SRD 5.2.1 ani na Wikidot. MG wpisuje kartę o tej nazwie do swojego bestiariusza, a przywołanie jej użyje |
| Homunculus Servant i Primal Companion | Klasy Artificer nie ma w aplikacji, a Primal Companion nie ma karty w SRD. Istotę dodaje i przekazuje graczowi MG |
| Odległości, trasy, kształty | Aplikacja nie ma mapy; potwierdza je MG |

## Źródła

Strony https://dnd2024.wikidot.com/ sprawdzone 31 grudnia 2026: Battle Master, Psi Warrior, Arcane Trickster, Soulknife, Hunter, Fey Wanderer, Gloom Stalker, Oath of Glory, Oath of Vengeance, World Tree, Zealot, Berserker, College of Lore, Valor, Glamour i Dance, Light Domain, War Domain, Circle of the Stars, Abjurer, Illusionist, Clockwork, Wild Magic, Archfey, Monk, atuty Sentinel, War Caster, Defensive Duelist, Polearm Master, Arcane Omens, Transmuted Anatomy, Survivor, Familiar Friend, Interception, Protection oraz lista inwokacji. Czary: `shared/spell-catalog.json`. Akcja Ready, ataki okazyjne i kolejność jednoczesnych efektów: SRD 5.2.1.
