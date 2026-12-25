/**
 * Gets the demo workspace ready for a presentation. It signs in as the published demo personas and
 * works through the app's own API, so every price, draft, review and approval is a real one.
 *
 *   docker compose run --rm --no-deps -e DEMO_APP_URL=http://app:3000 tools npx tsx scripts/prepare-demo.ts
 *
 * After it runs the workspace holds three fictional tenders, each at a different stage:
 *   1. Citizen portal: just received, with an addendum that extends its deadline.
 *   2. Hospital network (government format, Arabic): priced and drafted, waiting for answers.
 *   3. Aramco format sample (English): answered, reviewed and approved, ready to export live.
 *
 * Safe to run again: a tender that already exists is left as it is, and the first tender's deadline
 * moves only when it is less than a week away. It touches the demo workspace only, and it stops if
 * the demo personas cannot sign in.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DEMO_PASSWORD } from '../src/server/db/seed';

const APP = (process.env.DEMO_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
if (!['localhost', '127.0.0.1', 'app'].includes(new URL(APP).hostname)) throw new Error('This script runs against a local BidForge only.');

const M = '[NEEDS CONFIRMATION]';
const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + 3 * 3_600_000 + offset * DAY).toISOString().slice(0, 10);

type Json = Record<string, unknown>;
// Responses are read loosely: this is a script against our own API, and any missing field fails loudly.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

class Persona {
  private constructor(private cookie: string, readonly name: string) {}

  static async signIn(name: string, email: string): Promise<Persona> {
    const res = await fetch(`${APP}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: process.env.DEMO_USER_PASSWORD || DEMO_PASSWORD }),
    });
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    if (!res.ok || !cookie) throw new Error(`The ${name} demo persona could not sign in (${res.status}). Is demo mode on?`);
    return new Persona(cookie, name);
  }

  async call(method: string, path: string, body?: Json | FormData): Promise<Any> {
    const form = body instanceof FormData;
    const res = await fetch(`${APP}/api${path}`, {
      method,
      headers: { cookie: this.cookie, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${this.name}: ${method} ${path} gave ${res.status}: ${text.slice(0, 600)}`);
    return text ? JSON.parse(text) : null;
  }

  /** The size of the demo company's logo in bytes, or 0 when it has none. */
  async logoSize(profileId: string): Promise<number> {
    const res = await fetch(`${APP}/api/admin/company-profiles/${profileId}/logo`, { headers: { cookie: this.cookie } });
    return res.ok ? (await res.arrayBuffer()).byteLength : 0;
  }

  signOut = () => this.call('POST', '/auth/logout').catch(() => undefined);
}

async function upload(owner: Persona, bidId: string, name: string, text: string, sourceType = 'rfp') {
  const form = new FormData();
  form.set('file', new File([text], name, { type: 'text/plain' }));
  form.set('sourceType', sourceType);
  const { file } = await owner.call('POST', `/bids/${bidId}/files`, form);
  await owner.call('POST', `/bids/${bidId}/files/${file.id}/process`);
}

/**
 * Runs the three built-in agents and accepts what they found. No outside model is used.
 * Drafting comes after the analyst, whose facts it uses, and before the reviewer, who reads the drafts.
 */
async function runAgents(owner: Persona, bidId: string, draft = false) {
  const { run } = await owner.call('POST', `/bids/${bidId}/pipeline`, {});
  for (const agent of ['tender_analyst', 'proposal_writer', 'compliance_reviewer']) {
    await owner.call('POST', `/bids/${bidId}/pipeline/${run.id}/agents/${agent}`, { action: 'run', model: 'rules' });
    await owner.call('POST', `/bids/${bidId}/pipeline/${run.id}/agents/${agent}`, { action: 'accept', note: 'Accepted for the demo.' });
    if (draft && agent === 'tender_analyst') await owner.call('POST', `/bids/${bidId}/draft-runs`, {});
  }
}

