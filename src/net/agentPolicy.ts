/** Browser support and an explicit API request are independent ways to opt in locally. */
export function loadAgentFor(
  enabled: boolean,
  requested: boolean,
  navigatorContext: unknown,
  documentContext: unknown
) {
  return enabled && (requested || !!navigatorContext || !!documentContext);
}
export function agentOrdersAllowed(online: boolean, consent: unknown) {
  return !online || consent === true;
}
