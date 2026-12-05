import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  applyHatAction,
  createHatGame,
  expireHatTurn,
  projectHatState,
  type HatAction,
  type HatState,
  type HatView,
} from '@tabletop/game-hat/core';
import type { HatParticipant } from '@tabletop/game-hat';

import { ChatWindow } from '../../chat/ChatWindow';
import { UiCheckIcon, UiLinkIcon } from '../../components/UiIcons';
import {
  Tooltip,
  UiBetaBadge,
  UiButton,
  UiIconButton,
  UiModal,
  UiToast,
} from '../../components/ui';
import { ChatIcon, RulesIcon } from '../codenames/icons';
import { useCopyRoomLink } from '../codenames/HostSettings';
import {
  loadChatSoundMuted,
  playCardPickSound,
  playChatSendSound,
  playUiSound,
  saveChatSoundMuted,
} from '../codenames/sound';
import { AccountMenu } from '../../profile/ProfileUI';
import { FriendsButton } from '../../social/FriendsPanel';
import type { RoomState } from '../../network/useRoom';
import '@tabletop/game-hat/styles.css';
import './hat-shell.css';

const HatArena = lazy(() =>
  import('@tabletop/game-hat').then((module) => ({
    default: module.HatArena,
  })),
);

function HatRulesModal({ onClose }: { onClose: () => void }) {
  return (
    <UiModal
      onClose={onClose}
      title="Правила игры «Шляпа»"
      ariaLabel="Правила игры Шляпа"
      backdropClassName="profile-modal-backdrop"
      className="profile-modal"
      headerClassName="profile-modal__header"
      autoFocusClose={false}
    >
      <div className="hat-rules">
        <p>
          Командная игра на объяснение слов на время. Игроки делятся на 2–4 команды. В свой ход один участник объясняет
          выпадающие из шляпы слова, а команда их отгадывает.
        </p>
        <h3>3 классических раунда</h3>
        <ul>
          <li><strong>Раунд 1 — Словами:</strong> объясняйте любыми словами без однокоренных.</li>
          <li><strong>Раунд 2 — Жестами:</strong> только пантомима, без слов и звуков.</li>
          <li><strong>Раунд 3 — Одним словом:</strong> можно назвать ровно одно слово-ассоциацию.</li>
        </ul>
        <h3>Очки и лента хода</h3>
        <ul>
          <li><strong>Угадали (D / →):</strong> +1 очко, слово уходит из шляпы.</li>
          <li><strong>Пропуск (A / ←):</strong> −1 (или 0 в настройках), слово возвращается в конец шляпы.</li>
          <li><strong>Разбор хода:</strong> после окончания таймера объясняющий или хост может кликом по слову в ленте поправить спорный вердикт.</li>
        </ul>
      </div>
    </UiModal>
  );
}

