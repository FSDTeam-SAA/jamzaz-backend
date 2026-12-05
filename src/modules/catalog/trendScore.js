import { FETCH_N } from '../../config/constants.js';

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * Trend score, 0–100. Higher = selling well AND gaining momentum.
 *
 *   40  position in the best-seller list (rank 1 = 40)
 *   20  rank movement since the last refresh (climbing = more)
 *   20  review growth since the last refresh (more buyers = more)
 *   10  rating
 *   10  estimated sales compared with the rest of the list
 *
 * Without a previous reading (first refresh) the two momentum parts are
 * neutral (half points), so new products are neither punished nor boosted.
 */
export function computeTrendScore(current, previous, { maxEstSales = 0, listSize = FETCH_N } = {}) {
  const rank = current.rank ?? listSize;
  const position = ((listSize - clamp(rank, 1, listSize) + 1) / listSize) * 40;

  let rankMove = 10;
  let reviewGrowth = 10;
  if (previous) {
    if (previous.rank != null && current.rank != null) {
      // +5 places or more = full points, -5 or more = none.
      rankMove = ((clamp(previous.rank - current.rank, -5, 5) + 5) / 10) * 20;
    }
    if (previous.reviewCount != null && current.reviewCount != null) {
      const growth = (current.reviewCount - previous.reviewCount) / Math.max(previous.reviewCount, 1);
      // 20% more reviews in 48 hours or better = full points.
      reviewGrowth = clamp(growth / 0.2, 0, 1) * 20;
    }
  }

  const rating = current.rating != null ? (clamp(current.rating, 0, 5) / 5) * 10 : 5;
  const sales = maxEstSales > 0 && current.estSales != null ? clamp(current.estSales / maxEstSales, 0, 1) * 10 : 5;

  return Math.round(clamp(position + rankMove + reviewGrowth + rating + sales, 0, 100));
}
