/**
 * Lightweight intent classification for the AI assistant. Greetings and
 * other small talk must NOT trigger a vector search (spec: "avoid
 * unnecessary vector searches for greetings") — they are answered directly
 * by NVIDIA chat. Everything else goes through RAG retrieval.
 */
const SMALL_TALK_PATTERNS: RegExp[] = [
  // Anchored to the END of the message: "hello" alone is small talk, but
  // "hello, what did the author say about focus?" is a real question.
  /^(hi+|hello+|hey+|yo|sup|howdy|hiya|good\s?(morning|afternoon|evening|day))(\s+(there|everyone|all|folks|again|back))?[\s!,.?]*$/i,
  /^(thanks?|thank you|thx|ty|much appreciated)[\s!,.?]*(you)?[\s!,.?]*$/i,
  /^(bye|goodbye|see you|see ya|good night|talk (to you )?later)[\s!,.?]*$/i,
  /^(who|what) (are|r) (you|u)[\s?.!]*$/i,
  /^(how (are|r) (you|u)|how'?s it going|how is it going|what'?s up)[\s?.!]*$/i,
  /^(ok|okay|cool|nice|great|awesome|got it|interesting)[\s.!]*$/i,
  /^(good( to know)|sounds good)[\s.!]*$/i,
];

/** True for greetings/thanks/identity chatter — no retrieval needed. */
export function isSmallTalk(question: string): boolean {
  const text = question.trim();
  if (text.length === 0 || text.length > 200) return false;
  return SMALL_TALK_PATTERNS.some((pattern) => pattern.test(text));
}
