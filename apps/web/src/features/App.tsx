import { Toast } from '../ui/Toast.js';
import { CabinSheet } from './CabinSheet.js';
import { CardPopup } from './CardPopup.js';
import { DecorateSheet } from './DecorateSheet.js';
import { EggsPanel } from './EggsPanel.js';
import { EntryOverlay } from './EntryOverlay.js';
import { HudOverlay } from './HudOverlay.js';
import { LetterSheet } from './LetterSheet.js';
import { PhotoModeOverlay } from './PhotoModeOverlay.js';
import { PhotoSavePopup } from './PhotoSavePopup.js';
import { QuizSheet } from './QuizSheet.js';
import { RoastOverlay } from './RoastOverlay.js';
import { VoicePlayerOverlay } from './VoicePlayerOverlay.js';

interface AppProps {
  readonly onEnter: () => void;
  readonly onShakeEgg: (msg: string) => void;
}

export function App({ onEnter, onShakeEgg }: AppProps) {
  return (
    <>
      <svg class="liquid-glass-defs" aria-hidden="true" focusable="false">
        <defs>
          <filter id="aurora-glass-sheen" color-interpolation-filters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="1.2" result="blur" />
            <feSpecularLighting
              in="blur"
              surfaceScale="1.6"
              specularConstant="0.45"
              specularExponent="28"
              lighting-color="#d8f2ff"
              result="spec"
            >
              <fePointLight x="-80" y="-120" z="180" />
            </feSpecularLighting>
            <feComposite in="spec" in2="SourceAlpha" operator="in" result="clipped" />
            <feComposite in="SourceGraphic" in2="clipped" operator="arithmetic" k2="1" k3="0.18" />
          </filter>
        </defs>
      </svg>
      <EntryOverlay onEnter={onEnter} />
      <HudOverlay onShakeEgg={onShakeEgg} />
      <PhotoModeOverlay />
      <RoastOverlay />
      <VoicePlayerOverlay />
      <QuizSheet />
      <DecorateSheet />
      <LetterSheet />
      <CabinSheet />
      <EggsPanel />
      <CardPopup />
      <PhotoSavePopup />
      <Toast />
    </>
  );
}
