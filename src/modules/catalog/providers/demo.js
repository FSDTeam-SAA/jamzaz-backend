/**
 * Demo provider: realistic-looking but FAKE product data, used until the
 * client's real API key arrives. Every 48-hour window gives slightly different
 * numbers, so charts, trend scores and history behave like the real thing.
 * External ids start with "DEMO-" so demo products are easy to find and remove.
 */

const NOUNS = {
  default: ['Organiser', 'Gift Set', 'Starter Kit', 'Pro Bundle', 'Travel Pack', 'Mini Set', 'Essentials Kit', 'Deluxe Pack', 'Smart Kit', 'Multipack', 'Value Pack', 'Premium Set', 'Refill Pack', 'Family Pack', 'Collector Set'],
  electronics: ['Wireless Earbuds', 'Smart Plug', 'Power Bank 20000mAh', 'LED Strip Lights', 'Bluetooth Speaker', 'Fast Charger 65W', 'Phone Tripod', 'Webcam 1080p', 'Smart Watch', 'USB-C Hub', 'Ring Light', 'Mini Projector', 'Noise Cancelling Headphones', 'Smart Doorbell', 'Wireless Mouse'],
  'home-and-kitchen': ['Air Fryer Liners', 'Portable Blender', 'Electric Milk Frother', 'Vacuum Storage Bags', 'Knife Sharpener', 'Spice Rack Organiser', 'Glass Food Containers', 'Sunset Lamp', 'Silicone Baking Mat', 'Electric Kettle', 'Coffee Grinder', 'Cordless Handheld Vacuum', 'Digital Kitchen Scale', 'Rice Cooker', 'Stand Mixer'],
  'beauty-and-personal-care': ['Heatless Curling Set', 'Ice Face Roller', 'Electric Toothbrush', 'Hair Straightener Brush', 'Vitamin C Serum', 'Makeup Organiser', 'Nail Drill Kit', 'Scalp Massager', 'Lash Serum', 'LED Face Mask', 'Hair Dryer Brush', 'Bamboo Hairbrush', 'Hair Growth Oil', 'Facial Cleansing Brush', 'Lip Gloss Set'],
  'clothing-and-fashion': ['Oversized Hoodie', 'Thermal Leggings', 'Cloud Slides', 'Crossbody Bag', 'Puffer Vest', 'Running Socks 6-Pack', 'Beanie Hat', 'Silk Pillowcase Scrunchies', 'Fleece Joggers', 'Waterproof Jacket', 'Minimalist Wallet', 'Sports Bra', 'Denim Jacket', 'Chunky Trainers', 'Cashmere Scarf'],
  'sports-and-outdoors': ['Resistance Bands Set', 'Yoga Mat', 'Adjustable Dumbbells', 'Insulated Water Bottle', 'Massage Gun', 'Jump Rope', 'Camping Lantern', 'Foam Roller', 'Ab Roller Wheel', 'Hiking Backpack', 'Bike Phone Mount', 'Grip Strengthener', 'Pull-Up Bar', 'Cycling Gloves', 'Kettlebell 12kg'],
  'toys-and-games': ['Magnetic Building Tiles', 'Fidget Toy Set', 'Remote Control Car', 'Kids Drawing Tablet', 'Card Game', 'Bath Toys Set', 'Marble Run', 'Slime Kit', 'Puzzle 1000 Pieces', 'Toy Kitchen Set', 'Mini Drone', 'Science Kit', 'Plush Toy', 'Wooden Train Set', 'Strategy Board Game'],
  'health-and-household': ['Posture Corrector', 'Heated Neck Wrap', 'Digital Thermometer', 'Pill Organiser', 'Humidifier', 'Blue Light Glasses', 'Foot Massager', 'Knee Support', 'Weighted Eye Mask', 'Air Purifier', 'Cold Pack Set', 'Smart Scale', 'Pulse Oximeter', 'Laundry Pods', 'Reusable Cleaning Cloths'],
  'pet-supplies': ['Self-Cleaning Slicker Brush', 'Cat Water Fountain', 'Dog Chew Toys', 'Pet Hair Remover', 'Calming Dog Bed', 'Automatic Feeder', 'Cat Scratching Post', 'Dog Car Seat Cover', 'Lick Mat', 'Pet Nail Grinder', 'Poop Bag Dispenser', 'Interactive Cat Toy', 'Dog Harness', 'Cat Litter Mat', 'Pet Camera'],
  'garden-and-outdoor': ['Solar Garden Lights', 'Self-Watering Plant Pot', 'Expandable Garden Hose', 'Bird Feeder', 'Garden Kneeler', 'Pruning Shears', 'Outdoor String Lights', 'Plant Grow Light', 'Compost Bin', 'Weed Puller', 'Raised Garden Bed', 'Patio Heater', 'Garden Kneeling Pad', 'Hammock', 'Rain Barrel'],
  automotive: ['Car Phone Mount', 'Cordless Car Vacuum', 'Tyre Inflator', 'Dash Cam', 'Car Diffuser', 'Seat Gap Filler', 'Jump Starter', 'Boot Organiser', 'Wireless Car Charger', 'Windscreen Cover', 'Steering Wheel Cover', 'LED Interior Lights', 'Car Seat Organiser', 'OBD2 Scanner', 'Car Wax Kit'],
};

const BRANDS = ['Nova', 'Zenith', 'Lumi', 'Orbit', 'Peak', 'Vivo', 'Kora', 'Aero', 'Bloom', 'Flux', 'Echo', 'Prime'];

const CURRENCY = { amazon: 'GBP', ebay: 'GBP', walmart: 'USD' };
const WINDOW_MS = 48 * 60 * 60 * 1000;

// Small deterministic PRNG so the same window always gives the same data.
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seedText) {
  let seed = hash(seedText);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const demoProvider = {
  name: 'demo',

  async fetchList({ marketplace, category, limit, now = Date.now() }) {
    const window = Math.floor(now / WINDOW_MS);
    const nouns = NOUNS[category.slug] ?? NOUNS.default;

    // Each product has a stable base popularity plus a per-window wobble,
    // so ranks shift a little every refresh, like a real best-seller list.
    const products = nouns.map((noun, index) => {
      const stable = rng(`${marketplace}:${category.slug}:${index}`);
      const moving = rng(`${marketplace}:${category.slug}:${index}:${window}`);
      const brand = BRANDS[Math.floor(stable() * BRANDS.length)];
      const basePrice = 6 + stable() * 60;
      const popularity = stable() * 100 + moving() * 35;
      const baseReviews = 200 + Math.floor(stable() * 9000);

      return {
        externalId: `DEMO-${marketplace.toUpperCase()}-${category.slug}-${index}`,
        title: `${brand} ${noun}`,
        image: null,
        link: null,
        price: Math.round(basePrice * (0.92 + moving() * 0.16) * 100) / 100,
        currency: CURRENCY[marketplace] ?? 'GBP',
        rating: Math.round((3.8 + stable() * 1.2) * 10) / 10,
        // Reviews only grow, faster for popular items.
        reviewCount: baseReviews + Math.floor((window % 1000) * (2 + popularity / 10)),
        estSales: Math.round(popularity * 40 + moving() * 400),
        popularity,
      };
    });

    return products
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, limit)
      .map(({ popularity, ...product }, index) => ({ ...product, rank: index + 1 }));
  },
};
