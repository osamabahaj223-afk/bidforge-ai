import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { BrandMark } from '@/components/ui/BrandMark';
import { LANGUAGE_COOKIE, resolveLanguage } from '@/lib/i18n/language';
import { makeTr } from '@/lib/i18n/translate';
import { BREACH_NOTICE_HOURS, DSR_REPLY_DAYS } from '@/lib/privacy/deadlines';

export const metadata: Metadata = { title: 'Personal data' };
export const dynamic = 'force-dynamic';

/**
 * The privacy notice anyone can read, signed in or not (PDPL: tell people what is collected, why, who gets
 * it and how to use their rights). It describes what the software does. The legal text, the controller's
 * details and the lawful basis come from the operator and their counsel: PRIVACY_CONTROLLER_NAME and
 * PRIVACY_CONTACT_EMAIL fill the first section, and anything not set says so.
 */
export default async function PrivacyNoticePage() {
  const lang = process.env.NEXT_PUBLIC_ENABLE_ARABIC !== 'false' ? resolveLanguage((await cookies()).get(LANGUAGE_COOKIE)?.value) : 'en';
  const tr = makeTr(lang);
  const controller = process.env.PRIVACY_CONTROLLER_NAME?.trim();
  const contact = process.env.PRIVACY_CONTACT_EMAIL?.trim();

  const sections: Array<{ title: string; points: string[] }> = [
    {
      title: tr('What BidForge collects'),
      points: [
        tr('Your account: name, work email, role, a hash of your password, sign-in and two-step verification state, and your language choice.'),
        tr('What you do in BidForge: a tamper-evident audit trail of actions, with times. It holds record IDs, not document text.'),
        tr('Files your company uploads: tenders, company documents, CVs and supplier quotes. These can contain other people’s personal data. Your company decides what to upload.'),
      ],
    },
    {
      title: tr('Why it is used'),
      points: [
        tr('To let your company prepare, review and submit bids, and to keep the work secure and traceable.'),
        tr('BidForge does not sell data, show advertising, or load tracking or analytics scripts.'),
      ],
    },
    {
      title: tr('Where it is processed and who receives it'),
      points: [
        tr('Data is stored on the server your company or its operator runs BidForge on.'),
        tr('AI is off unless your company’s admin turns it on. An admin can keep all data in Saudi Arabia, in which case no AI provider outside the Kingdom is used.'),
        tr('If your admin allows an external AI provider, tender text that an AI step needs is sent to that provider, outside Saudi Arabia. Prices, rates, margins, supplier costs and passwords are never sent.'),
        tr('Reading scanned pages happens on the server, unless the operator switches on an outside reading service.'),
        tr('Apart from these, the only other company that holds the data is the hosting provider your operator chooses.'),
      ],
    },
    {
      title: tr('How long it is kept'),
      points: [
        tr('Your company’s admin sets how long replaced files and generated exports are kept. Accounts are kept until deleted or erased on request.'),
      ],
    },
    {
      title: tr('Your rights'),
      points: [
        tr('You can see and download the data held on your account, correct your name, and ask for your account to be deleted, on the Account & Security page.'),
        tr('Each request is tracked against a reply date {0} days after it is made. Deletion can be refused while a legal hold applies.', DSR_REPLY_DAYS),
        tr('If you think your data has been misused, you can complain to the Saudi Data and AI Authority (SDAIA).'),
      ],
    },
    {
      title: tr('Security and breaches'),
      points: [
        tr('Access depends on your role and is checked on the server. Companies are kept apart from each other.'),
        tr('Your company records security incidents and tracks the {0}-hour period for telling SDAIA about a personal data breach.', BREACH_NOTICE_HOURS),
      ],
    },
  ];

  return (
    <main id="main-content" className="min-h-dvh bg-canvas px-4 py-12">
      <article className="mx-auto w-full max-w-2xl">
        <BrandMark className="w-9 h-9" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900">{tr('How BidForge handles personal data')}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {tr('This notice describes what the software does. Your company’s own privacy policy and agreement with its operator set the legal terms.')}
        </p>

        <section className="mt-8 rounded-card border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-slate-900">{tr('Who is responsible')}</h2>
          <p className="mt-2 text-sm text-slate-700">
            {controller ? controller : tr('The company that runs this BidForge server has not added its name yet.')}
          </p>
          <p className="mt-1 text-sm text-slate-700">
            {contact ? (
              <a href={`mailto:${contact}`} className="font-medium text-brand-700 underline underline-offset-2">
                {contact}
              </a>
            ) : (
              tr('Ask your company’s BidForge admin for the privacy contact.')
            )}
          </p>
        </section>

        {sections.map((s) => (
          <section key={s.title} className="mt-6">
            <h2 className="text-base font-semibold text-slate-900">{s.title}</h2>
            <ul className="mt-2 list-disc space-y-1.5 ps-5 text-sm text-slate-700">
              {s.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ))}

        <p className="mt-10 text-sm">
          <Link href="/login" className="font-medium text-brand-700 underline underline-offset-2">
            {tr('Back to sign in')}
          </Link>
        </p>
      </article>
    </main>
  );
}
