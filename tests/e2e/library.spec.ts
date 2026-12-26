import { test, expect, type Page } from '@playwright/test';
import { registerViaUi, makeEpubBuffer, backendConfigured, aiConfigured } from '../helpers';

test.describe('library & reading flows @requires-backend', () => {
  test.skip(() => !backendConfigured, 'E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY not set');

  let email: string;

  test.beforeEach(async ({ page }) => {
    email = await registerViaUi(page);
  });

  async function uploadEpub(page: Page, title: string): Promise<void> {
    const buffer = await makeEpubBuffer(title, 'E2E Author');
    await page.getByTestId('upload-button').click();
    await expect(page.getByTestId('upload-dialog')).toBeVisible();
    await page.getByTestId('upload-input').setInputFiles({
      name: `${title.replace(/\s+/g, '-')}.epub`,
      mimeType: 'application/epub+zip',
      buffer,
    });
    await expect(page.locator('[data-testid="upload-queue"] li')).toHaveCount(1, { timeout: 30_000 });
    await page.keyboard.press('Escape');
  }

  test('upload → appears in library with extracted metadata', async ({ page }) => {
    await uploadEpub(page, 'Attention Discipline');
    await page.goto('/library');
    await expect(page.getByTestId('book-card')).toHaveCount(1, { timeout: 20_000 });
    await expect(page.getByTestId('book-card-title')).toHaveText('Attention Discipline');
  });

  test('invalid file is rejected by content sniffing', async ({ page }) => {
    await page.getByTestId('upload-button').click();
    await page.getByTestId('upload-input').setInputFiles({
      name: 'fake.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('this is definitely not a pdf file'),
    });
    await expect(page.locator('[data-testid="upload-queue"] li')).toHaveCount(1);
    await expect(page.locator('[data-testid="upload-queue"] li')).toContainText(/not look like a valid PDF|failed/i, {
      timeout: 20_000,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('book-card')).toHaveCount(0);
  });

  test('edit metadata, filter, then delete the book', async ({ page }) => {
    await uploadEpub(page, 'Temporary Title');

    // Edit
    await page.getByTestId('book-actions').first().click();
    await page.getByTestId('book-edit').click();
    await page.getByTestId('edit-title-input').fill('Renamed Masterpiece');
    await page.getByTestId('edit-book-save').click();
    await expect(page.getByTestId('book-card-title')).toHaveText('Renamed Masterpiece');

    // Filter: search matches, then stops matching
    await page.getByTestId('library-search-input').fill('Masterpiece');
    await expect(page.getByTestId('book-card')).toHaveCount(1);
    await page.getByTestId('library-search-input').fill('zzz-nothing');
    await expect(page.getByTestId('book-card')).toHaveCount(0);

    // Delete
    await page.getByTestId('library-search-input').fill('');
    await page.getByTestId('book-actions').first().click();
    await page.getByTestId('book-delete').click();
    await page.getByRole('button', { name: 'Delete book' }).click();
    await expect(page.getByTestId('book-card')).toHaveCount(0, { timeout: 15_000 });
  });

  test('reading progress is saved and surfaced on Currently Reading', async ({ page }) => {
    await uploadEpub(page, 'Progress Probe');
    await page.goto('/library');
    await page.getByTestId('book-card-title').click();
    await page.getByTestId('book-detail-read').click();
    await expect(page.getByTestId('epub-reader')).toBeVisible({ timeout: 30_000 });

    // The EPUB renderer fires a relocation → progress row exists.
    // find the book id via the books API (single book in library)
    const booksResponse = await page.request.get('/api/books');
    const booksPayload = await booksResponse.json();
    const bookId = booksPayload.data[0].id as string;
    const progressResponse = await page.request.get(`/api/reading-progress?bookId=${bookId}`);
    const progressPayload = await progressResponse.json();
    expect(progressResponse.status()).toBe(200);
    expect(progressPayload.data).not.toBeNull();
    expect(progressPayload.data.status).toBe('reading');

    await page.goto('/currently-reading');
    await expect(page.getByTestId('currently-reading-grid')).toBeVisible();
  });

  test('bookmarks can be created via API and viewed', async ({ page }) => {
    await uploadEpub(page, 'Bookmark Probe');
    const booksResponse = await page.request.get('/api/books');
    const bookId = (await booksResponse.json()).data[0].id as string;

    const created = await page.request.post('/api/bookmarks', {
      data: { bookId, label: 'E2E bookmark', pageNumber: 3 },
    });
    expect(created.status()).toBe(201);

    await page.goto('/bookmarks');
    await expect(page.getByTestId('bookmarks-list')).toBeVisible();
  });

  test('collection create + manage books', async ({ page }) => {
    await uploadEpub(page, 'Collection Probe');
    await page.goto('/collections');
    await page.getByTestId('collection-create-button').click();
    await page.getByTestId('collection-name-input').fill('E2E Collection');
    await page.getByTestId('collection-save-button').click();
    await expect(page.getByTestId('collection-card')).toHaveCount(1, { timeout: 15_000 });

    await page.getByTestId('collection-card').getByRole('button', { name: 'Manage books' }).click();
    await page.getByTestId('manage-books-list').getByRole('button').first().click();
    await page.getByTestId('manage-books-save').click();
    await expect(page.getByTestId('collection-card')).toContainText('1 books');
  });

  test('discovery search returns results from the catalogues', async ({ page, request }) => {
    // network-dependent: Google Books / Open Library / Gutendex must be reachable
    const response = await request.get('/api/discover?q=frankenstein&source=all');
    if (!(await response.ok())) {
      test.info().annotations.push({ type: 'skip-note', description: 'discovery upstreams unreachable' });
      return;
    }
    const payload = await response.json();
    expect(Array.isArray(payload.data.results)).toBe(true);
    expect(payload.data.results.length).toBeGreaterThan(0);
    const gutenberg = payload.data.results.find(
      (book: { source: string }) => book.source === 'gutenberg'
    );
    if (gutenberg) {
      expect(typeof gutenberg.is_downloadable).toBe('boolean');
    }
  });
});

test.describe('AI companion @requires-backend @requires-openai', () => {
  test.skip(
    () => !aiConfigured,
    'Needs E2E_SUPABASE_* plus E2E_API_KEY (and pgvector enabled)'
  );

  test('ingest an EPUB, then ask a question and get citations', async ({ page }) => {
    await registerViaUi(page);
    const buffer = await makeEpubBuffer('AI Probe Book', 'E2E Author');
    await page.getByTestId('upload-button').click();
    await page.getByTestId('upload-input').setInputFiles({
      name: 'ai-probe.epub',
      mimeType: 'application/epub+zip',
      buffer,
    });
    await expect(page.locator('[data-testid="upload-queue"] li')).toHaveCount(1, { timeout: 30_000 });
    await page.keyboard.press('Escape');

    const booksResponse = await page.request.get('/api/books');
    const bookId = (await booksResponse.json()).data[0].id as string;

    const ingest = await page.request.post('/api/ai/ingest', { data: { bookId } });
    expect(ingest.status()).toBe(200);

    // Poll job status until completed (small book → fast).
    await expect
      .poll(
        async () => {
          const status = await page.request.get(`/api/ai/ingest?bookId=${bookId}`);
          return (await status.json()).data.status;
        },
        { timeout: 120_000, intervals: [2_000] }
      )
      .toBe('completed');

    const chat = await page.request.post('/api/ai/chat', {
      data: { bookId, question: 'What is the first paragraph of this book about?' },
    });
    expect(chat.ok()).toBeTruthy();
    const answer = await chat.json();
    expect(answer.data.answer.length).toBeGreaterThan(0);
    expect(Array.isArray(answer.data.citations)).toBe(true);
  });
});
