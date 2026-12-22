'use client';

import { FC, useState } from 'react';
import { CommentInbox } from '@postmill-ai/frontend/components/comments/comment.inbox';
import { ProposedComments } from '@postmill-ai/frontend/components/comments/proposed-comments';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

const RepliesPage: FC = () => {
  const t = useT();
  const [tab, setTab] = useState<'replies' | 'proposed' | 'myreplies'>('replies');

  const tabClass = (active: boolean) =>
    `px-[14px] py-[8px] text-[13px] font-medium rounded-[8px] transition-colors ${
      active ? 'bg-btnPrimary text-white' : 'text-newTableText hover:bg-boxFocused'
    }`;

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 p-[24px] mobile:p-[16px]">
      <div role="tablist" className="flex gap-[8px] mb-[16px]">
        <button role="tab" aria-selected={tab === 'replies'} onClick={() => setTab('replies')} className={tabClass(tab === 'replies')}>
          {t('replies.tab_inbox', 'Replies to my posts')}
        </button>
        <button role="tab" aria-selected={tab === 'proposed'} onClick={() => setTab('proposed')} className={tabClass(tab === 'proposed')}>
          {t('replies.tab_proposed', 'Proposed comments')}
        </button>
        <button role="tab" aria-selected={tab === 'myreplies'} onClick={() => setTab('myreplies')} className={tabClass(tab === 'myreplies')}>
          {t('replies.tab_myreplies', 'Replies to my comments')}
        </button>
      </div>
      {tab === 'replies' ? <CommentInbox /> : tab === 'myreplies' ? <ProposedComments mode="reply" /> : <ProposedComments />}
    </div>
  );
};

export default RepliesPage;
