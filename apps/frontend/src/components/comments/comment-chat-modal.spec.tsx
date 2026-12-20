import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CommentChatModal } from './comment-chat-modal';

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

// fetch spy the modal calls for /chat; set resolved value per test.
const fetchMock = vi.fn(async () => ({
  ok: true,
  status: 200,
  json: async () => ({ ok: true, reply: 'Как насчёт короче?', comment: 'Shorter take?', refreshed: null }),
}));
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetchMock,
}));

describe('CommentChatModal', () => {
  const onUseDraft = vi.fn();
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, reply: 'Как насчёт короче?', comment: 'Shorter take?', refreshed: null }),
    });
  });

  const renderModal = () =>
    render(
      <CommentChatModal
        cardId="c1"
        authorName="Graham Walker"
        onUseDraft={onUseDraft}
        onClose={onClose}
      />,
    );

  it('sends the message to the chat endpoint and shows the assistant reply', async () => {
    renderModal();
    const input = screen.getByRole('textbox', { name: /message/i }) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'another angle please' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/li-comments/c1/chat',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    // the user message and the assistant reply both render
    expect(screen.getByText(/another angle please/)).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/Как насчёт короче/)).toBeTruthy());
  });

  it('does NOT set its own content-type header (customFetch adds it; a duplicate breaks body parsing)', async () => {
    renderModal();
    fireEvent.change(screen.getByRole('textbox', { name: /message/i }), { target: { value: 'go' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const opts = (fetchMock.mock.calls[0][1] || {}) as any;
    const headerKeys = Object.keys(opts.headers || {}).map((k) => k.toLowerCase());
    expect(headerKeys).not.toContain('content-type');
  });

  it('sends the whole conversation (message array) each turn', async () => {
    renderModal();
    const input = screen.getByRole('textbox', { name: /message/i }) as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: 'first' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { value: 'second' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const secondBody = JSON.parse((fetchMock.mock.calls[1][1] as any).body);
    // user:first, assistant:reply, user:second
    expect(secondBody.messages).toHaveLength(3);
    expect(secondBody.messages[0]).toMatchObject({ role: 'user', content: 'first' });
    expect(secondBody.messages[2]).toMatchObject({ role: 'user', content: 'second' });
  });

  it('refresh checkbox sets refresh:true on the next send only', async () => {
    renderModal();
    const input = screen.getByRole('textbox', { name: /message/i }) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(input, { target: { value: 'reread the post' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse((fetchMock.mock.calls[0][1] as any).body);
    expect(body.refresh).toBe(true);
    // checkbox resets after the turn
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });

  it('"Use as draft" pushes the fenced comment to the parent', async () => {
    renderModal();
    const input = screen.getByRole('textbox', { name: /message/i }) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'go' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));

    await waitFor(() => expect(screen.getByText(/Use as draft/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Use as draft/i));
    expect(onUseDraft).toHaveBeenCalledWith('Shorter take?');
  });

  it('shows an error when the endpoint fails and keeps the modal usable', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ ok: false, error: 'The agent could not answer' }),
    });
    renderModal();
    const input = screen.getByRole('textbox', { name: /message/i }) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'go' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));

    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toMatch(/could not answer/i);
  });

  it('close button calls onClose', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalled();
  });
});
