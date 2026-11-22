export const MAX_ITEM_QUANTITY = 9999;
export const MAX_EQUIPMENT_GRANTS = 450;
export const RATION_UNITS_PER_RATION = 1000;

const rationFormat = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 3 });
export const formatRationUnits = units => rationFormat.format(units / RATION_UNITS_PER_RATION);

export function formatItemQuantity({ quantity, quantityUnit }) {
  return quantityUnit ? `${quantity} ${quantityUnit}` : `×${quantity}`;
}

export function splitGold(gold, recipientCount) {
  if (recipientCount === 0) return [];
  const share = Math.floor(gold / recipientCount);
  const remainder = gold % recipientCount;
  return Array.from({ length: recipientCount }, (_, index) => share + Number(index < remainder));
}
