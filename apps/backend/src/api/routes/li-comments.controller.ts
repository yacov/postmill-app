import { BadGatewayException, Controller, ForbiddenException, Get, Param, Post } from '@nestjs/common';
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
    opts: { person: string; action?: 'skip' | 'mark_posted'; cardId?: string },
  ): Promise<{ status: number; body: unknown }> {
    const base = process.env.LI_BRIDGE_BASE;
    const key = process.env.LI_BRIDGE_KEY;
    if (!base || !key) throw new BadGatewayException('li bridge not configured');
    let url: string;
    let init: RequestInit;
    if (method === 'GET') {
      url = `${base}/api/li_bridge?kind=comments&person=${encodeURIComponent(opts.person)}`;
      init = { method, headers: { 'x-li-bridge-key': key } };
    } else {
      url = `${base}/api/li_bridge`;
      init = {
        method,
        headers: { 'x-li-bridge-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'comment', person: opts.person, action: opts.action, cardId: opts.cardId }),
      };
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

  @Post('/:cardId/skip')
  async skip(@Param('cardId') cardId: string, @GetUserFromRequest() user: User): Promise<unknown> {
    return this.act(user, cardId, 'skip');
  }

  @Post('/:cardId/mark-posted')
  async markPosted(@Param('cardId') cardId: string, @GetUserFromRequest() user: User): Promise<unknown> {
    return this.act(user, cardId, 'mark_posted');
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
