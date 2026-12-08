import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { postChat } from '@/api/chat';
import { fetchBuildings } from '@/api/places';
import { colors } from '@/constants/colors';

export type Suggestion = {
  name: string;
  building_id: string;
  detail: string;
};

export type ChatReply = {
  reply: string;
  suggestions: Suggestion[];
};

export type Message =
  | { id: string; role: 'user'; text: string }
  | ({ id: string; role: 'assistant' } & ChatReply);

type ListItem = Message | { id: 'typing'; role: 'typing' };

function TypingDots() {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.25))).current;

  useEffect(() => {
    const loops = dots.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 150),
          Animated.timing(v, { toValue: 1, duration: 350, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.25, duration: 350, useNativeDriver: true }),
          Animated.delay((2 - i) * 150),
        ])
      )
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [dots]);

  return (
    <View style={styles.typing} accessibilityLabel="Assistant is typing">
      {dots.map((v, i) => (
        <Animated.View key={i} style={[styles.dot, { opacity: v }]} />
      ))}
    </View>
  );
}

function PlaceCard({
  rank,
  suggestion,
  buildingName,
  onRoute,
}: {
  rank: number;
  suggestion: Suggestion;
  buildingName: string;
  onRoute: (s: Suggestion) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.rank}>
        <Text style={styles.rankText}>{rank}</Text>
      </View>
      <View style={styles.place}>
        <Text style={styles.placeName} numberOfLines={1}>
          {suggestion.name}
        </Text>
        <Text style={styles.placeDetail} numberOfLines={1}>
          {suggestion.detail || buildingName}
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [styles.routeBtn, pressed && styles.routeBtnPressed]}
        onPress={() => onRoute(suggestion)}
        accessibilityRole="button"
        accessibilityLabel={`Route to ${suggestion.name}`}
      >
        <Text style={styles.routeText}>Route</Text>
      </Pressable>
    </View>
  );
}

type AiChatViewProps = {
  messages: Message[];
  pending: boolean; // true -> shows typing indicator
  onSend: (text: string) => void;
  onRoute: (s: Suggestion) => void;
  getBuildingName?: (building_id: string) => string; // defaults to the id
};

export function AiChatView({
  messages,
  pending,
  onSend,
  onRoute,
  getBuildingName = (id) => id,
}: AiChatViewProps) {
  const [input, setInput] = useState('');
  const listRef = useRef<FlatList<ListItem>>(null);

  const data: ListItem[] = pending ? [...messages, { id: 'typing', role: 'typing' }] : messages;
  const canSend = input.trim().length > 0 && !pending;

  const submit = () => {
    const text = input.trim();
    if (!text || pending) return;
    setInput('');
    onSend(text);
  };

  const renderItem = ({ item }: { item: ListItem }) => {
    if (item.role === 'typing') return <TypingDots />;

    if (item.role === 'user') {
      return (
        <View style={styles.userRow}>
          <View style={styles.bubble}>
            <Text style={styles.bubbleText}>{item.text}</Text>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.aiRow}>
        <Text style={styles.replyText}>{item.reply}</Text>
        {item.suggestions.map((s, i) => (
          <PlaceCard
            key={`${item.id}-${i}`}
            rank={i + 1}
            suggestion={s}
            buildingName={getBuildingName(s.building_id)}
            onRoute={onRoute}
          />
        ))}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <FlatList
        ref={listRef}
        style={styles.flex}
        contentContainerStyle={styles.listContent}
        data={data}
        keyExtractor={(item, index) => `${item.id}-${index}`}
        renderItem={renderItem}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            Ask where to find food, a building, a bathroom, or an event.
          </Text>
        }
      />

      <View style={styles.composer}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder={messages.length ? 'Ask a follow-up…' : 'Ask about campus…'}
          placeholderTextColor={colors.gray}
          returnKeyType="send"
          onSubmitEditing={submit}
          blurOnSubmit={false}
          accessibilityLabel="Message"
        />
        <Pressable
          style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
          onPress={submit}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel="Send message"
        >
          <SymbolView
            name={{ ios: 'paperplane.fill', android: 'send', web: 'send' }}
            size={16}
            tintColor={colors.white}
          />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default function AiChatScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState(false);
  const [buildingNames, setBuildingNames] = useState<Record<string, string>>({});

  useEffect(() => {
    const controller = new AbortController();
    fetchBuildings(controller.signal)
      .then((buildings) => {
        const names: Record<string, string> = {};
        for (const building of buildings) names[String(building.building_id)] = building.name;
        setBuildingNames(names);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const handleSend = async (text: string) => {
    const history = messages.flatMap((message) =>
      message.role === 'user'
        ? [{ role: 'user' as const, content: message.text }]
        : [{ role: 'assistant' as const, content: message.reply }],
    );
    setMessages((current) => [...current, { id: uid(), role: 'user', text }]);
    setPending(true);
    try {
      const result = await postChat(text, history);
      setMessages((current) => [
        ...current,
        {
          id: uid(),
          role: 'assistant',
          reply: result.reply,
          suggestions: result.suggestions.map((suggestion) => ({
            name: suggestion.name,
            building_id: suggestion.building_id == null ? "" : String(suggestion.building_id),
            detail: suggestion.detail,
          })),
        },
      ]);
    } catch {
      setMessages((current) => [
        ...current,
        {
          id: uid(),
          role: 'assistant',
          reply: "I couldn't reach the campus assistant. Try again.",
          suggestions: [],
        },
      ]);
    } finally {
      setPending(false);
    }
  };

  const handleRoute = (suggestion: Suggestion) => {
    router.push({
      pathname: '/route',
      params: { to: buildingNames[suggestion.building_id] || suggestion.name },
    });
  };

  return (
    <AiChatView
      messages={messages}
      pending={pending}
      onSend={handleSend}
      onRoute={handleRoute}
      getBuildingName={(id) => buildingNames[id] ?? 'Campus'}
    />
  );
}

const TEXT = '#1E2028';
const MUTED = 'rgba(30, 32, 40, 0.7)';

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background },

  listContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 12,
  },
  emptyText: {
    fontSize: 15,
    lineHeight: 22,
    color: MUTED,
    marginTop: 'auto',
    marginBottom: 'auto',
  },

  userRow: { alignItems: 'flex-end' },
  bubble: {
    backgroundColor: colors.red,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    maxWidth: '82%',
  },
  bubbleText: { color: colors.white, fontSize: 15, lineHeight: 21 },

  aiRow: { gap: 8 },
  replyText: { fontSize: 15, lineHeight: 21, color: TEXT },

  typing: { flexDirection: 'row', gap: 5, paddingVertical: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gray },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    borderWidth: 1,
    borderColor: '#F1D3CB',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#FFF4F1',
  },
  rank: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.red,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  place: { flex: 1, minWidth: 0 },
  placeName: { fontSize: 13, fontWeight: '700', color: TEXT },
  placeDetail: { fontSize: 11, color: MUTED, marginTop: 3 },
  routeBtn: {
    backgroundColor: colors.red,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  routeBtnPressed: { opacity: 0.85 },
  routeText: { fontSize: 11, fontWeight: '700', color: colors.white },

  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.lightGray,
    borderRadius: 24,
    paddingVertical: 6,
    paddingLeft: 16,
    paddingRight: 6,
    backgroundColor: colors.white,
  },
  input: { flex: 1, fontSize: 16, color: TEXT, paddingVertical: 8 },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { opacity: 0.35 },
});