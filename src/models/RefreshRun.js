import mongoose from 'mongoose';

/** One execution of the 48-hour data refresh, shown to the admin. */
const refreshRunSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ['running', 'success', 'partial', 'failed'], default: 'running' },
    trigger: { type: String, enum: ['schedule', 'manual', 'script'], required: true },
    triggeredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    provider: { type: String },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date },
    // Per marketplace: lists refreshed and products saved.
    stats: [
      {
        _id: false,
        marketplace: String,
        lists: Number,
        products: Number,
        failedLists: Number,
      },
    ],
    failures: [{ _id: false, marketplace: String, category: String, message: String }],
  },
  { timestamps: false },
);

refreshRunSchema.index({ startedAt: -1 });
// At most one running refresh at a time, enforced by the database.
refreshRunSchema.index({ status: 1 }, { unique: true, partialFilterExpression: { status: 'running' }, name: 'one_running_refresh' });

export function toPublicRun(run) {
  if (!run) return null;
  return {
    id: String(run._id),
    status: run.status,
    trigger: run.trigger,
    provider: run.provider ?? null,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? null,
    durationSeconds: run.finishedAt ? Math.round((run.finishedAt - run.startedAt) / 1000) : null,
    stats: run.stats ?? [],
    errors: (run.failures ?? []).slice(0, 20),
    errorCount: run.failures?.length ?? 0,
  };
}

export const RefreshRun = mongoose.model('RefreshRun', refreshRunSchema);
