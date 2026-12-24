import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LiCommentsController, resolvePerson } from './li-comments.controller';

const MAP = JSON.stringify({ 'yakov@x.com': 'yakov', 'alex@x.com': 'alex' });
const KEY = 'super-secret-bridge-key';

describe('resolvePerson (per-user gate)', () => {
  it('maps a known email to its person', () => {
    expect(resolvePerson('yakov@x.com', MAP)).toBe('yakov');
    expect(resolvePerson('alex@x.com', MAP)).toBe('alex');
  });
  it('an unknown email -> null (no access)', () => {
    expect(resolvePerson('stranger@x.com', MAP)).toBeNull();
  });
  it('a missing email or map -> null', () => {
    expect(resolvePerson(undefined, MAP)).toBeNull();
    expect(resolvePerson('yakov@x.com', undefined)).toBeNull();
  });
  it('a malformed map -> null, no throw', () => {
    expect(resolvePerson('yakov@x.com', '{not json')).toBeNull();
  });
});

describe('LiCommentsController', () => {
  let ctrl: LiCommentsController;
  const yakov = { email: 'yakov@x.com' } as any;
  const stranger = { email: 'stranger@x.com' } as any;

  beforeEach(() => {
    ctrl = new LiCommentsController();
    process.env.LI_PERSON_MAP = MAP;
    process.env.LI_BRIDGE_BASE = 'https://helper.example';
    process.env.LI_BRIDGE_KEY = KEY;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.LI_PERSON_MAP;
    delete process.env.LI_BRIDGE_BASE;
    delete process.env.LI_BRIDGE_KEY;
  });

  it('GET lists the mapped user\'s cards, passing their person + the key header', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ cards: [{ card_id: 'c1' }], postedToday: 2 }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.list(yakov);
    expect(r).toEqual({ cards: [{ card_id: 'c1' }], postedToday: 2 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('kind=comments');
    expect(url).toContain('person=yakov');
    expect(init.headers['x-li-bridge-key']).toBe(KEY);
  });

  it('GET for an UNMAPPED user -> empty, bridge NOT called (per-user gate)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.list(stranger);
    expect(r).toEqual({ cards: [], postedToday: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('GET /replies lists the mapped user\'s reply cards, passing source=reply + person + key', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ cards: [{ card_id: 'r1', source: 'reply' }], postedToday: 0 }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.replies(yakov);
    expect(r).toEqual({ cards: [{ card_id: 'r1', source: 'reply' }], postedToday: 0 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('kind=comments');
    expect(url).toContain('person=yakov');
    expect(url).toContain('source=reply');
    expect(init.headers['x-li-bridge-key']).toBe(KEY);
  });

  it('GET list (proposed) does NOT send a source param — the bridge defaults it to comment', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ cards: [], postedToday: 0 }) }));
    vi.stubGlobal('fetch', fetchMock);
    await ctrl.list(yakov);
    expect(fetchMock.mock.calls[0][0]).not.toContain('source=');
  });

  it('GET /replies for an UNMAPPED user -> empty, bridge NOT called (per-user gate)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.replies(stranger);
    expect(r).toEqual({ cards: [], postedToday: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST skip for a mapped user posts action + derived person (never from the request)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, status: 'skipped' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.skip('c1', yakov);
    expect(r).toEqual({ ok: true, status: 'skipped' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'comment', action: 'skip', cardId: 'c1', person: 'yakov' });
  });

  it('POST mark-posted maps to action mark_posted', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, status: 'sent' }) }));
    vi.stubGlobal('fetch', fetchMock);
    await ctrl.markPosted('c1', yakov);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).action).toBe('mark_posted');
  });

  it('POST for an UNMAPPED user -> throws (403), bridge NOT called', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.skip('c1', stranger)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a non-200 from the bridge -> throws WITHOUT leaking the key', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 502, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.list(yakov)).rejects.toMatchObject({ message: expect.not.stringContaining(KEY) });
  });

  it('POST: a bridge 409 refusal (already acted) is RETURNED, not thrown, so the UI can surface it', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ ok: false, reason: 'not-new' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.skip('c1', yakov);
    expect(r).toEqual({ ok: false, reason: 'not-new' });
  });

  it('POST: a bridge 5xx still throws BadGateway (a down bridge is not a silent refusal)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.skip('c1', yakov)).rejects.toMatchObject({ message: expect.not.stringContaining(KEY) });
  });

  // --- lead-stage pipeline (phase 1) ---

  it('GET /pipeline lists the mapped user\'s pipeline cards, passing kind=pipeline + stage + key', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ cards: [{ card_id: 'c1', lead_stage: 'engaged' }] }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.pipeline('engaged', yakov);
    expect(r).toEqual({ cards: [{ card_id: 'c1', lead_stage: 'engaged' }] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('kind=pipeline');
    expect(url).toContain('person=yakov');
    expect(url).toContain('stage=engaged');
    expect(init.headers['x-li-bridge-key']).toBe(KEY);
  });

  it('GET /pipeline without a stage omits the stage param (whole pipeline)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ cards: [] }) }));
    vi.stubGlobal('fetch', fetchMock);
    await ctrl.pipeline(undefined, yakov);
    expect(fetchMock.mock.calls[0][0]).not.toContain('stage=');
  });

  it('GET /pipeline for an UNMAPPED user -> empty, bridge NOT called (per-user gate)', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.pipeline(undefined, stranger);
    expect(r).toEqual({ cards: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST /stage posts action set_stage + stage + note + derived person (never from the request)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, leadStage: 'engaged' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.setStage('c1', { stage: 'engaged', note: 'they replied' }, yakov);
    expect(r).toEqual({ ok: true, leadStage: 'engaged' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'comment', action: 'set_stage', cardId: 'c1', person: 'yakov', stage: 'engaged', note: 'they replied' });
  });

  it('POST /stage with stage null (clear) sends stage: null', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, leadStage: null }) }));
    vi.stubGlobal('fetch', fetchMock);
    await ctrl.setStage('c1', { stage: null }, yakov);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).stage).toBeNull();
  });

  it('POST /stage for an UNMAPPED user -> throws (403), bridge NOT called', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.setStage('c1', { stage: 'won' }, stranger)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST /stage: a bridge 400 bad-stage is RETURNED not thrown, so the UI can surface it', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ ok: false, reason: 'bad-stage' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.setStage('c1', { stage: 'nope' }, yakov);
    expect(r).toEqual({ ok: false, reason: 'bad-stage' });
  });

  it('POST /stage: a bridge 5xx still throws BadGateway', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.setStage('c1', { stage: 'won' }, yakov)).rejects.toMatchObject({ message: expect.not.stringContaining(KEY) });
  });

  // --- discuss / redraft (chat) ---

  it('POST /chat posts kind=comment_chat with the conversation + derived person', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, reply: 'hi', comment: null, refreshed: null }) }));
    vi.stubGlobal('fetch', fetchMock);
    const messages = [{ role: 'user', content: 'what angle?' }];
    const r = await ctrl.chat('c1', { messages }, yakov);
    expect(r).toMatchObject({ ok: true, reply: 'hi' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'comment_chat', cardId: 'c1', person: 'yakov', messages, refresh: false });
  });

  it('POST /chat forwards refresh:true (re-read from LinkedIn)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, reply: 'x', refreshed: { count: 2 } }) }));
    vi.stubGlobal('fetch', fetchMock);
    await ctrl.chat('c1', { messages: [{ role: 'user', content: 're-read it' }], refresh: true }, yakov);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).refresh).toBe(true);
  });

  it('POST /chat for an UNMAPPED user -> throws, bridge NOT called', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.chat('c1', { messages: [{ role: 'user', content: 'x' }] }, stranger)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST /chat: a bridge 5xx WITH an {ok:false,error} envelope is surfaced to the modal (not masked as Bad Gateway)', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false, status: 502,
      json: async () => ({ ok: false, error: 'The model is busy right now — please try again in a moment.' }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const body = await ctrl.chat('c1', { messages: [{ role: 'user', content: 'x' }] }, yakov);
    expect(body).toMatchObject({ ok: false, error: expect.stringMatching(/try again/i) });
  });

  it('POST /chat: a crashed/unreachable bridge (no {ok} envelope) throws BadGateway', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 502, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.chat('c1', { messages: [{ role: 'user', content: 'x' }] }, yakov)).rejects.toThrow();
  });

  // --- on-open prefetch (cache warm) ---

  it('POST /prefetch posts kind=comment_prefetch with the derived person (no messages, no model)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, refreshed: { count: 3, cached: false, provider: 'socialcrawl' } }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.prefetch('c1', yakov);
    expect(r).toMatchObject({ ok: true, refreshed: { count: 3 } });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'comment_prefetch', cardId: 'c1', person: 'yakov' });
    expect(body.messages).toBeUndefined();
  });

  it('POST /prefetch for an UNMAPPED user -> throws, bridge NOT called', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.prefetch('c1', stranger)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST /lookup proxies enrich_lookup with the mapped person + query', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, profile: { name: 'Jane' }, candidates: [] }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.lookup({ query: 'https://x/in/jane' }, yakov);
    expect(r).toMatchObject({ ok: true, profile: { name: 'Jane' } });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'enrich_lookup', person: 'yakov', query: 'https://x/in/jane' });
  });

  it('POST /company-insights proxies company_insights with person + cardId', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, insights: { name: 'Globex' } }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.companyInsights({ cardId: 'c1' }, yakov);
    expect(r).toMatchObject({ ok: true, insights: { name: 'Globex' } });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'company_insights', person: 'yakov', cardId: 'c1' });
  });

  it('POST /lookup + /company-insights for an UNMAPPED user -> throw, bridge NOT called', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.lookup({ query: 'x' }, stranger)).rejects.toThrow();
    await expect(ctrl.companyInsights({ query: 'x' }, stranger)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // --- on-demand reply-sweep refresh (Phase E, Tab 3 "Refresh now") ---

  it('POST /reply-refresh proxies reply_refresh with the derived person (never from the request)', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, added: 2, spend: 7 }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.replyRefresh(yakov);
    expect(r).toMatchObject({ ok: true, added: 2 });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ kind: 'reply_refresh', person: 'yakov' });
  });

  it('POST /reply-refresh: a debounced/skipped envelope ({ok:false,skipped}) is RETURNED, not thrown', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: false, skipped: 'debounced' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await ctrl.replyRefresh(yakov);
    expect(r).toEqual({ ok: false, skipped: 'debounced' });
  });

  it('POST /reply-refresh for an UNMAPPED user -> throws (403), bridge NOT called', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.replyRefresh(stranger)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POST /reply-refresh: a crashed/unreachable bridge (no {ok} envelope) throws BadGateway WITHOUT leaking the key', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 502, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(ctrl.replyRefresh(yakov)).rejects.toMatchObject({ message: expect.not.stringContaining(KEY) });
  });
});
