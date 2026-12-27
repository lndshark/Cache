import { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { HERO_VAULT_IMAGE } from '../lib/seedData';
import {
  bootstrapLocalAdmin,
  LocalAccount,
  loginLocalAccount,
  SqlEngine,
  StorageStatus,
} from '../lib/localSqlClient';
import { DatabaseConfigPanel } from './DatabaseConfigPanel';

type AuthTab = 'sql' | 'cloud';

interface AuthGateProps {
  storageStatus: StorageStatus | null;
  cloudError: string;
  signingInCloud: boolean;
  onStorageStatusChange: (next: StorageStatus) => void;
  onLocalAuthed: (payload: {
    token: string;
    user: LocalAccount;
    familyName: string;
    engine: SqlEngine;
  }) => void;
  onGoogleSignIn: () => void;
  onEnterOfflineVault: () => void;
}

export function AuthGate({
  storageStatus,
  cloudError,
  signingInCloud,
  onStorageStatusChange,
  onLocalAuthed,
  onGoogleSignIn,
  onEnterOfflineVault,
}: AuthGateProps) {
  const [tab, setTab] = useState<AuthTab>('sql');
  const [showDbConfig, setShowDbConfig] = useState(false);

  // Login form
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // First-run admin bootstrap form
  const [adminUser, setAdminUser] = useState('admin');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [vaultName, setVaultName] = useState('Family Archive');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const needsBootstrap = storageStatus?.needsBootstrap ?? false;
  const activeEngineLabel =
    storageStatus?.activeEngine === 'mariadb' ? 'External MariaDB' : 'Local SQLite';

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await bootstrapLocalAdmin({
        username: adminUser.trim(),
        email: adminEmail.trim(),
        displayName: adminName.trim() || adminUser.trim(),
        password: adminPassword,
        vaultName: vaultName.trim() || 'Family Archive',
      });
      onLocalAuthed(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create admin account.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await loginLocalAccount(identifier.trim(), password);
      onLocalAuthed(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0D0F12] grid grid-cols-1 lg:grid-cols-12 items-stretch">
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-8 sm:p-12 overflow-y-auto">
        <div className="font-display text-xl font-bold tracking-tight text-[#F1F3F5]">
          Cache
        </div>

        <div className="max-w-md w-full space-y-6 my-8 mx-auto lg:mx-0">
          <div className="space-y-2.5">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F1F3F5] leading-[1.15] [text-wrap:balance]">
              Every shelf, pressing, and edition in one private archive.
            </h1>
            <p className="text-sm text-[#98A2B3] leading-relaxed">
              Sign in with your self-hosted SQLite or MariaDB account, sync via Cloud Firestore, or use an encrypted offline browser vault.
            </p>
          </div>

          {/* Segmented Auth Method Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#151920] border border-[#252B36] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setTab('sql');
                setError('');
              }}
              className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'sql' ? 'bg-[#D99B26] text-[#0D0F12]' : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              Local Account (SQL)
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('cloud');
                setError('');
              }}
              className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'cloud' ? 'bg-[#D99B26] text-[#0D0F12]' : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              Cloud Sync (Google)
            </button>
          </div>

          {tab === 'sql' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-[#98A2B3]">
                <span>
                  Backend: <strong className="text-[#F1F3F5]">{activeEngineLabel}</strong>
                </span>
                {needsBootstrap && (
                  <button
                    type="button"
                    onClick={() => setShowDbConfig((s) => !s)}
                    className="inline-flex items-center gap-1 text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
                  >
                    Switch SQLite / MariaDB
                    {showDbConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>

              {showDbConfig && needsBootstrap && (
                <div className="rounded-xl bg-[#151920] border border-[#252B36] p-4">
                  <DatabaseConfigPanel
                    status={storageStatus}
                    canConfigure={true}
                    compact={true}
                    onStatusChange={(next) => {
                      onStorageStatusChange(next);
                      setShowDbConfig(false);
                    }}
                  />
                </div>
              )}

              {error && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2.5">
                  {error}
                </p>
              )}

              {needsBootstrap ? (
                <form onSubmit={handleBootstrap} className="space-y-3">
                  <p className="text-xs text-[#98A2B3]">
                    First-time setup: create the administrator account for this {activeEngineLabel} database.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={adminUser}
                      onChange={(e) => setAdminUser(e.target.value)}
                      placeholder="Admin username"
                      className="px-3.5 py-2.5 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                    />
                    <input
                      type="text"
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      placeholder="Display name"
                      className="px-3.5 py-2.5 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                    />
                  </div>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="Admin email"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                  <input
                    type="text"
                    value={vaultName}
                    onChange={(e) => setVaultName(e.target.value)}
                    placeholder="Vault name"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Create password (min 8 characters)"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    Create Admin & Open Vault
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Username or email"
                    autoComplete="username"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#151920] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    Sign In
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {cloudError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2.5">
                  {cloudError}
                </p>
              )}
              <button
                onClick={onGoogleSignIn}
                disabled={signingInCloud}
                className="w-full py-2.5 px-5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {signingInCloud ? 'Signing in…' : 'Sign in with Google (Firestore)'}
              </button>
              <p className="text-xs text-[#667085] leading-relaxed">
                Uses Cloud Firestore for real-time cross-device sync and email-locked family invitations.
              </p>
            </div>
          )}

          <div className="pt-3 border-t border-[#1E232C]">
            <button
              onClick={onEnterOfflineVault}
              className="w-full py-2.5 px-5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#667085] transition-colors cursor-pointer"
            >
              Continue Offline (Browser Encrypted Vault)
            </button>
          </div>
        </div>

        <p className="text-xs text-[#667085]">
          Books · Movies · Comics · Music · Video Games
        </p>
      </div>

      <div className="hidden lg:block lg:col-span-6 xl:col-span-7 relative overflow-hidden bg-[#111419]">
        <img
          src={HERO_VAULT_IMAGE}
          alt="Private dark walnut library archive with books and vinyl records"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0D0F12]/80 via-[#0D0F12]/20 to-transparent" />
      </div>
    </div>
  );
}