const HOSPITAL = (deadline: string) => `SYNTHETIC DEMO TENDER - DO NOT USE FOR REAL PROCUREMENT
RFP Reference: DEMO-HEALTH-NET-02
Issuing Entity: Eastern Fictional Health Cluster (Demo)
Submission Deadline: ${deadline} at 14:00 Riyadh time.
Contract duration: 10 months from the kickoff date.
Tender documents fee: 1000 SAR, non-refundable.
Offer validity: 90 days from the bid opening date.
An initial bank guarantee (bid bond) of 1% of the offer value is required.

Section 1: Technical requirements
1.1 The contractor SHALL replace the core and access network in three hospitals without interrupting clinical services.
1.2 The contractor MUST provide a secure wireless network with role-based access for staff and guests.
1.3 The contractor SHALL monitor the network around the clock during the support period.
Section 2: Delivery
2.1 The contractor MUST submit a project schedule showing each hospital as a separate phase.
2.2 The contractor SHALL train the client's network team in Arabic.
Section 3: Commercial
3.1 Prices MUST be quoted in SAR with VAT shown separately.
`;

const ARAMCO = (deadline: string) => `SYNTHETIC DEMO TENDER - NOT ISSUED BY SAUDI ARAMCO - DO NOT USE FOR REAL PROCUREMENT
RFP Reference: DEMO-ARAMCO-FORMAT-03
Submission Deadline: ${deadline} at 14:00 Riyadh time.
Contract duration: 6 months from the kickoff date.
The response has a technical envelope and a commercial envelope.

Section 1: Technical requirements
1.1 The supplier SHALL deliver a maintenance request portal in English and Arabic.
1.2 The supplier MUST connect the portal to the existing single sign-on service.
1.3 The supplier SHALL keep an audit log of every request and approval.
Section 2: Commercial
2.1 Prices MUST be quoted in SAR per line item with VAT shown separately.
`;

/** Roles, rates and costs come from the demo rate card; the margin guard refuses anything else. */
const LINES = (rows: Array<[string, string, string, string, string]>) =>
  rows.map(([roleCode, roleName, quantity, unitSellRate, unitCostRate], i) => ({
    id: `line_${i + 1}`, roleCode, roleName, quantity, unit: 'day', unitSellRate, unitCostRate, discountPct: '0', sourceRef: 'Tender section 1',
  }));

/** Fictional answers for the blanks a form leaves to the company. The first match wins. */
const ANSWERS: Array<[RegExp, string]> = [
  [/^signed by/i, 'Khalid Al-Saud (demo persona)'],
  [/^title$/i, 'General Manager'],
  [/license expiry/i, day(400)],
  [/^date$/i, day(0)],
  [/firm offer|not withdraw|validity/i, '90'],
  [/addenda/i, 'none issued'],
  [/contact person/i, 'Tariq Al-Mansoor, Bid Owner'],
  [/accept|\(yes \/ no\)/i, 'Yes'],
  [/incoterm/i, 'Not applicable (services)'],
  [/place of delivery|delivery point/i, 'Dhahran, Saudi Arabia'],
  [/packaging/i, 'Not applicable (services)'],
  [/warranty period/i, '12 months from acceptance'],
  [/what it covers/i, 'Defects in the delivered portal and its connections'],
  [/support and response/i, 'Working days 08:00 to 17:00, reply within 4 hours'],
  [/^document$/i, 'Technical proposal'],
  [/file name/i, 'technical-proposal.pdf'],
  [/^revision$/i, '0'],
  [/material no|^mpn$|manufacturer|model|country of origin/i, 'Not applicable (service)'],
  [/lead time/i, '14'],
];

/** Fills every blank in one section; returns the text and the blanks no answer was found for. */
function answer(content: string): { text: string; missing: string[] } {
  const missing: string[] = [];
  const lines = content.split('\n');
  let header: string[] = [];
  const pick = (label: string) => {
    const hit = ANSWERS.find(([re]) => re.test(label.trim()));
    if (!hit) missing.push(label.trim());
    return hit?.[1] ?? M;
  };
  const text = lines.map((line, i) => {
    if (line.trim().startsWith('|')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (/^\|\s*:?-/.test(lines[i + 1]?.trim() ?? '')) header = cells;
      if (!line.includes(M)) return line;
      return `| ${cells.map((c, k) => (c.includes(M) ? c.replaceAll(M, pick(header.length === 2 ? cells[0]! : header[k] ?? '')) : c)).join(' | ')} |`;
    }
    if (!line.includes(M)) return line;
    // A finished sentence only needs a person to agree with it; a field needs its value.
    if (/[.!?)]\s*\[NEEDS CONFIRMATION\]\s*$/.test(line)) return line.replace(/\s*\[NEEDS CONFIRMATION\]\s*$/, '');
    return line.replace(M, pick(line));
  });
  return { text: text.join('\n'), missing };
}

