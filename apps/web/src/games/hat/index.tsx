import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  applyHatAction,
  createHatGame,
  DEFAULT_HAT_LABELS,
  expireHatTurn,
  projectHatState,
  type HatAction,
  type HatConfig,
  type HatErrorCode,
  type HatJournalEntry,
  type HatState,
  type HatTeamId,
  type HatView,
} from '@tabletop/game-hat/core';
import type { HatParticipant } from '@tabletop/game-hat';

import { UiPopover } from '../../components/UiPopover';
import { UiSwitch } from '../../components/UiSwitch';
import { Tooltip, UiChip, UiModal, UiToast, UiBetaBadge, UiButton, UiIconButton } from '../../components/ui';
import { LockSlotsIcon, NewGameDiceIcon, RulesIcon, SettingsIcon } from '../codenames/icons';
import type { RoomJournalItem, RoomMember } from '../codenames/lobby';
import { RoomShell, toRoomMember } from '../../network/RoomShell';
import type { RoomShellSoundState } from '../../network/RoomShell';
import type { RoomState } from '../../network/useRoom';
import { HatGameSettingsTab, HatRoomInfoGameSection } from './HatGameSettings';
import { HatMemberGameMenu } from './HatMemberMenu';
import { useHatAudio } from './useHatAudio';
import '@tabletop/game-hat/styles.css';
import './hat-shell.css';

const HatArena = lazy(() =>
  import('@tabletop/game-hat').then((module) => ({
    default: module.HatArena,
  })),
);

/** Устанавливает заголовок вкладки «Шляпа» и фирменную иконку на время пребывания в игре. */
function useHatPageBranding() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Шляпа';

    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const prevHref = iconLink?.getAttribute('href') ?? null;
    if (iconLink) {
      iconLink.setAttribute('href', '/hat-favicon.png');
    }

    return () => {
      document.title = prevTitle;
      if (iconLink && prevHref) {
        iconLink.setAttribute('href', prevHref);
      }
    };
  }, []);
}

const TEAM_LABELS: Readonly<Record<HatTeamId, string>> = {
  red: 'Красные',
  blue: 'Синие',
  green: 'Зелёные',
  yellow: 'Жёлтые',
};

function teamLabel(id: string | number | boolean): string {
  if (id === 'red' || id === 'blue' || id === 'green' || id === 'yellow') {
    return TEAM_LABELS[id];
  }
  return String(id);
}

function pluralRoundsUpper(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} РАУНД`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} РАУНДА`;
  return `${n} РАУНДОВ`;
}

function formatHatHeaderBadge(config: HatConfig): string {
  if (config.endless) {
    return config.format === 'solo' ? 'СОЛО · ∞' : '∞ БЕСКОНЕЧНЫЙ';
  }
  if (config.format === 'solo') {
    return config.goalMode === 'rounds' ? 'СОЛО · КРУГ' : `СОЛО · ДО ${config.targetScore}`;
  }
  return config.goalMode === 'rounds' ? pluralRoundsUpper(config.targetRounds) : `ДО ${config.targetScore}`;
}

function formatHatError(code: string | null): string | null {
  if (!code || code === 'ERR_RATE_LIMITED') return null;
  const known = DEFAULT_HAT_LABELS.errors[code as HatErrorCode];
  return known ?? null;
}

