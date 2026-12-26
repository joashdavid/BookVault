'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BookX,
  Check,
  Loader2,
  MessageSquarePlus,
  Pencil,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useDebounce } from '@/hooks/use-debounce';
import { cn, truncate } from '@/lib/utils';
import type { Citation } from '@/types';

interface AiAssistantViewProps {
  aiConfigured: boolean;
  chatModel: string | null;
  books: { id: string; title: string }[];
  initialBookId: string | null;
}

interface Message {
  role: 'user' | 'assistant';
  text: string;
  citations: Citation[];
  createdAt: string | null;
  /** Rendered as a failed turn with a Retry affordance. */
  error?: boolean;
  /** Streaming placeholder awaiting content. */
  pending?: boolean;
}

interface ConversationListItem {
  id: string;
  title: string;
  book_id: string | null;
  book_title: string | null;
  last_message: string | null;
  updated_at: string;
}

const QUICK_ACTIONS = [
  { label: 'Summarize book', action: 'book_summary' as const, needsBook: true },
  { label: 'Chapter summary', action: 'chapter_summary' as const, needsBook: true },
  { label: 'Quiz me', action: 'quiz' as const, needsBook: true },
  { label: 'Study notes', action: 'study_notes' as const, needsBook: true },
  { label: 'Key lessons', action: 'key_lessons' as const, needsBook: true },
];

const SUGGESTIONS = [
  'Compare the idea of control in Stoicism books across my library',
  'What did I bookmark about habits?',
  'Which of my books discuss focus and deep work?',
];

