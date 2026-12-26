import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import type { ActivityItem, BookListItem, DashboardStats, ReadingStatus } from '@/types';
import { listCurrentlyReading, type ReadingBook } from './progress.service';
import { listCollections, type CollectionWithBooks } from './collections.service';
import { listBooks } from './books.service';
import { getProfile } from './profile.service';

export interface DashboardData {
  stats: DashboardStats;
  continueReading: ReadingBook[];
  recentlyAdded: BookListItem[];
  activity: ActivityItem[];
  favoriteCollections: CollectionWithBooks[];
}

export interface DailyReading {
  date: string;
  minutes: number;
}

export interface LibraryStatistics {
  stats: DashboardStats;
  dailyMinutes: DailyReading[];
  statusDistribution: Record<ReadingStatus, number>;
  genreDistribution: { genre: string; count: number }[];
  topAuthors: { author: string; count: number }[];
  streakDays: number;
  goalMinutes: number;
}

function localDayKey(date: Date): string {
  // 'sv-SE' renders ISO-like YYYY-MM-DD in local time.
  return date.toLocaleDateString('sv-SE');
}

export async function getDashboardData(userId: string): Promise<DashboardData> {
  const supabase = createClient();

  const [totalResult, notesResult, bookmarksResult, progressResult] = await Promise.all([
    supabase.from('books').select('id', { count: 'exact', head: true }),
    supabase.from('book_notes').select('id', { count: 'exact', head: true }),
    supabase.from('bookmarks').select('id', { count: 'exact', head: true }),
    supabase
      .from('reading_progress')
      .select('book_id, status, total_reading_seconds, last_read_at, completed_at, books(title)')
      .order('last_read_at', { ascending: false, nullsFirst: false })
      .limit(200),
  ]);

  const progressRows = progressResult.data ?? [];
  const stats: DashboardStats = {
    total_books: totalResult.count ?? 0,
    currently_reading: progressRows.filter((row) => row.status === 'reading').length,
    completed: progressRows.filter((row) => row.status === 'completed').length,
    total_reading_seconds: progressRows.reduce(
      (sum, row) => sum + (row.total_reading_seconds ?? 0),
      0
    ),
    total_notes: notesResult.count ?? 0,
    total_bookmarks: bookmarksResult.count ?? 0,
  };

  const [continueReading, recentlyAdded, collections, recentBookmarks, recentNotes] =
    await Promise.all([
      listCurrentlyReading(6),
      listBooks({ sort: 'recent' }).then((rows) => rows.slice(0, 8)),
      listCollections(),
      supabase
        .from('bookmarks')
        .select('id, book_id, label, created_at, books(title)')
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('book_notes')
        .select('id, book_id, content, created_at, books(title)')
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

  // Merge the recent-event streams into one activity timeline.
  const activity: ActivityItem[] = [];
  for (const row of (recentBookmarks.data ?? []) as {
    book_id: string;
    label: string;
    created_at: string;
    books: { title: string } | null;
  }[]) {
    activity.push({
      type: 'bookmark',
      book_id: row.book_id,
      book_title: row.books?.title ?? 'Unknown book',
      detail: `Bookmarked “${row.label}”`,
      at: row.created_at,
    });
  }
  for (const row of (recentNotes.data ?? []) as {
    book_id: string;
    content: string;
    created_at: string;
    books: { title: string } | null;
  }[]) {
    activity.push({
      type: 'note',
      book_id: row.book_id,
      book_title: row.books?.title ?? 'Unknown book',
      detail: `Added a note: “${(row.content ?? '').slice(0, 60)}”`,
      at: row.created_at,
    });
  }
  for (const row of progressRows) {
    const title = row.books?.title ?? 'Unknown book';
    if (row.status === 'completed' && row.completed_at) {
      activity.push({
        type: 'completed',
        book_id: row.book_id,
        book_title: title,
        detail: 'Finished reading',
        at: row.completed_at,
      });
    } else if (row.last_read_at) {
      activity.push({
        type: 'reading',
        book_id: row.book_id,
        book_title: title,
        detail: 'Reading session',
        at: row.last_read_at,
      });
    }
  }
  activity.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const favorites = collections.filter((collection) => collection.is_favorite);
  const favoriteCollections = (favorites.length > 0
    ? favorites
    : collections.slice(0, 3)
  ).slice(0, 3);

  return { stats, continueReading, recentlyAdded, activity: activity.slice(0, 10), favoriteCollections };
}

export async function getStatistics(userId: string): Promise<LibraryStatistics> {
  const supabase = createClient();

  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const [booksResult, progressResult, notesResult, bookmarksResult, sessionsResult, profile] =
    await Promise.all([
      supabase.from('books').select('id, author, category'),
      supabase.from('reading_progress').select('status, total_reading_seconds'),
      supabase.from('book_notes').select('id', { count: 'exact', head: true }),
      supabase.from('bookmarks').select('id', { count: 'exact', head: true }),
      supabase.from('reading_sessions').select('seconds, started_at').gte('started_at', since),
      getProfile(userId),
    ]);

  if (booksResult.error || progressResult.error || sessionsResult.error) {
    throw new ApiError(500, 'Could not load statistics.', 'query_failed');
  }

  const progressRows = progressResult.data ?? [];
  const stats: DashboardStats = {
    total_books: (booksResult.data ?? []).length,
    currently_reading: progressRows.filter((row) => row.status === 'reading').length,
    completed: progressRows.filter((row) => row.status === 'completed').length,
    total_reading_seconds: progressRows.reduce(
      (sum, row) => sum + (row.total_reading_seconds ?? 0),
      0
    ),
    total_notes: notesResult.count ?? 0,
    total_bookmarks: bookmarksResult.count ?? 0,
  };

  // Daily reading minutes for the last 14 days.
  const dayTotals = new Map<string, number>();
  for (let offset = 13; offset >= 0; offset -= 1) {
    dayTotals.set(localDayKey(new Date(Date.now() - offset * 86_400_000)), 0);
  }
  const sessionDays = new Set<string>();
  for (const session of sessionsResult.data ?? []) {
    const key = localDayKey(new Date(session.started_at));
    sessionDays.add(key);
    if (dayTotals.has(key)) {
      dayTotals.set(key, (dayTotals.get(key) ?? 0) + (session.seconds ?? 0));
    }
  }
  const dailyMinutes: DailyReading[] = [...dayTotals.entries()].map(([date, seconds]) => ({
    date,
    minutes: Math.round(seconds / 60),
  }));

  // Consecutive-day streak (ends today or yesterday).
  const streakDays = (() => {
    let streak = 0;
    const cursor = new Date();
    if (!sessionDays.has(localDayKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (sessionDays.has(localDayKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  })();

  const genreCounts = new Map<string, number>();
  const authorCounts = new Map<string, number>();
  for (const book of booksResult.data ?? []) {
    if (book.category) genreCounts.set(book.category, (genreCounts.get(book.category) ?? 0) + 1);
    if (book.author) authorCounts.set(book.author, (authorCounts.get(book.author) ?? 0) + 1);
  }
  const toTop = (map: Map<string, number>, limit: number) =>
    [...map.entries()]
      .map(([label, count]) => ({ genre: label, author: label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);

  const statusDistribution: Record<ReadingStatus, number> = {
    not_started: Math.max(0, stats.total_books - progressRows.length),
    reading: stats.currently_reading,
    completed: stats.completed,
  };

  return {
    stats,
    dailyMinutes,
    statusDistribution,
    genreDistribution: toTop(genreCounts, 6).map(({ genre, count }) => ({ genre, count })),
    topAuthors: toTop(authorCounts, 6).map(({ author, count }) => ({ author, count })),
    streakDays,
    goalMinutes: profile.daily_reading_goal_minutes,
  };
}
