import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AskService } from '@/lib/supabase/services/ask';
import { QUERY_KEYS } from '@/constants/query-keys';

const askService = new AskService();

/** Sends a question and stores the exchange. */
export function useAskQuestionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      question,
      conversationId,
    }: {
      question: string;
      conversationId?: string | null;
    }) => {
      const res = await askService.ask(question, conversationId);
      if (res.error) throw res.error;
      return res.data!;
    },
    onSuccess: (data) => {
      // The screen already holds the new messages, so only the stored copies
      // need refreshing for when the conversation is reopened later.
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.aiConversations() });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.aiMessages(data.conversationId) });
    },
  });
}

export function useDeleteConversationMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (conversationId: string) => {
      const res = await askService.deleteConversation(conversationId);
      if (res.error) throw res.error;
      return conversationId;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.aiConversations() });
    },
  });
}
