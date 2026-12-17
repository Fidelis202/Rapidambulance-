import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getInMemorySessionToken, auth } from '../lib/firebase.ts';

export function useRapidSocket(
  roomType: 'dispatch' | 'emergency' | 'none',
  roomKey: string | undefined,
  onEvent: (eventName: string, payload: unknown) => void,
  trackingToken?: string,
): { isConnected: boolean; lastEventAt: number | null } {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const [isConnected, setIsConnected] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<number | null>(null);

  useEffect(() => {
    if (roomType === 'none') {
      setIsConnected(false);
      return;
    }

    let socket: Socket | null = null;
    let cancelled = false;
    let hasConnectedOnce = false;

    const connectSocket = async () => {
      let token = getInMemorySessionToken();
      if (!token) {
        await auth.authStateReady();
        if (auth.currentUser) {
          token = await auth.currentUser.getIdToken().catch(() => null);
        }
      }
      if (cancelled) return;

      socket = io({
        path: '/socket.io',
        transports: ['polling', 'websocket'],
        withCredentials: true,
        auth: token ? { token } : undefined,
      });

      socket.on('connect', () => {
        setIsConnected(true);
        if (roomType === 'dispatch') {
          socket?.emit('join:dispatch');
        } else if (roomType === 'emergency' && roomKey) {
          socket?.emit('join:emergency', { refCode: roomKey, trackingToken: trackingToken || '' });
        }
        if (hasConnectedOnce) {
          setLastEventAt(Date.now());
          onEventRef.current('socket:reconnected', {});
        }
        hasConnectedOnce = true;
      });

      socket.on('disconnect', () => {
        setIsConnected(false);
      });

      const events = [
        // Canonical real-time dispatch & operational events
        'emergency.created',
        'emergency.updated',
        'emergency.priority_changed',
        'dispatch.acknowledged',
        'dispatch.recommended',
        'dispatch.assigned',
        'dispatch.rejected',
        'dispatch.escalated',
        'ambulance.location_updated',
        'ambulance.status_updated',
        'ambulance.offline',
        'crew.accepted',
        'crew.rejected',
        'hospital.referral_created',
        'hospital.referral_accepted',
        'hospital.referral_rejected',
        'patient.arrived_at_hospital',
        'patient.handover_completed',
        'dispatch.shift_handover',
        // Existing compatibility events
        'emergency:received',
        'emergency:assigned',
        'emergency:escalated',
        'emergency:status',
        'emergency:cancelled',
        'assignment:accepted',
        'assignment:rejected',
        'gps:updated',
        'hospital:capacity',
        'hospital:referral',
      ];

      for (const evt of events) {
        socket.on(evt, (payload: unknown) => {
          setLastEventAt(Date.now());
          onEventRef.current(evt, payload);
        });
      }
    };

    connectSocket();

    return () => {
      cancelled = true;
      setIsConnected(false);
      socket?.disconnect();
    };
  }, [roomType, roomKey, trackingToken]);

  return { isConnected, lastEventAt };
}
