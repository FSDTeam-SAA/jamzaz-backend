/**
 * Editable website content (About page, FAQ). Each key has a zod schema for
 * what the admin can save, and the text the site showed before it was editable.
 * Icons, colours and layout stay in the website code; only words change here.
 */
import { z } from 'zod';

const text = (max, label = 'This field') =>
  z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max, `${label} is too long (max ${max})`);
const list = (item, min, max, label) =>
  z.array(item).min(min, `Add at least ${min} ${label}`).max(max, `Keep it to ${max} ${label} or fewer`);
const pair = z.object({ title: text(80, 'Title'), description: text(300, 'Description') });

const heading = { title: text(60, 'Heading'), highlight: z.string().trim().max(40).default('') };

export const CONTENT_SCHEMAS = {
  about: z.object({
    hero: z.object({ ...heading, text: text(400, 'Intro'), badges: list(text(40, 'Badge'), 1, 3, 'badges') }),
    whoWeAre: z.object({
      ...heading,
      paragraphs: list(text(800, 'Paragraph'), 1, 4, 'paragraphs'),
      stats: list(z.object({ value: text(12, 'Number'), label: text(30, 'Label') }), 1, 4, 'numbers'),
    }),
    focus: z.object({ ...heading, text: text(400, 'Intro'), pillars: list(pair, 1, 8, 'items') }),
    why: z.object({
      ...heading,
      challengeTitle: text(60, 'Heading'),
      challenges: list(text(300, 'Point'), 1, 6, 'points'),
      solutionTitle: text(60, 'Heading'),
      solutions: list(text(300, 'Point'), 1, 6, 'points'),
    }),
    approach: z.object({ ...heading, text: text(400, 'Intro'), items: list(pair, 1, 6, 'items') }),
    closing: z.object({ title: text(60, 'Heading'), text: text(400, 'Text'), buttonLabel: text(30, 'Button text') }),
  }),

  faq: z.object({
    ...heading,
    subtitle: text(300, 'Subtitle'),
    items: list(z.object({ question: text(200, 'Question'), answer: text(1500, 'Answer') }), 1, 40, 'questions'),
  }),
};

export const CONTENT_KEYS = Object.keys(CONTENT_SCHEMAS);

export const DEFAULT_CONTENT = {
  about: {
    hero: {
      title: 'Empowering Smarter',
      highlight: 'Market Decisions',
      text: 'We transform complex marketplace data into clear, actionable insights, helping you understand trends, pricing patterns, and platform performance with confidence.',
      badges: ['Trend Analysis', 'Visual insights', '48-Hour Updates'],
    },
    whoWeAre: {
      title: 'Who',
      highlight: 'We Are',
      paragraphs: [
        'TrendBurst is your number 1 e-commerce comparison site. We show the Top 10 best-selling products on Amazon, eBay and Walmart.',
        'Our goal is to help businesses track performance, monitor pricing patterns, and understand market dynamics so they can make informed, data-driven decisions and stay ahead in competitive online markets.',
      ],
      stats: [
        { value: '3', label: 'Marketplaces' },
        { value: 'Top 10', label: 'Per Marketplace' },
        { value: '3 Days', label: 'Free Trial' },
        { value: '48H', label: 'Refresh Rate' },
      ],
    },
    focus: {
      title: 'What We',
      highlight: 'Focus On',
      text: 'Our platform is designed around four core pillars that drive every feature and insight we deliver.',
      pillars: [
        { title: 'Market Trend Analysis', description: 'Deep insights into emerging product trends across major marketplaces.' },
        { title: 'Price Pattern Insights', description: 'Understand pricing dynamics and optimise your competitive positioning.' },
        { title: 'Platform Performance', description: 'See how top products perform on Amazon, eBay and Walmart.' },
        { title: 'Data Clarity', description: 'Complex data turned into clear, actionable intelligence.' },
      ],
    },
    why: {
      title: 'Why this Platform',
      highlight: 'Exists',
      challengeTitle: 'The Challenge',
      challenges: [
        "Marketplaces generate overwhelming amounts of data that's difficult to interpret",
        'Valuable insights are scattered across multiple platforms and tools',
        'Traditional analytics require expertise to understand',
      ],
      solutionTitle: 'Our Solution',
      solutions: [
        'Structured, easy-to-understand insights delivered in one unified dashboard',
        'Visual analytics that tell a story without requiring data expertise',
        'Actionable product rankings updated every 48 hours',
      ],
    },
    approach: {
      title: 'Our',
      highlight: 'Approach',
      text: 'The philosophy that guides every decision we make in building this platform.',
      items: [
        { title: 'Simplicity Over Noise', description: 'We filter out the clutter to deliver only what matters for your decisions.' },
        { title: 'Insight Over Raw Data', description: 'Analytics that tell a story, not just numbers on a screen.' },
        { title: 'Transparency Over Assumptions', description: 'Clear methodology and honest reporting you can trust.' },
      ],
    },
    closing: {
      title: 'Built For Clarity',
      text: 'We are committed to continuous improvement: refining our insights and expanding our coverage to help you make better, more informed decisions every day.',
      buttonLabel: 'Start Your Journey',
    },
  },

  faq: {
    title: 'Frequently Asked',
    highlight: 'Questions',
    subtitle: 'Simple answers about TrendBurst, our plans, the free trial and how the data works.',
    items: [
      {
        question: 'What does TrendBurst do?',
        answer:
          'TrendBurst shows you the Top 10 best-selling and trending products on Amazon, eBay and Walmart. Each marketplace has its own page with easy 3D charts (pie, bar and line) and the Top 10 product cards. You can also compare the Top 1 product on every platform.',
      },
      { question: 'Which marketplaces are supported?', answer: 'Three marketplaces: Amazon, eBay and Walmart.' },
      { question: 'How often is the data updated?', answer: 'The data refreshes on its own every 48 hours.' },
      {
        question: 'Do you send me to Amazon, eBay or Walmart?',
        answer: 'No. All product data and charts are shown right here on TrendBurst. You do not need to leave the site to see them.',
      },
      {
        question: 'How much does it cost?',
        answer:
          'Every new account gets a 3-day free trial with full access. After that you need a plan. Basic is £9.99 a month or £89 a year and shows the overall Top 10 on each marketplace. Basic + Add-on gives you everything in Basic, plus the Top 10 for each category, deeper charts and a profit calculator for bulk buys. The add-on price is coming soon.',
      },
      {
        question: 'Is there a free plan?',
        answer: 'There is no free plan. You can try everything free for 3 days, then choose Basic or Basic + Add-on to keep using TrendBurst.',
      },
      {
        question: 'Are payments secure?',
        answer: 'Yes. Payments are handled by Stripe, a trusted payment provider. TrendBurst is hosted on AWS (Amazon Web Services).',
      },
      {
        question: 'Who is TrendBurst for?',
        answer: 'TrendBurst is made for UK dropshippers and beginners who want a quick, simple way to see what is selling well online.',
      },
    ],
  },
};
