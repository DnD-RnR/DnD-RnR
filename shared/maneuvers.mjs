import { subclassLevel } from './class-levels.mjs';
// Maneuvers of the Battle Master. Descriptions are our own; the rules are on
// https://dnd2024.wikidot.com/fighter:battle-master
export const maneuvers = [
  { id: 'ambush', name: 'Ambush', when: 'check', text: 'Dodaj kość do testu DEX (Stealth) albo do inicjatywy.' },
  { id: 'bait-and-switch', name: 'Bait and Switch', when: 'turn', text: 'Za 5 stóp ruchu zamień się miejscami z chętną istotą obok; ty albo ona dostaje kość do KP do początku twojej następnej tury.' },
  { id: 'commanders-strike', name: 'Commander’s Strike', when: 'attack', text: 'Oddaj jeden atak akcji Atak; sojusznik atakuje swoją reakcją i dodaje kość do obrażeń.' },
  { id: 'commanding-presence', name: 'Commanding Presence', when: 'check', text: 'Dodaj kość do testu CHA (Intimidation, Performance, Persuasion).' },
  { id: 'disarming-attack', name: 'Disarming Attack', when: 'hit', text: 'Kość do obrażeń; po nieudanym STR cel upuszcza wybrany przedmiot.' },
  { id: 'distracting-strike', name: 'Distracting Strike', when: 'hit', text: 'Kość do obrażeń; następny atak kogoś innego przeciw celowi ma ułatwienie.' },
  { id: 'evasive-footwork', name: 'Evasive Footwork', when: 'bonus', text: 'Akcja dodatkowa: Wycofanie (Disengage) i kość do KP do początku następnej tury.' },
  { id: 'feinting-attack', name: 'Feinting Attack', when: 'bonus', text: 'Akcja dodatkowa: ułatwienie następnego ataku na istotę obok i kość do jego obrażeń.' },
  { id: 'goading-attack', name: 'Goading Attack', when: 'hit', text: 'Kość do obrażeń; po nieudanym WIS cel ma utrudnienie ataków na innych do końca twojej następnej tury.' },
  { id: 'lunging-attack', name: 'Lunging Attack', when: 'bonus', text: 'Akcja dodatkowa: Zryw (Dash); po ruchu wprost do celu kość do obrażeń trafienia wręcz.' },
  { id: 'maneuvering-attack', name: 'Maneuvering Attack', when: 'hit', text: 'Kość do obrażeń; sojusznik może reakcją przejść połowę szybkości bez ataku okazyjnego celu.' },
  { id: 'menacing-attack', name: 'Menacing Attack', when: 'hit', text: 'Kość do obrażeń; po nieudanym WIS cel jest Frightened do końca twojej następnej tury.' },
  { id: 'parry', name: 'Parry', when: 'reaction', text: 'Reakcja: obrażenia ataku wręcz mniejsze o kość i modyfikator STR albo DEX.' },
  { id: 'precision-attack', name: 'Precision Attack', when: 'miss', text: 'Dodaj kość do nietrafionego ataku.' },
  { id: 'pushing-attack', name: 'Pushing Attack', when: 'hit', text: 'Kość do obrażeń; po nieudanym STR cel najwyżej Large jest odepchnięty do 15 stóp.' },
  { id: 'rally', name: 'Rally', when: 'bonus', text: 'Akcja dodatkowa: sojusznik do 30 stóp dostaje tymczasowe PW równe kości i połowie poziomu wojownika.' },
  { id: 'riposte', name: 'Riposte', when: 'reaction', text: 'Reakcja po pudle przeciwnika: atak wręcz z kością do obrażeń.' },
  { id: 'sweeping-attack', name: 'Sweeping Attack', when: 'hit', text: 'Po trafieniu wręcz druga istota obok celu otrzymuje obrażenia równe kości, jeśli ten rzut trafiłby także ją.' },
  { id: 'tactical-assessment', name: 'Tactical Assessment', when: 'check', text: 'Dodaj kość do testu INT (History, Investigation) albo WIS (Insight).' },
  { id: 'trip-attack', name: 'Trip Attack', when: 'hit', text: 'Kość do obrażeń; po nieudanym STR cel najwyżej Large jest Prone.' },
  { id: 'battle-shout', name: 'Battle Shout (WoW)', when: 'bonus', text: 'Akcja dodatkowa: sojusznicy do 30 stóp dodają wynik kości do obrażeń najbliższego trafienia wręcz.' },
  { id: 'demoralizing-shout', name: 'Demoralizing Shout (WoW)', when: 'bonus', text: 'Akcja dodatkowa: wrogowie do 30 stóp odejmują wynik kości od obrażeń najbliższego trafienia wręcz w kogoś innego niż ty.' },
  { id: 'heroic-leap', name: 'Heroic Leap (WoW)', when: 'bonus', text: 'Akcja dodatkowa: skok na odległość równą Sile; istoty obok miejsca lądowania rzucają na STR, obrażenia obuchowe równe kości albo ich połowa.' },
  { id: 'mortal-strike', name: 'Mortal Strike (WoW)', when: 'hit', text: 'Kość do obrażeń; cel nie odzyskuje PW do końca twojej następnej tury.' },
  { id: 'warding-maneuver', name: 'Warding Maneuver (WoW)', when: 'reaction', text: 'Reakcja z bronią białą albo tarczą: kość do KP trafionej istoty obok; jeśli atak nadal trafia, odporność na jego obrażenia.' },
];
export const maneuverById = new Map(maneuvers.map(entry => [entry.id, entry]));
export const isBattleMaster = character => subclassLevel(character, 'Battle Master') >= 3;
export function maneuverCount(character) {
  const level = subclassLevel(character, 'Battle Master');
  return !level ? 0 : level >= 15 ? 9 : level >= 10 ? 7 : level >= 7 ? 5 : 3;
}
