import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@postmill-ai/frontend/components/comments/comment.inbox', () => ({
  CommentInbox: () => <div data-testid="comment-inbox" />,
}));
vi.mock('@postmill-ai/frontend/components/comments/proposed-comments', () => ({
  ProposedComments: () => <div data-testid="proposed-comments" />,
}));

import RepliesPage from './page';

describe('RepliesPage tabs', () => {
  it('shows the untouched CommentInbox by default (Tab 1)', () => {
    render(<RepliesPage />);
    expect(screen.getByTestId('comment-inbox')).toBeTruthy();
    expect(screen.queryByTestId('proposed-comments')).toBeNull();
  });

  it('switches to Proposed comments and back without touching Tab 1 rendering', () => {
    render(<RepliesPage />);
    fireEvent.click(screen.getByText(/Proposed comments/i));
    expect(screen.getByTestId('proposed-comments')).toBeTruthy();
    expect(screen.queryByTestId('comment-inbox')).toBeNull();
    fireEvent.click(screen.getByText(/Replies to my posts/i));
    expect(screen.getByTestId('comment-inbox')).toBeTruthy();
  });
});
