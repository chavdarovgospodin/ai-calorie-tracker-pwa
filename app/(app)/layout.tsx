'use client';

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { profileQuery, userQuery } from '@/lib/queries';
import BottomNav from '@/components/BottomNav';
import { LocaleProvider } from '@/lib/locale-context';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();

  // Warm the shared user + profile cache once for every (app) screen.
  useEffect(() => {
    queryClient.fetchQuery(userQuery).then((user) => {
      if (user) queryClient.prefetchQuery(profileQuery(user.id));
    });
  }, [queryClient]);

  return (
    <LocaleProvider>
      <div className="min-h-screen bg-[#0A0A0F]">
        <main className="max-w-[430px] mx-auto pb-24 min-h-screen">
          {children}
        </main>
        <BottomNav />
      </div>
    </LocaleProvider>
  );
}
