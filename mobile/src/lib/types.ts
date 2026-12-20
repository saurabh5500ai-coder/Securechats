export type ExpiryMode = '24h' | 'seen' | '1w' | 'lifetime';

export const EXPIRY_OPTIONS: { value: ExpiryMode; label: string; hint: string }[] = [
  { value: '24h', label: '24 hours', hint: 'Messages disappear a day after they are sent' },
  { value: 'seen', label: 'Immediately after seen', hint: 'Deleted once every member has viewed it' },
  { value: '1w', label: '1 week', hint: 'Messages disappear 7 days after they are sent' },
  { value: 'lifetime', label: 'Lifetime', hint: 'Kept until the sender deletes them' },
];
export const expiryLabel = (m: ExpiryMode) => EXPIRY_OPTIONS.find((o) => o.value === m)?.label ?? m;

export interface Me {
  id: string;
  fullName: string;
  phone: string;
  designation: string | null;
  avatarUrl: string | null;
  organisations: { id: string; name: string }[];
}

export interface Contact {
  id: string;
  fullName: string;
  designation: string | null;
  avatarUrl: string | null;
  sharedOrganisations: string[];
}

export interface ConversationSummary {
  id: string;
  type: 'direct' | 'group';
  name: string;
  avatarUrl: string | null;
  otherUserId: string | null;
  expiryMode: ExpiryMode;
  disabled: boolean;
  unread: number;
  lastMessage: { preview: string | null; at: string; mine: boolean; type: string } | null;
}

export interface Member {
  id: string;
  fullName: string;
  designation: string | null;
  avatarUrl: string | null;
  role: 'admin' | 'member';
}

export interface ConversationDetail {
  id: string;
  type: 'direct' | 'group';
  name: string;
  avatarUrl: string | null;
  expiryMode: ExpiryMode;
  disabled: boolean;
  myRole: 'admin' | 'member';
  members: Member[];
}

export interface MediaInfo {
  id: string;
  url: string;
  mime: string;
  size: number;
  name: string | null;
  durationMs: number | null;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string | null;
  senderName: string | null;
  type: 'text' | 'image' | 'video' | 'audio' | 'file' | 'system';
  body: string | null;
  media: MediaInfo | null;
  expiryMode: ExpiryMode;
  createdAt: string;
  expiresAt: string | null;
  /** client-only: still uploading/sending */
  pending?: boolean;
}

export interface LoginResponse {
  token: string;
  mustChangePin: boolean;
  user: { id: string; fullName: string; designation: string | null };
  device?: { id: string; secret: string };
  reset?: boolean;
}
