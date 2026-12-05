import { ContactMessage, toPublicMessage } from '../../models/ContactMessage.js';
import { notify } from '../../realtime/socket.js';
import { ApiError } from '../../utils/ApiError.js';
import { buildPagination, escapeRegex, parsePagination } from '../../utils/response.js';

export async function createMessage(input, userId = null) {
  const message = await ContactMessage.create({ ...input, user: userId });
  notify.admins(['messages', 'stats'], 'contact_message');
  return toPublicMessage(message);
}

export async function listMessages({ search, status, ...pageQuery }) {
  const { page, limit, skip } = parsePagination(pageQuery);
  const filter = {};
  if (status) filter.status = status;
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ firstName: regex }, { lastName: regex }, { email: regex }, { message: regex }];
  }
  const [total, rows, unread] = await Promise.all([
    ContactMessage.countDocuments(filter),
    ContactMessage.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ContactMessage.countDocuments({ status: 'new' }),
  ]);
  return { data: rows.map(toPublicMessage), pagination: { ...buildPagination(page, limit, total), unread } };
}

export async function setMessageStatus(id, status) {
  const message = await ContactMessage.findByIdAndUpdate(id, { status }, { returnDocument: 'after' }).lean();
  if (!message) throw ApiError.notFound('Message not found');
  notify.admins(['messages'], 'contact_message_updated');
  return toPublicMessage(message);
}

export async function deleteMessage(id) {
  const message = await ContactMessage.findByIdAndDelete(id).lean();
  if (!message) throw ApiError.notFound('Message not found');
  notify.admins(['messages'], 'contact_message_deleted');
}
