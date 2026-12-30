/**
 * Plain sentences, for the screen, that say why no AI model is used and what to do about it. The screens
 * translate them (the Arabic is in the catalogue).
 */

/** Turns a resolver's technical reason into a sentence for the screen (translated there). */
export function friendlyModelReason(reason: string, hadKey: boolean): string {
  if (/AI_ALLOW_EXTERNAL_INFERENCE/.test(reason)) return 'External AI is switched off on this server. Remove AI_ALLOW_EXTERNAL_INFERENCE=false from the .env file and restart BidForge.';
  if (/Saudi Arabia only/.test(reason)) return 'This workspace keeps its data in Saudi Arabia only, so external AI is not used. An admin can change Data location in Administration.';
  if (/notice about sending data outside Saudi Arabia/.test(reason)) return 'External AI waits for an admin to confirm the notice about sending data outside Saudi Arabia. An admin reads the notice beside the box on the AI dashboard and presses Save choices.';
  if (/not allowed for this workspace/.test(reason)) return 'External AI is not allowed for this workspace yet. An admin ticks the box on the AI dashboard.';
  if (/egress/.test(reason)) return 'The provider is blocked by this server’s network rules.';
  return hadKey ? 'The key cannot be used with the current settings.' : 'No AI key is set for this agent.';
}
