'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  Bookmark,
  Compass,
  LayoutDashboard,
  Library,
  Menu,
  Settings,
  Sparkles,
  Layers,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/shared/theme-toggle';
import { UserMenu } from '@/components/shared/user-menu';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

const NAV_ITEMS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/library', label: 'My Library', icon: Library },
  { href: '/discover', label: 'Discover Books', icon: Compass },
  { href: '/collections', label: 'Collections', icon: Layers },
  { href: '/currently-reading', label: 'Currently Reading', icon: BookOpenCheck },
  { href: '/bookmarks', label: 'Bookmarks', icon: Bookmark },
  { href: '/ai-assistant', label: 'AI Assistant', icon: Sparkles },
  { href: '/statistics', label: 'Reading Statistics', icon: BarChart3 },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2 px-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Library className="h-4 w-4" />
      </span>
      <span className="text-base font-semibold tracking-tight">BookVault</span>
    </Link>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-1 px-2 py-4">
      {NAV_ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            data-testid={`nav-${item.label.toLowerCase().replace(/\s+/g, '-')}`}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              active
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            <item.icon className="h-4 w-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

interface AppShellProps {
  email: string;
  displayName: string | null;
  children: React.ReactNode;
}

/** Responsive application shell: fixed sidebar on desktop, overlay on mobile. */
export function AppShell({ email, displayName, children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r bg-card lg:flex">
        <div className="flex h-14 items-center border-b px-3">
          <Logo />
        </div>
        <NavList />
        <div className="border-t px-4 py-3 text-xs text-muted-foreground">
          Personal library · local-first AI
        </div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" data-testid="mobile-sidebar">
          <div
            className="absolute inset-0 bg-black/60 animate-in fade-in"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col border-r bg-card shadow-xl animate-in slide-in-from-left duration-200">
            <div className="flex h-14 items-center justify-between border-b px-3">
              <Logo />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close menu"
                onClick={() => setMobileOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <NavList onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      ) : null}

      {/* min-w-0: as a row-flex item this element's automatic minimum is its
          content min-content — without the clamp, any nowrap text anywhere on
          a page (truncate titles, activity rows) pushes the entire shell past
          the phone viewport and the app renders like a zoomed-out desktop
          site. The clamp caps the shell at the viewport on every page. */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Open menu"
            data-testid="mobile-menu-button"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </Button>
          <Link href="/dashboard" className="font-semibold tracking-tight lg:hidden">
            BookVault
          </Link>
          <div className="flex-1" />
          <ThemeToggle />
          <UserMenu email={email} displayName={displayName} />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-8" data-testid="page-container">
          {children}
        </main>
      </div>
    </div>
  );
}
