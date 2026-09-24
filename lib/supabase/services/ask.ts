import { supaBaseClient } from '../client';
import type { AiCitation, DatabaseAiConversation, DatabaseAiMessage } from '../entities/types';

export interface AskAnswer {
  conversationId: string;
  answer: string;
  citations: AiCitation[];
  relatedQuestions: string[];
  /** Questions left in today's allowance, after this one. */
  remaining: number;
}

/**
 * Catholic Q&A, answered from Church documents by Magisterium.
 *
 * Questions go through the ask-magisterium Edge Function rather than straight
 * to Magisterium, because the API key must never ship inside the app. The
 * function also identifies the asker, so one member's history stays private
 * and the daily allowance is counted per person.
 */
export class AskService {
  async ask(question: string, conversationId?: string | null) {
    try {
      const { data, error } = await supaBaseClient.functions.invoke<AskAnswer & { error?: string }>(
        'ask-magisterium',
        { body: { question, conversationId: conversationId ?? null } }
      );

      // A non-2xx reply carries the reason in its body, which invoke() does
      // not surface, so read it before falling back to a generic message.
      if (error) {
        const detail = await readErrorMessage(error);
        return { data: null, error: new Error(detail) };
      }
      if (data?.error) return { data: null, error: new Error(data.error) };
      if (!data?.answer) return { data: null, error: new Error('No answer came back. Please try again.') };

      return { data: data as AskAnswer, error: null };
    } catch (error: any) {
      console.error('Error asking a question:', error.message || error);
      return { data: null, error };
    }
  }

  /** Past conversations, most recently used first. */
  async fetchConversations(limit = 30) {
    try {
      const { data, error } = await supaBaseClient
        .from('ai_conversations')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return { data: data as DatabaseAiConversation[], error: null };
    } catch (error: any) {
      console.error('Error fetching conversations:', error.message || error);
      return { data: null, error };
    }
  }

  async fetchMessages(conversationId: string) {
    try {
      const { data, error } = await supaBaseClient
        .from('ai_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      return { data: data as DatabaseAiMessage[], error: null };
    } catch (error: any) {
      console.error(`Error fetching messages (${conversationId}):`, error.message || error);
      return { data: null, error };
    }
  }

  /** Removes a conversation and, by cascade, its messages. */
  async deleteConversation(conversationId: string) {
    try {
      const { error } = await supaBaseClient
        .from('ai_conversations')
        .delete()
        .eq('id', conversationId);

      if (error) throw error;
      return { error: null };
    } catch (error: any) {
      console.error(`Error deleting conversation (${conversationId}):`, error.message || error);
      return { error };
    }
  }
}

/** Pulls the message out of a FunctionsHttpError response body. */
async function readErrorMessage(error: any): Promise<string> {
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return body.error;
  } catch {
    // Body was not JSON; fall through to the generic message below.
  }
  return error?.message ?? 'Your question could not be sent. Please try again.';
}
