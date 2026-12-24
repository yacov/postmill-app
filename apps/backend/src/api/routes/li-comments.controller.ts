import { BadGatewayException, Body, Controller, ForbiddenException, Get, Param, Post, Query } from '@nestjs/common';
import { GetUserFromRequest } from '@postmill-ai/nestjs-libraries/user/user.from.request';
import { User } from '@prisma/client';

/**
 * Per-user gate (Project 2): map the authenticated Studio user's email to an li `person`
 * via the LI_PERSON_MAP config (JSON email->person). An unmapped user gets no access.
 * Pure + fail-closed: any missing/malformed input returns null (never throws).
 */
export function resolvePerson(email: string | undefined, rawMap: string | undefined): string | null {
  if (!email || !rawMap) return null;
  try {
    const map = JSON.parse(rawMap) as Record<string, unknown>;
    const p = map?.[email];
    return typeof p === 'string' && p ? p : null;
  } catch {
    return null;
  }
}

/**
 * Studio's "Proposed comments" (Tab 2) proxy to the Helper's keyed bridge. No li_* DB access here,
 * no API posting — list / skip / mark-posted only. `person` is derived from the authenticated user
 * (never from the request). The LI_BRIDGE_KEY stays server-side.
 */
@Controller('/li-comments')
export class LiCommentsController {
  private async callBridge(
    method: 'GET' | 'POST',
    opts: {
      person: string;
      action?: 'skip' | 'mark_posted' | 'set_stage';
      cardId?: string;
      stage?: string | null;
      note?: string;
      kind?: 'comments' | 'pipeline';
      source?: 'comment' | 'reply';
      chat?: { messages: { role: string; content: string }[]; refresh?: boolean };
      prefetch?: boolean;
      lookup?: { query: string; email?: boolean };
      insights?: { query?: string; cardId?: string };
      replyRefresh?: boolean;
    },
  ): Promise<{ status: number; body: unknown }> {
    const base = process.env.LI_BRIDGE_BASE;
    const key = process.env.LI_BRIDGE_KEY;
    if (!base || !key) throw new BadGatewayException('li bridge not configured');
    let url: string;
    let init: RequestInit;
    if (method === 'GET') {
      const kind = opts.kind ?? 'comments';
      url = `${base}/api/li_bridge?kind=${kind}&person=${encodeURIComponent(opts.person)}`;
      if (kind === 'pipeline' && opts.stage) url += `&stage=${encodeURIComponent(opts.stage)}`;
      if (kind === 'comments' && opts.source) url += `&source=${encodeURIComponent(opts.source)}`;
      init = { method, headers: { 'x-li-bridge-key': key } };
    } else {
      let payload: Record<string, unknown>;
      if (opts.replyRefresh) {
        payload = { kind: 'reply_refresh', person: opts.person };
      } else if (opts.lookup) {
        payload = { kind: 'enrich_lookup', person: opts.person, query: opts.lookup.query, email: !!opts.lookup.email };
      } else if (opts.insights) {
        payload = { kind: 'company_insights', person: opts.person, query: opts.insights.query, cardId: opts.insights.cardId };
      } else if (opts.prefetch) {
        payload = { kind: 'comment_prefetch', person: opts.person, cardId: opts.cardId };
      } else if (opts.chat) {
        payload = { kind: 'comment_chat', person: opts.person, cardId: opts.cardId, messages: opts.chat.messages ?? [], refresh: !!opts.chat.refresh };
      } else {
        payload = { kind: 'comment', person: opts.person, action: opts.action, cardId: opts.cardId };
        if (opts.action === 'set_stage') {
          payload.stage = opts.stage ?? null;
          if (opts.note !== undefined) payload.note = opts.note;
        }
      }
      url = `${base}/api/li_bridge`;
      init = { method, headers: { 'x-li-bridge-key': key, 'content-type': 'application/json' }, body: JSON.stringify(payload) };
    }
    const res = await fetch(url, init);
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  @Get()
  async list(@GetUserFromRequest() user: User): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) return { cards: [], postedToday: 0 };
    const { status, body } = await this.callBridge('GET', { person });
    // A list that didn't come back cleanly is an error, not data -> surfaces as the UI's error state.
    if (status < 200 || status >= 300) throw new BadGatewayException(`li bridge responded ${status}`);
    return body;
  }

  /** "Replies to my comments" tab: the mapped user's reply-sweep cards (source='reply', status new). Same
   *  card shape + the shared skip/mark-posted/chat/stage actions below (all cardId-keyed, source-agnostic). */
  @Get('/replies')
  async replies(@GetUserFromRequest() user: User): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) return { cards: [], postedToday: 0 };
    const { status, body } = await this.callBridge('GET', { person, source: 'reply' });
    if (status < 200 || status >= 300) throw new BadGatewayException(`li bridge responded ${status}`);
    return body;
  }

  /** Lead-stage pipeline (phase 1): the mapped user's cards with a lead_stage set, optionally one stage. */
  @Get('/pipeline')
  async pipeline(@Query('stage') stage: string | undefined, @GetUserFromRequest() user: User): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) return { cards: [] };
    const { status, body } = await this.callBridge('GET', { person, kind: 'pipeline', stage });
    if (status < 200 || status >= 300) throw new BadGatewayException(`li bridge responded ${status}`);
    return body;
  }

  @Post('/:cardId/skip')
  async skip(@Param('cardId') cardId: string, @GetUserFromRequest() user: User): Promise<unknown> {
    return this.act(user, cardId, 'skip');
  }

  @Post('/:cardId/mark-posted')
  async markPosted(@Param('cardId') cardId: string, @GetUserFromRequest() user: User): Promise<unknown> {
    return this.act(user, cardId, 'mark_posted');
  }

  /**
   * Set a card's lead STAGE (pipeline). Internal tracking, not an arming act. A 4xx refusal (e.g. 400
   * bad-stage) is returned so the UI can show it; only a 5xx (bridge down) throws.
   */
  @Post('/:cardId/stage')
  async setStage(
    @Param('cardId') cardId: string,
    @Body() dto: { stage: string | null; note?: string },
    @GetUserFromRequest() user: User,
  ): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) throw new ForbiddenException('not authorized for li comments');
    const { status, body } = await this.callBridge('POST', { person, action: 'set_stage', cardId, stage: dto?.stage ?? null, note: dto?.note });
    if (status >= 500) throw new BadGatewayException(`li bridge responded ${status}`);
    return body;
  }

  /**
   * Discuss / redraft a comment with the agent. The client holds the conversation and sends it each turn;
   * `refresh` re-pulls the post's current comments from LinkedIn so the agent re-analyzes today's discussion.
   * A model failure (5xx) throws; any proposed comment comes back in the body and the UI keeps it local.
   */
  @Post('/:cardId/chat')
  async chat(
    @Param('cardId') cardId: string,
    @Body() dto: { messages: { role: string; content: string }[]; refresh?: boolean },
    @GetUserFromRequest() user: User,
  ): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) throw new ForbiddenException('not authorized for li comments');
    const { status, body } = await this.callBridge('POST', { person, cardId, chat: { messages: dto?.messages ?? [], refresh: dto?.refresh } });
    // The bridge always answers with an {ok, ...} envelope — including graceful failures it wants
    // the user to see ("the model is busy, try again"). Surface that envelope so the modal shows the
    // real message. Only a response with no envelope (a crashed/unreachable bridge) is a BadGateway.
    if (body && typeof body === 'object' && 'ok' in (body as Record<string, unknown>)) return body;
    throw new BadGatewayException(`li bridge responded ${status}`);
  }

  /**
   * On-open cache warm. The modal fires this (fire-and-forget) when it opens so the first "re-read" is an
   * instant, free cache hit. Cache-aware + best-effort: a non-5xx envelope is returned; only a crashed
   * bridge throws. No model call.
   */
  @Post('/:cardId/prefetch')
  async prefetch(@Param('cardId') cardId: string, @GetUserFromRequest() user: User): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) throw new ForbiddenException('not authorized for li comments');
    const { status, body } = await this.callBridge('POST', { person, cardId, prefetch: true });
    if (body && typeof body === 'object' && 'ok' in (body as Record<string, unknown>)) return body;
    throw new BadGatewayException(`li bridge responded ${status}`);
  }

  /**
   * On-demand person/company lookup (not card-bound) — paste a LinkedIn URL / identifier (→ full profile)
   * or a name (→ candidate matches). For DMers, profile-viewers, anyone off-card. A non-5xx envelope is
   * returned so the UI shows it; only a crashed bridge throws.
   */
  @Post('/lookup')
  async lookup(@Body() dto: { query: string; email?: boolean }, @GetUserFromRequest() user: User): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) throw new ForbiddenException('not authorized for li comments');
    const { status, body } = await this.callBridge('POST', { person, lookup: { query: dto?.query, email: dto?.email } });
    if (body && typeof body === 'object' && 'ok' in (body as Record<string, unknown>)) return body;
    throw new BadGatewayException(`li bridge responded ${status}`);
  }

  /**
   * Deep company dossier (paid ~$0.10). Pass `cardId` to dossier the card's enriched company (served from /
   * cached onto the card), or `query` for a standalone company. A non-5xx envelope is returned; only a
   * crashed bridge throws.
   */
  @Post('/company-insights')
  async companyInsights(@Body() dto: { query?: string; cardId?: string }, @GetUserFromRequest() user: User): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) throw new ForbiddenException('not authorized for li comments');
    const { status, body } = await this.callBridge('POST', { person, insights: { query: dto?.query, cardId: dto?.cardId } });
    if (body && typeof body === 'object' && 'ok' in (body as Record<string, unknown>)) return body;
    throw new BadGatewayException(`li bridge responded ${status}`);
  }

  /**
   * On-demand "Refresh now" for the replies-to-my-comments queue — runs the cloud reply-sweep immediately
   * (debounced) so Tab 3 can be refreshed between the hourly ticks. A non-5xx envelope is returned; only a
   * crashed bridge throws.
   */
  @Post('/reply-refresh')
  async replyRefresh(@GetUserFromRequest() user: User): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) throw new ForbiddenException('not authorized for li comments');
    const { status, body } = await this.callBridge('POST', { person, replyRefresh: true });
    if (body && typeof body === 'object' && 'ok' in (body as Record<string, unknown>)) return body;
    throw new BadGatewayException(`li bridge responded ${status}`);
  }

  private async act(user: User, cardId: string, action: 'skip' | 'mark_posted'): Promise<unknown> {
    const person = resolvePerson(user?.email, process.env.LI_PERSON_MAP);
    if (!person) throw new ForbiddenException('not authorized for li comments');
    const { status, body } = await this.callBridge('POST', { person, action, cardId });
    // 5xx = the bridge itself is down -> real error. A 4xx (e.g. 409 {ok:false,reason:'not-new'}
    // when a card is already sent/skipped) is a meaningful refusal: return it so the UI can show it
    // and resync, rather than collapsing it into an opaque 502.
    if (status >= 500) throw new BadGatewayException(`li bridge responded ${status}`);
    return body;
  }
}
