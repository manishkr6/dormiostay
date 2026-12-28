import { useEffect, useState } from 'react';

const PERIOD = 30;
const LENGTH = 2 * Math.PI * 7;
const remaining = () => PERIOD - (Math.floor(Date.now() / 1000) % PERIOD);

/** Time until authenticator apps show a new code. They all change at the same moment. */
export function CodeCountdown() {
  const [left, setLeft] = useState(remaining);
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(remaining()), 250);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <p className="m-0 flex items-center gap-2 text-xs leading-4 text-console-muted">
      <svg aria-hidden="true" viewBox="0 0 18 18" className="h-[18px]! w-[18px]! -rotate-90">
        <circle cx={9} cy={9} r={7} fill="none" stroke="var(--console-line)" strokeWidth={2} />
        <circle
          cx={9}
          cy={9}
          r={7}
          fill="none"
          stroke={left <= 5 ? 'var(--console-warn)' : 'var(--console-accent)'}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - left / PERIOD)}
        />
      </svg>
      Codes refresh every 30s
      <span aria-hidden="true" data-testid="code-seconds" className="tabular-nums">
        · {left}s
      </span>
    </p>
  );
}
