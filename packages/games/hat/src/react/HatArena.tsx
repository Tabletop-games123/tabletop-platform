import { useEffect, useMemo, useRef, useState } from 'react';

import {
  getHatRoundTitle,
  type HatAction,
  type HatTeamId,
  type HatView,
  type HatViewer,
  type HatWordOutcome,
} from '../core/index';

export interface HatParticipant {
  id: string;
  name: string;
  color?: string;
  connected?: boolean;
  isHost?: boolean;
}

export interface HatArenaProps {
  view: HatView;
  viewer: HatViewer;
  participants: readonly HatParticipant[];
  onAction: (action: HatAction) => void;
  onNewGame?: () => void;
  serverTimeOffset?: number;
}

const TEAM_LABELS: Readonly<Record<HatTeamId, string>> = {
  red: 'Красные',
  blue: 'Синие',
  green: 'Зелёные',
  yellow: 'Жёлтые',
};

const TEAM_COLORS: Readonly<Record<HatTeamId, string>> = {
  red: 'var(--hat-red)',
  blue: 'var(--hat-blue)',
  green: 'var(--hat-green)',
  yellow: 'var(--hat-yellow)',
};

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function formatDelta(value: number): string {
  if (value > 0) return `+${value}`;
  return String(value);
}

function nextOutcome(current: HatWordOutcome): HatWordOutcome {
  if (current === 'guessed') return 'skipped';
  if (current === 'skipped') return 'timeout';
  return 'guessed';
}

function HatIcon() {
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 17h18" />
      <path d="M5 17l1.8-9.2A2 2 0 0 1 8.8 6h6.4a2 2 0 0 1 2 1.8L19 17" />
      <path d="M6.3 13h11.4" />
    </svg>
  );
}

function PauseIcon({ paused }: { paused: boolean }) {
  if (paused) {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M8 5.5v13l11-6.5-11-6.5Z" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

function SlidersIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <line x1="4" y1="6" x2="20" y2="6" />
      <circle cx="9" cy="6" r="2" fill="currentColor" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <circle cx="15" cy="12" r="2" fill="currentColor" />
      <line x1="4" y1="18" x2="20" y2="18" />
      <circle cx="11" cy="18" r="2" fill="currentColor" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <polyline points="21 3 21 9 15 9" />
    </svg>
  );
}

