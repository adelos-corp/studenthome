import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');

  if (!code) return NextResponse.redirect(new URL('/login?error=oauth', url.origin));

  const supabase = await createClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return NextResponse.redirect(new URL('/login?error=oauth', url.origin));

  const { data: sessionData } = await supabase.auth.getSession();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return NextResponse.redirect(new URL('/login?error=oauth', url.origin));

  // Welcome email is deduplicated server-side and only sent for a new account.
  if (sessionData.session) {
    const { error: welcomeError } = await supabase.functions.invoke('send-welcome-email');
    if (welcomeError) console.error('Welcome email could not be sent:', welcomeError.message);
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('onboarding_completed')
    .eq('id', userData.user.id)
    .maybeSingle();

  const destination = profile?.onboarding_completed ? '/dashboard' : '/onboarding';
  return NextResponse.redirect(new URL(destination, url.origin));
}
