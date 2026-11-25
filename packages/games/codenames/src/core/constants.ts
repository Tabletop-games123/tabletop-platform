import type { CardKind, Team } from './types';

export const OTHER_TEAM: Record<Team, Team> = {
  red: 'blue',
  blue: 'red',
};

export const TEAM_LABELS: Record<Team, string> = {
  red: 'Красные',
  blue: 'Синие',
};

export const KIND_LABELS: Record<CardKind, string> = {
  red: 'Красный агент',
  blue: 'Синий агент',
  neutral: 'Мирный житель',
  assassin: 'Убийца',
};
