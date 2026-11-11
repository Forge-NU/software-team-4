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
          {buildingName} · {suggestion.detail}
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [styles.routeBtn, pressed && styles.routeBtnPressed]}
        onPress={() => onRoute(suggestion)}
        accessibilityRole="button"
        accessibilityLabel={`Route to ${suggestion.name}`}
      >
        {({ pressed }) => (
          <Text style={[styles.routeText, pressed && styles.routeTextPressed]}>Route</Text>
        )}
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
            key={`${s.building_id}-${s.name}`}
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
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <FlatList
        ref={listRef}
        style={styles.flex}
        contentContainerStyle={styles.listContent}
        data={data}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            Ask where to find things on campus and get quick, ranked picks.
          </Text>
        }
      />

      <View style={styles.composer}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder="Ask a follow-up…"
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
            size={18}
            tintColor={colors.white}
          />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

let idCounter = 0;
const uid = () => `m${++idCounter}`;

export default function AiChatScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState(false);

  const handleSend = async (text: string) => {
    setMessages((m) => [...m, { id: uid(), role: 'user', text }]);
    setPending(true);
    try {
      
    } finally {
      setPending(false);
    }
  };

  const handleRoute = (s: Suggestion) => {
  };

  return <AiChatView messages={messages} pending={pending} onSend={handleSend} onRoute={handleRoute} />;
}

const TEXT = '#1E2028';
const MUTED = 'rgba(30, 32, 40, 0.7)';

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },

  listContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
    gap: 14,
  },
  emptyText: { fontSize: 16, lineHeight: 23, color: MUTED, maxWidth: 280, marginTop: 'auto', marginBottom: 'auto' },

  userRow: { alignItems: 'flex-end' },
  bubble: {
    backgroundColor: colors.red,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    maxWidth: '82%',
  },
  bubbleText: { color: colors.white, fontSize: 16, lineHeight: 22 },

  aiRow: { gap: 10 },
  replyText: { fontSize: 16, lineHeight: 23, color: TEXT, maxWidth: 320 },

  typing: { flexDirection: 'row', gap: 5, paddingVertical: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gray },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#F1D3CB',
    borderRadius: 12,
    padding: 14,
    backgroundColor: '#FFF4F1',
  },
  rank: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  place: { flex: 1, minWidth: 0 },
  placeName: { fontSize: 16, fontWeight: '700', color: TEXT },
  placeDetail: { fontSize: 13, color: MUTED, marginTop: 2 },
  routeBtn: {
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.red,
  },
  routeBtnPressed: { backgroundColor: colors.red },
  routeText: { fontSize: 14, fontWeight: '700', color: colors.red },
  routeTextPressed: { color: colors.white },

  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.lightGray,
    borderRadius: 999,
    paddingVertical: 6,
    paddingLeft: 18,
    paddingRight: 6,
    backgroundColor: colors.white,
  },
  input: { flex: 1, fontSize: 16, color: TEXT, paddingVertical: 8 },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { opacity: 0.35 },
});