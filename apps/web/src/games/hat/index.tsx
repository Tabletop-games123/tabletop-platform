import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  applyHatAction,
  createHatGame,
  expireHatTurn,
  projectHatState,
  type HatAction,
  type HatConfig,
  type HatJournalEntry,
  type HatState,
  type HatTeamId,
  type HatView,
} from '@tabletop/game-hat/core';
import type { HatParticipant } from '@tabletop/game-hat';

import { UiSwitch } from '../../components/UiSwitch';
import { Tooltip, UiChip, UiModal, UiToast, UiBetaBadge, UiButton, UiIconButton } from '../../components/ui';
import { SettingsIcon } from '../codenames/icons';
import { HostTableActions } from '../codenames/HostTableActions';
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

function formatHatJournalEntry(entry: HatJournalEntry): string {
  const p = entry.params;
  switch (entry.code) {
    case 'HAT_TURN_STARTED':
      return 'Команда ' + teamLabel(p.team ?? '') + ' начала ход (раунд ' + String(p.round ?? '') + ').';
    case 'HAT_TURN_FINISHED':
      return 'Команда ' + teamLabel(p.team ?? '') + ' завершила ход (' + (Number(p.delta ?? 0) > 0 ? '+' : '') + String(p.delta ?? 0) + ').';
    case 'HAT_FINISHED':
      return p.winner === 'draw' ? 'Партия завершена вничью.' : 'Победа: ' + teamLabel(p.winner ?? '') + '.';
    default:
      return entry.code;
  }
}

