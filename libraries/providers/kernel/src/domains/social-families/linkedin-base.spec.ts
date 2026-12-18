import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkedinProvider } from './linkedin-base';

describe('LinkedinProvider.fetchComments', () => {
  it('propagates fetch failures instead of returning an authoritative empty result', async () => {
    const provider = new LinkedinProvider();
    const failure = new Error('refresh required');
    vi.spyOn(provider, 'fetch').mockRejectedValue(failure);

    await expect(
      provider.fetchComments('id', 'token', 'post-id', undefined, {} as any),
    ).rejects.toBe(failure);
  });

  it('returns an empty result for a successful response with no comments', async () => {
    const provider = new LinkedinProvider();
    vi.spyOn(provider, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ elements: [] }), { status: 200 }),
    );

    await expect(
      provider.fetchComments('id', 'token', 'post-id', undefined, {} as any),
    ).resolves.toEqual({ comments: [], nextCursor: undefined });
  });
});

describe('LinkedinProvider QAI engagement bridge (personal channel)', () => {
  const ENV = {
    LINKEDIN_TOOLS_BASE_URL: 'https://tools.test',
    LINKEDIN_TOOLS_KEY: 'svc',
    LINKEDIN_TOOLS_PERSON_MAP: JSON.stringify({ 'iakov volfkovich': 'yakov' }),
  };
  const integ = { internalId: 'li123', name: 'Iakov Volfkovich', profile: 'iakov', picture: 'pic' } as any;
  beforeEach(() => { Object.assign(process.env, ENV); });
  afterEach(() => { for (const k of Object.keys(ENV)) delete process.env[k]; });

  it('fetchComments reads the tools engagement endpoint (scoped to person+post) and maps rows', async () => {
    const provider = new LinkedinProvider();
    const spy = vi.spyOn(provider, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, items: [
        { ref: 'r1', kind: 'comment', from_name: 'Quill IDE', snippet: 'nice', link: 'https://li/x', item_at: '2026-12-18T00:00:00Z' },
      ] }), { status: 200 }),
    );
    const out = await provider.fetchComments('me', 'tok', 'urn:li:ugcPost:7539', undefined, integ);
    expect(out.comments).toEqual([{
      platformCommentId: 'r1',
      author: { id: 'r1', name: 'Quill IDE', profileUrl: 'https://li/x' },
      content: 'nice', createdAt: '2026-12-18T00:00:00Z', raw: expect.anything(),
    }]);
    const url = String(spy.mock.calls[0][0]);
    expect(url).toContain('/api/linkedin/engagement?person=yakov');
    expect(url).toContain('postUrn=urn%3Ali%3AugcPost%3A7539');
    expect((spy.mock.calls[0][1] as any).headers.Authorization).toBe('Bearer svc');
  });

  it('falls through to the native socialActions path when the channel is not mapped', async () => {
    const provider = new LinkedinProvider();
    const spy = vi.spyOn(provider, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ elements: [] }), { status: 200 }),
    );
    const out = await provider.fetchComments('me', 'tok', 'post', undefined, { internalId: 'z', name: 'Someone Else' } as any);
    expect(String(spy.mock.calls[0][0])).toContain('/rest/socialActions/');
    expect(out.comments).toEqual([]);
  });

  it('replyToComment posts via the tools comment endpoint and resolves the engagement row', async () => {
    const provider = new LinkedinProvider();
    const calls: any[] = [];
    vi.spyOn(provider, 'fetch').mockImplementation(async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('/api/linkedin/comment')) return new Response(JSON.stringify({ ok: true, commentUrn: 'c-9' }), { status: 200 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const out = await provider.replyToComment('me', 'tok', 'urn:li:ugcPost:7539', 'r1', 'thanks', integ);
    expect(out.platformCommentId).toBe('c-9');
    expect(out.content).toBe('thanks');
    expect(JSON.parse(calls.find((c) => c.url.includes('/api/linkedin/comment')).init.body))
      .toEqual({ person: 'yakov', targetUrn: 'urn:li:ugcPost:7539', text: 'thanks' });
    expect(JSON.parse(calls.find((c) => c.url.includes('/api/linkedin/engagement')).init.body))
      .toEqual({ person: 'yakov', ref: 'r1', status: 'sent' });
  });

  it('replyToComment throws when the tools reply fails (never a silent success)', async () => {
    const provider = new LinkedinProvider();
    vi.spyOn(provider, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error: 'nope' }), { status: 200 }),
    );
    await expect(
      provider.replyToComment('me', 'tok', 'urn:li:ugcPost:1', 'r1', 'x', integ),
    ).rejects.toThrow(/QAI reply failed/);
  });
});
