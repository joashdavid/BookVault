import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Library } from 'lucide-react';

/**
 * The product root — authenticated users land on the dashboard.
 *
 * When Supabase credentials are absent (local smoke runs, CI), there is no
 * session to bounce anywhere, so a small welcome screen is rendered instead
 * of a redirect. Production behavior is unchanged.
 */
export default function RootPage() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="w-full max-w-sm space-y-5 rounded-xl border bg-card p-8 text-center shadow-sm">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Library className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">BookVault</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Personal digital library &amp; AI reading companion.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Server credentials are not configured in this environment, so sign-in is
            unavailable here. The reader QA bench is available at{' '}
            <Link href="/reader-dev" className="font-medium text-primary underline-offset-4 hover:underline">
              /reader-dev
            </Link>
            .
          </p>
          <Link
            href="/login"
            className="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
          >
            Sign in
          </Link>
        </div>
      </main>
    );
  }
  redirect('/dashboard');
}