function formatTime(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatListDate(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export function AiAssistantView({ aiConfigured, chatModel, books, initialBookId }: AiAssistantViewProps) {
  const [scope, setScope] = useState<string>(initialBookId ?? 'library');
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<ConversationListItem | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      text: aiConfigured
        ? 'Ask me anything about your library. I retrieve the actual passages — with book, page or chapter references — and answer from them. Our conversation is saved automatically.'
        : 'AI features are not configured on this server yet. Add JINA_API_KEY (embeddings) and NVIDIA_API_KEY (chat) to the environment (see .env.example), index a few books, and this assistant comes alive.',
      citations: [],
      createdAt: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  const refreshConversations = useCallback(async (query?: string) => {
    try {
      const suffix = query && query.trim().length >= 2 ? `?q=${encodeURIComponent(query.trim())}` : '';
      const response = await fetch(`/api/ai/conversations${suffix}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Could not load conversations');
      setConversations(payload.data ?? []);
    } catch {
      // Sidebar is non-critical; the chat still works.
    } finally {
      setConversationsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (aiConfigured) void refreshConversations(debouncedSearch);
  }, [aiConfigured, debouncedSearch, refreshConversations]);

  const bookId = scope === 'library' ? null : scope;

  const startNewChat = () => {
    setActiveId(null);
    setSidebarOpen(false);
    setMessages([
      {
        role: 'assistant',
        text: 'New conversation started. Ask me anything about your library — I answer from the indexed passages with citations.',
        citations: [],
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  const openConversation = async (conversationId: string) => {
    setSidebarOpen(false);
    if (conversationId === activeId) return;
    try {
      const response = await fetch(`/api/ai/conversations/${conversationId}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Could not open the conversation');
      const conversation = payload.data as {
        id: string;
        book_id: string | null;
        messages: { role: 'user' | 'assistant'; content: string; citations: unknown; created_at: string }[];
      };
      setActiveId(conversation.id);
      // Opening a GLOBAL conversation must clear a previously selected book
      // scope (and vice versa) — scope always follows the conversation.
      setScope(conversation.book_id ?? 'library');
      setMessages(
        (conversation.messages ?? []).map((message) => ({
          role: message.role,
          text: message.content,
          citations: Array.isArray(message.citations) ? (message.citations as Citation[]) : [],
          createdAt: message.created_at,
        }))
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open the conversation');
    }
  };

  const renameConversation = async (conversationId: string, title: string) => {
    try {
      const response = await fetch(`/api/ai/conversations/${conversationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Rename failed');
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === conversationId ? { ...conversation, title: payload.data.title } : conversation
        )
      );
      setRenaming(null);
      toast.success('Conversation renamed');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Rename failed');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      const response = await fetch(`/api/ai/conversations/${deleting.id}`, { method: 'DELETE' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Delete failed');
      setConversations((current) => current.filter((conversation) => conversation.id !== deleting.id));
      if (activeId === deleting.id) startNewChat();
      toast.success('Conversation deleted');
      setDeleting(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    } finally {
      setDeleteLoading(false);
    }
  };

  const markAssistantError = (text: string) => {
    setMessages((current) => {
      const next = [...current];
      const lastIndex = next.length - 1;
      const last = next[lastIndex];
      if (last?.role === 'assistant') {
        next[lastIndex] = {
          ...last,
          text,
          citations: [],
          error: true,
          pending: false,
          createdAt: new Date().toISOString(),
        };
      }
      return next;
    });
  };

  const patchLastAssistant = (patch: Partial<Message>) => {
    setMessages((current) => {
      const next = [...current];
      const lastIndex = next.length - 1;
      const last = next[lastIndex];
      if (last?.role === 'assistant') next[lastIndex] = { ...last, ...patch };
      return next;
    });
  };

  const appendDelta = (text: string) => {
    setMessages((current) => {
      const next = [...current];
      const lastIndex = next.length - 1;
      const last = next[lastIndex];
      if (last?.role === 'assistant') next[lastIndex] = { ...last, text: last.text + text, pending: false };
      return next;
    });
  };

  type StreamEvent =
    | { type: 'meta'; conversationId: string; conversationTitle: string; citations: Citation[] }
    | { type: 'delta'; text: string }
    | { type: 'done'; conversationId: string; conversationTitle: string; answer: string; citations: Citation[] }
    | { type: 'error'; message: string }
    | { type: 'end' };

  /**
   * Streaming send (assistant page): the user message appears immediately,
   * answer text renders as it arrives from NVIDIA, citations arrive with the
   * meta event, and the assistant bubble is never left empty — failures
   * become an error bubble with a Retry affordance.
   */
  const send = async (body: Record<string, unknown>, display: string, isRetry = false) => {
    if (loading) return;
    if (!isRetry) {
      setMessages((current) => [
        ...current,
        { role: 'user', text: display, citations: [], createdAt: new Date().toISOString() },
      ]);
    }
    setLoading(true);
    setMessages((current) => [
      ...current,
      { role: 'assistant', text: '', citations: [], createdAt: null, pending: true },
    ]);
    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, stream: true }),
      });
      const contentType = response.headers.get('content-type') ?? '';
      if (!response.ok || !contentType.includes('text/event-stream')) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? 'The AI could not answer right now.');
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Streaming is not supported by this browser.');
      const decoder = new TextDecoder();
      let buffer = '';
      let citations: Citation[] = [];
      let conversationId: string | null = null;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith('data: ')) continue;
          const event = JSON.parse(line.slice(6)) as StreamEvent;
          if (event.type === 'meta') {
            citations = event.citations ?? [];
            conversationId = event.conversationId;
            patchLastAssistant({ citations });
            if (conversationId && conversationId !== activeId) setActiveId(conversationId);
          } else if (event.type === 'delta') {
            appendDelta(event.text);
          } else if (event.type === 'done') {
            citations = event.citations;
            patchLastAssistant({ citations, createdAt: new Date().toISOString(), pending: false });
          } else if (event.type === 'error') {
            throw new Error(event.message);
          }
        }
      }
      // Never display an empty assistant bubble (e.g. provider returned nothing).
      setMessages((current) => {
        const next = [...current];
        const lastIndex = next.length - 1;
        const last = next[lastIndex];
        if (last?.role === 'assistant' && !last.text.trim()) next.splice(lastIndex, 1);
        else if (last?.role === 'assistant') {
          next[lastIndex] = {
            ...last,
            pending: false,
            createdAt: last.createdAt ?? new Date().toISOString(),
            citations: last.citations.length > 0 ? last.citations : citations,
          };
        }
        return next;
      });
      if (conversationId) setActiveId(conversationId);
      void refreshConversations(debouncedSearch);
    } catch (error) {
      markAssistantError(error instanceof Error ? error.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  /** Re-sends the last question; the server skips the duplicate user append. */
  const retryLast = () => {
    if (loading) return;
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (!lastUser) return;
    void send({ question: lastUser.text, bookId, matchCount: 10, conversationId: activeId }, lastUser.text, true);
  };

  const ask = () => {
    const question = input.trim();
    if (!question) return;
    setInput('');
    void send({ question, bookId, matchCount: 10, conversationId: activeId }, question);
  };

  /** Quick actions use the structured (non-streaming) endpoint. */
  const runAction = (action: (typeof QUICK_ACTIONS)[number]['action']) => {
    if (!bookId) return;
    const label = QUICK_ACTIONS.find((item) => item.action === action)?.label ?? action;
    if (loading) return;
    setMessages((current) => [
      ...current,
      { role: 'user', text: label, citations: [], createdAt: new Date().toISOString() },
    ]);
    setLoading(true);
    setMessages((current) => [
      ...current,
      { role: 'assistant', text: '', citations: [], createdAt: null, pending: true },
    ]);
    (async () => {
      try {
        const response = await fetch('/api/ai/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // Persisted: null creates a book-scoped conversation, activeId appends.
          body: JSON.stringify({ action, bookId, conversationId: activeId }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload?.error?.message ?? 'The AI could not answer right now.');
        patchLastAssistant({
          text: payload.data.answer,
          citations: payload.data.citations ?? [],
          createdAt: new Date().toISOString(),
          pending: false,
        });
        if (payload.data.conversationId && payload.data.conversationId !== activeId) {
          setActiveId(payload.data.conversationId);
        }
        void refreshConversations(debouncedSearch);
      } catch (error) {
        markAssistantError(error instanceof Error ? error.message : 'Something went wrong.');
      } finally {
        setLoading(false);
      }
    })();
  };

  if (!aiConfigured) {
    return (
      <div className="space-y-6">
        <PageHeader title="AI Assistant" description="Your reading companion, grounded in your own books." />
        <EmptyState
          icon={BookX}
          title="AI is not configured on this server"
          description="BookVault ships ready for RAG: extract → chunk → embed (Jina) → pgvector retrieval → NVIDIA answer with citations. Ask your server admin to set JINA_API_KEY and NVIDIA_API_KEY (server-side only) and run “Index for AI” on a book. Everything else keeps working without it."
          action={{ label: 'Back to library', href: '/library' }}
        />
      </div>
    );
  }

  const conversationList = (
    <>
      <Button
        variant="outline"
        className="w-full justify-start"
        onClick={startNewChat}
        data-testid="ai-new-chat"
      >
        <MessageSquarePlus /> New chat
      </Button>
      <Input
        placeholder="Search conversations…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="mt-2 h-8 text-xs"
        aria-label="Search conversations"
        data-testid="ai-conversation-search"
      />
      <div className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto thin-scroll pr-1" data-testid="ai-conversation-list">
        <p className="px-1 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Recent conversations
        </p>
        {conversationsLoading ? (
          <div className="flex items-center gap-2 px-1 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">
            No conversations yet — your chats are saved here automatically.
          </p>
        ) : (
          conversations.map((conversation) => (
            <div
              key={conversation.id}
              className={cn(
                'group flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm transition-colors',
                conversation.id === activeId ? 'bg-secondary' : 'hover:bg-secondary/60'
              )}
              data-testid="ai-conversation-item"
            >
              {renaming?.id === conversation.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const title = renaming.title.trim();
                    if (title) void renameConversation(conversation.id, title);
                  }}
                >
                  <input
                    autoFocus
                    className="h-7 min-w-0 flex-1 rounded-md border bg-card px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
                    value={renaming.title}
                    onChange={(event) => setRenaming({ id: conversation.id, title: event.target.value })}
                  />
                  <Button type="submit" size="icon-sm" variant="ghost" aria-label="Save title">
                    <Check className="h-3.5 w-3.5" />
                  </Button>
                </form>
              ) : (
                <>
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => void openConversation(conversation.id)}
                    title={conversation.last_message ?? conversation.title}
                  >
                    <p className="truncate text-sm font-medium">{conversation.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatListDate(conversation.updated_at)}
                      {conversation.book_title ? ` · ${truncate(conversation.book_title, 24)}` : ' · Whole library'}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Rename conversation"
                      onClick={() => setRenaming({ id: conversation.id, title: conversation.title })}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Delete conversation"
                      onClick={() => setDeleting(conversation)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>
    </>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI Assistant"
        description={
          chatModel
            ? `Persistent history · grounded in your indexed books · ${chatModel}`
            : 'Persistent history · grounded in your indexed books'
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="md:hidden"
            onClick={() => setSidebarOpen(true)}
            data-testid="ai-sidebar-toggle"
          >
            History
          </Button>
        }
      />

      <div className="flex min-h-[70vh] gap-4">
        {/* Sidebar — drawer on mobile, column on desktop */}
        <aside
          className={cn(
            'flex w-64 shrink-0 flex-col rounded-xl border bg-card p-3',
            'fixed inset-y-2 left-2 z-40 w-[280px] shadow-xl md:static md:z-auto md:w-64 md:rounded-xl md:shadow-none',
            sidebarOpen ? 'flex' : 'hidden md:flex'
          )}
        >
          <div className="mb-2 flex items-center justify-between md:hidden">
            <span className="text-sm font-semibold">Chat history</span>
            <Button size="icon-sm" variant="ghost" aria-label="Close history" onClick={() => setSidebarOpen(false)}>
              <X />
            </Button>
          </div>
          {conversationList}
        </aside>

        {/* Main chat column */}
        <div className="flex min-w-0 flex-1 flex-col space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={scope}
              onValueChange={setScope}
            >
              <SelectTrigger className="w-[280px]" aria-label="Assistant scope" data-testid="ai-scope-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="library">Whole library</SelectItem>
                {books.map((book) => (
                  <SelectItem key={book.id} value={book.id}>
                    {truncate(book.title, 40)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {QUICK_ACTIONS.map((action) => (
              <button
                key={action.action}
                className="rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-40"
                disabled={loading || !bookId}
                onClick={() => runAction(action.action)}
                title={bookId ? undefined : 'Pick a specific book first'}
                data-testid="ai-quick-action"
              >
                {action.label}
              </button>
            ))}
          </div>

          <div
            className="min-h-0 flex-1 overflow-y-auto rounded-xl border bg-card p-4 thin-scroll"
            data-testid="ai-chat"
          >
            <div className="space-y-4">
              {messages.map((message, index) =>
                message.role === 'user' ? (
                  <div key={index} className="flex justify-end">
                    <div className="max-w-[80%] rounded-xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">
                      <p>{message.text}</p>
                      {message.createdAt ? (
                        <p className="mt-0.5 text-right text-[10px] opacity-70">{formatTime(message.createdAt)}</p>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div key={index} className="space-y-2" data-testid="ai-message">
                    <div
                      className={cn(
                        'max-w-[92%] rounded-xl rounded-bl-sm border px-3.5 py-2.5',
                        message.error ? 'border-destructive/50 bg-destructive/10' : 'bg-secondary/50'
                      )}
                    >
                      {message.pending && !message.text ? (
                        <p className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {activeId ? 'Thinking…' : 'Retrieving passages…'}
                        </p>
                      ) : (
                        <p className={cn('ai-prose text-sm', message.error ? 'text-destructive' : '')}>
                          {message.text}
                        </p>
                      )}
                      {message.createdAt ? (
                        <p className="mt-1 text-right text-[10px] text-muted-foreground">
                          {formatTime(message.createdAt)}
                        </p>
                      ) : null}
                    </div>
                    {message.error ? (
                      <button
                        className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                        onClick={retryLast}
                        data-testid="ai-retry-button"
                      >
                        <RotateCcw className="h-3 w-3" /> Retry
                      </button>
                    ) : null}
                    {message.citations.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {message.citations.map((citation) => (
                          <span
                            key={`${index}-${citation.index}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-xs text-muted-foreground"
                            title={truncate(citation.snippet, 160)}
                          >
                            <span className="font-semibold text-primary">[{citation.index}]</span>
                            <Link href={`/library/${citation.book_id}`} className="truncate hover:underline">
                              {citation.book_title}
                              {citation.page_number
                                ? ` — p. ${citation.page_number}`
                                : citation.chapter_title
                                  ? ` — ${truncate(citation.chapter_title, 24)}`
                                  : ''}
                            </Link>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              )}

              {loading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> {activeId ? 'Thinking…' : 'Retrieving passages…'}
                </div>
              ) : null}

              {messages.length <= 1 ? (
                <div className="flex flex-wrap gap-1.5 pt-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      className="rounded-full border border-dashed bg-background px-3 py-1.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground"
                      onClick={() => setInput(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex items-end gap-2">
            <Textarea
              rows={2}
              placeholder={bookId ? 'Ask about this book…' : 'Ask across your whole library…'}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  ask();
                }
              }}
              className="min-h-[44px] flex-1"
              data-testid="ai-input"
            />
            <Button onClick={ask} disabled={loading || !input.trim()} size="lg" data-testid="ai-send-button" className={cn('shrink-0')}>
              {loading ? <Loader2 className="animate-spin" /> : <Send />} Ask
            </Button>
          </div>

          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Sparkles className="h-3 w-3 text-primary" />
            Answers come only from the passages indexed in your library. Books you have not indexed will be suggested for indexing.
          </p>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this conversation?"
        description={`“${deleting?.title ?? ''}” and all of its messages will be permanently removed.`}
        confirmLabel="Delete"
        loading={deleteLoading}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