function resolveHatChatTeam(member: RoomMember, view: HatView): 'red' | 'blue' | 'spectator' {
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
  { id: 'rounds', label: '3 раунда' },
  { id: 'score', label: 'Очки и разбор' },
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
              <strong>Цель и ход игры</strong>
              <p>
                Командная игра на объяснение слов на время. Игроки делятся на {config.teamCount} команды. В свой ход
                один участник объясняет выпадающие из шляпы слова, а команда их отгадывает за {config.turnSeconds} секунд.
              </p>
            </div>
            <div className="demo-rules-stat-grid">
              <div className="demo-rules-stat">
                <strong>{config.teamCount}</strong>
                <span>Команды</span>
              </div>
              <div className="demo-rules-stat">
                <strong>{config.turnSeconds}с</strong>
                <span>Время хода</span>
              </div>
              <div className="demo-rules-stat">
                <strong>{config.hatSize}</strong>
                <span>Слов в шляпе</span>
              </div>
              <div className="demo-rules-stat">
                <strong>{config.targetScore}</strong>
                <span>Цель очков</span>
              </div>
            </div>
            <div className="demo-rules-block ui-divider">
              <p>
                За каждое угаданное слово команда получает +1, за пропуск — штраф {config.skipPenalty}. Объясняющий
                ротируется после каждого хода. Побеждает команда, первой достигшая цели, либо набравшая максимум очков
                после всех раундов.
              </p>
            </div>
          </>
        )}

        {activeTab === 'rounds' && (
          <>
            <div className="demo-rules-block">
              <p><strong>Раунд 1 — Словами:</strong> объясняйте любыми словами без однокоренных.</p>
              <p><strong>Раунд 2 — Жестами:</strong> только пантомима, без слов и звуков.</p>
              <p><strong>Раунд 3 — Одним словом:</strong> можно назвать ровно одно слово-ассоциацию.</p>
            </div>
            <div className="demo-rules-callout">
              <strong>Режим «До цели»</strong>
              <p>
                В режиме без фиксированных раундов шляпа перетасовывается и игра продолжается, пока одна из команд
                не достигнет {config.targetScore} очков.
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
                    <td>слово угадано — уходит из шляпы</td>
                  </tr>
                  <tr>
                    <td><strong>{config.skipPenalty}</strong></td>
                    <td>пропуск — слово возвращается в конец шляпы</td>
                  </tr>
                  <tr>
                    <td><strong>0</strong></td>
                    <td>таймаут — слово возвращается в шляпу без очков</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="demo-rules-callout">
              <strong>Разбор хода</strong>
              <p>
                После окончания таймера объясняющий или хост может кликом по слову в ленте справа поправить спорный
                вердикт: пропуск → угадано, угадано → пропуск, пропуск → таймаут.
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
              <span>Начать ход / пауза / передать ход</span>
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

  return (
    <Suspense fallback={<div className="game-loading">Загружаем стол «Шляпы»…</div>}>
      <HatArena
        view={view}
        viewer={{ playerId: you.playerId, isHost: you.isHost }}
        participants={participants}
        serverTimeOffset={room.serverTimeOffset}
        onAction={(action: HatAction) => room.sendGameAction(action)}
        onPlayerClick={openMemberMenu}
        rolesLocked={rolesLocked}
        onPlayerColorChange={(playerId, color) => room.sendMemberUpdate({ action: 'set_color', targetPlayerId: playerId, color })}
        Tooltip={Tooltip}
        hostActions={you.isHost ? (
          <HostTableActions
            rolesLocked={rolesLocked}
            gameFinished={view.phase === 'finished'}
            onToggleLock={() => room.sendSettings({ rolesLocked: !rolesLocked })}
            onReshuffleWords={() => room.sendHostAction({ action: 'reshuffle_words' })}
            onNewGame={() => room.sendHostAction({ action: 'new_game' })}
          />
        ) : undefined}
      />
    </Suspense>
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
        ...(member.color ? { color: member.color } : {}),
        connected: member.connected,
        isHost: member.isHost,
        ...(member.supporter ? { supporter: true } : {}),
      })),
    [members],
  );

  const spectators = useMemo(() => {
    if (!view) return [] as RoomMember[];
    const assigned = new Set<string>();
    for (const team of view.teams) {
      for (const id of team.memberIds) assigned.add(id);
    }
    return members.filter((m) => !assigned.has(m.id));
  }, [members, view]);

  const isSpectator = Boolean(you && spectators.some((s) => s.id === you.playerId));

  const hatJournalEntries = useMemo<RoomJournalItem[]>(() => (view?.journal ?? []).map((entry) => ({
    id: 'hat-' + entry.seq,
    ts: entry.at,
    text: formatHatJournalEntry(entry),
  })), [view?.journal]);

  const memberTeamInfo = useCallback((memberId: string): { team: HatTeamId | null; isExplainer: boolean } => {
    if (!view) return { team: null, isExplainer: false };
    for (const t of view.teams) {
      if (t.memberIds.includes(memberId)) {
        return { team: t.id, isExplainer: t.explainerId === memberId };
      }
    }
    return { team: null, isExplainer: false };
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
        <span className="demo-topbar__pill-mode">
          {view.totalRounds === 3 ? '3 РАУНДА' : 'ДО ' + view.config.targetScore}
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
          onApply={(config) => room.sendGameAction({ type: 'hat_configure', ...config })}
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
            memberId={member.id}
            memberTeam={info.team}
            isExplainer={info.isExplainer}
            activeTeams={view.teams.map((t) => t.id)}
            isSelf={isSelf}
            viewerIsHost={you?.isHost ?? false}
            rolesLocked={rolesLocked}
            onJoinTeam={(team) => room.sendGameAction({ type: 'hat_join_team', team, targetPlayerId: member.id })}
            onSetExplainer={(team) => room.sendGameAction({ type: 'hat_set_explainer', team, targetPlayerId: member.id })}
            onLeaveTeam={() => room.sendGameAction({ type: 'hat_leave_team', targetPlayerId: member.id })}
            close={close}
          />
        );
      }}
    >
      {({ members: shellMembers, sound, chatOpen, openMemberMenu }) => (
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
  { id: 'demo-p1', name: 'Аня', color: '#e67e6e', isHost: true, connected: true },
  { id: 'demo-p2', name: 'Борис', color: '#d99a56', connected: true },
  { id: 'demo-p3', name: 'Вика', color: '#6ca6d6', connected: true },
  { id: 'demo-p4', name: 'Глеб', color: '#8f9be8', connected: true },
  { id: 'demo-p5', name: 'Дима', color: '#63b583', connected: true },
  { id: 'demo-p6', name: 'Ева', color: '#d9b55c', connected: true },
  { id: 'demo-spec', name: 'Зритель', color: '#9a9aa6', connected: true },
];

function createDemoHatState(): HatState {
  const now = Date.now();
  let state = createHatGame({
    seed: 20261206,
    now,
    config: {
      teamCount: 4,
      turnSeconds: 45,
      hatSize: 30,
      targetScore: 30,
      skipPenalty: -1,
      roundsMode: 'classic_3',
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
    () => ({ playerId: activeParticipant.id, isHost: Boolean(activeParticipant.isHost) }),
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
      setGameState((prev) => {
        try {
          return applyHatAction(prev, viewer, action, { now: Date.now() });
        } catch (err) {
          setToast(err instanceof Error ? err.message : 'Недопустимое действие');
          return prev;
        }
      });
    },
    [viewer],
  );

  const view = useMemo(() => projectHatState(gameState, viewer), [gameState, viewer]);

  return (
    <div className="demo-room ui-canvas">
      <header className="demo-topbar">
        <div className="demo-topbar__left">
          <HatBrand onClick={() => navigate('/')} />
          <UiButton className="demo-topbar__admin" onClick={() => setRulesOpen(true)}>
            <SettingsIcon />
            <span>Правила</span>
          </UiButton>
        </div>

        <div className="demo-topbar__center">
          <UiChip className="demo-topbar__pill">
            <span className="demo-topbar__pill-mode">
              {view.totalRounds === 3 ? '3 РАУНДА' : 'ДО ' + view.config.targetScore}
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
            onApply={(config) => handleAction({ type: 'hat_configure', ...config })}
            close={() => setSettingsOpen(false)}
          />
        </UiModal>
      )}

      {rulesOpen && <HatRulesModal onClose={() => setRulesOpen(false)} config={view.config} />}
      <UiToast open={Boolean(toast)} title={toast ?? ''} onClose={() => setToast(null)} />
    </div>
  );
}
