import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProposedComments } from './proposed-comments';

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

// fetch spy the component calls for skip/mark-posted; set its resolved value per test.
// Default = a clean success ({ok:true}); refusal/5xx cases override with mockResolvedValueOnce.
const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, status: 'skipped' }) }));
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetchMock,
}));

// Controllable SWR state.
let swrState: { data?: unknown; isLoading?: boolean; error?: unknown } = {};
const mutateSpy = vi.fn();
vi.mock('swr', () => ({
  default: () => ({ ...swrState, mutate: mutateSpy }),
}));

const card = {
  card_id: 'c1',
  author_name: 'Graham Walker',
  author_headline: 'Head of AI, MDCalc',
  icp_fit: 'buyer',
  buying_signal: 3,
  composite: 10,
  comments: 63,
  brief_ru: 'О чём пост',
  logic_ru: 'Почему',
  thread_ru: 'Спорят про бенчмарки.',
  thread_json: [{ author: 'Аня', text: 'бенчмарки подогнаны' }],
  draft_comment: 'What broke first?',
  post_url: 'https://www.linkedin.com/feed/update/urn:li:activity:1/',
  review: false,
};

describe('ProposedComments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    swrState = { data: { cards: [card], postedToday: 2 }, isLoading: false, error: undefined };
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    vi.stubGlobal('open', vi.fn());
  });

  it('renders the existing thread (thread_json), non-ASCII intact', () => {
    render(<ProposedComments />);
    expect(screen.getByText(/бенчмарки подогнаны/)).toBeTruthy();
    expect(screen.getByText(/Уже обсуждают/)).toBeTruthy();
  });

  it('mode=reply shows reply-mode labels (to answer / post author) for a reply card', () => {
    const replyCard = { ...card, source: 'reply', is_submitter: true, icp_fit: undefined, comments: undefined };
    swrState = { data: { cards: [replyCard], postedToday: 0 }, isLoading: false, error: undefined };
    render(<ProposedComments mode="reply" />);
    expect(screen.getByText(/to answer/i)).toBeTruthy();   // count line, not "proposed"
    expect(screen.getByText(/post author/i)).toBeTruthy();  // list subtitle from is_submitter
  });

  it('Open on LinkedIn copies the EDITED draft and opens the post', async () => {
    render(<ProposedComments />);
    const box = screen.getByRole('textbox', { name: /draft/i }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'edited comment text' } });
    fireEvent.click(screen.getByText(/Open on LinkedIn/i));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('edited comment text');
    expect((globalThis.open as any)).toHaveBeenCalledWith(card.post_url, '_blank', 'noopener');
  });

  it('Skip POSTs to the skip route and revalidates', async () => {
    render(<ProposedComments />);
    fireEvent.click(screen.getByText(/^Skip$/i));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/li-comments/c1/skip', { method: 'POST' }));
    await waitFor(() => expect(mutateSpy).toHaveBeenCalled());
  });

  it('Mark posted POSTs to the mark-posted route', async () => {
    render(<ProposedComments />);
    fireEvent.click(screen.getByText(/Mark posted/i));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/li-comments/c1/mark-posted', { method: 'POST' }));
  });

  it('shows an error state (not a blank tab) when the list fails', () => {
    swrState = { data: undefined, isLoading: false, error: new Error('boom') };
    render(<ProposedComments />);
    expect(screen.getByText(/Failed to load/i)).toBeTruthy();
  });

  it('a refused action (bridge 409 {ok:false}) surfaces feedback and resyncs, with no false success', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: false, reason: 'not-new' }) });
    render(<ProposedComments />);
    fireEvent.click(screen.getByText(/^Skip$/i));
    // The refusal reason is shown to the user...
    await waitFor(() => expect(screen.getByText(/not-new/i)).toBeTruthy());
    // ...and the list is re-fetched so the stale (already-acted) card drops.
    expect(mutateSpy).toHaveBeenCalled();
  });

  // --- lead-stage pipeline (phase 1) ---

  it('renders the lead-stage control with the card\'s current stage marked active', () => {
    swrState = { data: { cards: [{ ...card, lead_stage: 'engaged' }], postedToday: 2 }, isLoading: false, error: undefined };
    render(<ProposedComments />);
    expect(screen.getByRole('button', { name: 'Engaged' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Won' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('clicking a stage button POSTs stage + next-action note to the stage route and revalidates', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, leadStage: 'engaged' }) });
    render(<ProposedComments />);
    fireEvent.change(screen.getByPlaceholderText(/Next action/i), { target: { value: 'ping Monday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Engaged' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/stage'));
      expect(call).toBeTruthy();
      expect(call![0]).toBe('/li-comments/c1/stage');
      expect(JSON.parse(call![1].body)).toMatchObject({ stage: 'engaged', note: 'ping Monday' });
    });
    expect(mutateSpy).toHaveBeenCalled();
  });

  it('Remove clears the stage (sends stage: null) when a card is in the pipeline', async () => {
    swrState = { data: { cards: [{ ...card, lead_stage: 'won' }], postedToday: 0 }, isLoading: false, error: undefined };
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, leadStage: null }) });
    render(<ProposedComments />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/stage'));
      expect(JSON.parse(call![1].body).stage).toBeNull();
    });
  });

  it('a refused stage change surfaces feedback and resyncs', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ ok: false, reason: 'bad-stage' }) });
    render(<ProposedComments />);
    fireEvent.click(screen.getByRole('button', { name: 'Won' }));
    await waitFor(() => expect(screen.getByText(/bad-stage/i)).toBeTruthy());
    expect(mutateSpy).toHaveBeenCalled();
  });

  it('switching the view to a pipeline stage changes the header to pipeline mode', () => {
    render(<ProposedComments />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'engaged' } });
    expect(screen.getByText(/in pipeline/i)).toBeTruthy();
  });

  // --- author enrichment (HarvestAPI) ---

  it('renders author enrichment (company/role, reach, open-to-work, profile link) when present', () => {
    const enriched = {
      ...card,
      author_enrichment: {
        current_title: 'Head of QA',
        current_company: 'Acme',
        location: 'Stockholm, Sweden',
        followers: 1300,
        connections: 712,
        open_to_work: true,
        email: 'daniel@acme.se',
        linkedin_url: 'https://www.linkedin.com/in/danielw',
      },
    };
    swrState = { data: { cards: [enriched], postedToday: 0 }, isLoading: false, error: undefined };
    render(<ProposedComments />);
    expect(screen.getByText(/Head of QA @ Acme/)).toBeTruthy();   // detail: role @ company · location
    expect(screen.getByText(/1,300 followers/)).toBeTruthy();
    expect(screen.getByText(/open to work/)).toBeTruthy();
    const link = screen.getByText(/View profile/) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://www.linkedin.com/in/danielw');
  });

  it('shows no enrichment block when the card is not enriched', () => {
    render(<ProposedComments />);                                 // default card has no author_enrichment
    expect(screen.queryByText(/View profile/)).toBeNull();
  });

  it('Look up POSTs the query to /lookup and renders the returned profile', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/lookup')
        ? { ok: true, json: async () => ({ ok: true, profile: { current_title: 'CTO', current_company: 'Globex', linkedin_url: 'https://x/in/j' }, candidates: [] }) }
        : { ok: true, json: async () => ({ ok: true }) }
    );
    render(<ProposedComments />);
    fireEvent.change(screen.getByLabelText(/Look up a person/i), { target: { value: 'https://www.linkedin.com/in/jane' } });
    fireEvent.click(screen.getByRole('button', { name: /^Look up$/i }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/lookup'));
      expect(call).toBeTruthy();
      expect(JSON.parse(call![1].body)).toMatchObject({ query: 'https://www.linkedin.com/in/jane' });
    });
    await waitFor(() => expect(screen.getByText(/CTO @ Globex/)).toBeTruthy());
  });

  it('Company dossier POSTs the cardId to /company-insights and renders the dossier', async () => {
    swrState = { data: { cards: [{ ...card, author_enrichment: { current_company: 'Globex', current_title: 'CTO' } }], postedToday: 0 }, isLoading: false, error: undefined };
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/company-insights')
        ? { ok: true, json: async () => ({ ok: true, insights: { name: 'Globex', industry: 'Software', business_challenges: ['legacy stack'], why_now: ['raised Series B'] } }) }
        : { ok: true, json: async () => ({ ok: true }) }
    );
    render(<ProposedComments />);
    fireEvent.click(screen.getByRole('button', { name: /Company dossier/i }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/company-insights'));
      expect(call).toBeTruthy();
      expect(JSON.parse(call![1].body)).toMatchObject({ cardId: 'c1' });
    });
    await waitFor(() => expect(screen.getByText(/legacy stack/)).toBeTruthy());
    expect(screen.getByText(/raised Series B/)).toBeTruthy();
  });

  // --- on-demand reply refresh (Phase E, Tab 3 "Refresh now") ---

  it('mode=reply shows a "Refresh now" button that runs the sweep and revalidates', async () => {
    const replyCard = { ...card, source: 'reply', is_submitter: true, icp_fit: undefined, comments: undefined };
    swrState = { data: { cards: [replyCard], postedToday: 0 }, isLoading: false, error: undefined };
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/reply-refresh')
        ? { ok: true, json: async () => ({ ok: true, added: 1 }) }
        : { ok: true, json: async () => ({ ok: true }) }
    );
    render(<ProposedComments mode="reply" />);
    fireEvent.click(screen.getByRole('button', { name: /Refresh now/i }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/reply-refresh'));
      expect(call).toBeTruthy();
      expect(call![1].method).toBe('POST');
    });
    await waitFor(() => expect(mutateSpy).toHaveBeenCalled());
  });

  it('mode=comment (proposed) does NOT show a "Refresh now" button', () => {
    render(<ProposedComments />);
    expect(screen.queryByRole('button', { name: /Refresh now/i })).toBeNull();
  });

  // --- discuss / redraft chat modal ---

  it('"Discuss / redraft" opens the chat modal for the selected card', () => {
    render(<ProposedComments />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByText(/Discuss \/ redraft/i));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('a redraft from the modal (Use as draft) lands in the Draft box', async () => {
    // Route /chat to the chat response shape; everything else keeps the default.
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith('/chat')
        ? { ok: true, status: 200, json: async () => ({ ok: true, reply: 'try this', comment: 'Redrafted comment', refreshed: null }) }
        : { ok: true, json: async () => ({ ok: true, status: 'skipped' }) }
    );
    render(<ProposedComments />);
    fireEvent.click(screen.getByText(/Discuss \/ redraft/i));
    fireEvent.change(screen.getByRole('textbox', { name: /message/i }), { target: { value: 'shorter' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));

    await waitFor(() => expect(screen.getByText(/Use as draft/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Use as draft/i));

    const draftBox = screen.getByRole('textbox', { name: /draft/i }) as HTMLTextAreaElement;
    expect(draftBox.value).toBe('Redrafted comment');
  });
});