function formatHatJournalEntry(entry: HatJournalEntry): string {
  const p = entry.params;
  switch (entry.code) {
    case 'HAT_TURN_STARTED':
      return p.format === 'solo'
        ? 'Начался ход пары (Соло).'
        : 'Команда ' + teamLabel(p.team ?? '') + ' начала ход.';
    case 'HAT_TURN_FINISHED':
      return p.team === 'solo'
        ? 'Пара завершила ход (' + (Number(p.delta ?? 0) > 0 ? '+' : '') + String(p.delta ?? 0) + ').'
        : 'Команда ' + teamLabel(p.team ?? '') + ' завершила ход (' + (Number(p.delta ?? 0) > 0 ? '+' : '') + String(p.delta ?? 0) + ').';
    case 'HAT_TURN_REPLAYED':
      return 'Хост переиграл текущий ход.';
    case 'HAT_DISPUTE_FILED':
      return p.team === 'solo'
        ? 'Игрок оспорил слово в разборе.'
        : 'Соперники оспорили слово команды ' + teamLabel(p.team ?? '') + '.';
    case 'HAT_DISPUTE_RESOLVED':
      return p.upheld ? 'Хост снял очко по спору.' : 'Хост отклонил спор.';
    case 'HAT_FINISHED':
      return p.winner === 'draw'
        ? 'Партия завершена вничью.'
        : p.winner === 'solo'
          ? 'Соло-партия завершена.'
          : 'Победа: ' + teamLabel(p.winner ?? '') + '.';
    default:
      return entry.code;
  }
}

function resolveHatChatTeam(member: RoomMember, view: HatView): 'red' | 'blue' | 'spectator' {
  if (view.format === 'solo') return 'spectator';
  for (const team of view.teams) {
    if (team.memberIds.includes(member.id)) {
      return team.id === 'red' ? 'red' : team.id === 'blue' ? 'blue' : 'spectator';
    }
  }
  return 'spectator';
}

function HatBrand({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="hat-brand-btn" onClick={onClick}>
      <img className="hat-brand-icon" src="/hat-favicon.png" alt="" aria-hidden="true" />
      <span className="demo-topbar__brand">ШЛЯПА</span>
      <UiBetaBadge
        variant="icon"
        placement="inline"
        tooltip="Прототип игры «Шляпа» в бета-тестировании"
      />
    </button>
  );
}

const RULES_TABS = [
  { id: 'how', label: 'Как играть' },
  { id: 'score', label: 'Очки и споры' },
  { id: 'keys', label: 'Клавиши и чат' },
] as const;

type RulesTabId = typeof RULES_TABS[number]['id'];

