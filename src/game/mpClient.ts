import {
  KeeperChoice,
  MpRoomState,
  MpSwipePayload,
  MpTurnResolvedEvent,
  MpTurnSnapshot,
} from './types';

export type MpConnectionStatus = 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';

export type MpServerEvent =
  | { type: 'connection'; status: MpConnectionStatus }
  | { type: 'room:state'; state: MpRoomState }
  | { type: 'mp:turnStart'; turn: MpTurnSnapshot; scores: { P1: number; P2: number }; saves: { P1: number; P2: number } }
  | { type: 'mp:opponentStatus'; turnNumber: number; shotSubmitted: boolean; defenderLocked: boolean; defendDeadlineMs: number | null }
  | { type: 'mp:keeperAck'; turnNumber: number; choice: KeeperChoice; locked: boolean }
  | ({ type: 'mp:shotResolved' } & MpTurnResolvedEvent)
  | { type: 'mp:error'; code: string; message: string };

const CLIENT_ID_KEY = 'the_shootout_mp_client_id';
const PLAYER_NAME_KEY = 'the_shootout_mp_player_name';

export function getMpClientId(): string {
  try {
    const existing = sessionStorage.getItem(CLIENT_ID_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `mp_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    sessionStorage.setItem(CLIENT_ID_KEY, generated);
    return generated;
  } catch {
    return `mp_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function loadMpPlayerName(): string {
  try {
    return localStorage.getItem(PLAYER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveMpPlayerName(name: string): void {
  try {
    localStorage.setItem(PLAYER_NAME_KEY, name.trim().slice(0, 24));
  } catch {
    // ignore storage errors
  }
}

export class MpClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<(ev: MpServerEvent) => void>();
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private queue: string[] = [];
  private activeRoomCode: string | null = null;
  private lastName = '';
  public status: MpConnectionStatus = 'DISCONNECTED';

  public subscribe(listener: (ev: MpServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(ev: MpServerEvent): void {
    for (const listener of this.listeners) {
      listener(ev);
    }
  }

  public connect(): void {
    this.closedByUser = false;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.status = 'CONNECTING';
    this.emit({ type: 'connection', status: 'CONNECTING' });

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.status = 'CONNECTED';
      this.emit({ type: 'connection', status: 'CONNECTED' });

      // Flush pending messages queued while connecting
      while (this.queue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const msg = this.queue.shift();
        if (msg) ws.send(msg);
      }

      // Auto-reclaim seat if reconnecting after a dropped connection
      if (this.activeRoomCode) {
        this.send({
          type: 'room:join',
          clientId: getMpClientId(),
          roomCode: this.activeRoomCode,
          name: this.lastName || 'Player',
        });
      }
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data));
        if (data?.type === 'room:state' && data.state?.roomCode) {
          this.activeRoomCode = data.state.roomCode;
        }
        if (data && typeof data.type === 'string') {
          this.emit(data as MpServerEvent);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.status = 'DISCONNECTED';
      this.emit({ type: 'connection', status: 'DISCONNECTED' });

      if (!this.closedByUser) {
        const delay = Math.min(8000, 600 * Math.pow(1.6, this.reconnectAttempts));
        this.reconnectAttempts += 1;
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  public disconnect(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.status = 'DISCONNECTED';
  }

  private send(payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(serialized);
    } else {
      if (this.queue.length < 20) {
        this.queue.push(serialized);
      }
      this.connect();
    }
  }

  public createRoom(name: string, teamId: string, takerIds: string[]): void {
    this.lastName = name;
    this.activeRoomCode = null;
    this.send({
      type: 'room:create',
      clientId: getMpClientId(),
      name,
      teamId,
      takerIds,
    });
  }

  public joinRoom(roomCode: string, name: string, teamId: string, takerIds: string[]): void {
    this.lastName = name;
    this.send({
      type: 'room:join',
      clientId: getMpClientId(),
      roomCode: roomCode.trim().toUpperCase(),
      name,
      teamId,
      takerIds,
    });
  }

  public updateSelection(name: string, teamId: string, takerIds: string[], ready?: boolean): void {
    this.lastName = name;
    this.send({
      type: 'room:updateSelection',
      name,
      teamId,
      takerIds,
      ...(typeof ready === 'boolean' ? { ready } : {}),
    });
  }

  public leaveRoom(): void {
    this.activeRoomCode = null;
    this.send({ type: 'room:leave' });
  }

  public sendKeeperChoice(turnNumber: number, choice: KeeperChoice, locked: boolean): void {
    this.send({
      type: 'mp:keeperChoice',
      turnNumber,
      choice,
      locked,
    });
  }

  public submitShot(turnNumber: number, swipe: MpSwipePayload): void {
    this.send({
      type: 'mp:submitShot',
      turnNumber,
      swipe,
    });
  }

  public sendReadyNext(turnNumber: number): void {
    this.send({
      type: 'mp:readyNext',
      turnNumber,
    });
  }

  public requestRematch(): void {
    this.send({ type: 'match:rematch' });
  }
}
