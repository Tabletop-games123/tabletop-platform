import './react/standalone.css';
import './react/styles.css';

export { CodenamesArena, DEFAULT_CODENAMES_LABELS } from './react/CodenamesArena';
export type { CodenamesArenaProps, CodenamesLabels } from './react/CodenamesArena';

export {
  applyAction,
  CodenamesRuleError,
  createGame,
  DEFAULT_CLUE_DURATION_MS,
  DEFAULT_GUESS_DURATION_MS,
  expireTurn,
  isValidClue,
  TIMER_GRACE_MS,
} from './core/engine';
export { codenamesManifest } from './core/manifest';
export { projectState } from './core/projector';
export { mulberry32, shuffled } from './core/prng';
export { DEFAULT_WORDS } from './core/words';
export { KIND_LABELS, OTHER_TEAM, TEAM_LABELS } from './core/constants';
export type * from './core/types';
