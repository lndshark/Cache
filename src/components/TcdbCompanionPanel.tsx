import { useState } from 'react';
import { Check, Code2, Copy, Download, Puzzle, Terminal, X } from 'lucide-react';
import { CACHE_TCDB_BOOKMARKLET_JS } from '../lib/cardImport';
import {
  buildTcdbUserscript,
  downloadTcdbChromeExtensionZip,
  downloadTcdbUserscript,
  normalizeCacheAppUrl,
} from '../lib/tcdbCompanion';

interface TcdbCompanionSetupProps {
  compact?: boolean;
  onClose?: () => void;
  onStatusMessage?: (msg: string) => void;
}

export function TcdbCompanionSetup({
  compact = false,
  onClose,
  onStatusMessage,
}: TcdbCompanionSetupProps) {
  const [cacheUrl, setCacheUrl] = useState(() => normalizeCacheAppUrl());
  const [copiedUserScript, setCopiedUserScript] = useState(false);
  const [copiedConsole, setCopiedConsole] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const safeUrl = normalizeCacheAppUrl(cacheUrl);

  const handleDownloadUserscript = () => {
    downloadTcdbUserscript(safeUrl);
    onStatusMessage?.(
      'Downloaded cache-tcdb-importer.user.js — drag it onto your browser or paste into Tampermonkey / Violentmonkey.'
    );
  };

  const handleCopyUserscript = async () => {
    try {
      await navigator.clipboard.writeText(buildTcdbUserscript(safeUrl));
      setCopiedUserScript(true);
      setTimeout(() => setCopiedUserScript(false), 3000);
      onStatusMessage?.(
        'Copied Tampermonkey userscript! Open Tampermonkey → Create a new script → paste & save.'
      );
    } catch {
      onStatusMessage?.('Clipboard blocked — click Download .user.js instead.');
    }
  };

  const handleDownloadExtension = () => {
    downloadTcdbChromeExtensionZip(safeUrl);
    onStatusMessage?.(
      'Downloaded cache-tcdb-extension.zip — unzip it, open chrome://extensions, enable Developer mode, and click Load unpacked.'
    );
  };

  const handleCopyConsole = async () => {
    try {
      await navigator.clipboard.writeText(CACHE_TCDB_BOOKMARKLET_JS);
      setCopiedConsole(true);
      setTimeout(() => setCopiedConsole(false), 3000);
      onStatusMessage?.(
        'Copied Console script! On tcdb.com, press F12 (or Cmd+Opt+J), paste into Console, and press Enter.'
      );
    } catch {
      onStatusMessage?.('Clipboard blocked — please allow clipboard access and try again.');
    }
  };

  return (
    <div className={`rounded-xl bg-[#0D0F12] border border-[#252B36] ${compact ? 'p-3.5' : 'p-4'} space-y-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-[#F1F3F5] flex items-center gap-1.5">
            <Puzzle className="w-3.5 h-3.5 text-[#D99B26]" />
            TCDB Auto-Importer (Tampermonkey or Chrome Extension)
          </p>
          <p className="text-[11px] text-[#98A2B3] leading-relaxed">
            Automatically opens a floating <strong className="text-[#F1F3F5]">Cache</strong> bar on{' '}
            <span className="font-mono text-[#D0D5DD]">tcdb.com</span> card and checklist pages — captures front &amp; back
            scans locally and sends them straight into your <strong className="text-[#F1F3F5]">already-open Cache tab</strong>{' '}
            (no new window or re-login).
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup"
            className="p-1 rounded-md text-[#667085] hover:text-[#F1F3F5] hover:bg-[#1C212A] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {/* Option 1: Tampermonkey / Violentmonkey */}
        <div className="rounded-lg bg-[#151920] border border-[#252B36] p-3 flex flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F1F3F5] flex items-center gap-1.5">
                <Code2 className="w-3.5 h-3.5 text-[#D99B26]" />
                Tampermonkey / Violentmonkey
              </span>
              <span className="text-[10px] font-medium text-[#D99B26]">Fastest</span>
            </div>
            <ol className="text-[11px] text-[#98A2B3] space-y-0.5 list-decimal list-inside leading-relaxed">
              <li>Download or copy the userscript below.</li>
              <li>Install in Tampermonkey or Violentmonkey &amp; save.</li>
              <li>Open any <span className="font-mono text-[#D0D5DD]">tcdb.com</span> card or checklist → click <strong className="text-[#F1F3F5]">Send to Cache</strong>.</li>
            </ol>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleDownloadUserscript}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-[11px] font-semibold hover:bg-[#E6AC3C] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download .user.js
            </button>
            <button
              type="button"
              onClick={() => void handleCopyUserscript()}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
            >
              {copiedUserScript ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#D99B26]" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        {/* Option 2: Native Chrome / Edge / Brave Extension */}
        <div className="rounded-lg bg-[#151920] border border-[#252B36] p-3 flex flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F1F3F5] flex items-center gap-1.5">
                <Puzzle className="w-3.5 h-3.5 text-[#D99B26]" />
                Chrome / Edge / Brave Extension
              </span>
              <span className="text-[10px] font-medium text-[#98A2B3]">Standalone</span>
            </div>
            <ol className="text-[11px] text-[#98A2B3] space-y-0.5 list-decimal list-inside leading-relaxed">
              <li>Click <strong className="text-[#F1F3F5]">Download Extension .zip</strong> and unzip it.</li>
              <li>Open <span className="font-mono text-[#D0D5DD]">chrome://extensions</span> and turn on <strong className="text-[#F1F3F5]">Developer mode</strong>.</li>
              <li>Click <strong className="text-[#F1F3F5]">Load unpacked</strong> and select the unzipped folder.</li>
            </ol>
          </div>
          <button
            type="button"
            onClick={handleDownloadExtension}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#D99B26]/70 text-[11px] font-semibold text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#D99B26]" />
            Download Chrome Extension (.zip)
          </button>
        </div>
      </div>

      {/* Advanced: Custom Cache URL + DevTools fallback */}
      <div className="pt-0.5">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="text-[11px] text-[#98A2B3] hover:text-[#E6AC3C] cursor-pointer"
        >
          {showAdvanced ? 'Hide advanced options' : 'Customize Cache URL or copy DevTools Console script'}
        </button>

        {showAdvanced && (
          <div className="mt-2.5 pt-2.5 border-t border-[#252B36] space-y-2.5">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-[#98A2B3] mb-1">
                Cache App URL (baked into downloaded script/extension)
              </label>
              <input
                type="url"
                value={cacheUrl}
                onChange={(e) => setCacheUrl(e.target.value)}
                placeholder="https://your-cache-url"
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[#667085]">
                No extension allowed? Paste the one-off script into DevTools Console (F12).
              </span>
              <button
                type="button"
                onClick={() => void handleCopyConsole()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-[11px] font-medium text-[#D0D5DD] hover:border-[#D99B26] cursor-pointer"
              >
                {copiedConsole ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Copied Console Script
                  </>
                ) : (
                  <>
                    <Terminal className="w-3.5 h-3.5 text-[#D99B26]" />
                    Copy Console Script
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
