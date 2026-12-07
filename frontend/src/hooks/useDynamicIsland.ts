import * as React from 'react';
import {
  DynamicIslandContext,
  type DynamicIslandContextValue,
} from '@/components/dynamic-island/dynamic-island-context';

export function useDynamicIsland(): DynamicIslandContextValue {
  const ctx = React.useContext(DynamicIslandContext);
  if (!ctx) {
    throw new Error('useDynamicIsland must be used within a DynamicIslandProvider');
  }
  return ctx;
}
