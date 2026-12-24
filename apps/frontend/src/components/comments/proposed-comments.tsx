'use client';

import { FC, useEffect, useMemo, useState } from 'react';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import useSWR from 'swr';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { CommentChatModal } from './comment-chat-modal';

interface ThreadComment {
  author?: string;
  text: string;
}

/** HarvestAPI author enrichment cached on the card (subset of harvest-enrich.parseProfile). */
export interface AuthorEnrichment {
  name?: string;
  headline?: string;
  current_company?: string | null;
  current_company_url?: string | null;
  current_title?: string | null;
  location?: string | null;
  email?: string | null;
  connections?: number | null;
  followers?: number | null;
  open_to_work?: boolean;
  linkedin_url?: string | null;
  top_skills?: string[];
}

export interface ProposedCard {
  card_id: string;
  author_name?: string;
  author_headline?: string;
  author_enrichment?: AuthorEnrichment | null;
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
  source?: string;
  is_submitter?: boolean;
  lead_stage?: string | null;
  lead_stage_at?: string;
  lead_note?: string;
}

interface ListResponse {
  cards: ProposedCard[];
  postedToday?: number;
}

/** The lean lead-stage funnel (phase 1). Keep in sync with the Helper's LEAD_STAGES + migration 006. */
const LEAD_STAGES: { key: string; label: string }[] = [
  { key: 'commented', label: 'Commented' },
  { key: 'engaged', label: 'Engaged' },
  { key: 'conversation', label: 'In conversation' },
  { key: 'opportunity', label: 'Opportunity' },
  { key: 'won', label: 'Won' },
  { key: 'lost', label: 'Lost' },
];

const fmtNum = (n?: number | null) => (typeof n === 'number' ? n.toLocaleString() : null);