function HatRulesModal({ onClose, config }: { onClose: () => void; config: HatConfig }) {
  const [activeTab, setActiveTab] = useState<RulesTabId>('how');

  return (
    <UiModal
      onClose={onClose}
      title="Правила игры «Шляпа»"
      ariaLabel="Правила игры Шляпа"
      className="demo-rules-modal"
      headerClassName="demo-rules-header"
    >
      <UiSwitch
        className="demo-rules-switch"
        options={RULES_TABS}
        value={activeTab}
        ariaLabel="Разделы правил"
        onChange={(tabId) => setActiveTab(tabId)}
      />

      <div className="demo-rules-body" role="tabpanel">
        {activeTab === 'how' && (
          <>
            <div className="demo-rules-callout">
              <strong>Два формата: Команды и Соло</strong>
              <p>
                В командном формате игроки делятся на 2–4 команды; перед ходом все подключённые участники активной
                команды подтверждают готовность, и объясняющий за {config.turnSeconds} секунд объясняет слова без
                однокоренных. В соло-формате («Каждый за себя») пары чередуются по кругу (каждый объясняет каждому),
                готовность подтверждают оба участника пары.
              </p>
            </div>
            <div className="demo-rules-stat-grid">
              <div className="demo-rules-stat">
                <strong>{config.format === 'solo' ? 'Соло' : config.teamCount}</strong>
                <span>{config.format === 'solo' ? 'Формат' : 'Команды'}</span>
              </div>
              <div className="demo-rules-stat">
                <strong>
                  {config.endless
                    ? '∞'
                    : config.goalMode === 'score'
                      ? config.targetScore
                      : config.format === 'solo'
                        ? 'Круг'
                        : config.targetRounds}
                </strong>
                <span>
                  {config.endless
                    ? 'Бесконечный'
                    : config.goalMode === 'score'
                      ? 'Цель очков'
                      : 'Раунды'}
                </span>
              </div>
              <div className="demo-rules-stat">
                <strong>{config.turnSeconds}с</strong>
                <span>Время хода</span>
              </div>
              <div className="demo-rules-stat">
                <strong>{config.skipPenalty === 0 ? `0 (${config.freeSkipsPerTurn})` : config.skipPenalty}</strong>
                <span>Пропуск</span>
              </div>
            </div>
            <div className="demo-rules-block ui-divider">
              <p>
                Условия завершения настраиваются Хостом: <strong>До цели</strong> (до набора очков),{' '}
                <strong>По раундам / Полный круг</strong> (равное число ходов с сегментным прогрессом) или{' '}
                <strong>Бесконечный режим</strong> (подведение итогов вручную Хостом). Все сыгранные слова уходят
                в отбой и не повторяются в текущей колоде.
              </p>
            </div>
          </>
        )}

        {activeTab === 'score' && (
          <>
            <div className="demo-rules-block">
              <table className="demo-rules-table">
                <tbody>
                  <tr>
                    <td><strong>+1</strong></td>
                    <td>
                      угадано — слово уходит в отбой (в Соло <strong>+1 получают оба</strong>: объясняющий и отгадывающий)
                    </td>
                  </tr>
                  <tr>
                    <td><strong>{config.skipPenalty}</strong></td>
                    <td>
                      пропуск (кулдаун 1.5с{config.skipPenalty === 0 ? `, лимит ${config.freeSkipsPerTurn} за ход` : ''};
                      в Соло штраф <strong>−1 только объясняющему</strong>)
                    </td>
                  </tr>
                  <tr>
                    <td><strong>0</strong></td>
                    <td>таймаут — слово уходит в отбой без очков</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="demo-rules-callout">
              <strong>Разбор хода и споры</strong>
              <p>
                После окончания таймера активная команда/пара или Хост могут поправить случайный клик.
                Соперники (или игроки вне пары в Соло) могут оспорить любое угаданное слово — Хост выносит вердикт
                «Снять очко» или «Отклонить».
              </p>
            </div>
          </>
        )}

        {activeTab === 'keys' && (
          <div className="demo-rules-commands">
            <div className="demo-rules-command">
              <span className="demo-rules-command__keys"><kbd>A</kbd> / <kbd>←</kbd></span>
              <span>Пропустить слово</span>
            </div>
            <div className="demo-rules-command">
              <span className="demo-rules-command__keys"><kbd>D</kbd> / <kbd>→</kbd></span>
              <span>Слово угадано</span>
            </div>
            <div className="demo-rules-command">
              <span className="demo-rules-command__keys"><kbd>Space</kbd></span>
              <span>Готов к ходу / пауза (Хост) / передать ход</span>
            </div>
            <div className="demo-rules-command">
              <span className="demo-rules-command__keys"><code>/roll</code>, <code>/flip</code>, <code>/clear</code></span>
              <span>Чат-команды платформы</span>
            </div>
          </div>
        )}
      </div>
    </UiModal>
  );
}

function HatReplayTurnIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 6.2A5 5 0 1 1 4.2 11.4"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
      <path
        d="M3.2 2.8v3.5h3.5"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HatHostTableActions({
  rolesLocked,
  canReplayTurn,
  gameFinished = false,
  onToggleLock,
  onReplayTurn,
  onNewGame,
}: {
  rolesLocked: boolean;
  canReplayTurn: boolean;
  gameFinished?: boolean;
  onToggleLock: () => void;
  onReplayTurn: () => void;
  onNewGame: () => void;
}) {
  const [confirmAction, setConfirmAction] = useState<'replay' | 'new_game' | null>(null);
  const replayRef = useRef<HTMLButtonElement>(null);
  const newGameRef = useRef<HTMLButtonElement>(null);

  const handleConfirm = () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'replay') {
      onReplayTurn();
    } else if (action === 'new_game') {
      onNewGame();
    }
  };

  return (
    <>
      <Tooltip content={rolesLocked ? 'Открыть слоты' : 'Закрыть слоты'}>
        <UiIconButton
          className="cn-table-icon-btn"
          active={rolesLocked}
          aria-pressed={rolesLocked}
          aria-label={rolesLocked ? 'Открыть переходы по слотам' : 'Закрыть переходы по слотам'}
          onClick={onToggleLock}
        >
          <LockSlotsIcon locked={rolesLocked} />
        </UiIconButton>
      </Tooltip>
      <Tooltip content="Переиграть ход">
        <UiIconButton
          ref={replayRef}
          className="cn-table-icon-btn"
          active={confirmAction === 'replay'}
          disabled={!canReplayTurn}
          aria-label="Переиграть текущий ход"
          onClick={() => setConfirmAction((curr) => (curr === 'replay' ? null : 'replay'))}
        >
          <HatReplayTurnIcon />
        </UiIconButton>
      </Tooltip>
      <Tooltip content="Новая партия">
        <UiIconButton
          ref={newGameRef}
          className="cn-table-icon-btn"
          active={confirmAction === 'new_game'}
          aria-label="Новая партия (перемешать игроков и слова)"
          onClick={() => {
            if (gameFinished) {
              onNewGame();
              return;
            }
            setConfirmAction((curr) => (curr === 'new_game' ? null : 'new_game'));
          }}
        >
          <NewGameDiceIcon />
        </UiIconButton>
      </Tooltip>
      <UiPopover
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        anchor={confirmAction === 'replay' ? replayRef.current : newGameRef.current}
        placement="bottom"
        mobileMode="popover"
        className="ui-popover--host-confirm"
        ariaLabel={confirmAction === 'replay' ? 'Подтвердить переигровку хода' : 'Подтвердить новую партию'}
      >
        <div className="host-confirm">
          <strong className="host-confirm__title">
            {confirmAction === 'replay' ? 'Переиграть текущий ход?' : 'Начать новую партию?'}
          </strong>
          {confirmAction === 'replay' && (
            <p className="host-confirm__hint" style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
              Очки за этот ход будут отменены
            </p>
          )}
          <div className="host-confirm__actions">
            <UiButton size="sm" variant="ghost" onClick={() => setConfirmAction(null)}>
              Отмена
            </UiButton>
            <UiButton size="sm" variant="primary" onClick={handleConfirm}>
              {confirmAction === 'replay' ? 'Переиграть' : 'Начать'}
            </UiButton>
          </div>
        </div>
      </UiPopover>
    </>
  );
}

interface HatGameProps {
  room: RoomState;
  sound: RoomShellSoundState;
  view: HatView;
  you: { playerId: string; isHost: boolean };
  participants: readonly HatParticipant[];
  openMemberMenu: (playerId: string, anchor: HTMLElement | null, point?: { x: number; y: number }) => void;
  rolesLocked: boolean;
}

function HatGame({
  room,
  sound,
  view,
  you,
  participants,
  openMemberMenu,
  rolesLocked,
}: HatGameProps) {
  useHatAudio({ view, soundMuted: sound.soundMuted, skipInitialSnapshot: true });
  const errorMessage = formatHatError(room.errorCode);

  return (
    <>
      <Suspense fallback={<div className="game-loading">Загружаем стол «Шляпы»…</div>}>
        <HatArena
          view={view}
          viewer={{ playerId: you.playerId, isHost: you.isHost }}
          participants={participants}
          serverTimeOffset={room.serverTimeOffset}
          onAction={(action: HatAction) => room.sendGameAction(action)}
          onPlayerClick={openMemberMenu}
          rolesLocked={rolesLocked}
          Tooltip={Tooltip}
          {...(you.isHost ? { onNewGame: () => room.sendHostAction({ action: 'new_game' }) } : {})}
          hostActions={you.isHost ? (
            <HatHostTableActions
              rolesLocked={rolesLocked}
              canReplayTurn={view.canHostReplayTurn}
              gameFinished={view.phase === 'finished'}
              onToggleLock={() => room.sendSettings({ rolesLocked: !rolesLocked })}
              onReplayTurn={() => room.sendGameAction({ type: 'hat_replay_turn' })}
              onNewGame={() => room.sendHostAction({ action: 'new_game' })}
            />
          ) : undefined}
        />
      </Suspense>
      <UiToast
        open={Boolean(errorMessage)}
        title={errorMessage ?? ''}
        onClose={room.clearError}
      />
    </>
  );
}

