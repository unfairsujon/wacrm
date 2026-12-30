'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
}

interface InstallAppButtonProps {
  className?: string;
}

function getIsIOS() {
  const userAgent = window.navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(userAgent) ||
    (window.navigator.platform === 'MacIntel' &&
      window.navigator.maxTouchPoints > 1)
  );
}

function getIsInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true
  );
}

function subscribeToInstalled(onChange: () => void) {
  const displayMode = window.matchMedia('(display-mode: standalone)');
  window.addEventListener('appinstalled', onChange);
  displayMode.addEventListener('change', onChange);
  return () => {
    window.removeEventListener('appinstalled', onChange);
    displayMode.removeEventListener('change', onChange);
  };
}

function subscribeToNothing() {
  return () => {};
}

export function InstallAppButton({ className }: InstallAppButtonProps) {
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const isIOS = useSyncExternalStore(subscribeToNothing, getIsIOS, () => false);
  const isInstalled = useSyncExternalStore(
    subscribeToInstalled,
    getIsInstalled,
    () => false
  );

  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) {
      setInstructionsOpen(true);
      return;
    }

    try {
      const prompt = installPrompt;
      setInstallPrompt(null);
      await prompt.prompt();
      await prompt.userChoice;
    } catch (error) {
      console.error('Could not open the app install prompt:', error);
      setInstructionsOpen(true);
    }
  };

  if (isInstalled) return null;

  const instructions = isIOS
    ? 'Open this page in Safari, tap Share, choose Add to Home Screen, then tap Add.'
    : 'Open your browser menu and choose Install app or Add to Home screen. In Chrome or Edge on desktop, you can also use the install icon in the address bar.';

  return (
    <>
      <Button
        type="button"
        onClick={handleInstall}
        className={`gap-2 ${className ?? ''}`}
      >
        <Download className="size-4" />
        Install app
      </Button>
      <Dialog open={instructionsOpen} onOpenChange={setInstructionsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="bg-primary/10 text-primary mb-1 flex size-11 items-center justify-center rounded-xl">
              <Share className="size-5" />
            </div>
            <DialogTitle>Install UNFAIR CHART</DialogTitle>
            <DialogDescription>{instructions}</DialogDescription>
          </DialogHeader>
          <p className="text-muted-foreground text-xs leading-5">
            Installation is provided by your browser. The app needs an internet
            connection to load your workspace.
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
