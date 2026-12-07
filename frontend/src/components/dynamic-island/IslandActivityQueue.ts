import type { IslandActivity } from './island.types';

/**
 * Deterministic priority queue for Dynamic Island activities.
 * Deduplicates by stable `id`, preserves underlying activities when interrupted
 * by higher-priority warnings, and scopes entries by userId and tankId.
 */
export class IslandActivityQueue {
  private items: Map<string, IslandActivity> = new Map();

  public upsert(activity: IslandActivity): void {
    const existing = this.items.get(activity.id);
    if (existing) {
      // Preserve original createdAt if content is unchanged to avoid UI jitter on 15s polls
      const unchanged =
        existing.title === activity.title &&
        existing.description === activity.description &&
        existing.metricText === activity.metricText &&
        existing.statusLabel === activity.statusLabel &&
        existing.priority === activity.priority &&
        existing.tone === activity.tone &&
        existing.isIndeterminate === activity.isIndeterminate;

      if (unchanged) {
        return;
      }
    }
    this.items.set(activity.id, activity);
  }

  public remove(id: string): void {
    this.items.delete(id);
  }

  public removeByPrefix(prefix: string): void {
    for (const key of this.items.keys()) {
      if (key.startsWith(prefix)) {
        this.items.delete(key);
      }
    }
  }

  public pruneExpired(now = Date.now()): void {
    for (const [id, item] of this.items.entries()) {
      if (item.expiresAt !== undefined && item.expiresAt <= now) {
        this.items.delete(id);
      }
    }
  }

  public clear(): void {
    this.items.clear();
  }

  public getOrdered(userId?: string, tankId?: string, now = Date.now()): IslandActivity[] {
    this.pruneExpired(now);
    const list: IslandActivity[] = [];
    for (const item of this.items.values()) {
      if (item.userId && userId && item.userId !== userId) continue;
      if (item.userId && !userId) continue;
      if (item.tankId && tankId && item.tankId !== tankId) continue;
      list.push(item);
    }

    return list.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.createdAt - a.createdAt;
    });
  }

  public getPrimary(userId?: string, tankId?: string, now = Date.now()): IslandActivity | null {
    const ordered = this.getOrdered(userId, tankId, now);
    return ordered[0] ?? null;
  }

  public getSecondary(userId?: string, tankId?: string, now = Date.now()): IslandActivity | null {
    const ordered = this.getOrdered(userId, tankId, now);
    if (ordered.length < 2) return null;
    const primary = ordered[0];
    // Only show split secondary when it's a meaningful distinct activity (not routine telemetry)
    const candidate = ordered.find(
      (item) => item.id !== primary.id && item.kind !== primary.kind && item.priority >= 40,
    );
    return candidate ?? null;
  }
}