/** Compact "who is this" panel from HarvestAPI enrichment — company/role, reach, open-to-work, email. */
const AuthorEnrichmentView: FC<{ e: AuthorEnrichment; t: ReturnType<typeof useT> }> = ({ e, t }) => {
  const role =
    e.current_title && e.current_company
      ? `${e.current_title} @ ${e.current_company}`
      : e.current_company || e.current_title || '';
  const head = [role, e.location].filter(Boolean).join(' · ');
  const stats = [
    e.followers != null ? `${fmtNum(e.followers)} ${t('proposed_comments.followers', 'followers')}` : null,
    e.connections != null ? `${fmtNum(e.connections)}+ ${t('proposed_comments.connections', 'connections')}` : null,
    e.open_to_work ? t('proposed_comments.open_to_work', 'open to work') : null,
    e.email || null,
  ].filter(Boolean);
  if (!head && stats.length === 0 && !e.linkedin_url) return null;
  return (
    <div className="text-[12px] text-newTableText bg-newBgColor rounded-[8px] border border-newTableBorder p-[10px] flex flex-col gap-[3px]">
      {head && <div className="text-textColor">🏢 {head}</div>}
      {stats.length > 0 && <div>{stats.join(' · ')}</div>}
      {e.linkedin_url && (
        <a
          href={e.linkedin_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-btnPrimary hover:underline w-fit"
        >
          {t('proposed_comments.view_profile', 'View profile ↗')}
        </a>
      )}
    </div>
  );
};

/** Deep company dossier (GET_ACCOUNT_INSIGHTS). */
export interface CompanyInsights {
  name?: string;
  industry?: string;
  employees?: string;
  employee_range?: string;
  headquarters?: string;
  description?: string;
  business_challenges?: string[];
  strategic_priorities?: string[];
  how_they_make_money?: string | null;
  competitive_landscape?: string | null;
  key_people?: { name?: string; title?: string; linkedin_url?: string | null }[];
  why_now?: string[];
}

const DossierList: FC<{ label: string; items: string[] }> = ({ label, items }) => (
  <div>
    <span className="text-textColor">{label}:</span>
    <ul className="list-disc ms-[16px]">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  </div>
);

/** Renders the sales dossier — firmographics + why-now, challenges, priorities, revenue, key people. */
const DossierView: FC<{ d: CompanyInsights; t: ReturnType<typeof useT> }> = ({ d, t }) => (
  <div className="text-[12px] text-newTableText bg-newBgColor rounded-[8px] border border-newTableBorder p-[10px] flex flex-col gap-[6px]">
    <div className="text-textColor font-medium">
      🏢 {[d.name, d.industry, d.employees, d.headquarters].filter(Boolean).join(' · ')}
    </div>
    {!!d.why_now?.length && <DossierList label={t('proposed_comments.why_now', 'Why now')} items={d.why_now} />}
    {!!d.business_challenges?.length && (
      <DossierList label={t('proposed_comments.challenges', 'Challenges')} items={d.business_challenges} />
    )}
    {!!d.strategic_priorities?.length && (
      <DossierList label={t('proposed_comments.priorities', 'Priorities')} items={d.strategic_priorities} />
    )}
    {d.how_they_make_money && (
      <div>
        <span className="text-textColor">{t('proposed_comments.revenue', 'Revenue')}:</span> {d.how_they_make_money}
      </div>
    )}
    {!!d.key_people?.length && (
      <div>
        <span className="text-textColor">{t('proposed_comments.key_people', 'Key people')}:</span>{' '}
        {d.key_people.map((p) => `${p.name}${p.title ? ` (${p.title})` : ''}`).join(' · ')}
      </div>
    )}
  </div>
);

/**
 * Tab 2 of /replies — the proposed LinkedIn comments (li_comment_cards, status new, this user's
 * person). Desktop master-detail: a scannable list + the full card with the real existing thread
 * and an editable draft. No API posting: Open-on-LinkedIn (copy the edited draft + open the post),
 * Mark posted, Skip. All ops go through the same-origin /li-comments proxy.
 */
export const ProposedComments: FC<{ mode?: 'comment' | 'reply' }> = ({ mode = 'comment' }) => {
  const t = useT();
  const fetch = useFetch();
  // view: 'new' = the daily queue (status new); 'pipeline' = all tracked leads; else one stage.
  // mode: 'comment' = proposed comments on others' posts; 'reply' = replies to MY comments (source='reply').
  const [view, setView] = useState<string>('new');
  const listKey =
    view === 'new'
      ? mode === 'reply'
        ? '/li-comments/replies'
        : '/li-comments'
      : `/li-comments/pipeline${view === 'pipeline' ? '' : `?stage=${encodeURIComponent(view)}`}`;
  const { data, isLoading, error, mutate } = useSWR<ListResponse>(
    listKey,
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
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [dossier, setDossier] = useState<CompanyInsights | null>(null);
  const [dossierBusy, setDossierBusy] = useState(false);
  const [lookupQ, setLookupQ] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupResult, setLookupResult] = useState<{
    profile?: AuthorEnrichment | null;
    candidates?: { name?: string; title?: string; linkedin_url?: string | null }[];
    error?: string | null;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const cards = useMemo(
    () => (data?.cards || []).filter((c) => !reviewOnly || c.review),
    [data, reviewOnly]
  );
  const selected = useMemo(
    () => cards.find((c) => c.card_id === selectedId) || cards[0] || null,
    [cards, selectedId]
  );

  // Keep the editable draft + next-action note synced to whichever card is selected; clear stale errors.
  useEffect(() => {
    setDraft(selected?.draft_comment || '');
    setNote(selected?.lead_note || '');
    setActionError(null);
    setChatOpen(false);
    setDossier(null); // a dossier belongs to one card; clear it when the selection changes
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

  // Set the lead STAGE (pipeline). Internal tracking — a 4xx refusal (e.g. bad-stage) shows feedback and
  // resyncs; it never silently "succeeds". The next-action note travels with the stage write.
  const setStage = async (cardId: string, stage: string | null) => {
    setBusy(true);
    setActionError(null);
    try {
      // No 'content-type' header: customFetch already sets 'Content-Type: application/json'.
      // A duplicate case-variant key collapses to "application/json, application/json",
      // which express.json() won't parse (the body is then dropped server-side).
      const res = await fetch(`/li-comments/${cardId}/stage`, {
        method: 'POST',
        body: JSON.stringify({ stage, note }),
      });
      const body = await res.json().catch(() => ({} as { ok?: boolean; reason?: string; error?: string }));
      if (res.ok && body?.ok) {
        mutate();
      } else {
        setActionError(body?.reason || body?.error || t('proposed_comments.action_failed', 'Could not update — refreshing'));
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

  // Deep company dossier (paid ~$0.10) for the selected card's enriched company. No content-type header —
  // customFetch sets it (a duplicate collapses to a value express.json() won't parse; see setStage).
  const fetchDossier = async (cardId: string) => {
    setDossierBusy(true);
    setActionError(null);
    try {
      const res = await fetch('/li-comments/company-insights', { method: 'POST', body: JSON.stringify({ cardId }) });
      const body = await res.json().catch(() => ({} as { ok?: boolean; insights?: CompanyInsights; error?: string }));
      if (res.ok && body?.ok && body.insights) setDossier(body.insights);
      else setActionError(body?.error || t('proposed_comments.dossier_failed', 'No dossier available'));
    } finally {
      setDossierBusy(false);
    }
  };

  // On-demand lookup of a pasted LinkedIn URL / name (for DMers, profile-viewers, anyone off-card).
  const doLookup = async () => {
    const q = lookupQ.trim();
    if (!q) return;
    setLookupBusy(true);
    setLookupResult(null);
    try {
      const res = await fetch('/li-comments/lookup', { method: 'POST', body: JSON.stringify({ query: q }) });
      const body = await res.json().catch(() => ({} as { ok?: boolean; profile?: AuthorEnrichment; candidates?: []; error?: string }));
      if (res.ok && body?.ok) setLookupResult({ profile: body.profile ?? null, candidates: body.candidates ?? [], error: null });
      else setLookupResult({ error: body?.error || t('proposed_comments.lookup_failed', 'Lookup failed') });
    } finally {
      setLookupBusy(false);
    }
  };

  // On-demand "Refresh now" (Tab 3): run the cloud reply-sweep immediately, then revalidate the list.
  const refreshReplies = async () => {
    setRefreshing(true);
    setActionError(null);
    try {
      const res = await fetch('/li-comments/reply-refresh', { method: 'POST', body: JSON.stringify({}) });
      const body = await res.json().catch(() => ({} as { ok?: boolean; error?: string }));
      if (res.ok && body?.ok) await mutate();
      else setActionError(body?.error || t('proposed_comments.refresh_failed', 'Refresh failed'));
    } finally {
      setRefreshing(false);
    }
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
      <div className="flex items-center justify-between gap-[8px] flex-wrap">
        <div className="flex items-center gap-[8px]">
          <select
            aria-label={t('proposed_comments.view', 'View')}
            value={view}
            onChange={(e) => {
              setView(e.target.value);
              setSelectedId(null);
            }}
            className="text-[12px] bg-newBgColorInner border border-newTableBorder rounded-[8px] px-[8px] py-[5px] text-textColor"
          >
            <option value="new">{t('proposed_comments.view_new', 'New queue')}</option>
            <option value="pipeline">{t('proposed_comments.view_pipeline', 'Pipeline: all')}</option>
            {LEAD_STAGES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <span className="text-[13px] text-newTableText">
            {view === 'new'
              ? mode === 'reply'
                ? `${cards.length} ${t('proposed_comments.replies_to_answer', 'to answer')} · ${data?.postedToday ?? 0} ${t('proposed_comments.replied_today', 'replied today')}`
                : `${cards.length} ${t('proposed_comments.proposed', 'proposed')} · ${data?.postedToday ?? 0} ${t('proposed_comments.posted_today', 'posted today')}`
              : `${cards.length} ${t('proposed_comments.in_pipeline', 'in pipeline')}`}
          </span>
        </div>
        <label className="flex items-center gap-[6px] text-[12px] text-newTableText cursor-pointer select-none">
          <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
          {t('proposed_comments.review_only', 'Needs review only')}
        </label>
        {mode === 'reply' && (
          <button
            onClick={refreshReplies}
            disabled={refreshing}
            className="text-[12px] text-btnPrimary hover:underline disabled:opacity-50 ms-auto"
          >
            {refreshing
              ? t('proposed_comments.refreshing', 'Checking for new replies…')
              : `🔄 ${t('proposed_comments.refresh_now', 'Refresh now')}`}
          </button>
        )}
      </div>

      <details className="text-[12px]">
        <summary className="cursor-pointer text-newTableText select-none">
          🔎 {t('proposed_comments.lookup', 'Look up a person / company')}
        </summary>
        <div className="flex items-center gap-[8px] mt-[6px]">
          <input
            type="text"
            value={lookupQ}
            onChange={(e) => setLookupQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && doLookup()}
            aria-label={t('proposed_comments.lookup', 'Look up a person / company')}
            placeholder={t('proposed_comments.lookup_ph', 'LinkedIn URL, identifier, or full name…')}
            className="flex-1 p-[8px] rounded-[8px] bg-newBgColor border border-newTableBorder text-[13px] text-textColor outline-hidden focus:border-btnPrimary"
          />
          <button
            onClick={doLookup}
            disabled={lookupBusy}
            className="px-[12px] py-[8px] bg-btnPrimary text-white text-[13px] rounded-[8px] hover:bg-btnPrimary/90 disabled:opacity-50"
          >
            {lookupBusy ? t('proposed_comments.lookup_loading', 'Looking…') : t('proposed_comments.lookup_go', 'Look up')}
          </button>
        </div>
        {lookupResult?.error && (
          <div className="text-[12px] text-red-500 mt-[6px]" role="alert">
            {lookupResult.error}
          </div>
        )}
        {lookupResult?.profile && (
          <div className="mt-[6px]">
            <AuthorEnrichmentView e={lookupResult.profile} t={t} />
          </div>
        )}
        {!!lookupResult?.candidates?.length && (
          <div className="mt-[6px] flex flex-col gap-[4px]">
            {lookupResult.candidates.map((c, i) => (
              <div key={i} className="text-[12px] text-newTableText">
                <span className="text-textColor">{c.name}</span>
                {c.title ? ` — ${c.title}` : ''}{' '}
                {c.linkedin_url && (
                  <a href={c.linkedin_url} target="_blank" rel="noopener noreferrer" className="text-btnPrimary hover:underline">
                    ↗
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </details>

      {cards.length === 0 && (
        <div className="flex items-center justify-center h-[160px] text-newTableText">
          {mode === 'reply'
            ? t('proposed_comments.empty_replies', 'No replies to answer right now')
            : t('proposed_comments.empty', 'No proposed comments right now')}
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
                  {mode === 'reply'
                    ? `${c.is_submitter ? t('proposed_comments.post_author', 'post author') : t('proposed_comments.reader', 'reader')} · ${age(c.published_at)}`
                    : `${c.icp_fit} · 💬${c.comments ?? 0} · ${age(c.published_at)}`}
                </div>
                {c.author_enrichment?.current_company && (
                  <div className="text-[11px] text-newTableText/70 truncate">
                    🏢{' '}
                    {c.author_enrichment.current_title ? `${c.author_enrichment.current_title} · ` : ''}
                    {c.author_enrichment.current_company}
                  </div>
                )}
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
              {selected.author_enrichment && <AuthorEnrichmentView e={selected.author_enrichment} t={t} />}
              {selected.author_enrichment?.current_company && (
                <button
                  onClick={() => fetchDossier(selected.card_id)}
                  disabled={dossierBusy}
                  className="text-[12px] text-btnPrimary hover:underline w-fit disabled:opacity-50"
                >
                  {dossierBusy
                    ? t('proposed_comments.dossier_loading', 'Loading dossier…')
                    : `🏢 ${t('proposed_comments.dossier', 'Company dossier')}`}
                </button>
              )}
              {dossier && <DossierView d={dossier} t={t} />}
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
                aria-label={t('proposed_comments.draft', 'Draft')}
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
                <button
                  onClick={() => setChatOpen(true)}
                  className="px-[14px] py-[8px] border border-btnPrimary text-btnPrimary text-[13px] rounded-[8px] hover:bg-boxFocused"
                >
                  💬 {t('proposed_comments.discuss', 'Discuss / redraft')}
                </button>
              </div>

              {/* lead-stage pipeline (phase 1): advance a commented lead toward a contract */}
              <div className="flex flex-col gap-[6px] pt-[6px] border-t border-newTableBorder">
                <span className="text-[12px] text-newTableText">
                  📊 {t('proposed_comments.stage', 'Lead stage')}
                </span>
                <div className="flex items-center gap-[6px] flex-wrap">
                  {LEAD_STAGES.map((s) => (
                    <button
                      key={s.key}
                      onClick={() => setStage(selected.card_id, s.key)}
                      disabled={busy}
                      aria-pressed={selected.lead_stage === s.key}
                      className={`px-[10px] py-[6px] text-[12px] rounded-[8px] border disabled:opacity-50 ${
                        selected.lead_stage === s.key
                          ? 'border-btnPrimary bg-boxFocused text-textColor'
                          : 'border-newTableBorder text-newTableText hover:bg-boxFocused'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                  {selected.lead_stage && (
                    <button
                      onClick={() => setStage(selected.card_id, null)}
                      disabled={busy}
                      className="px-[10px] py-[6px] text-[12px] rounded-[8px] border border-newTableBorder text-newTableText hover:bg-boxFocused disabled:opacity-50"
                    >
                      {t('proposed_comments.remove_stage', 'Remove')}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t('proposed_comments.next_action', 'Next action… (saved with the stage)')}
                  className="w-full p-[8px] rounded-[8px] bg-newBgColor border border-newTableBorder text-[13px] text-textColor outline-hidden focus:border-btnPrimary"
                />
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

      {chatOpen && selected && (
        <CommentChatModal
          cardId={selected.card_id}
          authorName={selected.author_name}
          onUseDraft={(text) => setDraft(text)}
          onClose={() => setChatOpen(false)}
        />
      )}
    </div>
  );
};
