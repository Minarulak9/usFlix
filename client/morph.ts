import { flushSync } from 'react-dom'

// Changes the page while everything with a view-transition-name glides to its new place.
// Older browsers, and people who prefer less motion, get the new page at once.
export function morph(change: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return change()
  const { ready } = document.startViewTransition(() => flushSync(change))
  // A hidden page or a turning phone skips the movement. The change itself still happens.
  ready.catch(() => {})
}
