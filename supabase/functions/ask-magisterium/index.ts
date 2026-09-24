/**
 * Answers a member's question using the Magisterium API.
 *
 * The API key lives in this function's environment and never reaches the app,
 * so every question is proxied through here. The caller must present their own
 * session token: that identifies who is asking, keeps one member's history out
 * of another's reach, and lets the daily allowance be enforced per person
 * rather than per device.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const MAGISTERIUM_API_KEY = Deno.env.get('MAGISTERIUM_API_KEY') ?? '';
const MAGISTERIUM_URL = 'https://www.magisterium.com/api/v1/chat/completions';

/** Questions a member may ask in a rolling 24 hours. */
const DAILY_LIMIT = 30;
/** Earlier turns sent back for context. Keeps the request small and cheap. */
const CONTEXT_TURNS = 8;
const MAX_QUESTION_LENGTH = 1000;
const UPSTREAM_TIMEOUT_MS = 45000;

// Magisterium already answers from Church documents. This only shapes the
// answer for a phone screen and keeps it pastoral in tone.
const SYSTEM_PROMPT = [
  'You are answering parishioners inside a Catholic parish app.',
  'Reply in a warm, pastoral tone, in plain language a parishioner can follow.',
  'Keep answers short: at most three brief paragraphs, around 150 words.',
  'Do not use markdown headings, bullet lists or bold text.',
  'For questions about a personal situation, answer what the Church teaches,',
  'then gently encourage speaking with their parish priest.',
  'If a question falls outside faith, morals, Scripture, prayer or Church life,',
  'say so kindly and offer to help with something within the faith.',
].join(' ');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Citation = {
  cited_text?: string;
  cited_text_heading?: string;
  document_title?: string;
  document_index?: number;
  document_author?: string;
  document_reference?: string;
  document_year?: string;
  source_url?: string;
};

Deno.serve(async (req) => {
  try {
    if (!MAGISTERIUM_API_KEY) {
      console.error('MAGISTERIUM_API_KEY is not set');
      return json({ error: 'The question service is not configured.' }, 500);
    }

    const accessToken = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!accessToken) return json({ error: 'Please sign in to ask a question.' }, 401);

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // Identifies the caller from their own session token. An anon key carries
    // no user, so it cannot be used to ask on someone else's behalf.
    const { data: auth, error: authError } = await supabase.auth.getUser(accessToken);
    const userId = auth?.user?.id;
    if (authError || !userId) return json({ error: 'Please sign in to ask a question.' }, 401);

    const payload = await req.json().catch(() => null);
    const question = typeof payload?.question === 'string' ? payload.question.trim() : '';
    const conversationId: string | null = payload?.conversationId ?? null;

    if (!question) return json({ error: 'Please type a question first.' }, 400);
    if (question.length > MAX_QUESTION_LENGTH) {
      return json({ error: `Please keep questions under ${MAX_QUESTION_LENGTH} characters.` }, 400);
    }

    // The allowance protects the parish's API budget from a runaway loop or a
    // single heavy user, and is counted per person over a rolling day.
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error: countError } = await supabase
      .from('ai_messages')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('role', 'user')
      .gte('created_at', since);

    if (countError) {
      console.error('Could not count recent questions:', countError.message);
    } else if ((count ?? 0) >= DAILY_LIMIT) {
      return json(
        { error: `You have reached today's limit of ${DAILY_LIMIT} questions. Please try again tomorrow.` },
        429,
      );
    }

    // Continue an existing conversation only if it belongs to this member.
    let conversation = conversationId;
    if (conversation) {
      const { data: owned } = await supabase
        .from('ai_conversations')
        .select('id')
        .eq('id', conversation)
        .eq('user_id', userId)
        .maybeSingle();
      if (!owned) conversation = null;
    }

    let history: { role: string; content: string }[] = [];
    if (conversation) {
      const { data: previous } = await supabase
        .from('ai_messages')
        .select('role, content')
        .eq('conversation_id', conversation)
        .order('created_at', { ascending: false })
        .limit(CONTEXT_TURNS);
      history = (previous ?? []).reverse();
    }

    const upstream = await fetch(MAGISTERIUM_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${MAGISTERIUM_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'magisterium-1',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...history.map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: question },
        ],
        stream: false,
        return_related_questions: true,
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    }).catch((err) => {
      console.error('Magisterium request failed:', err);
      return null;
    });

    if (!upstream || !upstream.ok) {
      const detail = upstream ? `${upstream.status} ${await upstream.text()}`.slice(0, 300) : 'no response';
      console.error('Magisterium returned an error:', detail);
      return json({ error: 'The answer service is unavailable right now. Please try again shortly.' }, 502);
    }

    const result = await upstream.json();
    const answer: string = result?.choices?.[0]?.message?.content?.trim() ?? '';
    if (!answer) {
      console.error('Magisterium returned no answer:', JSON.stringify(result).slice(0, 300));
      return json({ error: 'No answer came back. Please try rephrasing your question.' }, 502);
    }

    const citations: Citation[] = Array.isArray(result?.citations) ? result.citations : [];
    const relatedQuestions: string[] = Array.isArray(result?.related_questions)
      ? result.related_questions.filter((q: unknown) => typeof q === 'string')
      : [];

    // Only what the screen needs. The quoted passages can run to thousands of
    // characters each, and are not shown.
    const trimmedCitations = citations.slice(0, 8).map((c) => ({
      index: c.document_index ?? null,
      title: c.document_title ?? 'Source',
      author: c.document_author ?? null,
      reference: c.document_reference ?? null,
      year: c.document_year ?? null,
      url: c.source_url ?? null,
      heading: c.cited_text_heading ?? null,
    }));

    if (!conversation) {
      const { data: created, error: createError } = await supabase
        .from('ai_conversations')
        .insert({ user_id: userId, title: question.slice(0, 160) })
        .select('id')
        .single();

      if (createError || !created) {
        console.error('Could not start a conversation:', createError?.message);
        return json({ error: 'Your answer could not be saved. Please try again.' }, 500);
      }
      conversation = created.id;
    } else {
      await supabase
        .from('ai_conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', conversation);
    }

    const { error: insertError } = await supabase.from('ai_messages').insert([
      { conversation_id: conversation, user_id: userId, role: 'user', content: question },
      {
        conversation_id: conversation,
        user_id: userId,
        role: 'assistant',
        content: answer,
        citations: trimmedCitations,
        related_questions: relatedQuestions,
      },
    ]);

    if (insertError) {
      // The answer is still worth returning; only the history is affected.
      console.error('Could not save the exchange:', insertError.message);
    }

    return json({
      conversationId: conversation,
      answer,
      citations: trimmedCitations,
      relatedQuestions,
      remaining: Math.max(0, DAILY_LIMIT - ((count ?? 0) + 1)),
    });
  } catch (err) {
    console.error('ask-magisterium failed:', err);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
