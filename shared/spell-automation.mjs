import known from './spell-automation.json' with { type: 'json' };

// How much of a spell the application settles in a battle. "auto": everything that
// has a rule. "partial": dice and effects, while the GM adds what the note of the
// spell names. "described": the resource, the time and concentration; the GM does
// the rest from the description. Which table stands where, who is in range and who
// sees whom is always said by the people at the table, so it does not count.
const levels = new Map(Object.entries(known).flatMap(([level, ids]) => ids.map(id => [id, level])));
export const spellAutomation = id => levels.get(id) ?? 'described';
export const automationLabels = { auto: 'automatyczny', partial: 'częściowo automatyczny', described: 'opisowy' };
export const automationHelp = {
  auto: 'Aplikacja rozlicza rzuty, obrażenia i trwające efekty tego czaru.',
  partial: 'Aplikacja rozlicza rzuty i obrażenia. Resztę, wymienioną w uwadze do czaru, rozstrzyga MG.',
  described: 'Aplikacja pobiera koszt oraz pilnuje czasu i koncentracji. Efekty rozstrzyga MG według opisu.',
};
export const automationLabel = id => automationLabels[spellAutomation(id)];
