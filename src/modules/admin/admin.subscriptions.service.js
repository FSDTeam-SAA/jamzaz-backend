import { PLANS } from '../../config/constants.js';
import { Subscription } from '../../models/Subscription.js';
import { fullName, User } from '../../models/User.js';
import { buildPagination, parsePagination } from '../../utils/response.js';
import { userSearchFilter } from './admin.users.service.js';

export async function listSubscriptions({ search, plan, status, ...pageQuery }) {
  const { page, limit, skip } = parsePagination(pageQuery);
  const filter = {};
  if (plan) filter.plan = plan;
  if (status) filter.status = status;

  if (search) {
    const matchingUsers = await User.find(userSearchFilter(search)).select('_id').lean();
    filter.user = { $in: matchingUsers.map((user) => user._id) };
  }

  const [total, subscriptions] = await Promise.all([
    Subscription.countDocuments(filter),
    Subscription.find(filter)
      .sort({ startDate: -1 })
      .skip(skip)
      .limit(limit)
      .populate('user', 'firstName lastName email')
      .lean(),
  ]);

  const data = subscriptions.map((subscription) => ({
    id: String(subscription._id),
    userId: subscription.user ? String(subscription.user._id) : null,
    name: subscription.user ? fullName(subscription.user) : 'Deleted user',
    email: subscription.user?.email ?? null,
    plan: subscription.plan,
    planLabel: PLANS[subscription.plan].label,
    billingCycle: subscription.billingCycle,
    status: subscription.status,
    startDate: subscription.startDate,
    endDate: subscription.endDate ?? null,
  }));

  return { data, pagination: buildPagination(page, limit, total) };
}
