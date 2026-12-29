// A refusal the user can understand and act on. Its message is shown as is.
// Every other exception is a defect or an outage: it is logged and never shown.
export class RuleError extends Error {
  constructor(message) { super(message); this.name = 'RuleError'; }
}

export const check = (ok, message) => { if (!ok) throw new RuleError(message); };

// Use inside catch: returns the message for the user or passes a failure on.
export function ruleMessage(error) {
  if (error instanceof RuleError) return error.message;
  throw error;
}
