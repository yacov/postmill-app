'use client';

import { FC, useEffect, useMemo, useState } from 'react';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import useSWR from 'swr';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

interface ThreadComment {
  author?: string;
  text: string;
}

export interface ProposedCard {
  card_id: string;
  author_name?: string;
  author_headline?: string;
  icp_fit?: string;
  buying_signal?: number;
  composite?: number;
  comments?: number;
  published_at?: string;
  brief_ru?: string;
  logic_ru?: string;
  thread_ru?: string;
  thread_json?: ThreadComment[];
  draft_comment?: string;
  post_url?: string;
  review?: boolean;
}

interface ListResponse {
  cards: ProposedCard[];
  postedToday: number;
}

/**
 * Tab 2 of /replies — the proposed LinkedIn comments (li_comment_cards, status new, this user's
 * person). Desktop master-detail: a scannable list + the full card with the real existing thread
 * and an editable draft. No API posting: Open-on-LinkedIn (copy the edited draft + open the post),
 * Mark posted, Skip. All ops go through the same-origin /li-comments proxy.
 */
export const ProposedComments: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const { data, isLoading, error, mutate } = useSWR<ListResponse>(
    '/li-comments',
    async (key: string) => {
      const res = await fetch(key);
      if (!res.ok) throw new Error('Failed to load proposed comments');
      return res.json();
    },
    { revalidateOnFocus: false }
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const cards = useMemo(
    () => (data?.cards || []).filter((c) => !reviewOnly || c.review),
    [data, reviewOnly]
  );
  const selected = useMemo(
    () => cards.find((c) => c.card_id === selectedId) || cards[0] || null,
    [cards, selectedId]
  );

  // Keep the editable draft synced to whichever card is selected; clear any stale action error.
  useEffect(() => {
    setDraft(selected?.draft_comment || '');
    setActionError(null);
  }, [selected?.card_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (cardId: string, path: 'skip' | 'mark-posted') => {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/li-comments/${cardId}/${path}`, { method: 'POST' });
      const body = await res.json().catch(() => ({} as { ok?: boolean; reason?: string; error?: string }));
      if (res.ok && body?.ok) {
        // Acted: drop the card from view and refresh the list.
        setSelectedId(null);
        mutate();
      } else {
        // Refused (e.g. already sent/skipped -> 409 {ok:false,reason}) or bridge down: tell the user
        // and resync so a stale, already-acted card falls off the list instead of lingering.
        setActionError(
          body?.reason || body?.error || t('proposed_comments.action_failed', 'Could not update — refreshing')
        );
        mutate();
      }
    } finally {
      setBusy(false);
    }
  };

  const openOnLinkedIn = (c: ProposedCard) => {
    navigator.clipboard?.writeText(draft);
    if (c.post_url) window.open(c.post_url, '_blank', 'noopener');
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-[48px] text-center">
        <p className="text-newTableText text-[14px] mb-[8px]">
          {t('proposed_comments.failed_to_load', 'Failed to load proposed comments')}
        </p>
        <p className="text-[12px] text-newTableText/60">{(error as Error)?.message}</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-[8px]">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-[52px] bg-newBgColorInner rounded-[8px] border border-newTableBorder" />
        ))}
      </div>
    );
  }

  const age = (iso?: string) => {
    if (!iso) return '';
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    return days <= 0 ? t('proposed_comments.today', 'today') : `${days}${t('proposed_comments.days_ago_short', 'd')}`;
  };

  return (
    <div className="flex flex-col gap-[12px] min-w-0">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-newTableText">
          {cards.length} {t('proposed_comments.proposed', 'proposed')} · {data?.postedToday ?? 0}{' '}
          {t('proposed_comments.posted_today', 'posted today')}
        </span>
        <label className="flex items-center gap-[6px] text-[12px] text-newTableText cursor-pointer select-none">
          <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
          {t('proposed_comments.review_only', 'Needs review only')}
        </label>
      </div>

      {cards.length === 0 && (
        <div className="flex items-center justify-center h-[160px] text-newTableText">
          {t('proposed_comments.empty', 'No proposed comments right now')}
        </div>
      )}

      {cards.length > 0 && (
        <div className="flex gap-[12px] min-w-0">
          {/* list */}
          <div className="w-[300px] shrink-0 flex flex-col gap-[6px] max-h-[70vh] overflow-y-auto">
            {cards.map((c) => (
              <button
                key={c.card_id}
                onClick={() => setSelectedId(c.card_id)}
                className={`text-start p-[10px] rounded-[8px] border ${
                  selected?.card_id === c.card_id
                    ? 'border-btnPrimary bg-boxFocused'
                    : 'border-newTableBorder bg-newBgColorInner'
                }`}
              >
                <div className="text-[13px] text-textColor truncate">
                  {c.review ? '⚠️ ' : ''}
                  {c.author_name}
                </div>
                <div className="text-[11px] text-newTableText truncate">
                  {c.icp_fit} · 💬{c.comments ?? 0} · {age(c.published_at)}
                </div>
              </button>
            ))}
          </div>

          {/* detail */}
          {selected && (
            <div className="flex-1 min-w-0 p-[16px] rounded-[8px] border border-newTableBorder bg-newBgColorInner flex flex-col gap-[10px]">
              <div className="text-[14px] text-textColor font-medium">
                {selected.review ? '⚠️ ' : ''}
                {selected.author_name}
                {selected.author_headline ? ` — ${selected.author_headline}` : ''}
              </div>
              {selected.brief_ru && (
                <div className="text-[13px] text-textColor">
                  📄 {t('proposed_comments.brief', 'О чём пост')}: {selected.brief_ru}
                </div>
              )}
              {selected.logic_ru && (
                <div className="text-[13px] text-textColor">
                  💡 {t('proposed_comments.logic', 'Почему')}: {selected.logic_ru}
                </div>
              )}
              {selected.thread_ru && (
                <div className="text-[13px] text-textColor">
                  💬 {t('proposed_comments.thread_summary', 'Уже обсуждают')}: {selected.thread_ru}
                </div>
              )}
              {!!selected.thread_json?.length && (
                <div className="text-[12px] text-newTableText border-s-2 border-newTableBorder ps-[10px] flex flex-col gap-[4px]">
                  {selected.thread_json.map((tc, i) => (
                    <div key={i}>
                      <span className="text-textColor">{tc.author || '—'}</span>: {tc.text}
                    </div>
                  ))}
                </div>
              )}
              <label className="text-[12px] text-newTableText">
                ✍️ {t('proposed_comments.draft', 'Draft')} (EN):
              </label>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={4}
                className="w-full p-[10px] rounded-[8px] bg-newBgColor border border-newTableBorder text-[14px] text-textColor outline-hidden focus:border-btnPrimary"
              />
              <div className="flex items-center gap-[8px] flex-wrap">
                <button
                  onClick={() => openOnLinkedIn(selected)}
                  className="px-[14px] py-[8px] bg-btnPrimary text-white text-[13px] font-medium rounded-[8px] hover:bg-btnPrimary/90"
                >
                  {t('proposed_comments.open', 'Open on LinkedIn (draft copied)')}
                </button>
                <button
                  onClick={() => act(selected.card_id, 'mark-posted')}
                  disabled={busy}
                  className="px-[14px] py-[8px] border border-newTableBorder text-textColor text-[13px] rounded-[8px] hover:bg-boxFocused disabled:opacity-50"
                >
                  {t('proposed_comments.mark_posted', 'Mark posted')}
                </button>
                <button
                  onClick={() => act(selected.card_id, 'skip')}
                  disabled={busy}
                  className="px-[14px] py-[8px] border border-newTableBorder text-newTableText text-[13px] rounded-[8px] hover:bg-boxFocused disabled:opacity-50"
                >
                  {t('proposed_comments.skip', 'Skip')}
                </button>
              </div>
              {actionError && (
                <div className="text-[12px] text-red-500" role="alert">
                  {actionError}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