async function main() {
  const owner = await Persona.signIn('bid owner', 'owner@demo-najd.example');
  const tech = await Persona.signIn('technical reviewer', 'tech@demo-najd.example');
  const finance = await Persona.signIn('commercial reviewer', 'finance@demo-najd.example');
  const exec = await Persona.signIn('executive approver', 'exec@demo-najd.example');
  const admin = await Persona.signIn('admin', 'admin@demo-najd.example');
  const people = [owner, tech, finance, exec, admin];

  try {
    // The seed ships a one-pixel placeholder logo, which prints as a black square on the cover. A logo someone uploaded stays.
    if ((await admin.logoSize('cp_demo_najd')) < 200) {
      const form = new FormData();
      form.set('logo', new File([fs.readFileSync(path.join(process.cwd(), 'scripts', 'demo-logo.png'))], 'demo-najd-logo.png', { type: 'image/png' }));
      await admin.call('POST', '/admin/company-profiles/cp_demo_najd/logo', form);
      console.log('Demo company logo added.');
    }

    const listed: Any = await owner.call('GET', '/bids');
    const bids: Any[] = listed.bids;
    const find = (code: string) => bids.find((b) => b.opportunity_code === code);

    // 1. The tender that has just come in: an addendum extends its deadline.
    const first = find('OPP-DEMO-2026-041');
    if (first && Date.parse(first.deadline) - Date.now() < 7 * DAY) {
      const to = day(18);
      await upload(owner, first.id, `DEMO-Addendum-${to}.txt`, `SYNTHETIC DEMO ADDENDUM\nRFP Reference: DEMO-KSA-2026-PORTAL-01\nThis addendum changes the dates only.\nSubmission Deadline: ${to} at 14:00 Riyadh time.\nDeadline for clarifications: ${day(8)}.\nBid opening date: ${day(19)} at 10:00 Riyadh time.\n`, 'addendum');
      await owner.call('PATCH', `/bids/${first.id}`, { deadline: `${to}T14:00:00+03:00` });
      await runAgents(owner, first.id);
      await owner.call('PUT', `/bids/${first.id}/tracking`, { dates: [{ kind: 'enquiry_deadline', date: day(8) }, { kind: 'envelope_opening', date: day(19) }] });
      console.log(`Citizen portal: deadline extended to ${to}.`);
    }

    async function newBid(fields: Json, file: string, text: string, lines: ReturnType<typeof LINES>, reply: (r: Any, i: number) => Json) {
      const { bid } = await owner.call('POST', '/bids', { currency: 'SAR', jurisdiction: 'KSA', bidType: 'IT_SI', ...fields });
      await upload(owner, bid.id, file, text);
      const { requirements } = await owner.call('GET', `/bids/${bid.id}`);
      if (requirements.length === 0) throw new Error(`No requirements were read from ${file}.`);
      for (const [i, r] of requirements.entries()) await owner.call('PATCH', `/bids/${bid.id}/requirements/${r.id}`, reply(r, i));
      await finance.call('POST', `/bids/${bid.id}/estimates`, {
        overallDiscountPct: '0',
        assumptions: 'Work is done on working days, and the client gives site access on time.',
        exclusions: 'Hardware and third-party licences.',
        lineItems: lines,
      });
      await runAgents(owner, bid.id, true);
      return bid.id as string;
    }

    // 2. Government format in Arabic: priced and drafted, with answers still to give.
    if (!find('OPP-DEMO-GOV-02')) {
      const deadline = day(11);
      const id = await newBid(
        { title: 'DEMO: Hospital Network Upgrade', customerName: 'Eastern Fictional Health Cluster (Demo)', opportunityCode: 'OPP-DEMO-GOV-02', deadline: `${deadline}T14:00:00+03:00`, responseLanguage: 'ar', referenceNumber: 'DEMO-HEALTH-NET-02' },
        'DEMO-RFP-Hospital-Network.txt', HOSPITAL(deadline),
        LINES([['SOL_ARCH', 'Principal Solution Architect', '40', '4800.00', '2900.00'], ['SEC_ENG', 'Cloud & Cybersecurity Engineer', '160', '3900.00', '2400.00'], ['PM_KSA', 'Engagement & Delivery Manager', '60', '4200.00', '2600.00']]),
        (_r, i) => (i < 4 ? { reviewStatus: 'compliant', responseText: 'We meet this requirement. The method is described in the technical offer.' } : {})
      );
      await owner.call('PUT', `/bids/${id}/tracking`, { dates: [{ kind: 'enquiry_deadline', date: day(4) }, { kind: 'site_visit', date: day(6) }] });
      console.log('Hospital network: priced and drafted in Arabic, government format.');
    }

    // 3. Aramco format in English: answered, reviewed and approved.
    if (!find('OPP-DEMO-ARAMCO-03')) {
      const deadline = day(25);
      const id = await newBid(
        { title: 'DEMO: Maintenance Request Portal', customerName: 'Saudi Aramco format sample (Demo, not a real tender)', opportunityCode: 'OPP-DEMO-ARAMCO-03', deadline: `${deadline}T14:00:00+03:00`, responseLanguage: 'en', referenceNumber: 'DEMO-ARAMCO-FORMAT-03' },
        'DEMO-RFP-Aramco-Format.txt', ARAMCO(deadline),
        LINES([['SOL_ARCH', 'Principal Solution Architect', '25', '4800.00', '2900.00'], ['FULL_DEV', 'Senior Full-Stack Engineer', '110', '3200.00', '1950.00'], ['QA_LEAD', 'QA & Compliance Test Lead', '20', '2800.00', '1700.00']]),
        () => ({ reviewStatus: 'compliant', responseText: 'We meet this requirement. It is part of the first release and is shown at acceptance.' })
      );
      const { sections } = await owner.call('GET', `/bids/${id}`);
      const unanswered: string[] = [];
      for (const s of sections.filter((x: Any) => x.content?.includes(M))) {
        const { text, missing } = answer(s.content);
        unanswered.push(...missing.map((m) => `${s.title}: ${m}`));
        await owner.call('PATCH', `/bids/${id}/sections/${s.id}`, { content: text });
      }
      if (unanswered.length > 0) throw new Error(`No demo answer for:\n${unanswered.join('\n')}`);

      for (const itemKey of ['technical_offer', 'financial_offer', 'tender_specific_documents']) {
        await owner.call('PATCH', `/bids/${id}/submission-readiness`, { itemKey, status: 'ready', referenceNo: 'DEMO' });
      }
      // The agents read the finished offer, so the review on screen matches what is approved below.
      await runAgents(owner, id);
      const review = await owner.call('POST', `/bids/${id}/collaboration`, {});
      console.log('Agent review:', JSON.stringify(review.summary));

      for (const documentType of ['technical', 'commercial']) {
        for (const [person, stage] of [[owner, 'bid_owner'], [tech, 'technical_reviewer'], [finance, 'commercial_reviewer'], [exec, 'executive_approver']] as const) {
          const { versions } = await person.call('GET', `/bids/${id}`);
          const v = versions.find((x: Any) => x.document_type === documentType);
          await person.call('POST', `/bids/${id}/approvals`, { documentType, stage, decision: 'approved', reason: 'Checked and approved for the demo.', bidVersionId: v.id, versionHash: v.content_hash });
        }
      }
      const done = await finance.call('GET', `/bids/${id}`);
      for (const gate of [done.technicalExportGate, done.commercialExportGate]) {
        if (!gate?.canExportFinal) throw new Error(`The Aramco sample is not ready to export:\n${(gate?.reasons ?? []).join('\n')}`);
      }
      // A rehearsal downloads the final files too; the real demo leaves that for the presenter.
      if (process.env.DEMO_REHEARSAL) {
        for (const documentType of ['technical', 'commercial']) {
          const out = await exec.call('POST', `/bids/${id}/exports`, { documentType, format: 'pdf', mode: 'final' });
          console.log('Final export:', documentType, JSON.stringify(out).slice(0, 200));
        }
      }
      console.log('Aramco format sample: approved and ready to export.');
    }
    console.log('The demo workspace is ready.');
  } finally {
    await Promise.all(people.map((p) => p.signOut()));
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
