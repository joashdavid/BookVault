import type { CollectionWithMeta } from '@/types';
import type { ReadingBookView } from '@/components/dashboard/dashboard-cards';

/**
 * Fixture data for the /dashboard-dev QA bench — replays the exact books,
 * stats and long titles from the user's mobile "dashboard not responsive"
 * report (194 books, 12 reading, 0 completed, 1 h 45 min).
 */

export const STATS = {
  total_books: 194,
  currently_reading: 12,
  completed: 0,
  total_reading_seconds: 6300, // 1 h 45 min
  total_notes: 3,
  total_bookmarks: 7,
} as const;

const base = {
  category: null,
  cover_path: null,
  source: 'upload' as const,
  page_count: null,
  created_at: '2026-12-20T10:00:00Z',
  formats: ['pdf'] as ('pdf' | 'epub')[],
  file_size_bytes: 1048576,
};

/** The six "Continue reading" rows from the report, including the infamous
 * 121-character title that used to blow the page past the phone viewport. */
export const CONTINUE_READING: ReadingBookView[] = [
  {
    ...base,
    id: 'dev-0001',
    title: 'No More Mr. Nice Guy!',
    author: 'Robert A. Glover',
    status: 'reading',
    progress_percent: 6,
    last_read_at: '2026-12-31T18:00:00Z',
    total_reading_seconds: 4320,
  },
  {
    ...base,
    id: 'dev-0002',
    title: 'Ask, and It is Given',
    author: 'Esther Hicks and Jerry Hicks',
    status: 'reading',
    progress_percent: 0,
    last_read_at: '2026-12-30T18:00:00Z',
    total_reading_seconds: 300,
  },
  {
    ...base,
    id: 'dev-0003',
    title:
      'Semen Retention Miracle Secrets of Sexual Energy Transmutation for Wealth, Health, Sex and Longevity (Cultivating Male Sexual Energy)',
    author: 'Joseph Peterson',
    status: 'reading',
    progress_percent: 1,
    last_read_at: '2026-12-29T18:00:00Z',
    total_reading_seconds: 300,
  },
  {
    ...base,
    id: 'dev-0004',
    title: 'Prayers that rout demons & break curses',
    author: 'John Eckhardt',
    status: 'reading',
    progress_percent: 15,
    last_read_at: '2026-12-28T18:00:00Z',
    total_reading_seconds: 1020,
  },
  {
    ...base,
    id: 'dev-0005',
    title: 'Iron Gold (Red Rising #4)',
    author: 'Pierce Brown',
    status: 'reading',
    progress_percent: 3,
    last_read_at: '2026-12-27T18:00:00Z',
    total_reading_seconds: 120,
  },
  {
    ...base,
    id: 'dev-0006',
    title: 'The white book',
    author: null,
    status: 'reading',
    progress_percent: 0,
    last_read_at: '2026-12-26T18:00:00Z',
    total_reading_seconds: 60,
  },
];

export const RECENTLY_ADDED = [
  {
    ...base,
    id: 'dev-1001',
    title: 'Becoming Supernatural: How Common People Are Doing the Extraordinary',
    author: 'Dr. Joe Dispenza',
    status: 'not_started',
    progress_percent: 0,
    last_read_at: null,
  },
  {
    ...base,
    id: 'dev-1002',
    title: 'Psycho-Cybernetics (Updated and Expanded)',
    author: null,
    status: 'not_started',
    progress_percent: 0,
    last_read_at: null,
  },
  {
    ...base,
    id: 'dev-1003',
    title: 'Breaking the habit of being yourself',
    author: 'Dispenza, Joe, 1962- author',
    status: 'not_started',
    progress_percent: 0,
    last_read_at: null,
  },
] as ReadingBookView[];

export interface ActivityFixture {
  type: 'import' | 'completed' | 'reading' | 'bookmark' | 'note';
  book_id: string;
  book_title: string;
  detail: string;
  at: string;
}

export const ACTIVITY: ActivityFixture[] = [
  {
    type: 'reading',
    book_id: 'dev-0001',
    book_title: 'No More Mr. Nice Guy!',
    detail: 'read for 12 min',
    at: '2026-12-31T18:12:00Z',
  },
  {
    type: 'bookmark',
    book_id: 'dev-0003',
    book_title:
      'Semen Retention Miracle Secrets of Sexual Energy Transmutation for Wealth, Health, Sex and Longevity (Cultivating Male Sexual Energy)',
    detail: 'bookmarked page 14',
    at: '2026-12-29T18:20:00Z',
  },
  {
    type: 'note',
    book_id: 'dev-0002',
    book_title: 'Ask, and It is Given',
    detail: 'added a note',
    at: '2026-12-28T09:00:00Z',
  },
];

export const FAVORITE_COLLECTIONS: CollectionWithMeta[] = [
  {
    id: 'dev-col-1',
    user_id: '00000000-0000-4000-8000-00000000b359',
    name: 'Psychology & Mindset',
    description: 'Habits, identity and the inner game — the shelf I reach for most mornings.',
    is_favorite: true,
    book_count: 12,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    sample_books: [
      { id: 'dev-0001', title: 'No More Mr. Nice Guy!', cover_path: null },
      { id: 'dev-1002', title: 'Psycho-Cybernetics (Updated and Expanded)', cover_path: null },
      { id: 'dev-1003', title: 'Breaking the habit of being yourself', cover_path: null },
      { id: 'dev-1001', title: 'Becoming Supernatural: How Common People Are Doing the Extraordinary', cover_path: null },
    ],
  },
  {
    id: 'dev-col-2',
    user_id: '00000000-0000-4000-8000-00000000b359',
    name: 'Science Fiction',
    description: null,
    is_favorite: true,
    book_count: 8,
    created_at: '2026-12-05T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    sample_books: [
      { id: 'dev-0005', title: 'Iron Gold (Red Rising #4)', cover_path: null },
      { id: 'dev-0006', title: 'The white book', cover_path: null },
    ],
  },
];
