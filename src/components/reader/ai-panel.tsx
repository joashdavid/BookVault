'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn, truncate } from '@/lib/utils';
import type { AiAnswer, Citation } from '@/types';

interface ChatMessage extends AiAnswer {
  role: 'user' | 'assistant';
  question?: string;
}

interface AiPanelProps {
  bookId: string;
  bookTitle: string;
  onJump?: (target: { pageNumber?: number | null; cfi?: string | null }) => void;
}

const QUICK_ACTIONS = [
  { label: 'Summarize this book', action: 'book_summary' as const },
  { label: 'Key lessons', action: 'key_lessons' as const },
  { label: 'Quiz me', action: 'quiz' as const },
  { label: 'Study notes', action: 'study_notes' as const },
];

const SUGGESTED = [
  'What are the main arguments in this book?',
  'Summarize the current chapter.',
  'What does the author say about motivation?',
];

/** Ask-AI side panel inside the reader: RAG answers with citations. */
export function AiPanel({ bookId, bookTitle, onJump }: AiPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      answer: `Ask me anything about “${bookTitle}”. I search the text you have indexed and answer with page or chapter references.`,
      citations: [],
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  const send = async (body: Record<string, unknown>, endpoint: '/api/ai/chat' | '/api/ai/action', displayQuestion: string) => {
    if (loading) return;
    setMessages((current) => [...current, { role: 'user', answer: displayQuestion, citations: [] }]);
    setLoading(true);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'The AI could not answer right now.');
      setMessages((current) => [
        ...current,
        { role: 'assistant', answer: payload.data.answer, citations: payload.data.citations ?? [] },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: 'assistant',
          answer: error instanceof Error ? error.message : 'Something went wrong. Please try again.',
          citations: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const askQuestion = () => {
    const question = input.trim();
    if (!question) return;
    setInput('');
    void send({ bookId, question }, '/api/ai/chat', question);
  };

  const runAction = (action: (typeof QUICK_ACTIONS)[number]['action']) => {
    const label = QUICK_ACTIONS.find((item) => item.action === action)?.label ?? action;
    void send({ bookId, action }, '/api/ai/action', label);
  };

  return (
    <div className="flex h-full flex-col" data-testid="ai-panel">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Sparkles className="h-4 w-4 text-primary" />
        <p className="text-sm font-semibold">Ask AI about this book</p>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto thin-scroll px-4 py-3">
        {messages.map((message, index) =>
          message.role === 'user' ? (
            <div key={index} className="flex justify-end">
              <p className="max-w-[85%] rounded-xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground">
                {message.answer}
              </p>
            </div>
          ) : (
            <div key={index} className="space-y-2" data-testid="ai-message">
              <div className="rounded-xl rounded-bl-sm border bg-secondary/50 px-3 py-2.5">
                <p className="ai-prose text-sm">{message.answer}</p>
              </div>
              {message.citations.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {message.citations.map((citation) => (
                    <button
                      key={`${citation.index}-${citation.book_id}`}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground"
                      onClick={() =>
                        onJump?.({
                          pageNumber: citation.page_number,
                          cfi: null,
                        })
                      }
                      title={truncate(citation.snippet, 140)}
                    >
                      <span className="font-semibold text-primary">[{citation.index}]</span>
                      {citation.book_title}
                      {citation.page_number ? ` — p. ${citation.page_number}` : citation.chapter_title ? ` — ${truncate(citation.chapter_title, 24)}` : ''}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )
        )}

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="ai-typing">
            <Loader2 className="h-4 w-4 animate-spin" /> Searching your book…
          </div>
        ) : null}
      </div>

      <div className="space-y-2 border-t px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_ACTIONS.map((action) => (
            <button
              key={action.action}
              className="rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-50"
              disabled={loading}
              onClick={() => runAction(action.action)}
            >
              {action.label}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <Textarea
            rows={2}
            placeholder="Ask about this book…"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                askQuestion();
              }
            }}
            className="min-h-[38px]"
            data-testid="reader-ai-input"
          />
          <Button size="icon" onClick={askQuestion} disabled={loading || !input.trim()} aria-label="Send question" className={cn('shrink-0')}>
            {loading ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </div>
      </div>
    </div>
  );
}

export type { Citation };
