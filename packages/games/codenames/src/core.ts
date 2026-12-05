export {
  applyAction,
  CodenamesRuleError,
  createGame,
  expireTurn,
  getEditGraceRemainingMs,
  getEndTurnTimer,
  getPickTimers,
  getRemainingCounts,
  getRemainingTimerMs,
  hasClueCharacterSpam,
  hasPendingDispute,
  isClueDisputable,
  isGamePaused,
  isTimerPaused,
  isValidClue,
  normalizeBoardLayout,
  normalizeClueText,
  normalizeTimerConfig,
  reshuffleWords,
  skipTurn,
  wordLengthWithoutStress,
} from './core/engine';
export { codenamesManifest } from './core/manifest';
export { projectState } from './core/projector';
export { mulberry32, shuffled } from './core/prng';
export { DEFAULT_WORDS } from './core/words';
export {
  DEFAULT_PACK_SLUG,
  DEFAULT_PACK_SLUGS,
  DEFAULT_WORD_PACK,
  getWordPack,
  loadWordPacks,
  validateWordPack,
  WORD_CATEGORIES,
  WORD_CLUSTERS,
} from './core/word-packs';
export type { CluekeysWord, WordCategory, WordCluster, WordPack } from './core/word-packs';
export {
  boardTelemetry,
  generateBoard,
  GENERATOR_BOARD_SIZE,
  pushRecentNorms,
  RECENT_NORMS_LIMIT,
  ROLE_LAYOUT,
} from './core/generator';
export type {
  BoardCell,
  BoardTelemetry,
  CardRole as GeneratorCardRole,
  GenerateBoardInput,
  GenerateBoardOutput,
  GenerationMode,
  TeamId as GeneratorTeamId,
} from './core/generator';
export { hyphenateText, sanitizeWord } from './core/hyphenate';
export {
  CARD_LAYOUT,
  CLUE_EDIT_GRACE_MS,
  DEFAULT_TIMER_CONFIG,
  DISPUTE_TIMEOUT_MS,
  KIND_LABELS,
  MAX_BOARD_WORD_LENGTH,
  MAX_CLUE_LENGTH,
  OPPONENT_PING_COOLDOWN_MS,
  OTHER_TEAM,
  PICK_FILL_MS,
  RECENT_PING_TTL_MS,
  TEAM_LABELS,
  TIMER_GRACE_MS,
} from './core/constants';
export type * from './core/types';