/** Сетевой вид комнаты «Шляпа» в единой оболочке RoomShell. */
export function HatRoomView({ room, code }: { room: RoomState; code: string }) {
  useHatPageBranding();
  const navigate = useNavigate();
  const { state } = room;

  const view = (state?.gameView ?? null) as HatView | null;
  const you = state?.you ?? null;

  const members: RoomMember[] = useMemo(
    () => (state?.members ?? []).map(toRoomMember),
    [state?.members],
  );

  const participants: HatParticipant[] = useMemo(
    () =>
      members.map((member) => ({
        id: member.id,
        name: member.name,
        connected: member.connected,
        isHost: member.isHost,
        ...(member.supporter ? { supporter: true } : {}),
      })),
    [members],
  );

  const spectators = useMemo(() => {
    if (!view) return [] as RoomMember[];
    const assigned = new Set<string>();
    if (view.format === 'solo') {
      for (const p of view.soloPlayers) assigned.add(p.id);
    } else {
      for (const team of view.teams) {
        for (const id of team.memberIds) assigned.add(id);
      }
    }
    return members.filter((m) => !assigned.has(m.id));
  }, [members, view]);

  const isSpectator = Boolean(you && spectators.some((s) => s.id === you.playerId));

  const hatJournalEntries = useMemo<RoomJournalItem[]>(() => (view?.journal ?? []).map((entry) => ({
    id: 'hat-' + entry.seq,
    ts: entry.at,
    text: formatHatJournalEntry(entry),
  })), [view?.journal]);

  const memberTeamInfo = useCallback((memberId: string): { team: HatTeamId | null; inSolo: boolean; isExplainer: boolean } => {
    if (!view) return { team: null, inSolo: false, isExplainer: false };
    if (view.format === 'solo') {
      const inSolo = view.soloPlayers.some((p) => p.id === memberId);
      return { team: null, inSolo, isExplainer: view.activeExplainerId === memberId };
    }
    for (const t of view.teams) {
      if (t.memberIds.includes(memberId)) {
        return { team: t.id, inSolo: false, isExplainer: t.explainerId === memberId };
      }
    }
    return { team: null, inSolo: false, isExplainer: false };
  }, [view]);

  if (state && you && !view) {
    return (
      <div className="home ui-canvas">
        <div className="home__card ui-surface">
          <strong className="home__label">Комната «Шляпы» ({code})</strong>
          {you.isHost ? (
            <UiButton
              variant="primary"
              fullWidth
              onClick={() => room.sendHostAction({ action: 'new_game' })}
            >
              Открыть стол «Шляпы»
            </UiButton>
          ) : (
            <p className="home__subtitle">Ждём, пока хост откроет игровой стол…</p>
          )}
        </div>
      </div>
    );
  }

  const gameInProgress = view ? (view.phase !== 'ready' || view.turnNumber > 1) : false;
  const rolesLocked = state?.room.rolesLocked ?? false;

  return (
    <RoomShell
      room={room}
      code={code}
      brand={<HatBrand onClick={() => navigate('/')} />}
      centerBadge={view ? (
        <span className="ui-mode-badge ui-mode-badge--casual ui-mode-badge--uppercase">
          {formatHatHeaderBadge(view.config)}
        </span>
      ) : null}
      spectators={spectators}
      isViewerSpectator={isSpectator}
      onBecomeSpectator={() => room.sendGameAction({ type: 'hat_leave_team' })}
      resolveChatTeam={(member) => (view ? resolveHatChatTeam(member, view) : 'spectator')}
      gameJournalEntries={hatJournalEntries}
      renderHostGameSettings={({ close }) => view ? (
        <HatGameSettingsTab
          config={view.config}
          gameInProgress={gameInProgress}
          gameFinished={view.phase === 'finished'}
          onApply={(config) => room.sendGameAction({ type: 'hat_configure', ...config })}
          onEndGame={() => room.sendGameAction({ type: 'hat_end_game' })}
          close={close}
        />
      ) : null}
      renderRoomInfoGameSection={() => view ? <HatRoomInfoGameSection config={view.config} /> : null}
      renderRulesModal={({ close }) => view ? <HatRulesModal onClose={close} config={view.config} /> : null}
      renderMemberGameMenu={({ member, isSelf, close }) => {
        if (!view) return null;
        const info = memberTeamInfo(member.id);
        return (
          <HatMemberGameMenu
            format={view.format}
            memberId={member.id}
            memberTeam={info.team}
            inSolo={info.inSolo}
            isExplainer={info.isExplainer}
            activeTeams={view.teams.map((t) => t.id)}
            isSelf={isSelf}
            viewerIsHost={you?.isHost ?? false}
            rolesLocked={rolesLocked}
            onJoinTeam={(team) => room.sendGameAction({ type: 'hat_join_team', team, targetPlayerId: member.id })}
            onJoinSolo={() => room.sendGameAction({ type: 'hat_join_solo', targetPlayerId: member.id })}
            onSetExplainer={(team) => room.sendGameAction({ type: 'hat_set_explainer', team, targetPlayerId: member.id })}
            onLeaveTeam={() => room.sendGameAction({ type: 'hat_leave_team', targetPlayerId: member.id })}
            close={close}
          />
        );
      }}
    >
      {({ sound, openMemberMenu }) => (
        view && you ? (
          <HatGame
            room={room}
            sound={sound}
            view={view}
            you={you}
            participants={participants}
            openMemberMenu={openMemberMenu}
            rolesLocked={rolesLocked}
          />
        ) : (
          <div className="game-loading">Загружаем стол «Шляпы»…</div>
        )
      )}
    </RoomShell>
  );
}

