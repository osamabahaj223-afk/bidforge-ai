import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  Document,
  Packer,
  Paragraph,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
} from 'docx';
import { POST as analyzeDocx } from '@/app/api/admin/templates/analyze-docx/route';
import { POST as createTemplate, GET as listTemplates } from '@/app/api/admin/templates/route';
import { PATCH as patchBid, GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { POST as addSection, PATCH as patchSectionMeta, DELETE as deleteSection } from '@/app/api/bids/[id]/sections/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { GET as previewProposal } from '@/app/api/bids/[id]/preview/route';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { GET as downloadExport } from '@/app/api/bids/[id]/exports/[exportId]/download/route';
import { PATCH as editSection } from '@/app/api/bids/[id]/sections/[sectionId]/route';
import { parseRichBlocks, normalizeCitationsToEndnotes } from '@/lib/rich-document';
import { shapeAndReorderRtlLine } from '@/server/services/arabic-shaper';
import { buildAuthedRequest, setupIsolatedTestEnv } from '../helpers/test-harness';

describe('Proposal Formatting, Reference DOCX Templates, Section Structure & Requirement Traceability', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('strips all Markdown syntax into rich AST blocks and normalizes inline IDs to endnotes', () => {
    const raw = [
      '## 1. Executive Summary',
      '**Opportunity:** Cloud Portal (`OPP-01`) [Source: sf_demo_01, p.1, Section 1.1]',
      '',
      '### Key Deliverables',
      '- **Architecture:** *Zero-Trust* gateway [ka_demo_arch]',
      '  - Sub-item detail',
      '',
      '| Code | Status | Notes |',
      '|---|---|---|',
      '| REQ-001 | compliant | Addressed |',
    ].join('\n');

    const map = new Map([
      ['sf_demo_01', 'DEMO-RFP-2026.txt'],
      ['ka_demo_arch', 'Zero-Trust Architecture Pattern'],
    ]);
    const { cleanText, citations } = normalizeCitationsToEndnotes(raw, map, 1);
    expect(citations.length).toBe(2);
    expect(cleanText).toContain('[1]');
    expect(cleanText).toContain('[2]');

    const blocks = parseRichBlocks(cleanText);
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'heading', 'list', 'table']);

    const serialized = JSON.stringify(blocks);
    expect(serialized).not.toContain('##');
    expect(serialized).not.toContain('**');
    expect(serialized).not.toContain('`');
  });

  it('eliminates raw Markdown from HTML preview and PDF/DOCX exports in English and Arabic RTL', async () => {
    // Draft all sections on demo bid (including Arabic RTL section 5)
    const addRtlForDraftRes = await addSection(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/sections',
        method: 'POST',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          documentType: 'technical',
          title: 'الملخص التنفيذي والنطاق الفني (Arabic RTL)',
          sectionNumber: '5.',
          isOptional: true,
          rtlDirection: 'rtl',
        },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(addRtlForDraftRes.status).toBe(201);

    const draftRes = await runDrafts(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/draft-runs',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(draftRes.status).toBe(201);

    // 1. HTML Preview check
    const prevRes = await previewProposal(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/preview',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(prevRes.status).toBe(200);
    const { html } = await prevRes.json();

    expect(html).toContain('<table');
    expect(html).toContain('Source References &amp; Traceability Notes');
    expect(html).toContain('dir="rtl"');
    expect(html).not.toContain('## ');
    expect(html).not.toContain('### ');
    expect(html).not.toContain('**');
    expect(html).not.toContain('`sf_demo_01`');

    // 2. DOCX Export check (verify XML contains real <w:tbl> and zero raw Markdown markers)
    const expDocx = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'docx', mode: 'draft_preview' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(expDocx.status).toBe(201);
    const docxData = await expDocx.json();
    const dlDocx = await downloadExport(
      buildAuthedRequest({
        url: `http://localhost:3000${docxData.downloadUrl}`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', exportId: docxData.exportId }) }
    );
    const docxZip = await JSZip.loadAsync(Buffer.from(await dlDocx.arrayBuffer()));
    const docXml = await docxZip.file('word/document.xml')!.async('string');

    expect(docXml).toContain('<w:tbl>');
    expect(docXml).toContain('Source References');
    expect(docXml).toContain('w:bidi');
    expect(docXml).not.toContain('## ');
    expect(docXml).not.toContain('**');

    // 3. PDF Export check
    const expPdf = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'pdf', mode: 'draft_preview' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(expPdf.status).toBe(201);
  });

  it('analyzes an uploaded reference DOCX, saves reusable template, maps requirements, and supports section editing', async () => {
    // Build a reference DOCX proposal with headings, recurring table, and appendix
    const refDoc = new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: '1. Client Context & Vision', heading: HeadingLevel.HEADING_1 }),
            new Paragraph('Summary of client objectives.'),
            new Paragraph({ text: '2. Technical Solution & Integration', heading: HeadingLevel.HEADING_1 }),
            new Table({
              rows: [
                new TableRow({
                  children: [
                    new TableCell({ children: [new Paragraph('Code')] }),
                    new TableCell({ children: [new Paragraph('Compliance')] }),
                    new TableCell({ children: [new Paragraph('Evidence')] }),
                  ],
                }),
              ],
            }),
            new Paragraph({ text: 'Appendix A: Delivery CVs', heading: HeadingLevel.HEADING_1 }),
          ],
        },
      ],
    });
    const refBuf = await Packer.toBuffer(refDoc);

    const fd = new FormData();
    fd.append(
      'file',
      new File(
        [new Uint8Array(refBuf)],
        'KSA-Ref-Proposal.docx',
        { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
      )
    );
    const analyzeRes = await analyzeDocx(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/templates/analyze-docx',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        formData: fd,
      })
    );
    expect(analyzeRes.status).toBe(200);
    const analyzed = await analyzeRes.json();
    expect(analyzed.detectedHeadingsCount).toBe(2);
    expect(analyzed.detectedTablesCount).toBe(1);
    expect(analyzed.detectedAppendicesCount).toBe(1);

    // Save & approve the analyzed template
    const saveTplRes = await createTemplate(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/templates',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          name: 'Analyzed Client Format',
          clientSegment: 'Municipal',
          industry: 'IT & SI',
          proposalType: 'Custom Reference',
          languageMode: analyzed.config.languageMode,
          status: 'approved',
          sourceDocxName: analyzed.sourceDocxName,
          layoutConfig: analyzed.config,
        },
      })
    );
    expect(saveTplRes.status).toBe(201);
    const { template } = await saveTplRes.json();

    // Apply template to bid_demo_riyadh_01
    const applyRes = await patchBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01',
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { templateId: template.id },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(applyRes.status).toBe(200);

    // Verify delivery requirement REQ-003 (which does not fit the 2 technical sections) is flagged for review, not dropped,
    // while REQ-004 stays mapped to the Commercial Proposal document.
    const detail = await (
      await getBidDetail(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      )
    ).json();
    const req3 = detail.requirements.find((r: { stable_code: string }) => r.stable_code === 'REQ-003');
    expect(req3.unmapped_review_required).toBe(1);
    expect(req3.suggested_section_title).toContain('Delivery');
    const req4 = detail.requirements.find((r: { stable_code: string }) => r.stable_code === 'REQ-004');
    expect(req4.mapped_document_type).toBe('commercial');

    // Add, rename, reorder, and delete an optional section
    const addSecRes = await addSection(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/sections',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { title: 'Commercial Compliance', isOptional: true },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(addSecRes.status).toBe(201);
    const { sectionId } = await addSecRes.json();

    const renRes = await patchSectionMeta(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/sections',
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { sectionId, title: 'Commercial Terms & Exclusions', moveDirection: 'up' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(renRes.status).toBe(200);

    const delRes = await deleteSection(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/sections',
        method: 'DELETE',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { sectionId },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(delRes.status).toBe(200);

    // Cross-tenant isolation check on templates
    const tenantBTemplates = await (
      await listTemplates(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/admin/templates',
          method: 'GET',
          userId: 'usr_owner_b',
          tenantId: 'ten_demo_jeddah',
        })
      )
    ).json();
    expect(tenantBTemplates.templates.some((t: { id: string }) => t.id === template.id)).toBe(false);
  });

  it('prevents overlapping text boxes, clipped tables, or overflowing URLs across mixed Arabic RTL and English LTR PDF/DOCX/HTML', async () => {
    const longUrl = 'https://procurement.example.sa/tenders/2026/RFP-99887766554433221100-integration-specification';
    const mixedContent = [
      '> **تنويه حوكمة:** هذا النص يختبر التداخل بين العربية والإنجليزية مع الروابط الطويلة والمراجع المعتمدة.',
      '',
      `يتضمن العرض تكاملاً مع البوابة الموحدة ${longUrl} وفق الضوابط القياسية [ka_demo_arch] ومتطلبات المنافسة [Source: sf_demo_01, p.1, Section 1.1].`,
      '',
      '### تفاصيل المواءمة الفنية والأمنية',
      `- **معيار Zero-Trust Cloud Integration** [ka_demo_arch]: يدعم التشفير الكامل والتكامل مع OIDC/SAML وقاعدة البيانات PostgreSQL بشكل مترابط ومفصل عبر عدة أسطر للتحقق من عدم تداخل النصوص العربية والإنجليزية.`,
      `- **خطة التنفيذ Agile Governance & SLA** [ka_demo_delivery]: جدول تسليم مرحلي لمدة 12 أسبوعاً يشمل الاختبارات والتدريب ثنائي اللغة.`,
      '',
      '| الرمز | المتطلب | الحالة | الملاحظات التفصيلية |',
      '|---|---|---|---|',
      `| REQ-001 | Deliver bilingual cloud portal with Arabic RTL and English LTR support | compliant | Fully mapped to Next.js architecture and validated against ${longUrl} |`,
      '',
      '[PAGE BREAK]',
      '',
      '### ملحق الملاحظات الإضافية بعد فاصل الصفحة',
      'نص ختامي بعد فاصل الصفحة للتأكد من عدم قص النصوص أو تداخل الهوامش السفلية.',
    ].join('\n');

    const addRtlRes = await addSection(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/sections',
        method: 'POST',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          documentType: 'technical',
          title: 'الملخص التنفيذي والنطاق الفني (Arabic RTL)',
          sectionNumber: '5.',
          isOptional: true,
          rtlDirection: 'rtl',
        },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(addRtlRes.status).toBe(201);
    const { sectionId: rtlSectionId } = (await addRtlRes.json()) as { sectionId: string };

    await editSection(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/bid_demo_riyadh_01/sections/${rtlSectionId}`,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { content: mixedContent, rtlDirection: 'rtl' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', sectionId: rtlSectionId }) }
    );

    // 1. Export PDF & inspect every text item bounding box for horizontal overlaps on same Y line
    const expPdf = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'pdf', mode: 'draft_preview' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(expPdf.status).toBe(201);
    const pdfData = await expPdf.json();
    const dlPdf = await downloadExport(
      buildAuthedRequest({
        url: `http://localhost:3000${pdfData.downloadUrl}`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', exportId: pdfData.exportId }) }
    );
    const pdfBuf = new Uint8Array(await dlPdf.arrayBuffer());
    const { getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(pdfBuf);

    // Ensure footer placement does not trigger trailing orphan pages
    expect(pdf.numPages).toBeLessThanOrEqual(8);

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = (tc.items as Array<{ str: string; transform: number[]; width: number }>)
        .filter((it) => it.str.trim().length > 0)
        .map((it) => ({
          str: it.str,
          x: it.transform[4]!,
          y: Math.round(it.transform[5]!),
          w: it.width,
        }));

      // Every page must contain actual content beyond header/footer chrome
      expect(items.length).toBeGreaterThanOrEqual(3);

      // Group items sharing the same baseline Y (within 2pt) and verify no overlapping bounding boxes
      const rows = new Map<number, typeof items>();
      for (const it of items) {
        const bucket = Math.round(it.y / 3) * 3;
        const arr = rows.get(bucket) ?? [];
        arr.push(it);
        rows.set(bucket, arr);
      }
      for (const [, rowItems] of rows) {
        const sorted = [...rowItems].sort((a, b) => a.x - b.x);
        for (let i = 0; i < sorted.length - 1; i++) {
          const cur = sorted[i]!;
          const nxt = sorted[i + 1]!;
          // Allow 1pt rounding tolerance, fail on real overlap
          expect(cur.x + cur.w - 1.5).toBeLessThanOrEqual(nxt.x);
        }
        for (const it of sorted) {
          expect(it.x + it.w).toBeLessThanOrEqual(viewport.width - 20);
        }
      }
    }

    // 2. Verify Arabic shaper produces presentation forms & preserves embedded English token order and spacing
    const shaped = shapeAndReorderRtlLine('معيار Zero-Trust [1]');
    expect(shaped).toContain('Zero-Trust');
    expect(shaped).toContain('[1]');

    const shapedMeta = shapeAndReorderRtlLine('الفرصة: OPP-DEMO-2026-041، العملة: SAR، موعد التسليم: 2026-12-20');
    expect(shapedMeta).toContain('OPP-DEMO-2026-041 :');
    expect(shapedMeta).toContain('SAR :');
    expect(shapedMeta).toContain('2026-12-20 :');

    const shapedHeading = shapeAndReorderRtlLine('5. الملخص التنفيذي (Arabic RTL Ready)');
    expect(shapedHeading).toContain('(Arabic RTL Ready)');
    expect(shapedHeading).toContain(' .5');

    // 3. Verify DOCX has keepNext, cantSplit, and wrapped table cells
    const expDocx = await postExport(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/exports',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { format: 'docx', mode: 'draft_preview' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    const docxData = await expDocx.json();
    const dlDocx = await downloadExport(
      buildAuthedRequest({
        url: `http://localhost:3000${docxData.downloadUrl}`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01', exportId: docxData.exportId }) }
    );
    const zip = await JSZip.loadAsync(Buffer.from(await dlDocx.arrayBuffer()));
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('w:keepNext');
    expect(xml).toContain('w:cantSplit');
    expect(xml).toContain('w:tblHeader');
  });

  it('separates Technical Proposal and Commercial Proposal content, previews, and exports unless template explicitly requires crossover', async () => {
    const { POST: saveEstimate } = await import('@/app/api/bids/[id]/estimates/route');

    // Save deterministic SAR estimate
    const estRes = await saveEstimate(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/estimates',
        userId: 'usr_comm_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          overallDiscountPct: '0',
          assumptions: 'Commercial billing upon milestone sign-off',
          exclusions: 'Third-party licenses excluded',
          lineItems: [
            {
              id: 'l_sep_1',
              roleCode: 'SOL_ARCH',
              roleName: 'Principal Solution Architect',
              quantity: '15',
              unit: 'day',
              unitSellRate: '4800.00',
              unitCostRate: '2900.00',
              discountPct: '0',
              sourceRef: 'Phase 1',
            },
          ],
        },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(estRes.status).toBe(201);

    // Draft both Technical and Commercial proposals
    const addRtlForDraftRes = await addSection(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/sections',
        method: 'POST',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          documentType: 'technical',
          title: 'الملخص التنفيذي والنطاق الفني (Arabic RTL)',
          sectionNumber: '5.',
          isOptional: true,
          rtlDirection: 'rtl',
        },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(addRtlForDraftRes.status).toBe(201);

    const draftRes = await runDrafts(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/draft-runs',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { documentType: 'all' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(draftRes.status).toBe(201);

    // 1. Technical Preview: includes technical solution, excludes Commercial Pricing Schedule & unit prices
    const techPrev = await (
      await previewProposal(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/preview?documentType=technical',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      )
    ).json();
    expect(techPrev.documentType).toBe('technical');
    expect(techPrev.html).toContain('TECHNICAL PROPOSAL');
    expect(techPrev.html).toContain('Zero-Trust Cloud Integration Architecture Pattern');
    expect(techPrev.html).not.toContain('Commercial Pricing Schedule');
    expect(techPrev.html).not.toContain('72,000.00');

    // 2. Commercial Preview: includes pricing, taxes, milestones, excludes technical architecture detail
    const commPrev = await (
      await previewProposal(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/preview?documentType=commercial',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      )
    ).json();
    expect(commPrev.documentType).toBe('commercial');
    expect(commPrev.html).toContain('COMMERCIAL PROPOSAL');
    expect(commPrev.html).toContain('Commercial Pricing Schedule');
    expect(commPrev.html).toContain('72,000.00');
    expect(commPrev.html).not.toContain('Zero-Trust Cloud Integration Architecture Pattern');

    // 3. When Technical template explicitly requires a Pricing Schedule section, Technical preview allows pricing
    const tplWithPrice = await createTemplate(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/admin/templates',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          name: 'Combined Technical + Pricing Template',
          clientSegment: 'Enterprise',
          industry: 'IT & SI',
          proposalType: 'Combined',
          documentScope: 'technical',
          languageMode: 'en',
          status: 'approved',
          layoutConfig: {
            pageSize: 'A4',
            languageMode: 'en',
            sections: [
              { key: 'executive_summary', title: 'Technical Approach', numberPrefix: '1.', required: true, optional: false, rtlDirection: 'ltr' },
              { key: 'pricing_schedule', title: 'Pricing Schedule Summary', numberPrefix: '2.', required: true, optional: false, rtlDirection: 'ltr', expectedTables: ['Pricing Schedule'] },
            ],
          },
        },
      })
    );
    expect(tplWithPrice.status).toBe(201);
    const { template: hybridTpl } = await tplWithPrice.json();

    await patchBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01',
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { templateId: hybridTpl.id, documentType: 'technical' },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );

    const hybridTechPrev = await (
      await previewProposal(
        buildAuthedRequest({
          url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/preview?documentType=technical',
          method: 'GET',
          userId: 'usr_owner_a',
          tenantId: 'ten_demo_riyadh',
        }),
        { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
      )
    ).json();
    expect(hybridTechPrev.html).toContain('Commercial Pricing Schedule');
    expect(hybridTechPrev.html).toContain('72,000.00');
  });

  it('preserves logical Arabic word order and explicit spacing tokens for RTL PDF rendering', async () => {
    const { tokenizeRtlLogicalRuns } = await import('@/server/services/arabic-shaper');
    const tokens = tokenizeRtlLogicalRuns('5. الملخص التنفيذي (Arabic RTL Ready) 2026-12-20');
    const nonSpace = tokens.filter((t) => t.type !== 'space');
    expect(nonSpace.map((t) => t.text)).toContain('الملخص');
    expect(nonSpace.map((t) => t.text)).toContain('التنفيذي');
    expect(nonSpace.map((t) => t.text)).toContain('(Arabic RTL Ready)');
    expect(nonSpace.map((t) => t.text)).toContain('2026-12-20');
    expect(tokens.some((t) => t.type === 'space')).toBe(true);
  });
});
