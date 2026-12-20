'use client';

import React, { FC, useEffect, useState } from 'react';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
  comment?: string | null;
}

interface RefreshInfo {
  count?: number;
  charge?: unknown;
  error?: string;
  degraded?: boolean; // the refresh ran, but the answer didn't use the fresh comments (model retry)
}

/**
 * Interactive "discuss / redraft" agent for one proposed comment card.
 *
 * The conversation is held client-side and sent whole to the Helper bridge on
 * every turn (stateless server). "Re-read from LinkedIn (live)" sets refresh on
 * the next turn only — the Helper then re-pulls fresh comments via Fiber
 * (~$0.032/refresh) and feeds them to the model. An assistant turn may carry a
 * fenced comment; "Use as draft" pushes that into the parent's draft box.
 */
export const CommentChatModal: FC<{
  cardId: string;
  authorName?: string;
  onUseDraft: (text: string) => void;
  onClose: () => void;
}> = ({ cardId, authorName, onUseDraft, onClose }) => {
  const t = useT();
  const fetch = useFetch();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [refresh, setRefresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [usedNote, setUsedNote] = useState(false);

  // On open, warm the live-comments cache (fire-and-forget) so the first "Re-read" is instant + free.
  // No 'content-type' header: it's a bodyless POST and customFetch sets the header itself. A failure is
  // harmless — the refresh turn can still re-pull on its own.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/li-comments/${cardId}/prefetch`, { method: 'POST' });
        const body = await res.json().catch(() => ({} as { ok?: boolean; refreshed?: RefreshInfo & { cached?: boolean } }));
        const info = body?.refreshed as (RefreshInfo & { cached?: boolean }) | undefined;
        if (!cancelled && res.ok && body?.ok && info && !info.error) {
          setRefreshNote(
            info.cached
              ? t('comment_chat.cache_ready', 'Latest comments ready')
              : `${t('comment_chat.refreshed', 'Re-read from LinkedIn')}: ${info.count ?? 0}`,
          );
        }
      } catch {
        /* best-effort prefetch — ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    const next: ChatMsg[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setBusy(true);
    setErr(null);
    setRefreshNote(null);
    setUsedNote(false);
    const wantRefresh = refresh;
    try {
      // NOTE: do not set a 'content-type' header here. useFetch()/customFetch already
      // adds 'Content-Type: application/json'; adding a second case-variant key collapses
      // to "application/json, application/json", which express.json() won't parse — the
      // backend then sees an empty body (messages dropped). Let customFetch set it.
      const res = await fetch(`/li-comments/${cardId}/chat`, {
        method: 'POST',
        body: JSON.stringify({
          messages: next.map(({ role, content }) => ({ role, content })),
          refresh: wantRefresh,
        }),
      });
      const body = await res.json().catch(() => ({} as any));
      if (res.ok && body?.ok) {
        setMessages((m) => [
          ...m,
          { role: 'assistant', content: body.reply || '', comment: body.comment || null },
        ]);
        const refreshed: RefreshInfo | null = body.refreshed || null;
        if (refreshed) {
          const base = `${t('comment_chat.refreshed', 'Re-read from LinkedIn')}: ${refreshed.count ?? 0}`;
          setRefreshNote(
            refreshed.error
              ? t('comment_chat.refresh_failed', 'Could not re-read from LinkedIn')
              : refreshed.degraded
                ? `${base} — ${t('comment_chat.degraded', 'answered without them this time (model retry)')}`
                : base,
          );
        }
        setRefresh(false); // one-shot: refresh applies only to the turn that requested it
      } else {
        setErr(body?.error || t('comment_chat.failed', 'The agent could not answer — try again'));
      }
    } catch {
      setErr(t('comment_chat.failed', 'The agent could not answer — try again'));
    } finally {
      setBusy(false);
    }
  };

  const useDraft = (text: string) => {
    onUseDraft(text);
    setUsedNote(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-[16px]"
      role="dialog"
      aria-modal="true"
      aria-label={t('comment_chat.title', 'Discuss / redraft')}
    >
      <div className="flex max-h-[85vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[12px] border border-newTableBorder bg-newBgColor">
        {/* header */}
        <div className="flex items-center justify-between border-b border-newTableBorder p-[14px]">
          <div className="text-[14px] font-medium text-textColor">
            💬 {t('comment_chat.title', 'Discuss / redraft')}
            {authorName ? ` — ${authorName}` : ''}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('comment_chat.close', 'Close')}
            className="text-[20px] leading-none text-newTableText hover:text-textColor"
          >
            ×
          </button>
        </div>

        {/* messages */}
        <div className="flex min-h-[160px] flex-1 flex-col gap-[10px] overflow-y-auto p-[14px]">
          {messages.length === 0 && (
            <div className="text-[13px] text-newTableText">
              {t(
                'comment_chat.intro',
                'Ask for another angle, a shorter version, or “re-read the post and the new comments”.',
              )}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'max-w-[85%] self-end' : 'max-w-[90%] self-start'}>
              <div
                className={`whitespace-pre-wrap rounded-[10px] p-[10px] text-[13px] ${
                  m.role === 'user'
                    ? 'bg-btnPrimary text-white'
                    : 'border border-newTableBorder bg-newBgColorInner text-textColor'
                }`}
              >
                {m.content}
              </div>
              {m.role === 'assistant' && m.comment && (
                <button
                  type="button"
                  onClick={() => useDraft(m.comment as string)}
                  className="mt-[4px] rounded-[8px] border border-btnPrimary px-[10px] py-[5px] text-[12px] text-btnPrimary hover:bg-boxFocused"
                >
                  📋 {t('comment_chat.use_as_draft', 'Use as draft')}
                </button>
              )}
            </div>
          ))}
          {busy && (
            <div className="self-start text-[12px] text-newTableText">
              {t('comment_chat.thinking', '…thinking')}
            </div>
          )}
        </div>

        {/* notes + error */}
        {usedNote && (
          <div className="px-[14px] text-[12px] text-newTableText">
            ✓ {t('comment_chat.used', 'Added to the draft — close to use it')}
          </div>
        )}
        {refreshNote && <div className="px-[14px] text-[12px] text-newTableText">🔄 {refreshNote}</div>}
        {err && (
          <div className="px-[14px] text-[12px] text-red-500" role="alert">
            {err}
          </div>
        )}

        {/* composer */}
        <div className="flex flex-col gap-[8px] border-t border-newTableBorder p-[14px]">
          <label className="flex cursor-pointer select-none items-center gap-[6px] text-[12px] text-newTableText">
            <input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />
            🔄 {t('comment_chat.reread', 'Re-read the post from LinkedIn on the next message (live)')}
          </label>
          <div className="flex items-end gap-[8px]">
            <textarea
              aria-label={t('comment_chat.input', 'Message')}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={2}
              placeholder={t('comment_chat.placeholder', 'Tell the agent what you want…')}
              className="flex-1 rounded-[8px] border border-newTableBorder bg-newBgColor p-[10px] text-[14px] text-textColor outline-hidden focus:border-btnPrimary"
            />
            <button
              type="button"
              onClick={send}
              disabled={busy || !input.trim()}
              className="rounded-[8px] bg-btnPrimary px-[16px] py-[10px] text-[13px] font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {t('comment_chat.send', 'Send')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
