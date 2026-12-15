'use client';

// QAI Studio mark — a brass "Q" monogram (ring + tail). Uses the theme accent var
// so it reads brass-bright on the dark theme and deep-brass on the light/cream theme.
export const Logo = ({
  size = 60,
  className = 'mt-[8px]',
}: {
  size?: number;
  className?: string;
}) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 60 60"
      fill="none"
      className={className}
      style={{ minWidth: size, minHeight: size }}
      aria-label="QAI"
    >
      <circle
        cx="26"
        cy="26"
        r="18"
        stroke="var(--heading-accent)"
        strokeWidth="6"
        fill="none"
      />
      <path
        d="M36 36 L50 50"
        stroke="var(--heading-accent)"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </svg>
  );
};
