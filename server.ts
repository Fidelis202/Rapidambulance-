import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as dotenv from 'dotenv';
import express from 'express';
import { eq, ilike } from 'drizzle-orm';
import { Server as SocketIOServer } from 'socket.io';
import { db } from './src/db/index.ts';
import { ambulances, emergencyRequests } from './src/db/schema.ts';
import { computeEffectivePermissions } from './src/lib/rbac.ts';
import { resolveAuthFromCredentials } from './src/middleware/auth.ts';
import { registerApiRoutes } from './src/server/routes.ts';
import { parseCookieHeader, SESSION_COOKIE_NAME } from './src/server/session.ts';

dotenv.config();

export function createRapidApp() {
  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: false },
  });

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Authenticate Socket.IO handshake where credentials are provided
  io.use(async (socket, next) => {
    try {
      const authToken =
        typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token.trim()
          ? socket.handshake.auth.token.trim()
          : null;
      const cookieToken = parseCookieHeader(socket.handshake.headers.cookie, SESSION_COOKIE_NAME);
      if (authToken || cookieToken) {
        const resolved = await resolveAuthFromCredentials(authToken, cookieToken);
        if (resolved && resolved.dbUser.accountStatus === 'ACTIVE') {
          socket.data.dbUser = resolved.dbUser;
          socket.data.permissions = computeEffectivePermissions(
            resolved.dbUser.role,
            resolved.dbUser.extraPermissionsJson,
            resolved.dbUser.deniedPermissionsJson,
          );
        }
      }
      next();
    } catch {
      next();
    }
  });

  io.on('connection', (socket) => {
    socket.on('join:dispatch', () => {
      const perms: string[] = Array.isArray(socket.data.permissions) ? socket.data.permissions : [];
      if (!perms.includes('emergency:read_all')) {
        socket.emit('error:unauthorized', { channel: 'dispatch-command' });
        return;
      }
      socket.join('dispatch-command');
    });

    socket.on('join:emergency', async (payload: string | { refCode?: string; trackingToken?: string }) => {
      const refCode = typeof payload === 'string' ? payload.trim() : String(payload?.refCode ?? '').trim();
      const trackingToken = typeof payload === 'object' ? String(payload?.trackingToken ?? '').trim() : '';
      if (!refCode) return;

      const perms: string[] = Array.isArray(socket.data.permissions) ? socket.data.permissions : [];
      if (perms.includes('emergency:read_all')) {
        socket.join(`emergency:${refCode}`);
        return;
      }

      const found = await db
        .select()
        .from(emergencyRequests)
        .where(ilike(emergencyRequests.referenceCode, refCode))
        .limit(1);
      const em = found[0];
      if (!em) return;

      const user = socket.data.dbUser;
      const tokenExpired =
        Boolean(em.guestTrackingExpiresAt) &&
        new Date(em.guestTrackingExpiresAt!).getTime() < Date.now();
      const isClosedForGuest = ['CLOSED', 'CANCELLED', 'COMPLETED', 'HANDED_OVER', 'HANDOVER_COMPLETED'].includes(em.status);
      const hasGuestToken =
        Boolean(trackingToken) &&
        trackingToken === em.guestTrackingToken &&
        !tokenExpired &&
        !isClosedForGuest;
      let allowed = hasGuestToken;

      if (!allowed && user) {
        if (em.patientUserId === user.id) allowed = true;
        else if (user.organisationType === 'HOSPITAL' && em.targetHospitalId === user.organisationId) allowed = true;
        else if (user.organisationType === 'CORPORATE' && em.corporateId === user.organisationId) allowed = true;
        else if (user.organisationType === 'PROVIDER' && em.assignedAmbulanceId) {
          const amb = await db.select().from(ambulances).where(eq(ambulances.id, em.assignedAmbulanceId)).limit(1);
          if (amb[0]?.providerId === user.organisationId) allowed = true;
        }
      }

      if (allowed) {
        socket.join(`emergency:${refCode}`);
      } else {
        socket.emit('error:unauthorized', { channel: `emergency:${refCode}` });
      }
    });
  });

  function broadcastEvent(eventName: string, payload: unknown, room?: string) {
    io.to('dispatch-command').emit(eventName, payload);
    if (room) {
      io.to(room).emit(eventName, payload);
    }
  }

  registerApiRoutes(app, broadcastEvent);

  return { app, server, io };
}

async function startServer() {
  const { app, server } = createRapidApp();
  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const data = {};
  return {
    get data() { return data; },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RapidAmbulance server running on http://0.0.0.0:${PORT}`);
  });
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint && process.env['NODE_ENV'] !== 'test') {
  startServer();
}
