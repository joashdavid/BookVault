'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Check, KeyRound, Loader2, LogOut, Monitor, Moon, Save, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/shared/page-header';
import { useTheme, type Theme } from '@/components/shared/theme-provider';
import { cn } from '@/lib/utils';

interface SettingsViewProps {
  email: string;
  profile: {
    displayName: string | null;
    dailyReadingGoalMinutes: number;
    autoIngest: boolean;
    readingMode: 'single' | 'continuous';
  };
  aiConfigured: boolean;
  chatModel: string | null;
  storageConfigured: boolean;
}

const THEME_OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export function SettingsView({ email, profile, aiConfigured, chatModel, storageConfigured }: SettingsViewProps) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();

  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [goal, setGoal] = useState(String(profile.dailyReadingGoalMinutes));
  const [autoIngest, setAutoIngest] = useState(profile.autoIngest);
  const [readingMode, setReadingMode] = useState<'single' | 'continuous'>(profile.readingMode);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (!displayName.trim()) {
      toast.error('Display name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    try {
      const response = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Save failed');
      toast.success('Profile saved');
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSavingProfile(false);
    }
  };

  const saveReadingPrefs = async (next: {
    dailyReadingGoalMinutes?: number;
    autoIngest?: boolean;
    readingMode?: 'single' | 'continuous';
  }) => {
    setSavingPrefs(true);
    try {
      const response = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Save failed');
      toast.success('Reading preferences saved');
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSavingPrefs(false);
    }
  };

  const saveGoal = async (event: FormEvent) => {
    event.preventDefault();
    const minutes = Number(goal);
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
      toast.error('Enter a goal between 0 and 1440 minutes.');
      return;
    }
    await saveReadingPrefs({ dailyReadingGoalMinutes: Math.round(minutes) });
  };

  const signOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Profile, reading preferences, appearance and service status." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Profile</CardTitle>
            <CardDescription>{email}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveProfile} className="space-y-4" data-testid="settings-profile-form">
              <div className="space-y-1.5">
                <Label htmlFor="settings-display-name">Display name</Label>
                <Input
                  id="settings-display-name"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Your name"
                  data-testid="settings-name-input"
                />
              </div>
              <Button type="submit" disabled={savingProfile}>
                {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save />} Save profile
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Reading preferences</CardTitle>
            <CardDescription>Fuels the goal line in your statistics.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <form onSubmit={saveGoal} className="space-y-3" data-testid="settings-goal-form">
              <div className="space-y-1.5">
                <Label htmlFor="settings-goal">Daily goal (minutes)</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="settings-goal"
                    type="number"
                    min={0}
                    max={1440}
                    value={goal}
                    onChange={(event) => setGoal(event.target.value)}
                    className="w-28"
                  />
                  <Button type="submit" variant="secondary" disabled={savingPrefs}>
                    {savingPrefs ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check />} Apply
                  </Button>
                </div>
              </div>
            </form>

            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
              <div>
                <p className="text-sm font-medium">Preferred PDF reading mode</p>
                <p className="text-xs text-muted-foreground">
                  Continuous scroll shows pages in a vertical flow — the reader can also switch modes at any time.
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg border p-0.5" data-testid="reading-mode-options">
                {(
                  [
                    { value: 'continuous', label: 'Continuous scroll' },
                    { value: 'single', label: 'Single page' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    onClick={() => {
                      setReadingMode(option.value);
                      void saveReadingPrefs({ readingMode: option.value });
                    }}
                    aria-pressed={readingMode === option.value}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs transition-colors',
                      readingMode === option.value
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-secondary'
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
              <div>
                <p className="text-sm font-medium">Index new uploads for AI automatically</p>
                <p className="text-xs text-muted-foreground">
                  Runs extraction + embeddings after upload (needs JINA_API_KEY and NVIDIA_API_KEY on the server).
                </p>
              </div>
              <Switch
                checked={autoIngest}
                onCheckedChange={(checked) => {
                  setAutoIngest(checked);
                  void saveReadingPrefs({ autoIngest: checked });
                }}
                aria-label="Automatically index uploads"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Appearance</CardTitle>
            <CardDescription>Applies instantly and is remembered on this device.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-2" data-testid="theme-options">
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  onClick={() => setTheme(option.value)}
                  aria-pressed={theme === option.value}
                  className={cn(
                    'flex flex-col items-center gap-1.5 rounded-lg border px-3 py-3 text-sm transition-colors',
                    theme === option.value
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'hover:bg-secondary'
                  )}
                >
                  <option.icon className="h-4 w-4" />
                  {option.label}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Services & security</CardTitle>
            <CardDescription>Server-side configuration status (no secrets are exposed here).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm" data-testid="service-status">
            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
              <span className="inline-flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-muted-foreground" /> AI providers (Gemini embeddings · NVIDIA chat)
              </span>
              {aiConfigured ? (
                <Badge variant="success">Connected{chatModel ? ` · ${chatModel}` : ''}</Badge>
              ) : (
                <Badge variant="warning">JINA_API_KEY / NVIDIA_API_KEY missing</Badge>
              )}
            </div>
            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
              <span>Service-role storage (imports, ingestion)</span>
              {storageConfigured ? (
                <Badge variant="success">Configured</Badge>
              ) : (
                <Badge variant="warning">SUPABASE_SERVICE_ROLE_KEY missing</Badge>
              )}
            </div>
            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
              <span>Authentication & database</span>
              <Badge variant="success">Supabase</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              API keys live only in server environment variables and are never sent to the browser. Book files sit in
              private buckets behind row-level security and short-lived signed URLs.
            </p>
            <Button variant="outline" onClick={() => void signOut()} className="w-full" data-testid="settings-sign-out">
              <LogOut /> Sign out
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
