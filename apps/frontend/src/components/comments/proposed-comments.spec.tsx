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

  it('Open on LinkedIn copies the EDITED draft and opens the post', async () => {
    render(<ProposedComments />);
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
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
});
