import Link from 'next/link';
import { Library } from 'lucide-react';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="px-6 py-5">
        <Link href="/" className="inline-flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Library className="h-4 w-4" />
          </span>
          <span className="text-base font-semibold tracking-tight">BookVault</span>
        </Link>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-16">{children}</main>
      <footer className="px-6 pb-6 text-center text-xs text-muted-foreground">
        Your books stay yours — private storage, row-level security, no sharing.
      </footer>
    </div>
  );
}
