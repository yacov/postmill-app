'use client';

import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

// QAI Studio wordmark — rendered as text in the UI font (Manrope), "QAI" in brass
// and "Studio" inheriting the parent text color (white on dark, near-black on light).
export const Wordmark = ({
  height = 20,
  className = '',
}: {
  height?: number;
  className?: string;
}) => {
  const t = useT();
  return (
    <span
      role="img"
      aria-label={t('wordmark_aria_label', 'QAI Studio')}
      className={className}
      style={{
        fontSize: `${height}px`,
        fontWeight: 700,
        letterSpacing: '-0.02em',
        lineHeight: 1,
        whiteSpace: 'nowrap',
        display: 'inline-block',
      }}
    >
      <span style={{ color: 'var(--heading-accent)' }}>QAI</span>
      <span>&nbsp;Studio</span>
    </span>
  );
};
