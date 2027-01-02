# Zasady domowe RnR

Homebrew i Unearthed Arcana nie są częścią zasad aplikacji, dopóki Michał ich nie zatwierdzi ([kto decyduje](../AGENTS.md#kto-decyduje)). Data i osoba zatwierdzająca trafiają do tabeli, a mechanika dostaje status HOMEBREW w [RULES_COMPLIANCE.md](RULES_COMPLIANCE.md).

## Decyzje z 30 grudnia 2026

Zatwierdzili je obaj współtwórcy, Michał i Radek. Zgodę Radka przekazał Michał 30 grudnia 2026. Dotyczy ona DEC-01, DEC-02, DEC-03, INT-01 i INT-02.

| ID | Zasada | Różnica względem D&D 2024 | Zakres | Issue |
|---|---|---|---|---|
| DEC-01 | Długi odpoczynek może wymagać jednej racji na postać | SRD nie wiąże odpoczynku z jedzeniem | Ustawienie kampanii, zmienia je MG. Nowe kampanie: wyłączone. Istniejące: włączone, jak dotychczas | [#19](https://github.com/DnD-RnR/DnD-RnR/issues/19) |

Przerwa 16 godzin między długimi odpoczynkami jest zasadą SRD, nie zasadą domową. Potwierdza ją MG; aplikacja nie prowadzi zegara świata gry.

## Przyjęte interpretacje

Tu trafiają miejsca, w których tekst zasad da się czytać na dwa sposoby.

| ID | Interpretacja | Uzasadnienie | Decyzja |
|---|---|---|---|
| DEC-03 | Wynik z rozszerzonego zakresu Championa (19–20, od 15. poziomu 18–20) jest trafieniem krytycznym i trafia niezależnie od KP celu | Cecha mówi, że taki rzut „jest trafieniem krytycznym”. Węższe czytanie daje automatyczne trafienie tylko naturalnej 20 | Michał i Radek, 30.12.2026, [#25](https://github.com/DnD-RnR/DnD-RnR/issues/25) |
| INT-01 | Przy kolejnym przerwaniu długiego odpoczynku godzina potrzebna do korzyści krótkiego liczy się od poprzedniego przerwania | Zasady mówią o godzinie odpoczynku przed przerwaniem. Liczenie od początku dawałoby korzyści krótkiego odpoczynku po każdej chwili snu | Michał i Radek, 30.12.2026, [#20](https://github.com/DnD-RnR/DnD-RnR/issues/20) |
| INT-02 | Pieśń atutu Musician jest dostępna po ukończonym odpoczynku, a nie po przerwanym długim, który dał korzyści krótkiego. Instrument musi być w ekwipunku grającej postaci | Atut działa „przy ukończeniu” odpoczynku, a przerwany nie jest ukończony. Gra wymaga instrumentu, więc aplikacja sprawdza ekwipunek | Michał i Radek, 30.12.2026, [#81](https://github.com/DnD-RnR/DnD-RnR/issues/81) |

### Reakcje, etap 5

Zatwierdził je Michał 31 grudnia 2026 razem ze specyfikacją etapu 5 ([#29](https://github.com/DnD-RnR/DnD-RnR/issues/29)). REA-11, REA-12 i REA-16 mają brzmienie ustalone po dwóch niezależnych audytach, przyjęte 1 stycznia 2027. REA-18, REA-19 i REA-20 Michał zaakceptował 1 stycznia 2027, po trzecim audycie. Rodzaj odróżnia interpretację niejasnego tekstu od automatyzacji, która zasady nie zmienia.

| ID | Ustalenie | Rodzaj | Uzasadnienie |
|---|---|---|---|
| REA-01 | Deflect Attacks: przekierowane obrażenia mają główny typ pierwotnego ataku, czyli ten o największej wartości, a przy remisie typ broni | interpretacja | Źródło nie mówi, który z kilku typów wybrać |
| REA-02 | Parry można użyć także przeciw obrażeniom Graze | interpretacja | Zasada mówi o obrażeniach od ataku wręcz, nie o trafieniu |
| REA-03 | Superior Hunter's Defense daje odporność na wszystkie typy obrażeń danego zdarzenia, do końca bieżącej tury | interpretacja | Zasada nie rozstrzyga obrażeń mieszanych |
| REA-04 | Reactive Strike (Polearm Master) działa także wtedy, gdy istota znajdzie się w zasięgu przez teleportację albo przemieszczenie wbrew woli | interpretacja | Zasada mówi o wejściu w zasięg i nie wymaga własnego ruchu |
| REA-05 | Spell Thief liczy krąg, z którego czar naprawdę rzucono | interpretacja | Zasada podaje warunek poziomu czaru, a wyższe miejsce go podnosi |
| REA-06 | Time Dilation: późniejsza utrata PW nie jest obrażeniami. Nie chronią przed nią tymczasowe PW ani odporność i nie wywołuje reakcji | interpretacja | Czar mówi o utracie PW |
| REA-07 | Odporność z ostatniej kuli Elminster's Effulgent Spheres trwa do początku następnej tury, choć sam czar już się skończył | interpretacja | Odporność ma własny czas trwania |
| REA-08 | Holy Star of Mystra: odbicie kieruje cały czar w rzucającego, który rzuca obronnie przeciw własnemu ST. Odbijający nie otrzymuje nawet połowy obrażeń | interpretacja | Zasada nie opisuje skutku dla odbijającego |
| REA-09 | Revivification można użyć na sobie | interpretacja | Barbarzyńca jest istotą w zasięgu 30 stóp |
| REA-10 | Agile Strikes przy Inspiring Movement: bard wybiera cios przed ruchem, w jego trakcie albo po nim | interpretacja | Źródło nie ustala kolejności |
| REA-11 | Magic Missile: wszystkie pociski w jedną istotę to jedno zdarzenie obrażeń i jeden rzut na koncentrację, liczony od sumy obrażeń tej istoty | interpretacja | Pociski uderzają jednocześnie. Formularz czaru mówi o tym wprost |
| REA-12 | Tortoise Shell: własna teleportacja akcją, akcją dodatkową albo reakcją zmniejsza premię do KP. Przemieszczenie wbrew woli jej nie zmniejsza | treść czaru po erracie | Errata z 13.08.2026 w artykule [D&D Beyond's August Drop: Sewers and Treasures](https://www.dndbeyond.com/posts/2222-d-d-beyonds-august-drop-sewers-and-treasures): premia trwa, dopóki żółw pozostaje na miejscu, a zmniejsza ją ruch własną akcją, akcją dodatkową, reakcją albo zwykłym ruchem |
| REA-17 | Stone's Endurance i inne redukcje dzielą się między typy obrażeń tak, żeby cel stracił najmniej PW | automatyzacja | Zasada nie ustala podziału, a gracz wybrałby to samo |
| REA-13 | Survivor sam przerzuca jeden raz kość 9 lub niższą, a nowy wynik losuje serwer | automatyzacja | Zasada pozwala przerzucić, ale nie nakazuje. Michał wybrał przerzut bez pytania |
| REA-14 | Najtańsza skuteczna możliwość jest zaznaczona, a nieskuteczne reakcje nie są proponowane | automatyzacja | Nadal można ich użyć ręcznie |
| REA-15 | Losowy cel przy Confusion wskazuje MG | automatyzacja | Aplikacja nie zna położenia istot |
| REA-16 | Scena poza walką: ile czasu mija, mówi MG (od 6 sekund do 24 godzin), a reakcje wtedy wracają. Czary i zdolności z karty działają normalnie i można na nie reagować | automatyzacja | Poza walką nie ma tur, a zegar komputera nie jest czasem gry |
| REA-18 | Ready odpowiada zaraz po zakończeniu wyzwalacza. Atak na sojusznika to jeden atak z obrażeniami, nie cały Multiattack. Rozpoczęcie i zakończenie rzucania czaru to dwa osobne wyzwalacze. Ruch to jeden zgłoszony odcinek | interpretacja | SRD: reakcja następuje zaraz po wyzwalaczu. Szczegóły: [REACTIONS.md](REACTIONS.md#kiedy-odpowiada-ready) |
| REA-19 | MG może podać, że wszyscy się teraz widzą i stoją w określonej odległości. To opis chwili: przestaje dotyczyć istoty, która się przemieściła, a widoczność także po zmianie stanu albo zasłony. Nowej istoty nie obejmuje | automatyzacja | Mniej pytań bez zgadywania położenia. To, co się nie zmieniło, nie jest potwierdzane ponownie |
| REA-20 | Gdy Ready na rozpoczęcie czaru powali albo obezwładni rzucającego, czar nie dochodzi do skutku, a miejsce na czar zostaje | interpretacja | Zasady nie opisują tego przypadku. Przyjęto to samo co przy Counterspellu, który przerywa rzucanie i nie zabiera miejsca |

DEC-02 (ogłuszanie atakiem wręcz) wdrożono zgodnie ze SRD 5.2.1, więc nie jest zasadą domową.

## Przemiany: Polymorph

Zatwierdził: Michał, 1.01.2027, z doprecyzowaniami. Etap 5B.1 ([#114](https://github.com/DnD-RnR/DnD-RnR/issues/114)).

| ID | Zasada | Rodzaj | Uzasadnienie |
|---|---|---|---|
| FORM-01 | Pod Polymorph nie działają zdolności klasy i gatunku, atuty ani korzyści z ekwipunku. Zostają PW, Kości Wytrzymałości, typ istoty, charakter i Heroiczna Inspiracja | interpretacja | Czar zastępuje statystyki kartą bestii i wymienia tylko to, co zostaje |
| FORM-02 | Premie Szału są zawieszone, ale jego czas płynie. Podtrzymuje go atak bestii na wroga albo wymuszony na wrogu rzut obronny. Akcja dodatkowa, która przedłuża Szał, należy do klasy, więc w przemianie jej nie ma. Obezwładnienie i 0 PW kończą Szał także wtedy. Tak samo płynie czas innych zdolności, na przykład skrzydeł gatunku | interpretacja | Czar nie kończy trwających efektów, a tylko odbiera korzyści |
| FORM-03 | Po Polymorph druid wraca do Wild Shape, jeśli ta przemiana nadal trwa. Wild Shape, które w tym czasie się skończyło, nie wraca | interpretacja | Wild Shape ma własny czas trwania |
| FORM-04 | Zostaje większa pula tymczasowych PW, a aplikacja zapisuje jej źródło. Pule nigdy się nie sumują. Razem z czarem znika tylko pula, którą dał ten czar. Gdy po wycofaniu wersji aplikacji nie wiadomo, skąd pula pochodzi, zostaje | interpretacja | Tymczasowe PW się nie sumują, a o końcu puli decyduje jej źródło, nie liczba |
| FORM-05 | Czar rzucony przed przemianą działa dalej, jeśli nie trzeba go rzucać ponownie, mówić ani robić czegoś, na co nie pozwala ciało bestii. MG potwierdza to raz dla czaru i postaci. Bez pytania działają Hex, rozkazy Dominate i więź z chowańcem, bo nie wymagają głosu ani rąk | interpretacja | Czar już trwa, a bestia nie może tylko mówić i rzucać czarów |

## Obecne zachowania wymagające decyzji

Zachowania aplikacji, których nikt nie potwierdził jako celowej zasady domowej. Obecnie lista jest pusta.

INIT-01 (remisy inicjatywy) wdrożono zgodnie ze SRD 5.2 decyzją Michała z 31.12.2026, więc nie jest zasadą domową. Zob. [#98](https://github.com/DnD-RnR/DnD-RnR/issues/98).

## Szablon wpisu

| ID | Zasada | Różnica względem D&D 2024 | Zakres (cała aplikacja / kampania) | Zatwierdzili i data | Issue |
|---|---|---|---|---|---|
