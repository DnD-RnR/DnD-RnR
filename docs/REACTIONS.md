# Reakcje: rejestr pokrycia

Zakres etapu 5 w zadaniu [#29](https://github.com/DnD-RnR/DnD-RnR/issues/29). Ustalenia R01–R71 zatwierdził Michał 31 grudnia 2026. Powiązania: zasoby klas [#30](https://github.com/DnD-RnR/DnD-RnR/issues/30), czary [#31](https://github.com/DnD-RnR/DnD-RnR/issues/31), atuty ogólne [#32](https://github.com/DnD-RnR/DnD-RnR/issues/32).

Rejestr odróżnia trzy zakresy:

- **automat**: serwer sam rozpoznaje wyzwalacz, liczy koszt i skutek,
- **MG**: serwer pilnuje kosztu i warunków, a skutek w świecie gry (miejsce, trasa, kształt) potwierdza MG,
- **ręcznie**: aplikacja przyjmuje zgłoszenie i pilnuje reakcji, a skutek opisuje MG.

## Stan przed etapem

Kod sprawdzony w wersji `701251d`. „Brak” oznacza brak mechaniki, nie brak wzmianki w opisie.

| ID | Zdolność | Moment | Koszt | Stan przed etapem | Zadanie |
|---|---|---|---|---|---|
| R01 | Counterspell | rzucanie czaru | reakcja, miejsce 3+ | osobny mechanizm, wyłączony | #29 |
| R02 | Shield | trafienie, Magic Missile | reakcja, miejsce 1+ | działa bez okna, wyłączony | #29 |
| R03 | Opportunity Attack | ruch z zasięgu | reakcja | potwierdza klient, wyłączony, brak dla potworów | #29 |
| R04 | Sentinel | trafienie innego celu, Disengage | reakcja | brak atutu | #29, #32 |
| R05 | War Caster | ruch z zasięgu | reakcja, czar | brak atutu | #29, #32 |
| R06 | Uncanny Dodge | trafienie | reakcja | brak | #29, #30 |
| R07 | Deflect Attacks, Deflect Energy | trafienie | reakcja, opcjonalnie 1 Focus | brak | #29, #30 |
| R08 | Slow Fall | spadanie | reakcja | brak | #29, #30 |
| R09 | Feather Fall | spadanie | reakcja, miejsce 1+ | działa bez okna, wyłączony | #29 |
| R10 | Protection | przed rzutem ataku | reakcja | bez warunku położenia, wyłączony | #29 |
| R11 | Interception | trafienie | reakcja | tylko wybór stylu | #29 |
| R12 | Hellish Rebuke | po obrażeniach | reakcja, miejsce 1+ | działa bez okna, wyłączony | #29 |
| R13 | Absorb Elements | — | — | **wyłączony z zakresu**: czaru nie ma w katalogu i nie zostanie dodany | — |
| R14 | Backlash | znane obrażenia | reakcja, miejsce 4+ | opis | #29, #31 |
| R15 | Cutting Words | trafienie, test, obrażenia | reakcja, Bardic Inspiration | działa bez okna, wyłączony | #29 |
| R16 | Countercharm | nieudany rzut obronny | reakcja | działa bez okna, wyłączony | #29 |
| R17 | Riposte | pudło | reakcja, kość przewagi | brak manewrów | #29, #30 |
| R18 | Parry | znane obrażenia wręcz | reakcja, kość przewagi | brak manewrów | #29, #30 |
| R19 | Maneuvering Attack | własne trafienie | kość przewagi; reakcja sojusznika | brak manewrów | #29, #30 |
| R20 | Commander's Strike | własna akcja Atak | kość przewagi; reakcja sojusznika | brak manewrów | #29, #30 |
| R21 | Ready | akcja we własnej turze | akcja, potem reakcja | brak | #29 |
| R22 | Warding Flare, Improved Warding Flare | przed rzutem ataku | reakcja, użycie | brak | #29, #30 |
| R23 | Guided Strike, War God's Blessing | pudło | Channel Divinity; reakcja przy cudzym ataku | brak | #29, #30 |
| R24 | Retaliation | po obrażeniach | reakcja | działa bez okna, wyłączony | #29 |
| R25 | Branches of the Tree | początek tury | reakcja | działa bez okna, wyłączony | #29 |
| R26 | Defensive Duelist | trafienie wręcz | reakcja | brak atutu | #29, #32 |
| R27 | Reactive Strike (Polearm Master) | wejście w zasięg | reakcja | brak atutu | #29, #32 |
| R28 | Stone's Endurance | znane obrażenia | reakcja, użycie | działa bez okna, wyłączony | #29 |
| R29 | Storm's Thunder | po obrażeniach | reakcja, użycie | działa bez okna, wyłączony | #29 |
| R30 | Protective Field | znane obrażenia | reakcja, kość psi | działa bez okna, wyłączony | #29 |
| R31 | Spell Thief | czar obejmujący postać | reakcja | brak | #29, #30 |
| R32 | Superior Hunter's Defense | znane obrażenia | reakcja | brak | #29, #30 |
| R33 | Beguiling Twist | udany rzut obronny | reakcja | brak | #29, #30 |
| R34 | Mantle of Inspiration | akcja dodatkowa barda | Bardic Inspiration; reakcje sojuszników | brak | #29, #30 |
| R35 | Projected Ward | znane obrażenia | reakcja, Arcane Ward | brak | #29, #30 |
| R36 | Illusory Self | trafienie | reakcja, użycie | brak | #29, #30 |
| R37 | Bend Luck | wynik k20 | reakcja, 1 Sorcery Point | brak | #29, #30 |
| R38 | Restore Balance | przed rzutem k20 | reakcja, użycie | brak | #29, #30 |
| R39 | Misty Escape | po obrażeniach | reakcja, użycie albo miejsce | brak | #29, #30 |
| R40 | Beguiling Defenses | trafienie | reakcja, użycie | brak | #29, #30 |
| R41 | Glorious Defense | trafienie | reakcja, użycie | brak | #29, #30 |
| R42 | Living Legend | nieudany rzut obronny | reakcja | brak | #29, #30 |
| R43 | Soul of Vengeance | atak istoty pod przysięgą | reakcja | brak | #29, #30 |
| R44 | Relentless Avenger | trafiony atak okazyjny | — | brak | #29, #30 |
| R45 | Cosmic Omen | przed rzutem k20 | reakcja, użycie | brak | #29, #30 |
| R46 | Entropic Embrace | dwie jednakowe kości | reakcja, miejsce 1+ | opis | #29, #31 |
| R47 | Guided Prayer | Bloodied po obrażeniach | reakcja, miejsce 3+ | opis | #29, #31 |
| R48 | Divine Shield | znane obrażenia | reakcja, miejsce 4+ | opis | #29, #31 |
| R49 | Time Dilation | znane obrażenia | reakcja, miejsce 4+ | opis | #29, #31 |
| R50 | Reweave Fate | nieudany test k20 | reakcja, miejsce 7+ | opis | #29, #31 |
| R51 | Moment of Prescience | nieudany własny test, trafienie | reakcja, miejsce 8+ | opis | #29, #31 |
| R52 | Dissonant Whispers | nieudany rzut obronny | reakcja celu | zużywa reakcję bez ruchu, wyłączony | #29 |
| R53 | Find Familiar | czar Touch | reakcja chowańca | opis | #29, #31 |
| R54 | Pact of the Chain, Investment, Pact of the Legion | akcja Atak, obrażenia chowańca | reakcja chowańca albo właściciela | opis | #29, #31 |
| R55 | Dominate Beast, Person, Monster | reakcje kontrolowanego | dwie reakcje | opis | #29, #31 |
| R56 | Fount of Moonlight | po obrażeniach | reakcja | opis | #29, #31 |
| R57 | Alustriel's Mooncloak | nieudany rzut obronny | reakcja, koniec czaru | opis | #29, #31 |
| R58 | Wall of Stone | udany rzut DEX | reakcja celu | opis | #29, #31 |
| R59 | Elminster's Effulgent Spheres | znane obrażenia | reakcja, kula | opis | #29, #31 |
| R60 | Holy Star of Mystra | udany rzut obronny na czar | reakcja | opis | #29, #31 |
| R61 | Power Word Heal | leczenie leżącego | reakcja celu | leczenie bez wstania | #29 |
| R62 | Homunculus Servant, Summon Construct | dostarczenie czaru, Berserk Lashing | reakcja istoty | opis | #29, #31 |
| R63 | Arcane Omens | nieudany rzut obronny | reakcja, użycie | opis | #29 |
| R64 | Transmuted Anatomy | nieudany CON | reakcja, użycie | opis | #29 |
| R65 | Survivor (atut) | inicjatywa, nieudany rzut obronny | reakcja, użycie | opis | #29 |
| R66 | Call of the Void | obrażenia Voidwalkera | reakcja właściciela | opis | #29, #31 |
| R67 | Falling into Water | spadanie do cieczy | reakcja | działa bez okna, wyłączony | #29 |
| R68 | Revivification | spadek do 0 PW | reakcja, użycie Szału | trzeba zgłosić przed obrażeniami, wyłączony | #29 |
| R69 | Inspiring Movement, Agile Strikes | koniec tury wroga | reakcja, Bardic Inspiration | brak | #29, #30 |
| R70 | Combat Inspiration | trafienie | kość barda; reakcja przy obronie | brak | #29, #30 |
| R71 | Shadowy Dodge | przed rzutem ataku | reakcja | brak | #29, #30 |

## Dodatkowo znalezione

Przejrzano 525 czarów, 12 klas, 48 podklas, 24 atuty Origin, 12 atutów epickich, inwokacje, 10 gatunków i 330 kart potworów.

| Zdolność | Znalezisko | Proponowane ujęcie |
|---|---|---|
| Reakcje 25 kart potworów | Parry (8 kart), Protective Magic (3), Split (2), Ink Cloud (2) i 10 pojedynczych | Parry, Riposte kapitana piratów, Protection strażnika, Burst of Ingenuity, Deflect Missile i Protective Magic we wspólnym silniku; pozostałe zgłasza i rozlicza MG |
| Peerless Skill (Lore 14+) | Reakcja przy własnym nieudanym teście lub ataku. Kość wraca, gdy test nadal nieudany | Wspólny silnik; dziś działa bez kosztu reakcji |
| Homunculus Servant | Czar tylko dla Artificera, którego nie ma w aplikacji | Nikt nie może go legalnie rzucić. Istota i dostarczanie czaru korzystają z tej samej warstwy co chowaniec |
| Warding Maneuver, Battle Shout, Demoralizing Shout, Heroic Leap, Mortal Strike | Manewry Battle Mastera z dodatku World of Warcraft | Lista w #30; Warding Maneuver używa reakcji |
| Bastion of Law, Boon of Fate, Peerless Aim, Fanatical Focus, Lucky | Zmieniają to samo zdarzenie, ale nie kosztują reakcji | Bez kosztu reakcji |
| Psychic Blades (Soulknife) | Źródło 2024 pozwala użyć ostrza w ataku okazyjnym | Broń do wyboru w R03 |

## Źródła

Strony https://dnd2024.wikidot.com/ sprawdzone 31 grudnia 2026: Battle Master, Psi Warrior, Arcane Trickster, Soulknife, Hunter, Fey Wanderer, Gloom Stalker, Oath of Glory, Oath of Vengeance, World Tree, Zealot, Berserker, College of Lore, Valor, Glamour i Dance, Light Domain, War Domain, Circle of the Stars, Abjurer, Illusionist, Clockwork, Wild Magic, Archfey, Monk, atuty Sentinel, War Caster, Defensive Duelist, Polearm Master, Arcane Omens, Transmuted Anatomy, Survivor, Familiar Friend, Interception, Protection oraz lista inwokacji. Czary: `shared/spell-catalog.json`. Akcja Ready, ataki okazyjne i kolejność jednoczesnych efektów: SRD 5.2.1.

Wikidot nie podaje statystyk Fel Impa ani Voidwalkera. Ich karty wymagają danych od Michała albo wpisania przez MG.
