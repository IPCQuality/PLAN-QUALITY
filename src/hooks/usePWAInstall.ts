import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PWAState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isWindows: boolean;
  isInIframe: boolean;
}

const listeners = new Set<() => void>();

function detectInitialState(): PWAState {
  if (typeof window === 'undefined') {
    return {
      deferredPrompt: null,
      isInstalled: false,
      isIOS: false,
      isAndroid: false,
      isWindows: false,
      isInIframe: false,
    };
  }
  const ua = window.navigator.userAgent.toLowerCase();
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }
  return {
    deferredPrompt: null,
    isInstalled: isStandalone,
    isIOS: /iphone|ipad|ipod/.test(ua),
    isAndroid: /android/.test(ua),
    isWindows: /windows/.test(ua),
    isInIframe,
  };
}

let state: PWAState = detectInitialState();
let initialized = false;

function emit() {
  listeners.forEach((cb) => cb());
}

export function initPWAInstallListeners() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    state = { ...state, deferredPrompt: e as BeforeInstallPromptEvent };
    emit();
  });

  window.addEventListener('appinstalled', () => {
    state = { ...state, isInstalled: true, deferredPrompt: null };
    emit();
  });

  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        state = { ...state, isInstalled: true, deferredPrompt: null };
        emit();
      }
    };
    mq.addEventListener('change', onChange);
  } catch {
    // Ignore older browsers without matchMedia listener
  }
}

initPWAInstallListeners();

export function usePWAInstall() {
  const [snapshot, setSnapshot] = useState<PWAState>(state);

  useEffect(() => {
    initPWAInstallListeners();
    setSnapshot(state);
    const onUpdate = () => setSnapshot(state);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const install = useCallback(async () => {
    const promptEvent = state.deferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    state = {
      ...state,
      deferredPrompt: null,
      isInstalled: outcome === 'accepted' ? true : state.isInstalled,
    };
    emit();
    return outcome === 'accepted';
  }, []);

  return {
    isInstallable: Boolean(snapshot.deferredPrompt),
    isInstalled: snapshot.isInstalled,
    isIOS: snapshot.isIOS,
    isAndroid: snapshot.isAndroid,
    isWindows: snapshot.isWindows,
    isInIframe: snapshot.isInIframe,
    install,
  };
}
