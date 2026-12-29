// The switchboard: the ESP32 and Pip's phone both open a WebSocket to here, so neither has to
// reach the other over the local Wi-Fi (office and campus networks usually block that).
//
//   /device   the ESP32, with "Authorization: Bearer <STAND_KEY>"
//   /phone    Pip's page, with ?ticket=<short-lived ticket from Pip's /api/stand>
//
// Phone → stand:  {"t":"go","frames":[[pan,tilt,ms],...]}   degrees from centre
// Stand → phone:  {"t":"status","online":true}
import { checkTicket, sameText, cleanFrames } from './protocol.js';

const MAX_PHONES = 8;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!env.STAND_KEY) return new Response('STAND_KEY is not set', { status: 503 });
    const role = { '/device': 'device', '/phone': 'phone' }[url.pathname];
    if (!role) return new Response('Not found', { status: 404 });
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket only', { status: 426 });
    const ok = role === 'device'
      ? await sameText(request.headers.get('authorization') || '', `Bearer ${env.STAND_KEY}`)
      : await checkTicket(env.STAND_KEY, url.searchParams.get('ticket'));
    if (!ok) return new Response('Not allowed', { status: 401 });
    return env.STAND.get(env.STAND.idFromName('stand')).fetch(request);
  },
};

// One object holds both ends. It uses hibernating WebSockets, so an idle stand costs nothing.
export class Stand {
  constructor(state) {
    this.state = state;
    // Answered without waking the object up.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const role = new URL(request.url).pathname.slice(1);
    const [client, server] = Object.values(new WebSocketPair());
    if (role === 'device') {
      // A stand that lost power never says goodbye, so a new connection replaces the old one.
      for (const old of this.state.getWebSockets('device')) shut(old, 'replaced');
    } else if (this.open('phone').length >= MAX_PHONES) {
      return new Response('Too many phones', { status: 429 });
    }
    this.state.acceptWebSocket(server, [role]);
    if (role === 'device') this.tellPhones(true);
    else server.send(status(this.open('device').length > 0));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, data) {
    if (!this.state.getTags(ws).includes('phone') || typeof data !== 'string' || data.length > 2000) return;
    let msg; try { msg = JSON.parse(data); } catch { return; }
    const frames = msg?.t === 'go' ? cleanFrames(msg.frames) : null;
    if (!frames) return;
    for (const d of this.open('device')) send(d, JSON.stringify({ t: 'go', frames }));
  }

  webSocketClose(ws) { this.gone(ws); }
  webSocketError(ws) { this.gone(ws); }

  gone(ws) {
    if (this.state.getTags(ws).includes('device')) this.tellPhones(this.open('device').some(d => d !== ws));
    shut(ws, 'bye');
  }
  open(tag) { return this.state.getWebSockets(tag).filter(w => w.readyState === 1); }
  tellPhones(online) { for (const p of this.open('phone')) send(p, status(online)); }
}

const status = online => JSON.stringify({ t: 'status', online });
const send = (ws, text) => { try { ws.send(text); } catch { /* it's closing */ } };
const shut = (ws, why) => { try { ws.close(1000, why); } catch { /* already closed */ } };
