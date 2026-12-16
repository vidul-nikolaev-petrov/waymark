import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install Waymark app"
        aria-label="Install Waymark app"
        className="min-h-[40px] px-2.5 sm:px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-4 h-4 text-teal-700 shrink-0" />
        <span className="hidden sm:inline">Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install Waymark on iOS"
          aria-label="Install Waymark on iOS"
          className="min-h-[40px] px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4 text-teal-700 shrink-0" />
          <span className="hidden sm:inline">Install</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[60] bg-slate-950/35 backdrop-blur-[2px] flex items-center justify-center p-4 popup-backdrop-in"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-heading"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white/85 backdrop-blur-md border border-white/60 rounded-2xl shadow-xl p-5 space-y-3 popup-dialog-in"
            >
              <div className="flex items-start justify-between gap-3">
                <h2
                  id="ios-install-heading"
                  className="font-display text-base font-semibold text-slate-900"
                >
                  Install Waymark on iOS
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100/80 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-xs text-slate-700 leading-relaxed">
                <li className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-teal-700">1.</span>
                  <span>
                    Tap the <Share className="inline w-3.5 h-3.5 text-slate-800 mx-0.5" />{' '}
                    <strong>Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-teal-700">2.</span>
                  <span>
                    Scroll down and choose <strong>Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
