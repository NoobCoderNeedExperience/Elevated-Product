import * as React from 'react';
import type { IslandActivity, IslandPresentation } from './island.types';

export interface DynamicIslandContextValue {
  primary: IslandActivity | null;
  secondary: IslandActivity | null;
  activities: IslandActivity[];
  presentation: IslandPresentation;
  isExpanded: boolean;
  expand: () => void;
  collapse: () => void;
  toggleExpanded: () => void;
  setModeOverride: (mode: IslandPresentation | null) => void;
  setDevActivityOverride: (activity: IslandActivity | null) => void;
  setDevSecondaryOverride: (activity: IslandActivity | null) => void;
  dismissActivity: (id: string) => void;
}

export const DynamicIslandContext = React.createContext<DynamicIslandContextValue | null>(null);
