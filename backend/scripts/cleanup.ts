import { loadEnv } from '../src/config/env';
import { initFirebase } from '../src/config/firebase';
import { runRetentionCleanup } from '../src/services/retention.service';
import { systemClock } from '../src/utils/clock';

async function main(): Promise<void> {
  const env = loadEnv();
  const execute = process.argv.includes('--execute');
  const dryRun = !execute;

  if (execute && env.nodeEnv === 'production' && !process.argv.includes('--confirm-production')) {
    console.error('Refusing destructive cleanup in production without --confirm-production');
    process.exit(1);
  }

  const { db } = initFirebase(env);
  const report = await runRetentionCleanup(db, systemClock, { dryRun });

  console.log(
    JSON.stringify(
      {
        mode: report.dry_run ? 'DRY-RUN' : 'EXECUTE',
        cutoff_iso: report.cutoff_iso,
        totals: report.totals,
        tanks: report.tanks,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});
