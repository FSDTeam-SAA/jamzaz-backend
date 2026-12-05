import { PLANS, USAGE_THRESHOLDS, USAGE_WINDOW_DAYS } from '../../config/constants.js';
import { ActivityLog, logActivity } from '../../models/ActivityLog.js';
import { Subscription } from '../../models/Subscription.js';
import { fullName, User } from '../../models/User.js';
import { ApiError } from '../../utils/ApiError.js';
import { daysAgo } from '../../utils/dates.js';
import { buildPagination, escapeRegex, parsePagination } from '../../utils/response.js';
import { revokeAllSessions } from '../auth/auth.service.js';

/** Matches first name, last name, "first last" and email. */
export function userSearchFilter(search) {
  if (!search) return {};
  const pattern = escapeRegex(search);
  const regex = new RegExp(pattern, 'i');
  return {
    $or: [
      { firstName: regex },
      { lastName: regex },
      { email: regex },
      {
        $expr: {
          $regexMatch: { input: { $concat: ['$firstName', ' ', '$lastName'] }, regex: pattern, options: 'i' },
        },
      },
    ],
  };
}

export function usageLevel(count) {
  if (count >= USAGE_THRESHOLDS.high) return 'high';
  if (count >= USAGE_THRESHOLDS.medium) return 'medium';
  return 'low';
}

export async function listUsers({ search, status, ...pageQuery }) {
  const { page, limit, skip } = parsePagination(pageQuery);
  const filter = { role: 'user', ...userSearchFilter(search) };
  if (status) filter.status = status;

  const [total, users] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const ids = users.map((user) => user._id);
  const [latestSubscriptions, usage] = await Promise.all([
    Subscription.aggregate([
      { $match: { user: { $in: ids } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$user', plan: { $first: '$plan' }, status: { $first: '$status' } } },
    ]),
    ActivityLog.aggregate([
      { $match: { user: { $in: ids }, createdAt: { $gte: daysAgo(USAGE_WINDOW_DAYS) } } },
      { $group: { _id: '$user', count: { $sum: 1 } } },
    ]),
  ]);

  const subscriptionByUser = new Map(latestSubscriptions.map((row) => [String(row._id), row]));
  const usageByUser = new Map(usage.map((row) => [String(row._id), row.count]));

  const data = users.map((user) => {
    const id = String(user._id);
    const subscription = subscriptionByUser.get(id);
    const activityCount = usageByUser.get(id) ?? 0;
    return {
      id,
      name: fullName(user),
      email: user.email,
      status: user.status,
      plan: subscription?.plan ?? null,
      planLabel: subscription ? PLANS[subscription.plan].label : null,
      subscriptionStatus: subscription?.status ?? null,
      lastLoginAt: user.lastLoginAt ?? null,
      usage: usageLevel(activityCount),
      activityCount,
    };
  });

  return { data, pagination: buildPagination(page, limit, total) };
}

export async function setUserStatus(admin, userId, status) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('User not found');
  if (user.role === 'admin') throw ApiError.forbidden('Admin accounts cannot be banned');

  if (user.status !== status) {
    user.status = status;
    await user.save();

    if (status === 'suspended') await revokeAllSessions(user._id);
    await logActivity({
      user: user._id,
      actor: admin._id,
      action: status === 'suspended' ? 'user_banned' : 'user_unbanned',
    });
  }

  return { id: String(user._id), status: user.status };
}
