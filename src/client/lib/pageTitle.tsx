import { createContext, useContext, useEffect } from 'react';

export interface PageTitleContextValue {
  readonly setPageTitle: (title: string | null) => void;
}

export const PageTitleContext = createContext<PageTitleContextValue>({
  setPageTitle: () => {},
});

/**
 * Registers an entity-specific page title with AppShell so `document.title`,
 * Open Graph / Twitter title tags, and the polite route announcer stay in sync.
 * Pass `null` or `undefined` while loading to keep the route's default title.
 */
export function usePageTitle(title: string | null | undefined): void {
  const { setPageTitle } = useContext(PageTitleContext);

  useEffect(() => {
    if (!title) {
      setPageTitle(null);
      return;
    }
    setPageTitle(title);
    return () => {
      setPageTitle(null);
    };
  }, [title, setPageTitle]);
}
