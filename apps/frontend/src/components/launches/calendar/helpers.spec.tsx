import React from 'react';
import { renderHook, act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';

dayjs.extend(utc);

const pushMock = vi.fn();
const openModalMock = vi.fn();
const fetchMock = vi.fn();
const showMock = vi.fn();
const reloadCalendarView = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }));
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({
  useFetch: () => fetchMock,
}));
vi.mock('@postmill-ai/frontend/components/layout/new-modal', () => ({
  useModals: () => ({
    openModal: openModalMock,
    closeAll: vi.fn(),
    closeModal: vi.fn(),
  }),
}));
vi.mock('./context', () => ({
  useCalendar: () => ({
    integrations: [{ id: 'channel-1' }],
    posts: [],
    reloadCalendarView,
  }),
}));
vi.mock('@postmill-ai/react/toaster/toaster', () => ({
  useToaster: () => ({ show: showMock }),
}));
vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@postmill-ai/frontend/components/composer/composer', () => ({
  Composer: () => <div data-testid="composer" />,
}));
vi.mock(
  '@postmill-ai/frontend/components/launches/helpers/use.existing.data',
  () => ({
    ExistingDataContextProvider: ({
      children,
    }: {
      children: React.ReactNode;
    }) => <>{children}</>,
  })
);
// Sibling launch components imported by helpers.tsx but irrelevant here.
vi.mock('@postmill-ai/frontend/components/analytics/post-analytics.drawer', () => ({
  PostAnalyticsDrawer: () => null,
}));
vi.mock('@postmill-ai/frontend/components/launches/missing-release.modal', () => ({
  MissingReleaseModal: () => null,
}));
vi.mock('@postmill-ai/frontend/components/launches/post-detail/post.detail.modal', () => ({
  PostDetailModal: () => null,
}));

import { usePostActions } from './helpers';

const group = {
  group: 'group-1',
  integration: 'channel-1',
  posts: [
    {
      id: 'post-1',
      group: 'group-1',
      publishDate: '2026-11-04T12:00:00.000Z',
      content: '<p>x</p>',
      image: [],
    },
  ],
};

describe('usePostActions editPost (non-duplicate)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({ ok: true, json: async () => group });
  });
  afterEach(() => cleanup());

  it('opens the editor as a modal, not a /posts/post route push', async () => {
    const { result } = renderHook(() => usePostActions());
    await act(async () => {
      await result.current.editPost(group.posts[0] as never, false)();
    });
    expect(openModalMock).toHaveBeenCalledTimes(1);
    expect(openModalMock.mock.calls[0][0].id).toBe('add-edit-modal');
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('warns and opens nothing when the post no longer exists', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ posts: [] }) });
    const { result } = renderHook(() => usePostActions());
    await act(async () => {
      await result.current.editPost(group.posts[0] as never, false)();
    });
    expect(openModalMock).not.toHaveBeenCalled();
    expect(showMock).toHaveBeenCalled();
  });
});
