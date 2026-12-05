/**
 * The text the website showed before the pages became editable. It is served
 * until an admin saves a page for the first time, so nothing goes blank.
 */
export const DEFAULT_PAGES = {
  terms: {
    title: 'Terms & Conditions',
    summary:
      'These terms govern your use of TrendBurst and outline the rules, responsibilities, and guidelines for accessing our marketplace insights platform.',
    content: `<h2>Use of Platform</h2>
<p>TrendBurst provides marketplace insights and analytics for Amazon, eBay, and Walmart. Our platform is designed to help sellers make informed decisions based on market data and trends.</p>
<h3>Intended use</h3>
<ul><li>Access marketplace pricing trends and analytics</li><li>Monitor competitive insights across platforms</li><li>Generate performance reports for business decisions</li></ul>
<h3>Limitations</h3>
<ul><li>Data is for informational purposes only.</li><li>Insights should not replace professional advice.</li><li>Historical data may not predict future results.</li></ul>
<h2>Account &amp; Subscription</h2>
<p>Access to TrendBurst features is provided through subscription plans. You are responsible for maintaining the security of your account credentials and all activities under your account.</p>
<ul><li><strong>Account security:</strong> you are responsible for safeguarding your login credentials and account access.</li><li><strong>Subscription terms:</strong> subscriptions auto-renew unless cancelled before the billing cycle ends.</li><li><strong>Usage restrictions:</strong> automated scraping or unauthorized data extraction is prohibited.</li></ul>
<h2>Intellectual Property</h2>
<p>All content, features, and functionality of TrendBurst, including but not limited to text, graphics, logos, icons, images, data compilations, and software, are the exclusive property of TrendBurst and are protected by intellectual property laws.</p>
<h3>You may</h3>
<ul><li>Use insights for your business decisions</li><li>Export data within your subscription limits</li><li>Share reports with your internal team</li></ul>
<h3>You may not</h3>
<ul><li>Reproduce or redistribute platform content</li><li>Resell or commercially exploit the data</li><li>Modify or create derivative works</li></ul>
<h2>Changes to These Terms</h2>
<p>We periodically review and update these terms. The date at the top of this page shows when they last changed.</p>`,
  },
  privacy: {
    title: 'Privacy Policy',
    summary:
      'Your privacy matters to us. We are committed to protecting your data and maintaining transparency in how we collect, use, and secure your information.',
    content: `<h2>Information We Collect</h2>
<p>We collect marketplace data from Amazon, eBay, and Walmart to provide accurate trends, performance insights, and a clearer understanding of market behavior for businesses.</p>
<h3>Types of information</h3>
<ul><li>Publicly available product, pricing, and listing data from marketplaces.</li><li>Platform-level performance and trend-related information.</li><li>Non-personal data used exclusively for analytics and insights.</li></ul>
<h3>Why we collect it</h3>
<ul><li>To analyze marketplace trends and pricing patterns over time.</li><li>To generate insights on product performance and market dynamics.</li><li>To improve data accuracy, reporting, and platform reliability.</li></ul>
<h2>How We Use Data</h2>
<p>The collected data is used to analyze trends, evaluate platform performance, and generate meaningful marketplace insights.</p>
<ul><li><strong>Personalized dashboard:</strong> insights tailored to your marketplace focus.</li><li><strong>Marketplace insights:</strong> actionable insights across trends, pricing, and market dynamics.</li><li><strong>Platform stability:</strong> designed for stability, reliability, and long-term performance.</li></ul>
<h2>Data Security</h2>
<p>Your data is protected by industry-standard security protocols to ensure complete safety and integrity. Payments are handled by Stripe and the platform runs on secure infrastructure.</p>
<h2>Policy Updates</h2>
<p>We periodically review and update this policy to maintain clarity and transparency, ensuring that it accurately reflects how data is collected, used, and protected as the platform evolves and new features are added.</p>`,
  },
};
