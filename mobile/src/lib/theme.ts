export const colors = {
  bg: '#F4F5F7',
  card: '#FFFFFF',
  text: '#1D2330',
  muted: '#6B7385',
  line: '#E3E6EC',
  primary: '#1F6FEB',
  primaryText: '#FFFFFF',
  mine: '#1F6FEB',
  theirs: '#FFFFFF',
  danger: '#D0353F',
  badge: '#1F6FEB',
};

export const radius = { sm: 8, md: 12, lg: 18 };

export function formatTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const diffDays = (now.getTime() - d.getTime()) / 86_400_000;
  if (diffDays < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
