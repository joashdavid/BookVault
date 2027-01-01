import { Award, BookMarked, Flame, Timer } from 'lucide-react';
import { getStatistics } from '@/services/stats.service';
import { requirePageUser } from '@/lib/auth';
import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatReadingTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Reading Statistics' };

function StatTile({ label, value, icon: Icon }: { label: string; value: string; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-xl font-semibold tracking-tight">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default async function StatisticsPage() {
  const user = await requirePageUser();
  const data = await getStatistics(user.id);

  const maxMinutes = Math.max(data.goalMinutes, ...data.dailyMinutes.map((day) => day.minutes), 30);
  const statusValues = [
    { label: 'Reading', value: data.statusDistribution.reading, color: '#6366f1' },
    { label: 'Completed', value: data.statusDistribution.completed, color: '#10b981' },
    { label: 'Not started', value: data.statusDistribution.not_started, color: '#a1a1aa' },
  ];
  const totalStatus = Math.max(1, statusValues.reduce((sum, item) => sum + item.value, 0));

  // SVG donut via stroke-dasharray
  const radius = 15.9155;
  const circumference = 2 * Math.PI * radius;
  let dashOffset = 25;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reading Statistics"
        description={`Daily goal: ${data.goalMinutes} minutes. Streaks, hours and taste, measured honestly from your sessions.`}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="statistics-tiles">
        <StatTile label="Reading hours" value={formatReadingTime(data.stats.total_reading_seconds)} icon={Timer} />
        <StatTile label="Current streak" value={`${data.streakDays} ${data.streakDays === 1 ? 'day' : 'days'}`} icon={Flame} />
        <StatTile label="Completed" value={String(data.stats.completed)} icon={Award} />
        <StatTile label="Notes & bookmarks" value={String(data.stats.total_notes + data.stats.total_bookmarks)} icon={BookMarked} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Minutes per day — last 14 days</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="relative flex h-48 items-end gap-1.5" data-testid="daily-chart">
              {/* goal line */}
              <div
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-primary/60"
                style={{ bottom: `${(data.goalMinutes / maxMinutes) * 100}%` }}
                aria-hidden="true"
              />
              {data.dailyMinutes.map((day) => (
                <div key={day.date} className="group flex flex-1 flex-col items-center justify-end gap-1" style={{ height: '100%' }}>
                  <span className="text-[10px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                    {day.minutes}m
                  </span>
                  <div
                    className="w-full rounded-t-sm bg-primary/70 transition-colors group-hover:bg-primary"
                    style={{ height: `${Math.max(2, (day.minutes / maxMinutes) * 88)}%` }}
                  />
                  <span className="text-[9px] text-muted-foreground">{day.date.slice(8)}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Dashed line: your {data.goalMinutes}-minute daily goal. Sessions are recorded while you read.
            </p>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Library status</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-6">
            <svg viewBox="0 0 40 40" className="h-32 w-32 -rotate-90">
              <circle cx="20" cy="20" r={radius} fill="none" stroke="hsl(var(--muted))" strokeWidth="6" />
              {statusValues.map((item) => {
                const fraction = item.value / totalStatus;
                const dash = fraction * circumference;
                const element = (
                  <circle
                    key={item.label}
                    cx="20"
                    cy="20"
                    r={radius}
                    fill="none"
                    stroke={item.color}
                    strokeWidth="6"
                    strokeDasharray={`${dash} ${circumference - dash}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="butt"
                  />
                );
                dashOffset -= dash;
                return element;
              })}
            </svg>
            <ul className="space-y-2 text-sm">
              {statusValues.map((item) => (
                <li key={item.label} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: item.color }} />
                  <span className="text-muted-foreground">{item.label}</span>
                  <span className="font-medium">{item.value}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Top genres</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.genreDistribution.length === 0 ? (
              <p className="text-sm text-muted-foreground">Add categories to your books to see your taste profile.</p>
            ) : (
              data.genreDistribution.map((genre) => {
                const max = data.genreDistribution[0]?.count ?? 1;
                return (
                  <div key={genre.genre}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="truncate">{genre.genre}</span>
                      <span className="text-muted-foreground">{genre.count}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-primary/80" style={{ width: `${(genre.count / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Top authors</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.topAuthors.length === 0 ? (
              <p className="text-sm text-muted-foreground">Author statistics appear once your library grows.</p>
            ) : (
              data.topAuthors.map((author) => {
                const max = data.topAuthors[0]?.count ?? 1;
                return (
                  <div key={author.author}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="truncate">{author.author}</span>
                      <span className="text-muted-foreground">{author.count}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-emerald-500/80" style={{ width: `${(author.count / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
