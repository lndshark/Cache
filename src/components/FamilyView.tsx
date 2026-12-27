import { useState } from 'react';
import { Check, Copy, Trash2, UserPlus, Users } from 'lucide-react';
import { FamilyInvite, FamilyMember, FamilyRole } from '../types';

interface FamilyViewProps {
  isCloudMode: boolean;
  familyId: string;
  familyName: string;
  myUid: string;
  myRole: FamilyRole;
  members: FamilyMember[];
  invites: FamilyInvite[];
  onRenameFamily: (name: string) => Promise<void>;
  onCreateInvite: (email: string, role: 'editor' | 'viewer') => Promise<FamilyInvite>;
  onRevokeInvite: (inviteId: string) => Promise<void>;
  onAcceptInviteCode: (code: string) => Promise<void>;
  onChangeMemberRole: (memberUid: string, role: 'editor' | 'viewer') => Promise<void>;
  onRemoveMember: (memberUid: string) => Promise<void>;
  onSignIn: () => void;
}

export function FamilyView({
  isCloudMode,
  familyId,
  familyName,
  myUid,
  myRole,
  members,
  invites,
  onRenameFamily,
  onCreateInvite,
  onRevokeInvite,
  onAcceptInviteCode,
  onChangeMemberRole,
  onRemoveMember,
  onSignIn,
}: FamilyViewProps) {
  const [vaultNameDraft, setVaultNameDraft] = useState(familyName);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [joinCode, setJoinCode] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isOwner = myRole === 'owner';

  if (!isCloudMode) {
    return (
      <div className="rounded-xl bg-[#151920] border border-[#252B36] p-8 max-w-xl space-y-4">
        <div className="inline-flex p-2.5 rounded-lg bg-[#D99B26]/15 text-[#D99B26]">
          <Users className="w-5 h-5" />
        </div>
        <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
          Sign in for Family Sharing & Cloud Sync
        </h2>
        <p className="text-sm text-[#98A2B3] leading-relaxed">
          You are currently using Cache in local encrypted vault mode. Sign in with Google to sync across devices and invite family members with Owner, Editor, or Viewer permissions.
        </p>
        <button
          onClick={onSignIn}
          className="px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  const copyCode = (invite: FamilyInvite) => {
    const code = `${familyId}:${invite.id}`;
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedId(invite.id);
    setTimeout(() => setCopiedId(''), 2000);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      const inv = await onCreateInvite(inviteEmail, inviteRole);
      setInviteEmail('');
      setMessage(`Invitation created. Share code ${familyId}:${inv.id} with ${inv.invitedEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create invitation.');
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      await onAcceptInviteCode(joinCode);
      setJoinCode('');
      setMessage('Joined family vault successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join family vault.');
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Vault Name */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Shared Family Vault</h2>
          <p className="text-xs text-[#98A2B3] mt-0.5">
            Vault ID: <span className="font-mono text-[#F1F3F5]">{familyId}</span> · Your role:{' '}
            <span className="capitalize text-[#D99B26] font-medium">{myRole}</span>
          </p>
        </div>
        {isOwner && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!vaultNameDraft.trim()) return;
              await onRenameFamily(vaultNameDraft.trim());
              setMessage('Vault name updated.');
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

      {message && (
        <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-4 py-2.5 break-all">
          {message}
        </p>
      )}
      {error && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-4 py-2.5">
          {error}
        </p>
      )}

      {/* Members */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#252B36] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Members</h2>
          <span className="font-mono tabular-nums text-xs text-[#98A2B3]">{members.length}</span>
        </div>
        <div className="divide-y divide-[#1E232C]">
          {members.map((m) => (
            <div key={m.uid} className="px-6 py-3.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#F1F3F5] truncate">
                  {m.displayName} {m.uid === myUid ? <span className="text-xs text-[#98A2B3]">(You)</span> : null}
                </p>
                <p className="text-xs text-[#98A2B3] capitalize">{m.role}</p>
              </div>
              {isOwner && m.uid !== myUid && (
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={m.role === 'owner' ? 'editor' : m.role}
                    onChange={(e) => onChangeMemberRole(m.uid, e.target.value as 'editor' | 'viewer')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-xs text-[#F1F3F5]"
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button
                    onClick={() => onRemoveMember(m.uid)}
                    aria-label={`Remove ${m.displayName}`}
                    className="p-1.5 rounded-lg text-[#98A2B3] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Invite Family Member (Owner only) */}
      {isOwner && (
        <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Invite Family Member</h2>
            <p className="text-xs text-[#98A2B3] mt-0.5">
              Invitations are locked to the recipient’s verified Google email address.
            </p>
          </div>

          <form onSubmit={handleInviteSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="family@example.com"
              className="sm:col-span-6 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}
              className="sm:col-span-3 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5]"
            >
              <option value="editor">Editor (Can add/edit)</option>
              <option value="viewer">Viewer (Read only)</option>
            </select>
            <button
              type="submit"
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Create Invite
            </button>
          </form>

          {invites.length > 0 && (
            <div className="divide-y divide-[#1E232C] border border-[#252B36] rounded-lg bg-[#0D0F12]">
              {invites.map((inv) => (
                <div key={inv.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="text-[#F1F3F5] font-medium">{inv.invitedEmail}</p>
                    <p className="text-[#98A2B3] capitalize mt-0.5">
                      {inv.role} · {inv.status}
                    </p>
                  </div>
                  {inv.status === 'pending' && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => copyCode(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1C212A] text-[#F1F3F5] hover:text-[#D99B26] cursor-pointer"
                      >
                        {copiedId === inv.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === inv.id ? 'Copied' : 'Copy code'}
                      </button>
                      <button
                        onClick={() => onRevokeInvite(inv.id)}
                        className="px-2.5 py-1.5 rounded text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        Revoke
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Join another vault */}
      <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Join a Shared Vault</h2>
          <p className="text-xs text-[#98A2B3] mt-0.5">
            Paste the invitation code shared by a family vault owner.
          </p>
        </div>
        <form onSubmit={handleJoinSubmit} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            required
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="vault_id:inv_id"
            className="flex-1 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer whitespace-nowrap"
          >
            Join Vault
          </button>
        </form>
      </section>
    </div>
  );
}
