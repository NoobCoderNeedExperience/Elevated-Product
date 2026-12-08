import type { QualityFlag, ReadingItem } from '@/types/aquarium';

export interface SensorStatistics {
  validCount: number;
  missingCount: number;
  errorCount: number;
  excludedQualityCount: number;
  min: number | null;
  max: number | null;
  avg: number | null;
}

const EXCLUDED_FLAGS: QualityFlag[] = ['invalid', 'missing', 'stale', 'uncalibrated'];

function hasExcludedFlag(flags: QualityFlag[] | undefined): boolean {
  if (!flags || flags.length === 0) return false;
  return flags.some((f) => EXCLUDED_FLAGS.includes(f));
}

export function computeMonitoringStatistics(items: ReadingItem[]): {
  totalSamples: number;
  temperature: SensorStatistics;
  ph: SensorStatistics;
} {
  const tempValues: number[] = [];
  let tempMissing = 0;
  let tempError = 0;
  let tempExcluded = 0;

  const phValues: number[] = [];
  let phMissing = 0;
  let phError = 0;
  let phExcluded = 0;

  for (const item of items) {
    const flags = item.quality_flags ?? [];
    const qualityExcluded = hasExcludedFlag(flags);

    if (item.temperature.status === 'missing') {
      tempMissing++;
    } else if (item.temperature.status === 'error' || item.temperature.value === null) {
      tempError++;
    } else if (qualityExcluded && (flags.includes('stale') || flags.includes('invalid'))) {
      tempExcluded++;
    } else {
      tempValues.push(item.temperature.value);
    }

    if (item.ph.status === 'missing') {
      phMissing++;
    } else if (item.ph.status === 'error' || item.ph.value === null) {
      phError++;
    } else if (qualityExcluded) {
      // Uncalibrated pH or stale/invalid flags exclude pH from valid statistics per Contract 4
      phExcluded++;
    } else {
      phValues.push(item.ph.value);
    }
  }

  const summarize = (
    values: number[],
    missingCount: number,
    errorCount: number,
    excludedQualityCount: number,
  ): SensorStatistics => {
    if (values.length === 0) {
      return {
        validCount: 0,
        missingCount,
        errorCount,
        excludedQualityCount,
        min: null,
        max: null,
        avg: null,
      };
    }
    let min = values[0];
    let max = values[0];
    let sum = 0;
    for (const v of values) {
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    return {
      validCount: values.length,
      missingCount,
      errorCount,
      excludedQualityCount,
      min,
      max,
      avg: sum / values.length,
    };
  };

  return {
    totalSamples: items.length,
    temperature: summarize(tempValues, tempMissing, tempError, tempExcluded),
    ph: summarize(phValues, phMissing, phError, phExcluded),
  };
}
