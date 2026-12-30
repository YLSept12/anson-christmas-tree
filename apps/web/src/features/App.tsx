import { Toast } from '../ui/Toast.js';
import { ArrangeDrawer } from './ArrangeDrawer.js';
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
      <EntryOverlay onEnter={onEnter} />
      <HudOverlay onShakeEgg={onShakeEgg} />
      <PhotoModeOverlay />
      <RoastOverlay />
      <VoicePlayerOverlay />
      <ArrangeDrawer />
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
