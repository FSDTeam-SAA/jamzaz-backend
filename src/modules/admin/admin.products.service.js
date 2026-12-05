import { logActivity } from '../../models/ActivityLog.js';
import { Category } from '../../models/Category.js';
import { Product, toAdminProduct } from '../../models/Product.js';
import { ApiError } from '../../utils/ApiError.js';
import { buildPagination, escapeRegex, parsePagination } from '../../utils/response.js';

const SORTS = {
  trend: { trendScore: -1, createdAt: -1 },
  newest: { createdAt: -1 },
  price_high: { price: -1, createdAt: -1 },
  price_low: { price: 1, createdAt: -1 },
  name: { title: 1 },
};

export async function listProducts({ search, marketplace, category, edited, sort = 'trend', ...pageQuery }) {
  const { page, limit, skip } = parsePagination(pageQuery);
  const and = [];
  if (marketplace) and.push({ marketplace });
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    and.push({ $or: [{ title: regex }, { 'adminOverrides.title': regex }] });
  }
  if (category) {
    // The category users see: the admin's choice if there is one, otherwise the provider's.
    and.push({
      $or: [
        { 'adminOverrides.category': category },
        { category, 'adminOverrides.category': { $in: [null, ''] } },
      ],
    });
  }
  if (edited === 'yes') and.push({ $or: [{ 'adminOverrides.title': { $nin: [null, ''] } }, { 'adminOverrides.category': { $nin: [null, ''] } }] });
  if (edited === 'no') and.push({ 'adminOverrides.title': { $in: [null, ''] }, 'adminOverrides.category': { $in: [null, ''] } });
  const filter = and.length ? { $and: and } : {};

  const [total, products] = await Promise.all([
    Product.countDocuments(filter),
    Product.find(filter).sort(SORTS[sort] ?? SORTS.trend).skip(skip).limit(limit).lean(),
  ]);

  return { data: products.map(toAdminProduct), pagination: buildPagination(page, limit, total) };
}

export async function listCategories() {
  const categories = await Category.find().sort({ name: 1 }).lean();
  return categories.map((category) => ({ id: String(category._id), name: category.name }));
}

export async function updateProduct(admin, productId, { name, category }) {
  const product = await Product.findById(productId);
  if (!product) throw ApiError.notFound('Product not found');

  const categoryExists = await Category.exists({ name: category });
  if (!categoryExists) {
    throw ApiError.badRequest('Unknown category', { errors: { category: 'Choose a category from the list' } });
  }

  const before = toAdminProduct(product);

  // Store only what differs from the marketplace data; matching values clear the override.
  product.set('adminOverrides.title', name === product.title ? undefined : name);
  product.set('adminOverrides.category', category === product.category ? undefined : category);
  await product.save();

  const after = toAdminProduct(product);
  if (before.name !== after.name || before.category !== after.category) {
    await logActivity({
      actor: admin._id,
      product: product._id,
      action: 'product_updated',
      meta: { before: { name: before.name, category: before.category }, after: { name: after.name, category: after.category } },
    });
  }

  return after;
}
