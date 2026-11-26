import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'BidForge AI — Governed B2B Proposal & Tender Workspace',
  description:
    'Multi-tenant, human-governed RFP/RFQ drafting, requirement traceability, deterministic SAR estimation, and approval-gated export.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-screen antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