/** Сетевой вид комнаты «Шляпа», подключаемый из RoomPage при gameId === 'hat'. */
export function HatRoomView({ room, code }: { room: RoomState; code: string }) {
  const navigate = useNavigate();
  const { state } = room;
  const [rulesOpen, setRulesOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatSoundMuted, setChatSoundMuted] = useState(loadChatSoundMuted);
  const [unreadCount, setUnreadCount] = useState(0);
  const seenChatRef = useRef(0);
  const lastCueSeqRef = useRef(0);
  const { copied, handleCopyLink } = useCopyRoomLink();

  const view = (state?.gameView ?? null) as HatView | null;
  const you = state?.you ?? null;

  useEffect(() => {
    if (!view?.lastCue) return;
    if (view.lastCue.seq <= lastCueSeqRef.current) return;
    lastCueSeqRef.current = view.lastCue.seq;
    if (view.lastCue.kind === 'word_guessed') {
      playCardPickSound();
    } else if (view.lastCue.kind === 'turn_timeout' || view.lastCue.kind === 'game_finished') {
      playUiSound('switch');
    }
  }, [view?.lastCue]);

  useEffect(() => {
    if (chatOpen) {
      seenChatRef.current = room.chat.length;
      setUnreadCount(0);
    } else if (room.chat.length > seenChatRef.current) {
      setUnreadCount((c) => c + (room.chat.length - seenChatRef.current));
      seenChatRef.current = room.chat.length;
    }
  }, [chatOpen, room.chat.length]);

  const participants: HatParticipant[] = useMemo(
    () =>
      (state?.members ?? []).map((member) => ({
        id: member.playerId,
        name: member.nickname,
        color: member.color,
        connected: member.connected,
        isHost: member.isHost,
      })),
    [state?.members],
  );

  const chatMembers = useMemo(
    () =>
      (state?.members ?? []).map((member) => ({
        id: member.playerId,
        name: member.nickname,
        team: member.team ?? ('spectator' as const),
        connected: member.connected,
      })),
    [state?.members],
  );

  if (!state || !you) {
    return (
      <div className="home ui-canvas">
        <p className="home__subtitle">Подключаемся к «Шляпе»…</p>
      </div>
    );
  }

  if (!view) {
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

  return (
    <div className="hat-shell">
      <header className="hat-shell__header">
        <div className="hat-shell__left">
          <button type="button" className="hat-shell__brand" onClick={() => navigate('/')}>
            КОДИК
          </button>
          <span className="hat-shell__game-pill">
            <span>Шляпа</span>
            <UiBetaBadge
              variant="icon"
              placement="edge"
              tooltip="Прототип игры «Шляпа» в бета-тестировании"
            />
          </span>
          <UiButton size="sm" onClick={() => setRulesOpen(true)}>
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
        </div>

        <div className="hat-shell__center">
          <Tooltip content={copied ? 'Ссылка скопирована' : 'Скопировать ссылку на комнату'}>
            <button type="button" className="hat-shell__code-btn" onClick={() => handleCopyLink()}>
              {copied ? <UiCheckIcon /> : <UiLinkIcon />}
              <span>{code}</span>
            </button>
          </Tooltip>
        </div>

        <div className="hat-shell__right">
          <Tooltip content="Чат комнаты">
            <UiIconButton
              className="tt-chat-header-trigger"
              aria-label="Чат комнаты"
              active={chatOpen}
              onClick={() => setChatOpen((prev) => !prev)}
            >
              <ChatIcon />
              {unreadCount > 0 && !chatOpen && (
                <span className="demo-chat-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>
              )}
            </UiIconButton>
          </Tooltip>
          <FriendsButton />
          <AccountMenu />
        </div>
      </header>

      <div className="hat-shell__body">
        <Suspense fallback={<div className="ui-kit-loading">Загружаем стол «Шляпы»…</div>}>
          <HatArena
            view={view}
            viewer={{ playerId: you.playerId, isHost: you.isHost }}
            participants={participants}
            serverTimeOffset={room.serverTimeOffset}
            onAction={(action: HatAction) => room.sendGameAction(action)}
            {...(you.isHost ? { onNewGame: () => room.sendHostAction({ action: 'new_game' }) } : {})}
          />
        </Suspense>
      </div>

      <ChatWindow
        open={chatOpen}
        onOpen={() => setChatOpen(true)}
        unreadCount={unreadCount}
        onClose={() => setChatOpen(false)}
        messages={room.chat}
        members={chatMembers}
        currentPlayerId={you.playerId}
        currentTeam={you.team ?? 'spectator'}
        soundMuted={chatSoundMuted}
        onToggleSound={() => {
          setChatSoundMuted((current) => {
            const next = !current;
            saveChatSoundMuted(next);
            return next;
          });
        }}
        onSend={(text) => {
          void room.sendChat(text).then((res) => {
            if (res.ok) playChatSendSound();
          });
        }}
      />

      {rulesOpen && <HatRulesModal onClose={() => setRulesOpen(false)} />}

      <UiToast
        open={Boolean(room.errorCode)}
        title={`Ошибка действия: ${room.errorCode ?? ''}`}
        onClose={room.clearError}
      />
    </div>
  );
}

const DEMO_PARTICIPANTS: readonly HatParticipant[] = [
  { id: 'demo-p1', name: 'Аня', isHost: true, connected: true },
  { id: 'demo-p2', name: 'Борис', connected: true },
  { id: 'demo-p3', name: 'Вика', connected: true },
  { id: 'demo-p4', name: 'Глеб', connected: true },
  { id: 'demo-p5', name: 'Дима', connected: true },
  { id: 'demo-p6', name: 'Ева', connected: true },
  { id: 'demo-spec', name: 'Зритель', connected: true },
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
  const navigate = useNavigate();
  const [gameState, setGameState] = useState<HatState>(() => createDemoHatState());
  const [activeViewerId, setActiveViewerId] = useState<string>('demo-p1');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const activeParticipant = DEMO_PARTICIPANTS.find((p) => p.id === activeViewerId) ?? DEMO_PARTICIPANTS[0]!;
  const viewer = useMemo(
    () => ({ playerId: activeParticipant.id, isHost: Boolean(activeParticipant.isHost) }),
    [activeParticipant],
  );

  // Локальный авторитетный тик истечения таймера для демо-режима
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
    <div className="hat-shell">
      <header className="hat-shell__header">
        <div className="hat-shell__left">
          <button type="button" className="hat-shell__brand" onClick={() => navigate('/')}>
            КОДИК
          </button>
          <span className="hat-shell__game-pill">
            <span>Шляпа</span>
            <UiBetaBadge
              variant="icon"
              placement="edge"
              tooltip="Интерактивный прототип игры «Шляпа»"
            />
          </span>
          <UiButton size="sm" onClick={() => setRulesOpen(true)}>
            <RulesIcon />
            <span>Правила</span>
          </UiButton>
        </div>

        <div className="hat-shell__center">
          <span className="hat-shell__code-btn">{roomCode}</span>
          <select
            className="hat-shell__viewer-select"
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

        <div className="hat-shell__right">
          <UiButton size="sm" onClick={() => navigate('/')}>
            На главную
          </UiButton>
          <AccountMenu />
        </div>
      </header>

      <div className="hat-shell__body">
        <Suspense fallback={<div className="ui-kit-loading">Загружаем стол «Шляпы»…</div>}>
          <HatArena
            view={view}
            viewer={viewer}
            participants={DEMO_PARTICIPANTS}
            onAction={handleAction}
            onNewGame={() => setGameState(createDemoHatState())}
          />
        </Suspense>
      </div>

      {rulesOpen && <HatRulesModal onClose={() => setRulesOpen(false)} />}
      <UiToast open={Boolean(toast)} title={toast ?? ''} onClose={() => setToast(null)} />
    </div>
  );
}