const DEMO_PARTICIPANTS: readonly HatParticipant[] = [
  { id: 'demo-p1', name: 'Аня', isHost: true, supporter: true, connected: true },
  { id: 'demo-p2', name: 'Борис', connected: true },
  { id: 'demo-p3', name: 'Вика', connected: true },
  { id: 'demo-p4', name: 'Глеб', connected: true },
  { id: 'demo-p5', name: 'Дима', connected: true },
  { id: 'demo-p6', name: 'Ева', connected: true },
  { id: 'demo-spec', name: 'Зритель', connected: true },
];

const DEMO_CONNECTED_IDS = DEMO_PARTICIPANTS.map((p) => p.id);

function createDemoHatState(): HatState {
  const now = Date.now();
  let state = createHatGame({
    seed: 20261206,
    now,
    config: {
      format: 'teams',
      endless: false,
      goalMode: 'score',
      teamCount: 4,
      turnSeconds: 45,
      targetScore: 30,
      targetRounds: 3,
      skipPenalty: -1,
      freeSkipsPerTurn: 3,
    },
  });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'red', targetPlayerId: 'demo-p1' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'red', targetPlayerId: 'demo-p2' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'blue', targetPlayerId: 'demo-p3' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'blue', targetPlayerId: 'demo-p4' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'green', targetPlayerId: 'demo-p5' }, { now });
  state = applyHatAction(state, { playerId: 'demo-p1', isHost: true }, { type: 'hat_join_team', team: 'yellow', targetPlayerId: 'demo-p6' }, { now });
  return state;
}

