import { useQuery } from '@tanstack/react-query';
import { AskService } from '@/lib/supabase/services/ask';
import { QUERY_KEYS } from '@/constants/query-keys';

const askService = new AskService();

/** Past Q&A conversations for the signed-in member. */
export function useAiConversationsQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.aiConversations(),
    queryFn: async () => {
      const res = await askService.fetchConversations();
      if (res.error) throw res.error;
      return res.data || [];
    },
    enabled,
  });
}

/** Every message in one conversation, oldest first. */
export function useAiMessagesQuery(conversationId?: string | null) {
  return useQuery({
    queryKey: QUERY_KEYS.aiMessages(conversationId ?? ''),
    queryFn: async () => {
      if (!conversationId) return [];
      const res = await askService.fetchMessages(conversationId);
      if (res.error) throw res.error;
      return res.data || [];
    },
    enabled: !!conversationId,
  });
}