export function HatArena({
  view,
  viewer,
  participants,
  onAction,
  onNewGame,
  serverTimeOffset = 0,
}: HatArenaProps) {
  const [now, setNow] = useState(() => Date.now() + serverTimeOffset);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const lastMarkAtRef = useRef(0);

  useEffect(() => {
    if (view.phase !== 'explaining' || view.timer.paused) {
      setNow(Date.now() + serverTimeOffset);
      return;
    }
    const tick = () => setNow(Date.now() + serverTimeOffset);
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [view.phase, view.timer.paused, view.timer.endsAt, serverTimeOffset]);

  const remainingMs = useMemo(() => {
    if (view.phase === 'ready') return view.timer.durationMs;
    if (view.phase === 'review' || view.phase === 'finished') return 0;
    if (view.timer.paused) return view.timer.pausedRemainingMs ?? view.timer.durationMs;
    return Math.max(0, view.timer.endsAt - now);
  }, [view.phase, view.timer, now]);

  const progressPct = view.timer.durationMs > 0
    ? Math.max(0, Math.min(100, (remainingMs / view.timer.durationMs) * 100))
    : 0;

  const participantMap = useMemo(() => {
    const map = new Map<string, HatParticipant>();
    for (const p of participants) map.set(p.id, p);
    return map;
  }, [participants]);

  const assignedIds = useMemo(() => {
    const set = new Set<string>();
    for (const team of view.teams) {
      for (const id of team.memberIds) set.add(id);
    }
    return set;
  }, [view.teams]);

  const spectators = useMemo(
    () => participants.filter((p) => !assignedIds.has(p.id)),
    [participants, assignedIds],
  );

  const myTeamId = useMemo(
    () => view.teams.find((team) => team.memberIds.includes(viewer.playerId))?.id ?? null,
    [view.teams, viewer.playerId],
  );

  const activeExplainerName = view.activeExplainerId
    ? (participantMap.get(view.activeExplainerId)?.name ?? 'Игрок')
    : null;

  const markWord = (outcome: 'guessed' | 'skipped') => {
    const ts = Date.now();
    if (ts - lastMarkAtRef.current < 220) return;
    lastMarkAtRef.current = ts;
    onAction({ type: 'hat_mark_word', outcome });
  };

  // Горячие клавиши для объясняющего (A/← пропуск, D/→ угадали, Space старт/пауза)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (view.phase === 'explaining' && view.isExplainer && !view.timer.paused) {
        if (event.code === 'KeyA' || event.key === 'ArrowLeft') {
          event.preventDefault();
          markWord('skipped');
          return;
        }
        if (event.code === 'KeyD' || event.key === 'ArrowRight') {
          event.preventDefault();
          markWord('guessed');
          return;
        }
      }

      if (event.code === 'Space') {
        if (view.phase === 'ready' && view.canStartTurn) {
          event.preventDefault();
          onAction({ type: 'hat_start_turn' });
        } else if (view.phase === 'explaining' && view.canPause) {
          event.preventDefault();
          onAction({ type: 'hat_toggle_pause' });
        } else if (view.phase === 'review' && view.canFinishTurn) {
          event.preventDefault();
          onAction({ type: 'hat_finish_turn' });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const isWarning = view.phase === 'explaining' && !view.timer.paused && remainingMs <= 10_000 && remainingMs > 5_000;
  const isUrgent = view.phase === 'explaining' && !view.timer.paused && remainingMs <= 5_000;
  const activeColor = TEAM_COLORS[view.activeTeam];
  const roundTitle = getHatRoundTitle(view.round);
  const deltaSignClass = view.turnDelta > 0 ? 'is-pos' : view.turnDelta < 0 ? 'is-neg' : '';

  return (
    <div className="hat-arena">
      {/* Левая колонка: Очередь команд */}
      <aside className="hat-sidebar hat-sidebar--teams" aria-label="Очередь команд">
        <div className="hat-sidebar__head">
          <span className="hat-sidebar__title">Очередь команд</span>
          {myTeamId && (
            <button
              type="button"
              className="hat-member__btn"
              onClick={() => onAction({ type: 'hat_leave_team' })}
            >
              В зрители
            </button>
          )}
        </div>

        <div className="hat-sidebar__scroll">
          {view.teams.map((team) => {
            const isActive = team.id === view.activeTeam && view.phase !== 'finished';
            const fillPct = Math.min(100, Math.round((team.score / Math.max(1, view.config.targetScore)) * 100));
            const isInTeam = team.memberIds.includes(viewer.playerId);

            return (
              <section
                key={team.id}
                className={`hat-team hat-team--${team.id}${isActive ? ' is-active' : ''}`}
              >
                <div className="hat-team__top">
                  <span className="hat-team__name">{TEAM_LABELS[team.id]}</span>
                  {isActive && <span className="hat-team__turn-pill">Ход</span>}
                </div>

                <div className="hat-team__score-row">
                  <span className="hat-team__score">{team.score}</span>
                  <span className="hat-team__target">/ {view.config.targetScore}</span>
                </div>

                <div className="hat-team__bar" aria-hidden="true">
                  <div className="hat-team__bar-fill" style={{ width: `${fillPct}%` }} />
                </div>

                <div className="hat-team__members">
                  {team.memberIds.map((memberId) => {
                    const member = participantMap.get(memberId);
                    const isExplainer = team.explainerId === memberId;
                    const isMe = memberId === viewer.playerId;
                    const canClaimExplainer =
                      !isExplainer
                      && (isMe || viewer.isHost)
                      && !(view.phase === 'explaining' && isActive && !viewer.isHost);

                    return (
                      <div key={memberId} className={`hat-member${isExplainer ? ' is-explainer' : ''}`}>
                        <span className="hat-member__name">
                          <span className="hat-member__dot" aria-hidden="true" />
                          <span>{member?.name ?? 'Игрок'}{isMe ? ' (вы)' : ''}</span>
                        </span>
                        {isExplainer ? (
                          <span className="hat-member__role">Объясняет</span>
                        ) : canClaimExplainer ? (
                          <button
                            type="button"
                            className="hat-member__btn"
                            onClick={() => onAction({ type: 'hat_set_explainer', team: team.id, targetPlayerId: memberId })}
                          >
                            Объяснять
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {!isInTeam && (
                  <div className="hat-team__actions">
                    <button
                      type="button"
                      className="hat-team__join"
                      onClick={() => onAction({ type: 'hat_join_team', team: team.id })}
                    >
                      В команду
                    </button>
                  </div>
                )}
              </section>
            );
          })}

          {spectators.length > 0 && (
            <div className="hat-spectators">
              <div className="hat-spectators__head">
                <span className="hat-sidebar__title">Зрители ({spectators.length})</span>
              </div>
              <div className="hat-spectators__list">
                {spectators.map((spec) => (
                  <span key={spec.id} className="hat-spectators__chip">
                    {spec.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Центр: таймер, стопка карт, кнопки действий */}
      <main className="hat-center">
        <header className="hat-topbar">
          <div className="hat-topbar__eyebrow">
            <span>В шляпе: {view.wordsRemaining} / {view.wordsTotal}</span>
            <span>·</span>
            <span>
              {view.totalRounds === 3
                ? `Раунд ${view.round}/3 — ${roundTitle}`
                : `До ${view.config.targetScore} очков`}
            </span>
          </div>

          <div className="hat-topbar__timer-row">
            <div className={`hat-timer${isWarning ? ' is-warning' : ''}${isUrgent ? ' is-urgent' : ''}`}>
              <span className="hat-timer__arrow" style={{ color: activeColor }} aria-hidden="true">
                ‹
              </span>
              <span>{formatClock(remainingMs)}</span>
            </div>

            <button
              type="button"
              className={`hat-icon-btn${view.timer.paused && view.phase === 'explaining' ? ' is-active' : ''}`}
              disabled={!view.canPause}
              title={view.timer.paused ? 'Продолжить (Space)' : 'Пауза (Space)'}
              aria-label={view.timer.paused ? 'Продолжить таймер' : 'Поставить таймер на паузу'}
              onClick={() => onAction({ type: 'hat_toggle_pause' })}
            >
              <PauseIcon paused={view.timer.paused} />
            </button>

            {viewer.isHost && (
              <button
                type="button"
                className={`hat-icon-btn${settingsOpen ? ' is-active' : ''}`}
                title="Параметры «Шляпы»"
                aria-label="Параметры игры Шляпа"
                onClick={() => setSettingsOpen((prev) => !prev)}
              >
                <SlidersIcon />
              </button>
            )}

            {viewer.isHost && onNewGame && (
              <button
                type="button"
                className="hat-icon-btn"
                title="Новая партия"
                aria-label="Начать новую партию"
                onClick={onNewGame}
              >
                <RefreshIcon />
              </button>
            )}
          </div>

          <div className="hat-topbar__sub">
            {view.phase === 'finished'
              ? view.winner === 'draw'
                ? 'Ничья!'
                : `Победили ${view.winner ? TEAM_LABELS[view.winner] : ''}`
              : `Ход: ${TEAM_LABELS[view.activeTeam]}${activeExplainerName ? ` · объясняет ${activeExplainerName}` : ''}`}
          </div>

          {viewer.isHost && settingsOpen && (
            <div className="hat-settings-panel" role="region" aria-label="Настройки Шляпы">
              <div className="hat-setting">
                <span>Команды:</span>
                <div className="hat-setting__group">
                  {([2, 3, 4] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`hat-setting__chip${view.config.teamCount === n ? ' is-selected' : ''}`}
                      onClick={() => onAction({ type: 'hat_configure', teamCount: n })}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hat-setting">
                <span>Ход:</span>
                <div className="hat-setting__group">
                  {[30, 45, 60, 90].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      className={`hat-setting__chip${view.config.turnSeconds === sec ? ' is-selected' : ''}`}
                      onClick={() => onAction({ type: 'hat_configure', turnSeconds: sec })}
                    >
                      {sec}с
                    </button>
                  ))}
                </div>
              </div>

              <div className="hat-setting">
                <span>Шляпа:</span>
                <div className="hat-setting__group">
                  {[15, 30, 45, 60].map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={`hat-setting__chip${view.config.hatSize === size ? ' is-selected' : ''}`}
                      onClick={() => onAction({ type: 'hat_configure', hatSize: size })}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hat-setting">
                <span>Пропуск:</span>
                <div className="hat-setting__group">
                  {([-1, 0] as const).map((pen) => (
                    <button
                      key={pen}
                      type="button"
                      className={`hat-setting__chip${view.config.skipPenalty === pen ? ' is-selected' : ''}`}
                      onClick={() => onAction({ type: 'hat_configure', skipPenalty: pen })}
                    >
                      {pen}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hat-setting">
                <span>Режим:</span>
                <div className="hat-setting__group">
                  <button
                    type="button"
                    className={`hat-setting__chip${view.config.roundsMode === 'classic_3' ? ' is-selected' : ''}`}
                    onClick={() => onAction({ type: 'hat_configure', roundsMode: 'classic_3' })}
                  >
                    3 раунда
                  </button>
                  <button
                    type="button"
                    className={`hat-setting__chip${view.config.roundsMode === 'free_score' ? ' is-selected' : ''}`}
                    onClick={() => onAction({ type: 'hat_configure', roundsMode: 'free_score' })}
                  >
                    До {view.config.targetScore}
                  </button>
                </div>
              </div>
            </div>
          )}
        </header>

        {/* Центральная стопка карточек */}
        <section className="hat-stage" aria-live="polite">
          <div className="hat-deck">
            {view.phase === 'explaining' && view.isExplainer && view.currentWord ? (
              <div className="hat-card">
                <div className="hat-card__progress" aria-hidden="true">
                  <div
                    className="hat-card__progress-fill"
                    style={{ width: `${progressPct}%`, backgroundColor: activeColor }}
                  />
                </div>
                <div className="hat-card__meta">
                  <span>Слово #{view.currentWordIndex} / {view.wordsTotal}</span>
                  <span>{roundTitle}</span>
                </div>
                <div className="hat-card__body">
                  <h1 className="hat-card__word">{view.currentWord}</h1>
                </div>
                <div className="hat-card__meta">
                  <span>Осталось в шляпе: {view.wordsRemaining}</span>
                  <span>За ход: {formatDelta(view.turnDelta)}</span>
                </div>
                {view.timer.paused && (
                  <div className="hat-card__pause-veil">
                    <strong>Пауза</strong>
                    <span>Слово скрыто до продолжения таймера</span>
                    {view.canPause && (
                      <button
                        type="button"
                        className="hat-card__cta"
                        onClick={() => onAction({ type: 'hat_toggle_pause' })}
                      >
                        Продолжить
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : view.phase === 'explaining' ? (
              <div className="hat-card hat-card--back">
                <div className="hat-card__progress" aria-hidden="true">
                  <div
                    className="hat-card__progress-fill"
                    style={{ width: `${progressPct}%`, backgroundColor: activeColor }}
                  />
                </div>
                <div className="hat-card__meta">
                  <span>Слово #{view.currentWordIndex} / {view.wordsTotal}</span>
                  <span>{roundTitle}</span>
                </div>
                <div className="hat-card__body">
                  <HatIcon />
                  <p className="hat-card__subtitle">
                    <strong>{activeExplainerName ?? 'Объясняющий'}</strong> объясняет слово команде «{TEAM_LABELS[view.activeTeam]}».
                  </p>
                  <p className="hat-card__subtitle">
                    {view.round === 1
                      ? 'Отгадывайте вслух — однокоренные слова запрещены.'
                      : view.round === 2
                        ? 'Раунд жестов — без слов и звуков.'
                        : 'Только одно слово-ассоциация!'}
                  </p>
                </div>
                <div className="hat-card__meta">
                  <span>В шляпе: {view.wordsRemaining}</span>
                  <span>{view.timer.paused ? 'На паузе' : 'Идёт ход'}</span>
                </div>
              </div>
            ) : view.phase === 'ready' ? (
              <div className="hat-card">
                <div className="hat-card__progress" aria-hidden="true">
                  <div className="hat-card__progress-fill" style={{ width: '100%', backgroundColor: activeColor }} />
                </div>
                <div className="hat-card__meta">
                  <span>Ход #{view.turnNumber}</span>
                  <span>{roundTitle}</span>
                </div>
                <div className="hat-card__body">
                  <h2 className="hat-card__word" style={{ fontSize: 'clamp(22px, 2.8vw, 34px)' }}>
                    {TEAM_LABELS[view.activeTeam]}
                  </h2>
                  <p className="hat-card__subtitle">
                    {activeExplainerName
                      ? `Объясняет ${activeExplainerName}. Слово появится на карточке только у объясняющего.`
                      : 'Выберите команду слева или нажмите «Начать ход», чтобы стать объясняющим.'}
                  </p>
                  {view.canStartTurn ? (
                    <button
                      type="button"
                      className="hat-card__cta"
                      onClick={() => onAction({ type: 'hat_start_turn' })}
                    >
                      Начать ход ({view.config.turnSeconds}с)
                    </button>
                  ) : (
                    <p className="hat-card__subtitle">Ждём, пока {activeExplainerName ?? 'объясняющий'} начнёт ход…</p>
                  )}
                </div>
                <div className="hat-card__meta">
                  <span>В шляпе: {view.wordsRemaining}</span>
                  <span>Пропуск: {view.config.skipPenalty}</span>
                </div>
              </div>
            ) : view.phase === 'review' ? (
              <div className="hat-card">
                <div className="hat-card__progress" aria-hidden="true">
                  <div className="hat-card__progress-fill" style={{ width: '0%', backgroundColor: activeColor }} />
                </div>
                <div className="hat-card__meta">
                  <span>Разбор хода</span>
                  <span>{TEAM_LABELS[view.activeTeam]}</span>
                </div>
                <div className="hat-card__body">
                  <div className={`hat-card__delta-big ${deltaSignClass}`}>
                    {formatDelta(view.turnDelta)} за ход
                  </div>
                  <p className="hat-card__subtitle">
                    {view.canReviewEdit
                      ? 'Проверьте ленту справа: клик по слову меняет вердикт, если нажали случайно.'
                      : 'Объясняющий или хост проверяет спорные слова и передаёт ход дальше.'}
                  </p>
                  {view.canFinishTurn && (
                    <button
                      type="button"
                      className="hat-card__cta"
                      onClick={() => onAction({ type: 'hat_finish_turn' })}
                    >
                      Передать ход →
                    </button>
                  )}
                </div>
                <div className="hat-card__meta">
                  <span>Слов в ленте: {view.turnLog.length}</span>
                  <span>В шляпе: {view.wordsRemaining}</span>
                </div>
              </div>
            ) : (
              <div className="hat-card">
                <div className="hat-card__meta">
                  <span>Партия завершена</span>
                  <span>{view.finishReason === 'target_score' ? 'Достигнут лимит очков' : 'Все 3 раунда сыграны'}</span>
                </div>
                <div className="hat-card__body">
                  <h2 className="hat-card__word" style={{ fontSize: 'clamp(24px, 3vw, 38px)' }}>
                    {view.winner === 'draw'
                      ? 'НИЧЬЯ'
                      : `ПОБЕДА: ${view.winner ? TEAM_LABELS[view.winner] : ''}`}
                  </h2>
                  <p className="hat-card__subtitle">
                    {view.teams.map((t) => `${TEAM_LABELS[t.id]}: ${t.score}`).join(' · ')}
                  </p>
                  {viewer.isHost && onNewGame && (
                    <button type="button" className="hat-card__cta" onClick={onNewGame}>
                      Новая партия
                    </button>
                  )}
                </div>
                <div className="hat-card__meta">
                  <span>Сыграно ходов: {view.turnNumber}</span>
                  <span>Шляпа</span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Нижняя панель кнопок объясняющего */}
        <footer className="hat-controls">
          {view.phase === 'explaining' && view.isExplainer ? (
            <>
              <button
                type="button"
                className="hat-action-btn hat-action-btn--skip"
                disabled={view.timer.paused}
                onClick={() => markWord('skipped')}
              >
                <span>← Пропуск ({view.config.skipPenalty})</span>
                <kbd className="hat-kbd">A</kbd>
              </button>
              <button
                type="button"
                className="hat-action-btn hat-action-btn--ok"
                disabled={view.timer.paused}
                onClick={() => markWord('guessed')}
              >
                <span>Угадали! → (+1)</span>
                <kbd className="hat-kbd">D</kbd>
              </button>
            </>
          ) : (
            <span className="hat-controls__hint">
              {view.phase === 'ready'
                ? 'Горячие клавиши во время хода: A / ← пропуск, D / → угадали, Space старт/пауза.'
                : view.phase === 'review'
                  ? 'После разбора хода нажмите «Передать ход» (Space).'
                  : view.phase === 'explaining'
                    ? 'Слово скрыто от всех, кроме объясняющего.'
                    : 'Партия завершена.'}
            </span>
          )}
        </footer>
      </main>

      {/* Правая колонка: Лента хода */}
      <aside className="hat-sidebar hat-sidebar--log" aria-label="Лента хода">
        <div className="hat-sidebar__head">
          <span className="hat-sidebar__title">Лента хода</span>
          <span className={`hat-delta-pill ${deltaSignClass}`}>
            {formatDelta(view.turnDelta)} за ход
          </span>
        </div>

        <div className="hat-sidebar__scroll">
          {view.turnLog.length === 0 ? (
            <div className="hat-log-empty">
              Здесь появятся слова текущего хода: угаданные (+1), пропущенные ({view.config.skipPenalty}) и неразыгранные (0).
            </div>
          ) : (
            view.turnLog.map((entry) => {
              const icon = entry.outcome === 'guessed' ? '✓' : entry.outcome === 'skipped' ? '✕' : '—';
              const editable = view.canReviewEdit;
              return (
                <button
                  key={entry.id}
                  type="button"
                  disabled={!editable}
                  className={`hat-log-item hat-log-item--${entry.outcome}${editable ? ' is-editable' : ''}`}
                  title={editable ? 'Кликните, чтобы изменить вердикт слова' : undefined}
                  onClick={() => {
                    if (!editable) return;
                    onAction({
                      type: 'hat_toggle_log_outcome',
                      entryId: entry.id,
                      outcome: nextOutcome(entry.outcome),
                    });
                  }}
                >
                  <span className="hat-log-item__word">
                    <span aria-hidden="true">{icon}</span>
                    <span>{entry.word}</span>
                  </span>
                  <span className="hat-log-item__delta">{formatDelta(entry.delta)}</span>
                </button>
              );
            })
          )}
        </div>

        {view.canReviewEdit && view.turnLog.length > 0 && (
          <div className="hat-log-hint">Клик по слову — поправить вердикт</div>
        )}
      </aside>
    </div>
  );
}
