import * as React from 'react';
import type { ReferenceRanges } from '@/types/aquarium';

export interface SelectedTankContextValue {
  selectedTankId: string;
  setSelectedTankId: (tankId: string) => void;
  availableTanks: string[];
  addConfiguredTank: (tankId: string) => void;
  referenceRanges: ReferenceRanges;
  setReferenceRanges: (ranges: ReferenceRanges) => void;
  resetReferenceRanges: () => void;
}

export const SelectedTankContext = React.createContext<SelectedTankContextValue | null>(null);

export function useSelectedTank(): SelectedTankContextValue {
  const ctx = React.useContext(SelectedTankContext);
  if (!ctx) {
    throw new Error('useSelectedTank must be used inside SelectedTankProvider');
  }
  return ctx;
}
