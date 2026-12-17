'use client';

import { useEffect, useState } from 'react';

export function useIsLocalhost() {
  const [local, setLocal] = useState(false);
  useEffect(() => {
    setLocal(['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname));
  }, []);
  return local;
}

export function LocalhostBadge({ dashboard = false }) {
  return (
    <span className="inline-flex w-fit items-center rounded-full border border-amber-500/40 bg-amber-100 dark:bg-amber-950 px-2 py-0.5 text-[11px] font-semibold normal-case tracking-normal text-amber-800 dark:text-amber-300">
      {dashboard ? 'Contains localhost-only tools' : 'Localhost Required'}
    </span>
  );
}

export function LocalhostNotice() {
  return (
    <p className="text-xs leading-relaxed text-amber-900 dark:text-amber-100 bg-amber-50 dark:bg-amber-950 rounded-lg px-3 py-2">
      Open the admin dashboard on localhost to run this operation. The local frontend must have access to the backend repository on your computer.
    </p>
  );
}
