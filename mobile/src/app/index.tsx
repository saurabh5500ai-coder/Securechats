import { Redirect } from 'expo-router';
import { useSession } from '../lib/store';

export default function Index() {
  const { token, decoy, mustChangePin } = useSession();
  if (token && mustChangePin) return <Redirect href="/change-pin" />;
  if (token || decoy) return <Redirect href="/chats" />;
  return <Redirect href="/login" />;
}
