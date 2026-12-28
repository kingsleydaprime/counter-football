import { DurableObject } from 'cloudflare:workers';

// Files in public/ are served before this runs, so only /ws and /api get here.
export default {
  fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/ok') return new Response('ok');
    const code = pathname.match(/^\/ws\/([a-z0-9]{6}|[a-z0-9]{10})$/)?.[1]; // 10 is the old length, for links already sent
    if (!code) return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

const WEEK = 7 * 24 * 3600 * 1000;

// One Room per match. It does not run the physics: the player who flicks sends the
// flick and the result together, and the room checks it was their turn, saves it and passes it on.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.r = (await ctx.storage.get('r')) ?? null; });
  }

  fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server); // may sleep between moves
    return new Response(null, { status: 101, webSocket: client });
  }

  seat(ws) { return ws.deserializeAttachment()?.seat; }
  send(ws, m) { try { ws.send(JSON.stringify(m)); } catch {} }
  players(except) { return this.ctx.getWebSockets().filter(w => w !== except && w.readyState === 1 && this.seat(w) !== undefined); }
  all(m, except) { for (const w of this.players(except)) this.send(w, m); }

  save() {
    this.ctx.storage.put('r', this.r);
    this.ctx.storage.setAlarm(Date.now() + WEEK);
  }

  sync(ws, rejected = false) {
    const { seats, cfg, m, n, st, first, quit, again } = this.r, seat = this.seat(ws);
    this.send(ws, {
      t: 'sync', rejected, seat, cfg, m, n, st, first, quit, again, started: seats.length === 2,
      peer: this.players(ws).some(w => this.seat(w) === 1 - seat),
    });
  }

  webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 30000) return ws.close(1009, 'Too big');
    let d;
    try { d = JSON.parse(raw); } catch { return; }
    if (!d || typeof d !== 'object') return;
    if (d.t === 'join') return this.join(ws, d);
    const seat = this.seat(ws), r = this.r;
    if (seat === undefined || !r || r.seats.length < 2) return;
    const over = r.quit !== null || r.st?.phase === 'end';

    if (d.t === 'move') {
      const turn = r.st ? r.st.turn : r.first, st = d.st;
      const ok = !over && seat === turn && d.n === r.n + 1 && d.m === r.m && ['flick', 'throw'].includes(d.kind)
        && st && [0, 1].includes(st.turn) && Array.isArray(st.caps) && st.caps.length === 2 * (r.cfg.n + 1);
      if (!ok) return this.sync(ws, true); // tells the page to drop that move, not resend it
      r.n++; r.st = st; this.save();
      this.send(ws, { t: 'ok', n: r.n });
      this.all(d, ws);
    } else if (d.t === 'quit' && !over) {
      r.n++; r.quit = seat; this.save();
      this.all({ t: 'quit', n: r.n, seat });
    } else if (d.t === 'again' && over) {
      if (!r.again.includes(seat)) r.again.push(seat);
      if (r.again.length === 2) { this.fresh(); for (const w of this.players()) this.sync(w); }
      else this.all({ t: 'again', seat }, ws);
      this.save();
    } else if (d.t === 'sync') this.sync(ws);
  }

  fresh() {
    Object.assign(this.r, { m: (this.r.m ?? 0) + 1, n: 0, st: null, quit: null, again: [], first: Math.random() < 0.5 ? 0 : 1 });
  }

  join(ws, d) {
    if (typeof d.token !== 'string' || d.token.length < 10 || d.token.length > 60) return ws.close(1008, 'Bad token');
    if (!this.r) {
      const c = d.cfg;
      if (!c || ![1, 3, 5].includes(c.goals) || ![3, 4, 5, 6, 7].includes(c.n)) { this.send(ws, { t: 'gone' }); return ws.close(4004, 'No such match'); }
      this.r = { seats: [], cfg: { goals: c.goals, n: c.n, mins: 0 } };
      this.fresh();
    }
    const { seats } = this.r;
    let seat = seats.indexOf(d.token);
    const isNew = seat < 0;
    if (isNew) {
      if (seats.length === 2) { this.send(ws, { t: 'full' }); return ws.close(4003, 'Match is full'); }
      seat = seats.push(d.token) - 1;
      this.save();
    }
    for (const w of this.players(ws)) if (this.seat(w) === seat) { w.serializeAttachment({}); w.close(4001, 'Opened somewhere else'); }
    ws.serializeAttachment({ seat });
    this.sync(ws);
    for (const w of this.players(ws)) isNew ? this.sync(w) : this.send(w, { t: 'peer', on: true });
  }

  left(ws) {
    const seat = this.seat(ws);
    if (seat !== undefined && !this.players(ws).some(w => this.seat(w) === seat)) this.all({ t: 'peer', on: false }, ws);
  }
  webSocketClose(ws) { this.left(ws); try { ws.close(); } catch {} }
  webSocketError(ws) { this.left(ws); }

  async alarm() { // forget matches nobody has touched for a week
    for (const w of this.ctx.getWebSockets()) w.close(4004, 'Match expired');
    await this.ctx.storage.deleteAll();
    this.r = null;
  }
}