/** Локальная интерактивная песочница «Шляпы» (/room/HAT-DEMO). */
export default function HatDemoPage({ roomCode = 'HAT-DEMO' }: { roomCode?: string }) {
  useHatPageBranding();
  const navigate = useNavigate();
  const [gameState, setGameState] = useState<HatState>(() => createDemoHatState());
  const [activeViewerId, setActiveViewerId] = useState<string>('demo-p1');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);

  const activeParticipant = DEMO_PARTICIPANTS.find((p) => p.id === activeViewerId) ?? DEMO_PARTICIPANTS[0]!;
  const viewer = useMemo(
    () => ({
      playerId: activeParticipant.id,
      isHost: Boolean(activeParticipant.isHost),
      connectedPlayerIds: DEMO_CONNECTED_IDS,
    }),
    [activeParticipant],
  );

  useEffect(() => {
    if (gameState.phase !== 'explaining' || gameState.timer.paused) return;
    const msLeft = Math.max(50, gameState.timer.endsAt - Date.now() + 80);
    const id = window.setTimeout(() => {
      setGameState((prev) => expireHatTurn(prev, { now: Date.now() }));
    }, msLeft);
    return () => window.clearTimeout(id);
  }, [gameState.phase, gameState.timer.paused, gameState.timer.endsAt]);

  const handleAction = useCallback(
    (action: HatAction) => {
      const prepared: HatAction = action.type === 'hat_file_dispute'
        ? { ...action, filedByLabel: activeParticipant.name }
        : action;
      setGameState((prev) => {
        try {
          return applyHatAction(prev, viewer, prepared, {
            now: Date.now(),
            connectedPlayerIds: DEMO_CONNECTED_IDS,
          });
        } catch (err) {
          const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : null;
          setToast(formatHatError(code) ?? (err instanceof Error ? err.message : 'Недопустимое действие'));
          return prev;
        }
      });
    },
    [viewer, activeParticipant.name],
  );

  const view = useMemo(() => projectHatState(gameState, viewer), [gameState, viewer]);

  return (
    <div className="demo-room ui-canvas">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <HatBrand onClick={() => navigate('/')} />
          <UiButton className="demo-topbar__admin" onClick={() => setRulesOpen(true)}>
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
        </div>

        <div className="demo-topbar__center">
          <UiChip className="demo-topbar__pill">
            <span className="ui-mode-badge ui-mode-badge--casual ui-mode-badge--uppercase">
              {formatHatHeaderBadge(view.config)}
            </span>
            <span className="demo-topbar__pill-code">{roomCode}</span>
          </UiChip>
          <select
            className="hat-demo-viewer-select"
            aria-label="Выбор игрока в демо"
            value={activeViewerId}
            onChange={(e) => setActiveViewerId(e.target.value)}
          >
            {DEMO_PARTICIPANTS.map((p) => (
              <option key={p.id} value={p.id}>
                Глазами: {p.name}{p.isHost ? ' (Хост)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="demo-topbar__right">
          <div className="demo-popover-anchor">
            <UiIconButton
              ref={settingsTriggerRef}
              className={'demo-topbar__icon-button' + (settingsOpen ? ' is-open' : '')}
              active={settingsOpen}
              aria-label="Настройки комнаты"
              onClick={() => setSettingsOpen((current) => !current)}
            >
              <SettingsIcon />
            </UiIconButton>
          </div>
          <UiButton size="sm" onClick={() => navigate('/')}>
            На главную
          </UiButton>
        </div>
      </header>

      <div className="tabletop-game">
        <div className="demo-game-area">
          <Suspense fallback={<div className="game-loading">Загружаем стол «Шляпы»…</div>}>
            <HatArena
              view={view}
              viewer={viewer}
              participants={DEMO_PARTICIPANTS}
              Tooltip={Tooltip}
              onAction={handleAction}
              onNewGame={() => setGameState(createDemoHatState())}
            />
          </Suspense>
        </div>
      </div>

      {settingsOpen && (
        <UiModal
          onClose={() => setSettingsOpen(false)}
          title="Настройки комнаты"
          ariaLabel="Настройки комнаты"
          className="demo-settings-modal"
        >
          <HatGameSettingsTab
            config={view.config}
            gameInProgress={view.phase !== 'ready' || view.turnNumber > 1}
            gameFinished={view.phase === 'finished'}
            onApply={(config) => handleAction({ type: 'hat_configure', ...config })}
            onEndGame={() => handleAction({ type: 'hat_end_game' })}
            close={() => setSettingsOpen(false)}
          />
        </UiModal>
      )}

      {rulesOpen && <HatRulesModal onClose={() => setRulesOpen(false)} config={view.config} />}
      <UiToast open={Boolean(toast)} title={toast ?? ''} onClose={() => setToast(null)} />
    </div>
  );
}
