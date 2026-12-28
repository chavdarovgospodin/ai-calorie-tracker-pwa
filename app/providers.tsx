'use client';

import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { useState } from 'react';
import { toast } from 'sonner';
import { translations } from '@/lib/i18n';

/** Providers sit above LocaleProvider, so read the locale it syncs onto <html lang>. */
function currentTranslations() {
  return document.documentElement.lang === 'bg'
    ? translations.bg
    : translations.en;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // Every failed read (queryFn throws via `unwrap` / `if (error) throw error`)
        // surfaces once as a toast instead of rendering a silently empty screen.
        queryCache: new QueryCache({
          onError: (error) => {
            console.error('Query failed:', error);
            toast.error(currentTranslations().failedToLoad, {
              id: 'query-error',
            });
          },
        }),
        defaultOptions: {
          queries: {
            staleTime: 1000 * 60 * 5,
            gcTime: 1000 * 60 * 10,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
