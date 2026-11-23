import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Linking,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { useToast } from '@/context/FeedbackContext';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useAskQuestionMutation } from '@/hooks/mutations/useAsk';
import type { AiCitation } from '@/lib/supabase/entities/types';

interface Turn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: AiCitation[];
  relatedQuestions?: string[];
}

const STARTER_QUESTIONS = [
  'What happens at Mass?',
  'How do I prepare for confession?',
  'Why do Catholics pray the Rosary?',
  'What does the Church teach about forgiveness?',
];

/**
 * Magisterium marks its sources as [^1] footnotes. The numbers mean nothing
 * without the reference list, which is shown separately below the answer, so
 * they are removed from the text itself.
 */
function stripFootnotes(text: string): string {
  return text
    .replace(/\s*\[\^\d+\]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function citationLabel(citation: AiCitation): string {
  const parts = [citation.title];
  if (citation.reference) parts.push(`no. ${citation.reference}`);
  if (citation.year) parts.push(`(${citation.year})`);
  return parts.join(' ');
}

export default function AskScreen() {
  const { colors, typography, spacing, radius } = useTheme();
  const showToast = useToast();
  const listRef = useRef<FlatList<Turn>>(null);

  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [openCitations, setOpenCitations] = useState<Record<string, boolean>>({});

  const askQuestion = useAskQuestionMutation();
  const isAsking = askQuestion.isPending;

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isAsking) return;

      setQuestion('');
      const asked: Turn = { id: `local-${Date.now()}`, role: 'user', content: trimmed };
      setTurns((prev) => [...prev, asked]);

      try {
        const result = await askQuestion.mutateAsync({ question: trimmed, conversationId });
        setConversationId(result.conversationId);
        setTurns((prev) => [
          ...prev,
          {
            id: `answer-${Date.now()}`,
            role: 'assistant',
            content: result.answer,
            citations: result.citations,
            relatedQuestions: result.relatedQuestions,
          },
        ]);
      } catch (error: any) {
        // Keep the question visible so it can be sent again without retyping.
        showToast(error?.message ?? 'Your question could not be sent.', 'error');
        setTurns((prev) => prev.filter((t) => t.id !== asked.id));
        setQuestion(trimmed);
      }
    },
    [askQuestion, conversationId, isAsking, showToast]
  );

  const startNew = useCallback(() => {
    setTurns([]);
    setConversationId(null);
    setOpenCitations({});
    setQuestion('');
  }, []);

  const renderTurn = useCallback(
    ({ item }: { item: Turn }) => {
      if (item.role === 'user') {
        return (
          <Animated.View
            entering={FadeInDown.duration(220)}
            style={[styles.bubble, styles.userBubble, { backgroundColor: colors.primary, borderRadius: radius.lg }]}
          >
            <Text
              style={{
                color: '#FFFFFF',
                fontSize: typography.size.base,
                fontFamily: typography.fontFamily.regular,
                lineHeight: typography.size.base * 1.5,
              }}
            >
              {item.content}
            </Text>
          </Animated.View>
        );
      }

      const citations = item.citations ?? [];
      const showSources = openCitations[item.id];

      return (
        <Animated.View
          entering={FadeInDown.duration(220)}
          style={[
            styles.bubble,
            styles.answerBubble,
            { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg },
          ]}
        >
          <Text
            style={{
              color: colors.text,
              fontSize: typography.size.base,
              fontFamily: typography.fontFamily.regular,
              lineHeight: typography.size.base * 1.6,
            }}
          >
            {stripFootnotes(item.content)}
          </Text>

          {citations.length > 0 && (
            <View style={{ marginTop: spacing[4] }}>
              <TouchableOpacity
                onPress={() => setOpenCitations((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                style={styles.sourcesToggle}
                accessibilityRole="button"
                accessibilityLabel={showSources ? 'Hide sources' : `Show ${citations.length} sources`}
              >
                <Ionicons name="library-outline" size={15} color={colors.primary} />
                <Text
                  style={{
                    color: colors.primary,
                    fontSize: typography.size.sm,
                    fontFamily: typography.fontFamily.semiBold,
                  }}
                >
                  {showSources ? 'Hide sources' : `Sources (${citations.length})`}
                </Text>
                <Ionicons
                  name={showSources ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={colors.primary}
                />
              </TouchableOpacity>

              {showSources && (
                <Animated.View entering={FadeIn.duration(180)} style={{ marginTop: spacing[3], gap: spacing[3] }}>
                  {citations.map((citation, index) => (
                    <TouchableOpacity
                      key={`${item.id}-source-${index}`}
                      disabled={!citation.url}
                      onPress={() => citation.url && Linking.openURL(citation.url)}
                      style={[
                        styles.source,
                        { backgroundColor: colors.surfaceMuted, borderRadius: radius.md },
                      ]}
                    >
                      <Text
                        style={{
                          color: colors.text,
                          fontSize: typography.size.sm,
                          fontFamily: typography.fontFamily.medium,
                        }}
                      >
                        {citationLabel(citation)}
                      </Text>
                      {!!citation.author && (
                        <Text
                          style={{
                            color: colors.textSecondary,
                            fontSize: typography.size.xs,
                            fontFamily: typography.fontFamily.regular,
                            marginTop: 2,
                          }}
                        >
                          {citation.author}
                        </Text>
                      )}
                      {!!citation.url && (
                        <View style={styles.sourceLink}>
                          <Ionicons name="open-outline" size={12} color={colors.primary} />
                          <Text
                            style={{
                              color: colors.primary,
                              fontSize: typography.size.xs,
                              fontFamily: typography.fontFamily.medium,
                            }}
                          >
                            Read the document
                          </Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  ))}
                </Animated.View>
              )}
            </View>
          )}

          {(item.relatedQuestions?.length ?? 0) > 0 && (
            <View style={{ marginTop: spacing[4], gap: spacing[2] }}>
              <Text
                style={{
                  color: colors.textMuted,
                  fontSize: typography.size.xs,
                  fontFamily: typography.fontFamily.semiBold,
                  letterSpacing: 0.6,
                }}
              >
                ASK NEXT
              </Text>
              {item.relatedQuestions!.map((related, index) => (
                <TouchableOpacity
                  key={`${item.id}-related-${index}`}
                  onPress={() => send(related)}
                  disabled={isAsking}
                  style={[styles.related, { borderColor: colors.border, borderRadius: radius.md }]}
                >
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.size.sm,
                      fontFamily: typography.fontFamily.regular,
                      flex: 1,
                    }}
                  >
                    {related}
                  </Text>
                  <Ionicons name="arrow-forward" size={14} color={colors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          )}
        </Animated.View>
      );
    },
    [colors, isAsking, openCitations, radius, send, spacing, typography]
  );

  const emptyState = useMemo(
    () => (
      <View style={{ paddingTop: spacing[8], gap: spacing[6] }}>
        <View style={{ alignItems: 'center', gap: spacing[3] }}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="chatbubbles-outline" size={26} color={colors.primary} />
          </View>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.size.xl,
              fontFamily: typography.fontFamily.bold,
              textAlign: 'center',
            }}
          >
            Ask about the faith
          </Text>
          <Text
            style={{
              color: colors.textSecondary,
              fontSize: typography.size.sm,
              fontFamily: typography.fontFamily.regular,
              textAlign: 'center',
              lineHeight: typography.size.sm * 1.6,
              paddingHorizontal: spacing[6],
            }}
          >
            Answers are drawn from Church documents, with the sources shown so you can read them yourself.
          </Text>
        </View>

        <View style={{ gap: spacing[3] }}>
          {STARTER_QUESTIONS.map((starter) => (
            <TouchableOpacity
              key={starter}
              onPress={() => send(starter)}
              disabled={isAsking}
              style={[
                styles.starter,
                { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg },
              ]}
            >
              <Ionicons name="sparkles-outline" size={16} color={colors.accent} />
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.size.sm,
                  fontFamily: typography.fontFamily.medium,
                  flex: 1,
                }}
              >
                {starter}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    ),
    [colors, isAsking, radius, send, spacing, typography]
  );

  const canSend = question.trim().length > 0 && !isAsking;

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Ask a Question"
        backIcon="chevron-down"
        rightElement={
          turns.length > 0 ? (
            <TouchableOpacity
              onPress={startNew}
              accessibilityRole="button"
              accessibilityLabel="Start a new conversation"
              style={styles.headerButton}
            >
              <Ionicons name="create-outline" size={20} color={colors.text} />
            </TouchableOpacity>
          ) : undefined
        }
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
      >
        <FlatList
          ref={listRef}
          data={turns}
          keyExtractor={(item) => item.id}
          renderItem={renderTurn}
          contentContainerStyle={{ paddingBottom: spacing[6], gap: spacing[4], flexGrow: 1 }}
          ListEmptyComponent={emptyState}
          ListFooterComponent={
            isAsking ? (
              <View style={[styles.thinking, { backgroundColor: colors.surface, borderRadius: radius.lg }]}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text
                  style={{
                    color: colors.textSecondary,
                    fontSize: typography.size.sm,
                    fontFamily: typography.fontFamily.regular,
                  }}
                >
                  Looking through Church documents…
                </Text>
              </View>
            ) : null
          }
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => turns.length > 0 && listRef.current?.scrollToEnd({ animated: true })}
        />

        <View style={[styles.composerWrap, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          <Text
            style={{
              color: colors.textMuted,
              fontSize: typography.size.xs,
              fontFamily: typography.fontFamily.regular,
              marginBottom: spacing[2],
            }}
          >
            Answers come from Magisterium AI and are not a substitute for your parish priest.
          </Text>

          <View style={[styles.composer, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.xl }]}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 110 }}>
              <TextInput
                value={question}
                onChangeText={setQuestion}
                placeholder="Ask about the faith…"
                placeholderTextColor={colors.textMuted}
                multiline
                maxLength={1000}
                editable={!isAsking}
                style={{
                  color: colors.text,
                  fontSize: typography.size.base,
                  fontFamily: typography.fontFamily.regular,
                  paddingTop: 0,
                  minHeight: 24,
                }}
              />
            </ScrollView>

            <TouchableOpacity
              onPress={() => send(question)}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send question"
              style={[
                styles.send,
                { backgroundColor: canSend ? colors.primary : colors.borderStrong },
              ]}
            >
              {isAsking ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="arrow-up" size={18} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  headerButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    maxWidth: '88%',
  },
  userBubble: {
    alignSelf: 'flex-end',
    borderBottomRightRadius: 4,
  },
  answerBubble: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderBottomLeftRadius: 4,
  },
  sourcesToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  source: {
    padding: 12,
  },
  sourceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  related: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  starter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thinking: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  composerWrap: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  send: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
