import { NextResponse } from 'next/server';
import { isOpenAiConfigured } from '@/lib/ai/openai';
import { isJinaConfigured } from '@/lib/ai/jina';

export const dynamic = 'force-dynamic';

/** Lightweight smoke endpoint for tests and uptime checks. */
export function GET(): NextResponse {
  return NextResponse.json({
    data: {
      status: 'ok',
      service: 'bookvault',
      aiConfigured: isOpenAiConfigured() && isJinaConfigured(),
      chatConfigured: isOpenAiConfigured(),
      embeddingsConfigured: isJinaConfigured(),
      supabaseConfigured: Boolean(
        process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
      ),
      time: new Date().toISOString(),
    },
  });
}
