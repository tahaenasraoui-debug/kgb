/** Hand-drawn wordmark. The clipped corners echo the edge of a game card. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 80 28" className={className} role="img" aria-label="KGB" fill="currentColor">
      <path d="M0 0h7.5v10.2L15.2 0h9L13.8 13.6 24.8 28h-9.2L7.5 17.2V28H0z" />
      <path d="M33.5 0H50v6.6H35.6v14.8h7.6v-4.2h-4.4v-6H50V28H33.5L28 22.5v-17z" />
      <path
        fillRule="evenodd"
        d="M54 0h18l6 6v5.4L75.4 14l2.6 2.6V22l-6 6H54zm7.5 6.4v4.8h8.2V6.4zm0 10.4v4.8h8.2v-4.8z"
      />
    </svg>
  );
}
