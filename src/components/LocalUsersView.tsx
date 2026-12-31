import { useState } from 'react';
import { CheckCircle2, KeyRound, Trash2, UserPlus } from 'lucide-react';
import { FamilyRole } from '../types';
import { LocalAccount, SqlEngine } from '../lib/localSqlClient';
import { ConfirmActionModal } from './ConfirmActionModal';

interface LocalUsersViewProps {
  engine: SqlEngine;
  familyName: string;
  myUid: string;
  myRole: FamilyRole;
  users: LocalAccount[];
  onRenameFamily: (name: string) => Promise<void>;
  onCreateUser: (payload: {
    username: string;
    email: string;
    displayName: string;
    password: string;
    role: FamilyRole;
  }) => Promise<void>;
  onUpdateUser: (
    uid: string,
    updates: { displayName?: string; role?: FamilyRole; newPassword?: string }
  ) => Promise<void>;
  onDeleteUser: (uid: string) => Promise<void>;
  onChangeOwnPassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

export function LocalUsersView({
  engine,
  familyName,
  myUid,
  myRole,
  users,
  onRenameFamily,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onChangeOwnPassword,
}: LocalUsersViewProps) {
  const isOwner = myRole === 'owner';

  const [vaultNameDraft, setVaultNameDraft] = useState(familyName);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<FamilyRole>('editor');

  const [resetUid, setResetUid] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState('');

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<LocalAccount | null>(null);

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const flash = (m: string) => {
    setErr('');
    setMsg(m);
    setTimeout(() => setMsg(''), 4000);
  };

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Vault Summary */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Family Vault & Local Users
          </h2>
          <p className="text-xs text-[#98A2B3] mt-0.5">
            Backend: <span className="text-[#D99B26] font-medium">{engine === 'mariadb' ? 'External MariaDB' : 'Local SQLite'}</span> · Your role: <span className="capitalize text-[#F1F3F5]">{myRole}</span>
          </p>
        </div>

        {isOwner && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!vaultNameDraft.trim()) return;
              try {
                await onRenameFamily(vaultNameDraft.trim());
                flash('Vault name updated.');
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : 'Rename failed.');
              }
            }}
            className="flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              value={vaultNameDraft}
              onChange={(e) => setVaultNameDraft(e.target.value)}
              className="flex-1 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer whitespace-nowrap"
            >
              Rename Vault
            </button>
          </form>
        )}
      </section>

      {msg && (
        <p className="inline-flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-4 py-2.5">
          <CheckCircle2 className="w-4 h-4" />
          {msg}
        </p>
      )}
      {err && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-4 py-2.5">
          {err}
        </p>
      )}

      {/* User Directory */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#252B36] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Local Accounts</h2>
          <span className="font-mono tabular-nums text-xs text-[#98A2B3]">{users.length}</span>
        </div>
        <div className="divide-y divide-[#1E232C]">
          {users.map((u) => (
            <div key={u.uid} className="px-6 py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#F1F3F5]">
                    {u.displayName}{' '}
                    {u.uid === myUid ? <span className="text-xs text-[#98A2B3]">(You)</span> : null}
                  </p>
                  <p className="text-xs text-[#98A2B3]">
                    @{u.username} · {u.email}
                  </p>
                </div>

                {isOwner && u.uid !== myUid ? (
                  <div className="flex items-center gap-2">
                    <select
                      value={u.role}
                      onChange={async (e) => {
                        try {
                          await onUpdateUser(u.uid, { role: e.target.value as FamilyRole });
                          flash(`Updated role for ${u.displayName}.`);
                        } catch (e2) {
                          setErr(e2 instanceof Error ? e2.message : 'Role update failed.');
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
                    >
                      <option value="owner">Owner</option>
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button
                      onClick={() => {
                        setResetUid(resetUid === u.uid ? null : u.uid);
                        setResetPw('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
                    >
                      Reset Password
                    </button>
                    <button
                      onClick={() => setDeleteTarget(u)}
                      aria-label={`Remove ${u.displayName}`}
                      className="p-1.5 rounded-lg text-[#98A2B3] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <span className="text-xs capitalize text-[#D99B26]">{u.role}</span>
                )}
              </div>

              {resetUid === u.uid && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await onUpdateUser(u.uid, { newPassword: resetPw });
                      setResetUid(null);
                      setResetPw('');
                      flash(`Password reset for ${u.displayName}. Their active sessions were signed out.`);
                    } catch (e2) {
                      setErr(e2 instanceof Error ? e2.message : 'Password reset failed.');
                    }
                  }}
                  className="flex flex-col sm:flex-row gap-2 pt-1"
                >
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetPw}
                    onChange={(e) => setResetPw(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer"
                  >
                    Save Password
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Add User (Owner Only) */}
      {isOwner && (
        <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Add Local User</h2>
            <p className="text-xs text-[#98A2B3] mt-0.5">
              Passwords are stored salted and hashed using scrypt in your active SQL database.
            </p>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErr('');
              try {
                await onCreateUser({
                  username: username.trim(),
                  email: email.trim(),
                  displayName: displayName.trim() || username.trim(),
                  password,
                  role,
                });
                setUsername('');
                setEmail('');
                setDisplayName('');
                setPassword('');
                setRole('editor');
                flash('Local user account created.');
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : 'Unable to create user.');
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-3"
          >
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username (e.g. alex)"
              className="sm:col-span-3 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="sm:col-span-4 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display name"
              className="sm:col-span-5 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Initial password (min 8 chars)"
              className="sm:col-span-5 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as FamilyRole)}
              className="sm:col-span-4 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
            >
              <option value="editor">Editor (Add/Edit/Loan)</option>
              <option value="viewer">Viewer (Read only)</option>
              <option value="owner">Owner (Full Admin)</option>
            </select>
            <button
              type="submit"
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Create User
            </button>
          </form>
        </section>
      )}

      {/* Change Own Password */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
        <h2 className="inline-flex items-center gap-2 font-display text-base font-semibold text-[#F1F3F5]">
          <KeyRound className="w-4 h-4 text-[#D99B26]" />
          Change Your Password
        </h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr('');
            try {
              await onChangeOwnPassword(curPw, newPw);
              setCurPw('');
              setNewPw('');
              flash('Your password was updated.');
            } catch (e2) {
              setErr(e2 instanceof Error ? e2.message : 'Unable to change password.');
            }
          }}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3"
        >
          <input
            type="password"
            required
            value={curPw}
            onChange={(e) => setCurPw(e.target.value)}
            placeholder="Current password"
            className="sm:col-span-4 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder="New password (min 8 chars)"
            className="sm:col-span-5 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
          />
          <button
            type="submit"
            className="sm:col-span-3 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer whitespace-nowrap"
          >
            Update Password
          </button>
        </form>
      </section>

      <ConfirmActionModal
        open={deleteTarget !== null}
        title={deleteTarget ? `Remove ${deleteTarget.displayName}?` : 'Remove user?'}
        description={
          deleteTarget
            ? `This permanently revokes access for @${deleteTarget.username}. Their account will no longer be able to sign in.`
            : ''
        }
        confirmLabel="Remove User"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await onDeleteUser(deleteTarget.uid);
          flash(`Removed ${deleteTarget.displayName}.`);
        }}
      />
    </div>
  );
}
