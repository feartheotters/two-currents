/* ================================================================== */
/*  Content-level config. config.content.heat picks which prose        */
/*  variant a scene renders. The saved copy lives in state.config;     */
/*  applyConfig keeps this live object in step with it.                */
/* ================================================================== */

import { renderProse, resolveVariant } from '../data/prose';
import type { GameState, Heat } from './types';

/** The levels the settings screen offers. 'explicit' works but is not offered yet: it has no lines of its own. */
export const HEAT_LEVELS: readonly Heat[] = ['plain', 'warm'];

interface ContentConfig {
  heat: Heat;
  /** The prose id to render for a base id at a heat level (default: the current level). */
  variantOf(proseId: string, heat?: Heat): string;
}

export const config: { content: ContentConfig } = {
  content: {
    heat: 'plain',
    variantOf(proseId, heat = config.content.heat) {
      return resolveVariant(proseId, heat);
    },
  },
};

export function applyConfig(saved: GameState['config']): void {
  config.content.heat = saved.content.heat;
}

/** Prose at the current heat level, with {tokens} filled in. */
export function narrate(proseId: string, vars: Record<string, string> = {}): string {
  return renderProse(proseId, vars, config.content.heat);
}
