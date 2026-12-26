import JSZip from 'jszip';

export interface EpubChapterText {
  index: number;
  href: string;
  title: string;
  text: string;
}

export interface EpubExtraction {
  title: string | null;
  author: string | null;
  chapters: EpubChapterText[];
  wordCount: number;
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
};

function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code: string) => {
    if (code.startsWith('#')) {
      const num =
        code[1] === 'x' || code[1] === 'X'
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isFinite(num) ? String.fromCodePoint(num) : match;
    }
    return ENTITIES[code] ?? match;
  });
}

function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function firstMatch(xml: string, regex: RegExp): string | null {
  const match = xml.match(regex);
  return match ? decodeEntities(match[1]).trim() : null;
}

function resolvePath(base: string, href: string): string {
  const clean = href.split('#')[0];
  const stack = base.split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

/**
 * Extract chapter-ordered text from an EPUB (a zip of XHTML files).
 * We resolve container.xml → OPF → spine and strip tags; this is enough for
 * chunking + embeddings and keeps the dependency surface tiny.
 */
export async function extractEpub(
  buffer: Buffer,
  maxTotalChars = 1_500_000,
  maxChapterChars = 200_000
): Promise<EpubExtraction> {
  const zip = await JSZip.loadAsync(buffer);

  const containerFile = zip.file('META-INF/container.xml');
  const containerXml = containerFile ? await containerFile.async('string') : '';
  const opfPath = firstMatch(containerXml, /full-path="([^"]+)"/);
  const opfFile = opfPath ? zip.file(opfPath) : null;
  const opf = opfFile ? await opfFile.async('string') : '';

  const title =
    firstMatch(opf, /<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i) ??
    firstMatch(opf, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const author =
    firstMatch(opf, /<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i) ??
    firstMatch(opf, /<creator[^>]*>([\s\S]*?)<\/creator>/i);

  // manifest: id → href (documents only)
  const manifest = new Map<string, string>();
  for (const tag of opf.match(/<item\s[^>]*>/g) ?? []) {
    const id = firstMatch(tag, /\bid="([^"]+)"/);
    const href = firstMatch(tag, /\bhref="([^"]+)"/);
    const mediaType = firstMatch(tag, /\bmedia-type="([^"]+)"/);
    if (!id || !href) continue;
    if (mediaType && !mediaType.includes('html')) continue;
    manifest.set(id, href);
  }

  // spine: reading order
  const spineIds = (opf.match(/<itemref\s[^>]*>/g) ?? [])
    .map((tag) => firstMatch(tag, /\bidref="([^"]+)"/))
    .filter((id): id is string => Boolean(id))
    .map((id) => manifest.get(id))
    .filter((href): href is string => Boolean(href));

  const baseDir = opfPath?.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';

  const chapters: EpubChapterText[] = [];
  let totalChars = 0;

  const appendChapter = (href: string, rawHtml: string) => {
    if (totalChars >= maxTotalChars) return;
    const titleFromDoc =
      firstMatch(rawHtml, /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i) ??
      firstMatch(rawHtml, /<title[^>]*>([\s\S]*?)<\/title>/i);
    const text = stripHtml(rawHtml).slice(0, maxChapterChars);
    if (text.length < 40) return;
    chapters.push({
      index: chapters.length,
      href,
      title: titleFromDoc ? titleFromDoc.replace(/<[^>]+>/g, '').trim().slice(0, 200) : `Section ${chapters.length + 1}`,
      text,
    });
    totalChars += text.length;
  };

  for (const href of spineIds) {
    const path = baseDir ? resolvePath(baseDir, href) : href;
    const file = zip.file(path) ?? zip.file(decodeURIComponent(path));
    if (!file) continue;
    const raw = await file.async('string');
    appendChapter(href, raw);
  }

  // Fallback for EPUBs with unusual spine metadata.
  if (chapters.length === 0) {
    const htmlFiles = Object.keys(zip.files).filter(
      (name) => /\.(xhtml|html)$/i.test(name) && !name.startsWith('META-INF/')
    );
    for (const path of htmlFiles) {
      const file = zip.file(path);
      if (!file) continue;
      const raw = await file.async('string');
      appendChapter(path, raw);
    }
  }

  const wordCount = chapters.reduce(
    (sum, chapter) => sum + (chapter.text.match(/\S+/g)?.length ?? 0),
    0
  );

  return { title, author, chapters, wordCount };
}
