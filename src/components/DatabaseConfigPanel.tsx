import { useState } from 'react';
import { CheckCircle2, Database, Loader2, Server } from 'lucide-react';
import {
  configureSqlStorage,
  SqlEngine,
  StorageStatus,
  testMariaDbConnection,
} from '../lib/localSqlClient';

interface DatabaseConfigPanelProps {
  status: StorageStatus | null;
  canConfigure: boolean;
  compact?: boolean;
  onStatusChange: (next: StorageStatus) => void;
}

export function DatabaseConfigPanel({
  status,
  canConfigure,
  compact = false,
  onStatusChange,
}: DatabaseConfigPanelProps) {
  const [selectedEngine, setSelectedEngine] = useState<SqlEngine>(
    status?.activeEngine || 'sqlite'
  );
  const [host, setHost] = useState('');
  const [port, setPort] = useState('3306');
  const [database, setDatabase] = useState('cache');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [ssl, setSsl] = useState(false);

  const [testing, setTesting] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const handleTest = async () => {
    setTesting(true);
    setFeedback('');
    setError('');
    try {
      const res = await testMariaDbConnection({
        host: host.trim(),
        port: Number(port) || 3306,
        database: database.trim(),
        user: user.trim(),
        password,
        ssl,
      });
      setFeedback(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach MariaDB.');
    } finally {
      setTesting(false);
    }
  };

  const handleSwitch = async () => {
    setSwitching(true);
    setFeedback('');
    setError('');
    try {
      let next: StorageStatus;
      if (selectedEngine === 'sqlite') {
        next = await configureSqlStorage('sqlite');
        setFeedback('Switched active SQL backend to Local SQLite.');
      } else if (status?.mariadbEnvConfigured && !host.trim()) {
        next = await configureSqlStorage('mariadb', { useEnv: true });
        setFeedback('Switched active SQL backend to configured MariaDB server.');
      } else {
        next = await configureSqlStorage('mariadb', {
          host: host.trim(),
          port: Number(port) || 3306,
          database: database.trim(),
          user: user.trim(),
          password,
          ssl,
        });
        setPassword('');
        setFeedback('Connected and switched active SQL backend to external MariaDB.');
      }
      onStatusChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch database backend.');
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5'}>
      <div className="space-y-1">
        <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
          SQL Database Backend
        </h2>
        <p className="text-xs text-[#98A2B3] leading-relaxed">
          Active engine:{' '}
          <span className="font-medium text-[#D99B26]">
            {status?.activeEngine === 'mariadb' ? 'External MariaDB' : 'Local SQLite'}
          </span>
          {status?.activeEngine === 'sqlite' && status?.sqlitePath ? (
            <span className="font-mono text-[#667085] ml-1.5">({status.sqlitePath})</span>
          ) : status?.activeEngine === 'mariadb' && status?.mariadbTarget ? (
            <span className="font-mono text-[#667085] ml-1.5">({status.mariadbTarget})</span>
          ) : null}
        </p>
      </div>

      {/* Engine selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setSelectedEngine('sqlite')}
          className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
            selectedEngine === 'sqlite'
              ? 'bg-[#1C212A] border-[#D99B26]'
              : 'bg-[#0D0F12] border-[#252B36] hover:border-[#667085]'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-medium text-[#F1F3F5]">
            <Database className="w-4 h-4 text-[#D99B26]" />
            Local SQLite
          </div>
          <p className="text-xs text-[#98A2B3] mt-1">
            Zero-config file database stored locally on the server.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSelectedEngine('mariadb')}
          className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
            selectedEngine === 'mariadb'
              ? 'bg-[#1C212A] border-[#D99B26]'
              : 'bg-[#0D0F12] border-[#252B36] hover:border-[#667085]'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-medium text-[#F1F3F5]">
            <Server className="w-4 h-4 text-[#60A5FA]" />
            External MariaDB
          </div>
          <p className="text-xs text-[#98A2B3] mt-1">
            Connect to a self-hosted MariaDB or MySQL server.
          </p>
        </button>
      </div>

      {selectedEngine === 'mariadb' && (
        <div className="space-y-3 pt-2 border-t border-[#252B36]">
          {status?.mariadbEnvConfigured && (
            <p className="text-xs text-emerald-400">
              Server environment MariaDB credentials detected. Leave fields blank to connect using env secrets.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="Host (e.g. db.example.com)"
              className="sm:col-span-6 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="number"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              placeholder="3306"
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="text"
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
              placeholder="Database"
              className="sm:col-span-4 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="text"
              value={user}
              onChange={(e) => setUser(e.target.value)}
              placeholder="Username"
              autoComplete="off"
              className="sm:col-span-5 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (held server-side only)"
              autoComplete="new-password"
              className="sm:col-span-5 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
            />
            <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-[#98A2B3] cursor-pointer">
              <input
                type="checkbox"
                checked={ssl}
                onChange={(e) => setSsl(e.target.checked)}
                className="w-4 h-4 rounded accent-[#D99B26]"
              />
              TLS / SSL
            </label>
          </div>
          <p className="text-[11px] text-[#667085]">
            MariaDB credentials are sent directly to the server and never stored in the browser. For persistent deployments, configure <span className="font-mono">MARIADB_HOST</span>, <span className="font-mono">MARIADB_USER</span>, <span className="font-mono">MARIADB_PASSWORD</span>, and <span className="font-mono">MARIADB_DATABASE</span> in your server environment.
          </p>
        </div>
      )}

      {feedback && (
        <p className="inline-flex items-center gap-1.5 text-xs text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {feedback}
        </p>
      )}
      {error && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {canConfigure ? (
        <div className="flex flex-wrap items-center gap-2.5">
          {selectedEngine === 'mariadb' && (
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer whitespace-nowrap"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Test Connection
            </button>
          )}
          <button
            type="button"
            disabled={switching}
            onClick={handleSwitch}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer whitespace-nowrap"
          >
            {switching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            {selectedEngine === 'sqlite' ? 'Use Local SQLite' : 'Connect & Use MariaDB'}
          </button>
        </div>
      ) : (
        <p className="text-xs text-[#667085]">
          Only the vault owner/admin can change the active SQL backend.
        </p>
      )}
    </div>
  );
}
