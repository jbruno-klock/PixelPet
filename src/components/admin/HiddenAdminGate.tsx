import React, { Suspense, lazy, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Lock } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../../lib/supabaseClient';
import type { HiddenAdminQuickSettings, StoreConfig } from '../../types';

// Lazy-loaded ONLY after a verified active Supabase session exists
const HiddenAdminDashboard = lazy(() => import('./HiddenAdminDashboard'));

interface HiddenAdminGateProps {
  storeConfig: StoreConfig;
  onSyncStoreSettings: (settings: HiddenAdminQuickSettings) => void;
}

export function HiddenAdminGate({
  storeConfig,
  onSyncStoreSettings,
}: HiddenAdminGateProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dynamically inject <meta name="robots" content="noindex, nofollow"> while route is open
  useEffect(() => {
    const existing = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previousContent = existing?.getAttribute('content') ?? null;

    let createdMeta: HTMLMetaElement | null = null;
    if (existing) {
      existing.setAttribute('content', 'noindex, nofollow');
    } else {
      createdMeta = document.createElement('meta');
      createdMeta.name = 'robots';
      createdMeta.content = 'noindex, nofollow';
      document.head.appendChild(createdMeta);
    }

    return () => {
      if (createdMeta) {
        createdMeta.remove();
      } else if (existing) {
        if (previousContent === null) {
          existing.removeAttribute('content');
        } else {
          existing.setAttribute('content', previousContent);
        }
      }
    };
  }, []);

  // Validate active session strictly via supabase.auth.getSession()
  useEffect(() => {
    if (!supabase) {
      setSession(null);
      setCheckingSession(false);
      return;
    }

    let mounted = true;
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          setSession(null);
        } else {
          setSession(data.session ?? null);
        }
        setCheckingSession(false);
      })
      .catch(() => {
        if (!mounted) return;
        setSession(null);
        setCheckingSession(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!supabase) {
      setAuthError(
        'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY nas variáveis de ambiente para autenticar.'
      );
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setAuthError('Informe e-mail e senha.');
      return;
    }

    setSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error || !data.session) {
        setAuthError('E-mail ou senha inválidos.');
        return;
      }

      // Double-check session via getSession() before unlocking dashboard
      const verified = await supabase.auth.getSession();
      if (verified.error || !verified.data.session) {
        setAuthError('Não foi possível validar a sessão. Tente novamente.');
        return;
      }

      setPassword('');
      setSession(verified.data.session);
    } catch {
      setAuthError('Falha ao conectar com o serviço de autenticação.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setPassword('');
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
        <p className="text-sm text-[#525866]">Verificando sessão...</p>
      </div>
    );
  }

  // Strictly block dashboard mounting unless session is verified
  if (!session) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
        <div className="w-full max-w-sm bg-white border border-[#E4E6EB] rounded-2xl p-7">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="w-9 h-9 rounded-lg bg-[#111318] text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-base font-semibold text-[#111318]">
                Acesso Restrito
              </h1>
              <p className="text-xs text-[#525866]">Autenticação necessária</p>
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="mb-4 p-3 rounded-lg bg-[#FEF3C7] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed">
              Variáveis <span className="font-mono">VITE_SUPABASE_URL</span> e{' '}
              <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> não configuradas no ambiente.
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]"
            >
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="admin-email-input"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                E-mail
              </label>
              <input
                id="admin-email-input"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password-input"
                className="block text-xs font-medium text-[#111318] mb-1.5"
              >
                Senha
              </label>
              <input
                id="admin-password-input"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !isSupabaseConfigured}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#111318] hover:bg-[#272B36] disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting ? 'Entrando...' : 'Entrar'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
          <p className="text-sm text-[#525866]">Carregando painel...</p>
        </div>
      }
    >
      <HiddenAdminDashboard
        session={session}
        storeConfig={storeConfig}
        onSyncStoreSettings={onSyncStoreSettings}
        onSignOut={handleSignOut}
      />
    </Suspense>
  );
}
