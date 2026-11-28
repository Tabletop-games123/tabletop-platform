import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';

import type { CodenamesView } from '@tabletop/game-codenames/core';
import type {
  ChatMessageDTO,
  GameAction,
  HostAction,
  MemberUpdate,
  RoomStateMessage,
  SeatChange,
  UpdateSettings,
} from '@tabletop/shared';

const PROTOCOL_VERSION = 1;

interface CommandAckLike {
  status?: 'accepted' | 'duplicate' | 'rejected';
  errorCode?: string;
}

export interface RoomState {
  state: RoomStateMessage<CodenamesView> | null;
  chat: ChatMessageDTO[];
  errorCode: string | null;
  connected: boolean;
  serverTimeOffset: number;
  sendGameAction: (action: GameAction) => void;
  sendSeat: (change: SeatChange) => void;
  sendMemberUpdate: (update: MemberUpdate) => void;
  sendSettings: (update: UpdateSettings) => void;
  sendHostAction: (action: HostAction) => void;
  sendChat: (text: string) => void;
  clearError: () => void;
}

export function useRoom(code: string | null): RoomState {
  const [state, setState] = useState<RoomStateMessage<CodenamesView> | null>(null);
  const [chat, setChat] = useState<ChatMessageDTO[]>([]);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [serverTimeOffset, setServerTimeOffset] = useState(0);

  const socketRef = useRef<Socket | null>(null);
  const stateRef = useRef<RoomStateMessage<CodenamesView> | null>(null);
  stateRef.current = state;
  const codeRef = useRef<string | null>(code);
  codeRef.current = code;

  useEffect(() => {
    if (!code) {
      return;
    }

    const socket = io({ withCredentials: true });
    socketRef.current = socket;

    const join = () => {
      socket.emit('room:join', { code }, (result: { ok: boolean; data?: RoomStateMessage; code?: string }) => {
        if (result?.ok && result.data) {
          const next = result.data as RoomStateMessage<CodenamesView>;
          setState(next);
          setServerTimeOffset(next.serverNow - Date.now());
          setErrorCode(null);
        } else {
          setErrorCode(result?.code ?? 'ERR_ROOM_NOT_FOUND');
        }
      });
    };

    socket.on('connect', () => {
      setConnected(true);
      join();
    });
    socket.on('room:state', (message: RoomStateMessage) => {
      const next = message as RoomStateMessage<CodenamesView>;
      setState(next);
      setServerTimeOffset(next.serverNow - Date.now());
    });
    socket.on('chat:message', (message: ChatMessageDTO) => {
      setChat((current) => [...current, message]);
    });
    socket.on('system:error', (error: { code: string; message?: string }) => {
      if (error.code === 'ERR_SESSION_TAKEN_OVER') {
        return;
      }
      setErrorCode(error.code);
    });
    socket.on('connect_error', (error) => {
      setConnected(false);
      setErrorCode(error.message || 'ERR_CONNECT');
    });
    socket.on('disconnect', () => {
      setConnected(false);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [code]);

  const send = useCallback((event: string, payload: unknown, withMatchId: boolean) => {
    const socket = socketRef.current;
    const roomCode = codeRef.current;
    if (!socket || !roomCode) {
      return;
    }
    const matchId = stateRef.current?.matchId;
    const envelope = {
      protocolVersion: PROTOCOL_VERSION,
      commandId: crypto.randomUUID(),
      roomCode,
      ...(withMatchId && matchId ? { matchId } : {}),
      payload,
    };
    socket.emit(event, envelope, (ack: CommandAckLike | undefined) => {
      if (ack?.status === 'rejected' && ack.errorCode) {
        setErrorCode(ack.errorCode);
      } else if (ack?.status === 'accepted' || ack?.status === 'duplicate') {
        setErrorCode(null);
      }
    });
  }, []);

  const sendGameAction = useCallback((action: GameAction) => {
    send('game:action', action, true);
  }, [send]);

  const sendSeat = useCallback((change: SeatChange) => {
    send('room:seat_change', change, false);
  }, [send]);

  const sendMemberUpdate = useCallback((update: MemberUpdate) => {
    send('room:member_update', update, false);
  }, [send]);

  const sendSettings = useCallback((update: UpdateSettings) => {
    send('room:update_settings', update, false);
  }, [send]);

  const sendHostAction = useCallback((action: HostAction) => {
    send('room:host_action', action, false);
  }, [send]);

  const sendChat = useCallback((text: string) => {
    const socket = socketRef.current;
    if (!socket) {
      return;
    }
    socket.emit('chat:send', { text }, (result: { ok: boolean; code?: string }) => {
      if (result && !result.ok && result.code) {
        setErrorCode(result.code);
      }
    });
  }, []);

  const clearError = useCallback(() => setErrorCode(null), []);

  return {
    state,
    chat,
    errorCode,
    connected,
    serverTimeOffset,
    sendGameAction,
    sendSeat,
    sendMemberUpdate,
    sendSettings,
    sendHostAction,
    sendChat,
    clearError,
  };
}
